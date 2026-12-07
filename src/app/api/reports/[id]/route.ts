// src/app/api/reports/[id]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { reports, votes, messages, sources } from "@/db/schema";
import { eq, count } from "drizzle-orm";
import { verifyAdmin } from "@/lib/admin";
import { computeScore } from "@/lib/scoring";
import { effectiveStatus } from "@/lib/report-status";
import {
  isUuid,
  parseHttpUrl,
  readJsonObject,
  MAX_DESCRIPTION_LENGTH,
} from "@/lib/validation";

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const unauthorized = verifyAdmin(request);
  if (unauthorized) return unauthorized;

  const { id } = await params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  const [report] = await db
    .select()
    .from(reports)
    .where(eq(reports.id, id));

  if (!report) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  // Votes cascade-delete via FK constraint
  await db.delete(reports).where(eq(reports.id, id));

  return NextResponse.json({ ok: true });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const unauthorized = verifyAdmin(request);
  if (unauthorized) return unauthorized;

  const { id } = await params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  const body = await readJsonObject(request);
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const [report] = await db
    .select()
    .from(reports)
    .where(eq(reports.id, id));

  if (!report) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  // Build update object from allowed fields
  const updates: Record<string, unknown> = {};
  if (typeof body.type === "string" && ["armed_confrontation", "road_blockade", "cartel_activity", "building_fire", "looting", "general_danger", "criminal_activity"].includes(body.type)) {
    updates.type = body.type;
  }
  if (typeof body.status === "string" && ["unconfirmed", "confirmed", "denied", "expired"].includes(body.status)) {
    updates.status = body.status;
    // Lock status if admin is force-setting confirmed/denied/expired
    // Unlock if admin resets to unconfirmed (return to auto-compute)
    updates.adminLockedAt = body.status === "unconfirmed" ? null : new Date();
  }
  // Validate description/sourceUrl only when they change, so reports stored
  // before these checks existed can still be moderated.
  if (body.description !== undefined && (body.description || null) !== report.description) {
    if (body.description === null || body.description === "") {
      updates.description = null;
    } else if (
      typeof body.description === "string" &&
      body.description.length <= MAX_DESCRIPTION_LENGTH
    ) {
      updates.description = body.description;
    } else {
      return NextResponse.json({ error: "Invalid description" }, { status: 400 });
    }
  }
  if (body.sourceUrl !== undefined && (body.sourceUrl || null) !== report.sourceUrl) {
    if (body.sourceUrl === null || body.sourceUrl === "") {
      updates.sourceUrl = null;
    } else {
      const sourceUrl = parseHttpUrl(body.sourceUrl);
      if (!sourceUrl) {
        return NextResponse.json({ error: "Invalid URL" }, { status: 400 });
      }
      updates.sourceUrl = sourceUrl;
    }
  }
  if (typeof body.createdAt === "string") {
    const d = new Date(body.createdAt);
    if (!isNaN(d.getTime())) updates.createdAt = d;
  }
  if (typeof body.lastActivityAt === "string") {
    const d = new Date(body.lastActivityAt);
    if (!isNaN(d.getTime())) updates.lastActivityAt = d;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "No valid fields to update" }, { status: 400 });
  }

  await db.update(reports).set(updates).where(eq(reports.id, id));

  // Fetch updated report with vote counts
  const [updatedReport] = await db
    .select()
    .from(reports)
    .where(eq(reports.id, id));

  const reportVotes = await db
    .select()
    .from(votes)
    .where(eq(votes.reportId, id));

  const { score, status: computedStatus } = computeScore(
    reportVotes.map((v) => ({ voteType: v.voteType, createdAt: v.createdAt }))
  );

  const confirmCount = reportVotes.filter((v) => v.voteType === "confirm").length;
  const denyCount = reportVotes.filter((v) => v.voteType === "deny").length;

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
    status: effectiveStatus(updatedReport, computedStatus),
    createdAt: updatedReport.createdAt.toISOString(),
    lastActivityAt: updatedReport.lastActivityAt.toISOString(),
    score,
    confirmCount,
    denyCount,
    messageCount: msgCount,
    sourceCount: srcCount,
  });
}
