import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { reports, votes, messages, sources } from "@/db/schema";
import { and, gte, lte, desc, inArray, count, sql } from "drizzle-orm";
import { computeScore } from "@/lib/scoring";
import {
  isFingerprint,
  isLatitude,
  isLongitude,
  parseHttpUrl,
  readJsonObject,
  MAX_DESCRIPTION_LENGTH,
} from "@/lib/validation";
import { effectiveStatus, EXPIRY_HOURS } from "@/lib/report-status";
import { getClientIp, rateLimit, tooManyRequests } from "@/lib/rate-limit";

const REPORT_TYPES = [
  "armed_confrontation",
  "road_blockade",
  "cartel_activity",
  "building_fire",
  "looting",
  "general_danger",
  "criminal_activity",
] as const;
type ReportType = (typeof REPORT_TYPES)[number];

// Upper bound on one response. Active reports come first, so only expired
// history is dropped when there are more; X-Reports-Truncated tells the client.
const MAX_REPORTS = 1000;

export async function GET(request: NextRequest) {
  const limited = rateLimit(`list:${getClientIp(request)}`, 600, 60 * 1000);
  if (limited) return tooManyRequests(limited);

  const searchParams = request.nextUrl.searchParams;
  const swLat = searchParams.get("swLat");
  const swLng = searchParams.get("swLng");
  const neLat = searchParams.get("neLat");
  const neLng = searchParams.get("neLng");

  // Build conditions
  const conditions = [];

  if (swLat && swLng && neLat && neLng) {
    // Bounds reach a numeric column: reject non-numbers instead of a DB error
    if (![swLat, swLng, neLat, neLng].every((v) => Number.isFinite(Number(v)))) {
      return NextResponse.json({ error: "Invalid bounds" }, { status: 400 });
    }
    conditions.push(gte(reports.latitude, swLat));
    conditions.push(lte(reports.latitude, neLat));
    conditions.push(gte(reports.longitude, swLng));
    conditions.push(lte(reports.longitude, neLng));
  }

  // This handler only reads. Expiry and vote-based status are derived per
  // report (see effectiveStatus) instead of being written back on every poll.
  const allReports = await db
    .select()
    .from(reports)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(
      desc(
        sql`(${reports.status} <> 'expired' and ${reports.lastActivityAt} > now() - make_interval(hours => ${EXPIRY_HOURS}))`
      ),
      desc(reports.lastActivityAt)
    )
    .limit(MAX_REPORTS + 1);

  const truncated = allReports.length > MAX_REPORTS;
  if (truncated) allReports.length = MAX_REPORTS;

  if (allReports.length === 0) {
    return NextResponse.json([]);
  }

  // One query per table for the whole page, instead of three per report
  const ids = allReports.map((r) => r.id);
  const [allVotes, messageCounts, sourceCounts] = await Promise.all([
    db
      .select({
        reportId: votes.reportId,
        voteType: votes.voteType,
        createdAt: votes.createdAt,
      })
      .from(votes)
      .where(inArray(votes.reportId, ids)),
    db
      .select({ reportId: messages.reportId, count: count() })
      .from(messages)
      .where(inArray(messages.reportId, ids))
      .groupBy(messages.reportId),
    db
      .select({ reportId: sources.reportId, count: count() })
      .from(sources)
      .where(inArray(sources.reportId, ids))
      .groupBy(sources.reportId),
  ]);

  const votesByReport = new Map<string, typeof allVotes>();
  for (const vote of allVotes) {
    const list = votesByReport.get(vote.reportId);
    if (list) list.push(vote);
    else votesByReport.set(vote.reportId, [vote]);
  }
  const messageCountByReport = new Map(messageCounts.map((r) => [r.reportId, r.count]));
  const sourceCountByReport = new Map(sourceCounts.map((r) => [r.reportId, r.count]));

  const now = Date.now();
  const result = allReports.map((report) => {
    const reportVotes = votesByReport.get(report.id) ?? [];
    const { score, status } = computeScore(reportVotes);

    return {
      id: report.id,
      type: report.type,
      latitude: parseFloat(report.latitude),
      longitude: parseFloat(report.longitude),
      description: report.description,
      sourceUrl: report.sourceUrl,
      status: effectiveStatus(report, status, now),
      createdAt: report.createdAt.toISOString(),
      lastActivityAt: report.lastActivityAt.toISOString(),
      score,
      confirmCount: reportVotes.filter((v) => v.voteType === "confirm").length,
      denyCount: reportVotes.filter((v) => v.voteType === "deny").length,
      messageCount: messageCountByReport.get(report.id) ?? 0,
      sourceCount: sourceCountByReport.get(report.id) ?? 0,
    };
  });

  return NextResponse.json(
    result,
    truncated ? { headers: { "X-Reports-Truncated": "true" } } : undefined
  );
}

