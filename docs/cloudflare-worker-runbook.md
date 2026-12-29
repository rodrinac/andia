# Cloudflare Worker Runbook

## Scope

Deploy and operations notes for Andia's TypeScript Cloudflare Worker (`worker/`).

## Architecture

- TypeScript Cloudflare Worker (`worker/src/index.ts`, configured by `worker/wrangler.jsonc`).
- Workers AI binding (`AI`) powers structured JSON tips and album caption drafting using `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (overridable via `AI_MODEL`).
- Cloudflare D1 (`DB`, database `andia-shared`, migrations in `worker/migrations/`) stores shared trip metadata, SHA-256 token hashes, revisioned entity snapshots, and media object records.
- Cloudflare R2 (`MEDIA_BUCKET`, private bucket `andia-media`) stores shared photos and thumbnails under `trips/<tripId>/<mediaId>.jpg` and `trips/<tripId>/<mediaId>_thumb.jpg`.
- Edge-cached OpenStreetMap Nominatim proxy powers place search and geocoding.
- Expo clients call the Worker through `EXPO_PUBLIC_ANDIA_API_URL` (`https://<worker-host>/api`).
- If `EXPO_PUBLIC_ANDIA_API_URL` is unset or offline, Andia hides cloud-only actions and stays 100% functional locally.

## Routes

- `GET /health` -> `{ status: "ok", version }` (version from `APP_VERSION` var)
- `GET /api/places/search?q=...&city=...&limit=...` -> edge-cached (`Cache-Control: public, max-age=86400`) normalized place results
- `POST /api/ai/place-tips` -> Workers AI structured tips (`summary`, `bestTime`, `nearbyFood`, `transitTip`, `localEtiquette`), edge-cached for 24h when `notes` is empty
- `POST /api/ai/album-captions` -> Workers AI structured album copy (`albumTitle`, `journalBlurb`, `instagramCaption`, `hashtags`, `slideCaptions`), `Cache-Control: no-store`
- `POST /api/shared` -> create shared trip from initial snapshot; returns `{ tripId, shareToken, ownerToken, rev }` (`ownerToken` returned once; rate-limited by IP)
- `GET /api/shared` -> full active shared trip snapshot (Bearer `shareToken` or `ownerToken`)
- `GET /api/shared/changes?since=<rev>&limit=<n>` -> revision-cursor paginated changes including tombstones (uses `entities_by_rev` index)
- `POST /api/shared/changes` -> apply ordered entity changes (last-write-wins on arrival order, max 4 media per stop, cleans up R2 objects for media tombstones)
- `POST /api/shared/links/rotate` -> owner-only; revokes existing share links and issues a new `shareToken`
- `DELETE /api/shared/links` -> owner-only; revokes all active share links
- `DELETE /api/shared` -> owner-only; removes all R2 objects under `trips/<tripId>/`, deletes D1 rows, and soft-deletes the trip
- `PUT /api/shared/media/:mediaId` & `PUT /api/shared/media/:mediaId/thumb` -> upload compressed photo / thumbnail to private R2 (Bearer + `UPLOAD_RATE_LIMITER`, requires `Content-Length`)
- `DELETE /api/shared/media/:mediaId` -> delete original + thumbnail from R2, decrement `media_bytes`, and tombstone the media entity if present
- `POST /api/shared/media/urls` -> returns HMAC-SHA-256 signed download URLs valid for 10 minutes
- `GET /m/<key>?exp=<unix>&sig=<hmac>` -> validates expiry and constant-time HMAC signature, serves binary image from R2 with `Cache-Control: private, max-age=600`

## Shared Trip Quotas and Free Tier Notes

- Entity payload limit: **16 KB** per entity (max 250 entities / 512 KB snapshot, max 100 changes / 256 KB batch).
- Media MIME allowlist: `image/jpeg`, `image/png`, `image/webp`, `image/heic` (videos stay local on device in v1).
- Media size limits: **5 MB** per photo, **512 KB** per thumbnail, **4 photos per stop**.
- Storage quotas: **200 MB per trip** (`shared_trips.media_bytes`), **9 GB decimal global cap** (`9,000,000,000` bytes; logs `media_storage_warn_threshold` at 80% / `7,200,000,000` bytes and `media_storage_cap_reached` with `507 Storage full` at 100%).
- Cloudflare's 10 GB-month R2 free tier is **account-wide** (shared across every R2 bucket on the account, e.g. `webfortune-scenes` and `andia-media`).
- R2 has no native hard bucket quota and `wrangler` cannot configure billing notifications; enable both alerts in the Cloudflare Dashboard:
  - **Account Home -> Notifications -> Create -> Usage-Based Billing -> Product: R2**
  - **Manage Account -> Billing -> Billable Usage -> Create budget alert** (e.g. `$1` USD)
