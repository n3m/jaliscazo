import { NextRequest, NextResponse } from "next/server";

// Sets a Content-Security-Policy with a per-request nonce on page responses.
// Scripts run only when they carry the nonce (Next.js adds it to its own
// scripts), so injected markup cannot execute code.

function originOf(url: string | undefined): string {
  if (!url) return "";
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}

// The analytics script reports to the origin it is loaded from.
const analyticsOrigin = originOf(process.env.NEXT_PUBLIC_UMAMI_URL);

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDev = process.env.NODE_ENV === "development";

  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // Leaflet and the map markers position elements with inline styles
    "style-src 'self' 'unsafe-inline'",
    // Map tiles (CARTO) and source favicons (Google, served from gstatic)
    "img-src 'self' data: blob: https://*.basemaps.cartocdn.com https://www.google.com https://*.gstatic.com",
    "font-src 'self'",
    // Reverse geocoding in the report form, plus analytics when configured
    `connect-src 'self' https://nominatim.openstreetmap.org ${analyticsOrigin}${isDev ? " ws:" : ""}`.trim(),
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

  // Next.js reads the nonce from the policy on the request headers
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    // Pages only: skip API routes, static assets and prefetches
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