export async function POST(request: NextRequest) {
  const body = await readJsonObject(request);
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { latitude, longitude } = body;

  if (!body.type || latitude === undefined || longitude === undefined) {
    return NextResponse.json(
      { error: "type, latitude, and longitude are required" },
      { status: 400 }
    );
  }

  if (!REPORT_TYPES.includes(body.type as ReportType)) {
    return NextResponse.json(
      { error: "Invalid report type" },
      { status: 400 }
    );
  }
  const type = body.type as ReportType;

  if (!isLatitude(latitude) || !isLongitude(longitude)) {
    return NextResponse.json(
      { error: "Invalid coordinates" },
      { status: 400 }
    );
  }

  let description: string | null = null;
  if (body.description) {
    if (
      typeof body.description !== "string" ||
      body.description.length > MAX_DESCRIPTION_LENGTH
    ) {
      return NextResponse.json(
        { error: `description must be ${MAX_DESCRIPTION_LENGTH} characters or less` },
        { status: 400 }
      );
    }
    description = body.description;
  }

  // Only http(s) links: javascript:/data: URLs would run in the viewer's browser.
  // The link is optional, so a bad one is dropped instead of rejecting the report.
  const source_url = parseHttpUrl(body.source_url);

  let creator_fingerprint: string | null = null;
  if (body.creator_fingerprint) {
    if (!isFingerprint(body.creator_fingerprint)) {
      return NextResponse.json(
        { error: "Invalid creator_fingerprint" },
        { status: 400 }
      );
    }
    creator_fingerprint = body.creator_fingerprint;
  }

  // Generous per-address limit (mobile carriers share addresses between many
  // users), tighter per fingerprint.
  const limited =
    rateLimit(`report:${getClientIp(request)}`, 20, 10 * 60 * 1000) ??
    (creator_fingerprint
      ? rateLimit(`report-fp:${creator_fingerprint}`, 5, 10 * 60 * 1000)
      : null);
  if (limited) return tooManyRequests(limited);

  const [report] = await db
    .insert(reports)
    .values({
      type,
      latitude: latitude.toString(),
      longitude: longitude.toString(),
      description,
      sourceUrl: source_url,
      creatorFingerprint: creator_fingerprint,
      status: "unconfirmed",
    })
    .returning();

  // If source_url provided, also create a sources row
  if (source_url && creator_fingerprint) {
    await db.insert(sources).values({
      reportId: report.id,
      url: source_url,
      addedByFingerprint: creator_fingerprint,
    });
  }

  return NextResponse.json(
    {
      id: report.id,
      type: report.type,
      latitude: parseFloat(report.latitude),
      longitude: parseFloat(report.longitude),
      description: report.description,
      sourceUrl: report.sourceUrl,
      status: report.status,
      createdAt: report.createdAt.toISOString(),
      lastActivityAt: report.lastActivityAt.toISOString(),
      score: 0,
      confirmCount: 0,
      denyCount: 0,
      messageCount: 0,
      sourceCount: source_url && creator_fingerprint ? 1 : 0,
    },
    { status: 201 }
  );
}