- Tokens are 128-bit random base64url strings sent strictly in `Authorization: Bearer <token>`. D1 stores only SHA-256 hashes. Logs redact `/m/:key` and `/api/shared/media/:mediaId` paths and never record `Authorization`, tokens, query strings, or request bodies.
- Cloudflare Free tier planning targets (from `docs/adr/0001-compartilhamento-de-viagens.md`): R2 (10 GB-month, 1M Class A, 10M Class B, free egress), D1 (5M rows read/day, 100k writes/day, 500 MB DB), Workers (100k req/day, 10 ms CPU/req — client compresses images before upload).

## Secrets and D1 Migrations

- `MEDIA_URL_SECRET` (required for signing and verifying `/m/<key>` URLs):
  - Production: `node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex"))' | npx wrangler secret put MEDIA_URL_SECRET --config worker/wrangler.jsonc`
  - Local dev: put `MEDIA_URL_SECRET=<random-hex>` inside gitignored `worker/.dev.vars`.
- Apply D1 migrations manually when adding new SQL files under `worker/migrations/` (`scripts/worker-deploy.mjs` intentionally does not run remote migrations during Workers Builds):
  - Local: `npx wrangler d1 migrations apply andia-shared --local --config worker/wrangler.jsonc`
  - Remote: `npx wrangler d1 migrations apply andia-shared --remote --config worker/wrangler.jsonc`

## Rate Limiting and CORS

- `RATE_LIMITER` (60 req / 10 s per `CF-Connecting-IP`, namespace `3001`) applies to place search cache misses (fail-open if unbound), AI routes, shared trip creation, and shared change writes (fail-closed if unbound).
- `AI_RATE_LIMITER` (10 req / 60 s per `CF-Connecting-IP`, namespace `3002`) applies to AI cache misses (fail-closed with `503` if unbound).
- `UPLOAD_RATE_LIMITER` (30 req / 60 s per `CF-Connecting-IP`, namespace `3003`) applies to shared media uploads (fail-closed with `503` if unbound).
- Namespace IDs `3001`/`3002`/`3003` are intentionally distinct from `cinemaclub` (`2001`/`2002`) on the same Cloudflare account.
- `CORS_ALLOW_ORIGIN` must be a single exact origin (default `https://andia.expo.app`), never `*` or a comma-separated list.
- Allowed CORS methods: `GET, POST, PUT, DELETE, OPTIONS`. Allowed headers: `Content-Type, Authorization, X-Place-Id`.

## Cloudflare Workers Builds

Configure Workers Builds to deploy on release commits pushed to `main`:

- **Root directory**: `/`
- **Build command**: _(leave empty)_
- **Deploy command**: `npm run worker:deploy`
- **Include paths**: `package.json`

## GitHub Actions `production` Environment

Required secrets:

- `EXPO_TOKEN` (used by `.github/workflows/deploy.yml`)
- `VERSION_BUMP_TOKEN` (repository secret used by `.github/workflows/version-bump.yml`)

Required `production` environment vars:

- `ANDIA_API_URL` — Worker `/api` base URL (e.g. `https://andia.<subdomain>.workers.dev/api`)
- `ANDIA_CORS_ALLOW_ORIGIN` — exact deployed web origin (e.g. `https://andia.expo.app`)

## Local Development and Testing

```sh
# Regenerate binding types after editing worker/wrangler.jsonc
npm run worker:types

# Start local Worker dev server
npm run worker:dev

# Typecheck and test Worker
npm run typecheck:worker
npm run test:worker

# Dry-run Worker bundle check
npm run worker:deploy -- --dry-run --outdir build/worker-dry-run

# Smoke-test a live Worker
SMOKE_API_ORIGIN=https://<worker-host> SMOKE_CORS_ALLOW_ORIGIN=https://andia.expo.app node scripts/smoke-worker.mjs
```
