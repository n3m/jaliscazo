// src/lib/admin.ts
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

export const ADMIN_COOKIE = "jaliscazo_admin";
const SESSION_TTL_SECONDS = 12 * 60 * 60;

// Signing key for session cookies. It is random per process, so sessions end
// when the server restarts (admins log in again after a deploy) and nothing
// about the admin password can be derived from a cookie.
const globalStore = globalThis as typeof globalThis & {
  __jaliscazoSessionKey?: Buffer;
};
const sessionKey = (globalStore.__jaliscazoSessionKey ??= randomBytes(32));

/** Constant-time comparison against ADMIN_PASSWORD. False if it is not configured. */
export function isAdminPassword(candidate: unknown): boolean {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected || typeof candidate !== "string" || !candidate) return false;

  // Hash both sides so the buffers have equal length for timingSafeEqual.
  const a = createHash("sha256").update(candidate).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

function sign(payload: string): string {
  return createHmac("sha256", sessionKey).update(payload).digest("base64url");
}

/** Session token: "<expiry in ms>.<signature>". */
function createSessionToken(): string {
  const expiresAt = String(Date.now() + SESSION_TTL_SECONDS * 1000);
  return `${expiresAt}.${sign(expiresAt)}`;
}

function isValidSessionToken(token: string | undefined): boolean {
  if (!token) return false;
  const [expiresAt, signature, ...rest] = token.split(".");
  if (!expiresAt || !signature || rest.length > 0) return false;
  if (!/^\d+$/.test(expiresAt)) return false;

  const expected = Buffer.from(sign(expiresAt));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return false;
  }
  return Number(expiresAt) > Date.now();
}

export function hasAdminSession(request: NextRequest): boolean {
  return isValidSessionToken(request.cookies.get(ADMIN_COOKIE)?.value);
}

/**
 * The cookie is not readable from scripts (httpOnly) and is not sent on
 * requests started by other sites (SameSite=Strict).
 */
export function setAdminSession(response: NextResponse): void {
  response.cookies.set(ADMIN_COOKIE, createSessionToken(), {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearAdminSession(response: NextResponse): void {
  response.cookies.set(ADMIN_COOKIE, "", {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export function verifyAdmin(request: NextRequest): NextResponse | null {
  if (!hasAdminSession(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  return null; // null means authorized
}
