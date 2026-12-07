# Jaliscazo

Crisis reporting map for Guadalajara. Citizens anonymously report armed confrontations (balaceras) and road blockades (bloqueos) in real-time. Community votes confirm or deny reports.

## Tech Stack

- **Next.js 16** (App Router, `src/` directory)
- **PostgreSQL** + **Drizzle ORM** (schema in `src/db/schema.ts`)
- **Leaflet** + **react-leaflet** + CARTO tiles (Voyager light / Dark Matter dark, no API keys)
- **Tailwind CSS v4** (CSS-based config in `globals.css`, NOT `tailwind.config.ts`)
- **FingerprintJS** for anonymous vote deduplication
- **Dark mode** via `ThemeProvider` context + localStorage (`jaliscazo_theme`)
- No auth — fully anonymous (password-based admin mode for moderation, session cookie)

## Commands

- `npm run dev` — start dev server
- `npm run build` — production build
- `npm run db:generate` — generate Drizzle migration after schema changes
- `npm run db:migrate` — apply pending migrations
- `npx tsc --noEmit` — type-check

## Architecture

```
src/
  app/
    api/reports/route.ts              — GET (list) + POST (create report)
    api/reports/[id]/route.ts         — PATCH (admin status update)
    api/reports/[id]/vote/route.ts    — POST (cast vote)
    api/reports/[id]/messages/route.ts — GET + POST (anonymous chat)
    api/reports/[id]/sources/route.ts  — GET + POST (evidence URLs)
    api/admin/auth/route.ts            — POST (login), GET (session check), DELETE (logout)
    page.tsx                       — server component, renders MapLoader
    layout.tsx                     — Spanish lang, fonts, Leaflet CSS
    globals.css                    — Tailwind v4 theme, marker animations
  components/
    map-loader.tsx  — client wrapper for dynamic import (ssr: false)
    map.tsx         — main map with polling, markers, overlays
    report-marker.tsx   — DivIcon emoji markers with status-based animations
    report-form.tsx     — bottom sheet for new reports
    report-popup.tsx    — bottom sheet with tabs: info/voting, chat, sources
    theme-context.tsx   — dark mode provider (ThemeProvider + useTheme hook)
  db/
    schema.ts  — reports, votes, messages, sources tables + pg enums
    index.ts   — Drizzle client (node-postgres Pool)
  lib/
    scoring.ts     — time-weighted vote scoring
    report-status.ts — expiry + effective status shared by all routes
    rate-limit.ts  — in-memory per-address rate limits, client IP from proxy header
    validation.ts  — input validation helpers (UUIDs, http(s) URLs, coordinates)
    admin.ts       — admin password check + signed session cookie
    fingerprint.ts — FingerprintJS wrapper
  proxy.ts         — Content-Security-Policy with per-request nonce (page routes only)
  types/
    index.ts — shared Report, Vote, enum types
```

## Key Patterns & Gotchas

- **Leaflet SSR**: Leaflet crashes on server. `map-loader.tsx` uses `next/dynamic` with `ssr: false`. The page itself is a server component — only the loader is a client component.
- **Emoji markers**: Markers use Leaflet `DivIcon` with emoji (💥🚧🔫🔥🚨⚠️👹) inside bordered circles. Animations use `box-shadow`/`opacity`, NOT CSS `transform` (transforms break Leaflet positioning).
- **Expired markers**: Expired reports render greyed-out (`opacity: 0.5`, `grayscale(1)`, smaller size) instead of being hidden. Chat/sources disabled on expired reports.
- **Tailwind v4**: Config is in CSS (`@theme inline` in `globals.css`), not in a JS/TS config file. Custom fonts registered as `--font-display` and `--font-mono`.
- **Drizzle + env**: Drizzle Kit doesn't auto-load `.env.local`. The npm scripts use `dotenv-cli` to inject `DATABASE_URL`.
- **Polling**: Reports refresh every 20 seconds via `setInterval` in `map.tsx`. `GET /api/reports` is read-only, accepts optional viewport bounds, and returns at most 1000 reports (active first; `X-Reports-Truncated` header when cut).
- **Scoring**: Time-weighted — recent votes count more. Threshold: score >= 2.0 = confirmed, <= -2.0 = denied. Reports expire after 4 hours of inactivity. Expiry is derived on read: always use `isReportExpired` / `effectiveStatus` from `lib/report-status.ts`, never the stored `status` column alone.
- **Vote dedup**: One vote per browser fingerprint per report (unique index, API returns 409) and one vote per client address per report per 24h (429). Fingerprints are client-supplied, so the address limit is what stops scripted votes.
- **Rate limiting**: In-memory, per process (`lib/rate-limit.ts`). IPs are never stored in the DB or logs. The client IP comes from `X-Forwarded-For`; set `TRUSTED_PROXY_HOPS` to the number of proxies in front of the app (default 1).
- **Admin session**: Login sets a signed httpOnly `SameSite=Strict` cookie (12h). The signing key is random per process, so admins log in again after a restart. Admin routes call `verifyAdmin`.
- **CSP**: `src/proxy.ts` sets a nonce-based policy. New external origins (tiles, images, fetch targets) must be added there.
- **URLs**: Only http(s) links are stored or rendered (`parseHttpUrl`).
- **Anonymous chat**: Per-report messaging with fingerprint-based aliases (#1, #2…). OP gets a badge. 30s rate limit, 280 char max. Polls every 10s.
- **Sources/evidence**: Users can attach URLs to reports. Displays favicon + domain.
- **Admin locking**: `adminLockedAt` column prevents auto-scoring from overwriting admin-set status. Reset to null when admin sets status back to unconfirmed.
- **Dark mode**: `ThemeProvider` adds/removes `dark` class on `<html>`. Uses `jaliscazo_theme` localStorage key with system preference fallback. All components use `dark:` Tailwind variants.

## Database

Four tables: `reports`, `votes`, `messages`, `sources`. Enums: `report_type` (7 types including `looting`, `general_danger`, `criminal_activity`), `report_status`, `vote_type`. Reports have `adminLockedAt` and `creatorFingerprint` fields. See `src/db/schema.ts` for full schema. Migrations live in `drizzle/`. The Docker image applies pending migrations at container start (`scripts/migrate.mjs`) and refuses to start if one fails; `npm run db:migrate` does the same thing locally.

## Environment

Requires `DATABASE_URL` in `.env.local` pointing to a PostgreSQL instance with the `jaliscazo` database.
