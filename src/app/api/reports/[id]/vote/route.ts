import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { reports, votes, messages, sources } from "@/db/schema";
import { eq, and, count } from "drizzle-orm";
import { computeScore } from "@/lib/scoring";
import { isUuid, isFingerprint, readJsonObject } from "@/lib/validation";
import { effectiveStatus, isReportExpired } from "@/lib/report-status";
import {
  getClientIp,
  rateLimit,
  rateLimitRelease,
  tooManyRequests,
} from "@/lib/rate-limit";

// Fingerprints are chosen by the client, so they cannot be the only limit.
// One address gets one vote per report per day. A vote weighs 1 / (1 + hours),
// so day-old votes weigh 0.04 or less: one address returning daily cannot add
// up to the 2.0 threshold, and changing a status takes votes from several
// networks. The cost is that people sharing one address (same Wi-Fi) share
// that one vote.
const VOTES_PER_IP_PER_REPORT = 1;
const VOTES_PER_IP_PER_REPORT_WINDOW_MS = 24 * 60 * 60 * 1000;
const VOTES_PER_IP_PER_MINUTE = 30;

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  const body = await readJsonObject(request);
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { voter_fingerprint } = body;
  const vote_type = body.vote_type;

  if (!vote_type || !isFingerprint(voter_fingerprint)) {
    return NextResponse.json(
      { error: "vote_type and voter_fingerprint are required" },
      { status: 400 }
    );
  }

  if (vote_type !== "confirm" && vote_type !== "deny") {
    return NextResponse.json(
      { error: "vote_type must be confirm or deny" },
      { status: 400 }
    );
  }

  // Check report exists
  const [report] = await db
    .select()
    .from(reports)
    .where(eq(reports.id, id));

  if (!report) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  if (isReportExpired(report)) {
    return NextResponse.json(
      { error: "Cannot vote on expired reports" },
      { status: 400 }
    );
  }

  // Check for duplicate vote
  const existingVote = await db
    .select()
    .from(votes)
    .where(
      and(
        eq(votes.reportId, id),
        eq(votes.voterFingerprint, voter_fingerprint)
      )
    );

  if (existingVote.length > 0) {
    return NextResponse.json(
      { error: "You have already voted on this report" },
      { status: 409 }
    );
  }

  const ip = getClientIp(request);
  const tooFast = rateLimit(`vote:${ip}`, VOTES_PER_IP_PER_MINUTE, 60 * 1000);
  if (tooFast) return tooManyRequests(tooFast);

  const perReportKey = `vote:${ip}:${id}`;
  const alreadyVoted = rateLimit(
    perReportKey,
    VOTES_PER_IP_PER_REPORT,
    VOTES_PER_IP_PER_REPORT_WINDOW_MS
  );
  if (alreadyVoted) {
    return NextResponse.json(
      { error: "A vote from this network was already counted", code: "network_voted" },
      { status: 429, headers: { "Retry-After": String(alreadyVoted) } }
    );
  }

  // Create vote. The unique index settles concurrent duplicates that both
  // passed the check above.
  // The address only spends its vote when a row is actually stored.
  let inserted: { id: string }[];
  try {
    inserted = await db
      .insert(votes)
      .values({
        reportId: id,
        voteType: vote_type,
        voterFingerprint: voter_fingerprint,
      })
      .onConflictDoNothing()
      .returning({ id: votes.id });
  } catch (error) {
    rateLimitRelease(perReportKey);
    throw error;
  }

  if (inserted.length === 0) {
    rateLimitRelease(perReportKey);
    return NextResponse.json(
      { error: "You have already voted on this report" },
      { status: 409 }
    );
  }

  // Update last_activity_at
  await db
    .update(reports)
    .set({ lastActivityAt: new Date() })
    .where(eq(reports.id, id));

  // Recompute score
  const allVotes = await db
    .select()
    .from(votes)
    .where(eq(votes.reportId, id));

  const { score, status } = computeScore(
    allVotes.map((v) => ({ voteType: v.voteType, createdAt: v.createdAt }))
  );

  // Only auto-update status if not admin-locked
  if (!report.adminLockedAt) {
    await db
      .update(reports)
      .set({ status })
      .where(eq(reports.id, id));
  }

  const confirmCount = allVotes.filter((v) => v.voteType === "confirm").length;
  const denyCount = allVotes.filter((v) => v.voteType === "deny").length;

  // Fetch updated report
  const [updatedReport] = await db
    .select()
    .from(reports)
    .where(eq(reports.id, id));


  const [{ count: msgCount }] = await db
    .select({ count: count() })
    .from(messages)
    .where(eq(messages.reportId, id));

  const [{ count: srcCount }] = await db
    .select({ count: count() })
    .from(sources)
    .where(eq(sources.reportId, id));

  return NextResponse.json({
    id: updatedReport.id,
    type: updatedReport.type,
    latitude: parseFloat(updatedReport.latitude),
    longitude: parseFloat(updatedReport.longitude),
    description: updatedReport.description,
    sourceUrl: updatedReport.sourceUrl,
    status: effectiveStatus(updatedReport, status),
    createdAt: updatedReport.createdAt.toISOString(),
    lastActivityAt: updatedReport.lastActivityAt.toISOString(),
    score,
    confirmCount,
    denyCount,
    messageCount: msgCount,
    sourceCount: srcCount,
  });
}
