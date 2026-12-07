import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { reports, sources } from "@/db/schema";
import { eq, asc } from "drizzle-orm";
import {
  isUuid,
  isFingerprint,
  parseHttpUrl,
  readJsonObject,
} from "@/lib/validation";
import { isReportExpired } from "@/lib/report-status";
import { getClientIp, rateLimit, tooManyRequests } from "@/lib/rate-limit";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  const reportSources = await db
    .select()
    .from(sources)
    .where(eq(sources.reportId, id))
    .orderBy(asc(sources.createdAt));

  return NextResponse.json(
    reportSources.map((s) => ({
      id: s.id,
      reportId: s.reportId,
      url: s.url,
      createdAt: s.createdAt.toISOString(),
    }))
  );
}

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

  const { added_by_fingerprint } = body;

  if (!body.url) {
    return NextResponse.json(
      { error: "url is required" },
      { status: 400 }
    );
  }

  // Only http(s) links: javascript:/data: URLs would run in the viewer's browser
  const url = parseHttpUrl(body.url);
  if (!url) {
    return NextResponse.json(
      { error: "Invalid URL" },
      { status: 400 }
    );
  }

  if (!isFingerprint(added_by_fingerprint)) {
    return NextResponse.json(
      { error: "added_by_fingerprint is required" },
      { status: 400 }
    );
  }

  // Check report exists and is not expired
  const [report] = await db
    .select()
    .from(reports)
    .where(eq(reports.id, id));

  if (!report) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  if (isReportExpired(report)) {
    return NextResponse.json(
      { error: "Cannot add sources to expired reports" },
      { status: 400 }
    );
  }

  const limited = rateLimit(`src:${getClientIp(request)}`, 20, 10 * 60 * 1000);
  if (limited) return tooManyRequests(limited);

  // Insert the source
  const [source] = await db
    .insert(sources)
    .values({
      reportId: id,
      url,
      addedByFingerprint: added_by_fingerprint,
    })
    .returning();

  // Update report's lastActivityAt
  await db
    .update(reports)
    .set({ lastActivityAt: new Date() })
    .where(eq(reports.id, id));

  return NextResponse.json(
    {
      id: source.id,
      reportId: source.reportId,
      url: source.url,
      createdAt: source.createdAt.toISOString(),
    },
    { status: 201 }
  );
}
