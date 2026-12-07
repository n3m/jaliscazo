import { NextRequest, NextResponse } from "next/server";
import { isAdminPassword } from "@/lib/admin";
import { readJsonObject } from "@/lib/validation";

export async function POST(request: NextRequest) {
  const body = await readJsonObject(request);

  if (!body || !isAdminPassword(body.password)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  return NextResponse.json({ ok: true });
}
