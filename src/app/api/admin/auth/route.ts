import { NextRequest, NextResponse } from "next/server";
import {
  clearAdminSession,
  hasAdminSession,
  isAdminPassword,
  setAdminSession,
} from "@/lib/admin";
import { readJsonObject } from "@/lib/validation";
import { getClientIp, rateLimit, tooManyRequests } from "@/lib/rate-limit";

const LOGIN_ATTEMPTS = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

/** Reports whether the caller has a valid admin session. */
export function GET(request: NextRequest) {
  return NextResponse.json({ isAdmin: hasAdminSession(request) });
}

/** Log in: exchanges the admin password for a session cookie. */
export async function POST(request: NextRequest) {
  const limited = rateLimit(
    `admin-login:${getClientIp(request)}`,
    LOGIN_ATTEMPTS,
    LOGIN_WINDOW_MS
  );
  if (limited) return tooManyRequests(limited);

  const body = await readJsonObject(request);

  if (!body || !isAdminPassword(body.password)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const response = NextResponse.json({ ok: true });
  setAdminSession(response);
  return response;
}

/** Log out. */
export function DELETE() {
  const response = NextResponse.json({ ok: true });
  clearAdminSession(response);
  return response;
}
