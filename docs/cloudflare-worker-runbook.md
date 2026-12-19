# Cloudflare Worker Runbook

## Scope

Deploy and operations notes for Andia's TypeScript Cloudflare Worker (`worker/`).

## Architecture

- TypeScript Cloudflare Worker (`worker/src/index.ts`, configured by `worker/wrangler.jsonc`).
- Workers AI binding (`AI`) powers structured JSON tips and album caption drafting using `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (overridable via `AI_MODEL`).
- Edge-cached OpenStreetMap Nominatim proxy powers place search and geocoding.
- Expo clients call the Worker through `EXPO_PUBLIC_ANDIA_API_URL` (`https://<worker-host>/api`).
- If `EXPO_PUBLIC_ANDIA_API_URL` is unset or offline, Andia hides cloud-only actions and stays 100% functional locally.

## Routes

- `GET /health` -> `{ status: "ok", version }` (version from `APP_VERSION` var)
- `GET /api/places/search?q=...&city=...&limit=...` -> edge-cached (`Cache-Control: public, max-age=86400`) normalized place results
- `POST /api/ai/place-tips` -> Workers AI structured tips (`summary`, `bestTime`, `nearbyFood`, `transitTip`, `localEtiquette`), edge-cached for 24h when `notes` is empty
- `POST /api/ai/album-captions` -> Workers AI structured album copy (`albumTitle`, `journalBlurb`, `instagramCaption`, `hashtags`, `slideCaptions`), `Cache-Control: no-store`

## Rate Limiting and CORS

- `RATE_LIMITER` (60 req / 10 s per `CF-Connecting-IP`, namespace `3001`) applies to place search cache misses (fail-open if unbound) and AI routes (fail-closed if unbound).
- `AI_RATE_LIMITER` (10 req / 60 s per `CF-Connecting-IP`, namespace `3002`) applies to AI cache misses (fail-closed with `503` if unbound).
- Namespace IDs `3001`/`3002` are intentionally distinct from `cinemaclub` (`2001`/`2002`) on the same Cloudflare account.
- `CORS_ALLOW_ORIGIN` must be a single exact origin (default `https://andia.expo.app`), never `*` or a comma-separated list.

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
