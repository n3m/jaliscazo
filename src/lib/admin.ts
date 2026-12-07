// src/lib/admin.ts
import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

/** Constant-time comparison against ADMIN_PASSWORD. False if it is not configured. */
export function isAdminPassword(candidate: unknown): boolean {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected || typeof candidate !== "string" || !candidate) return false;

  // Hash both sides so the buffers have equal length for timingSafeEqual.
  const a = createHash("sha256").update(candidate).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export function verifyAdmin(request: NextRequest): NextResponse | null {
  const authHeader = request.headers.get("authorization");
  const password = authHeader?.replace(/^Bearer /, "");

  if (!isAdminPassword(password)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  return null; // null means authorized
}
