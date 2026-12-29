import {
  applyCorsHeaders,
  applySecurityHeaders,
  jsonResponse,
  logError,
  readBoundedJsonBody,
} from '../http.ts';
import {
  AI_RATE_LIMIT_PERIOD_SECONDS,
  checkRateLimit,
  GENERAL_RATE_LIMIT_PERIOD_SECONDS,
} from '../rate-limit.ts';
import type {
  PlaceTipsRequest,
  PlaceTipsResponse,
  WorkerCache,
  WorkerDeps,
  WorkerRuntimeEnv,
} from '../types.ts';

const MAX_BODY_BYTES = 8 * 1024;
const TIPS_CACHE_CONTROL = 'public, max-age=86400';
const DEFAULT_AI_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

const PLACE_TIPS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'bestTime', 'nearbyFood', 'transitTip', 'localEtiquette'],
  properties: {
    summary: { type: 'string' },
    bestTime: { type: 'string' },
    nearbyFood: { type: 'string' },
    transitTip: { type: 'string' },
    localEtiquette: { type: 'string' },
  },
} as const;

function getDefaultCache(deps?: WorkerDeps): WorkerCache | undefined {
  if (deps?.cache) return deps.cache;
  if (typeof caches !== 'undefined' && 'default' in caches) {
    return (caches as unknown as { default: WorkerCache }).default;
  }
  return undefined;
}

function validateRequest(
  data: unknown,
): { ok: true; value: PlaceTipsRequest } | { ok: false; error: string } {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }
  const input = data as Record<string, unknown>;
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const city = typeof input.city === 'string' ? input.city.trim() : '';
  const category = typeof input.category === 'string' ? input.category.trim() : '';
  const date = typeof input.date === 'string' ? input.date.trim() : undefined;
  const notes = typeof input.notes === 'string' ? input.notes.trim() : undefined;

  if (title.length < 2 || title.length > 120) {
    return { ok: false, error: 'Field "title" must be between 2 and 120 characters.' };
  }
  if (city.length < 2 || city.length > 80) {
    return { ok: false, error: 'Field "city" must be between 2 and 80 characters.' };
  }
  if (category.length < 2 || category.length > 40) {
    return { ok: false, error: 'Field "category" must be between 2 and 40 characters.' };
  }
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { ok: false, error: 'Field "date" must be formatted as YYYY-MM-DD.' };
  }
  if (notes && notes.length > 500) {
    return { ok: false, error: 'Field "notes" must be 500 characters or fewer.' };
  }

  return {
    ok: true,
    value: {
      title,
      city,
      category,
      ...(date ? { date } : {}),
      ...(notes ? { notes } : {}),
    },
  };
}

function parseAiTips(raw: unknown): PlaceTipsResponse | null {
  const candidate =
    raw && typeof raw === 'object' && 'response' in raw
      ? (raw as { response: unknown }).response
      : raw;
  const parsed = typeof candidate === 'string' ? safeJsonParse(candidate) : candidate;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const obj = parsed as Record<string, unknown>;
  const summary = readNonEmptyString(obj.summary);
  const bestTime = readNonEmptyString(obj.bestTime);
  const nearbyFood = readNonEmptyString(obj.nearbyFood);
  const transitTip = readNonEmptyString(obj.transitTip);
  const localEtiquette = readNonEmptyString(obj.localEtiquette);

  if (!summary || !bestTime || !nearbyFood || !transitTip || !localEtiquette) {
    return null;
  }

  return { summary, bestTime, nearbyFood, transitTip, localEtiquette };
}

function safeJsonParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export async function handleAiPlaceTips(
  request: Request,
  url: URL,
  env: WorkerRuntimeEnv,
  ctx: ExecutionContext,
  corsOrigin: string | null,
  deps?: WorkerDeps,
): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse(
      { error: 'Method not allowed.' },
      { status: 405, corsOrigin, extraHeaders: { Allow: 'POST, OPTIONS' } },
    );
  }

  const bodyResult = await readBoundedJsonBody(request, MAX_BODY_BYTES);
  if (!bodyResult.ok) {
    return jsonResponse({ error: bodyResult.error }, { status: bodyResult.status, corsOrigin });
  }

  const validated = validateRequest(bodyResult.data);
  if (!validated.ok) {
    return jsonResponse({ error: validated.error }, { status: 400, corsOrigin });
  }

  const input = validated.value;
  const monthKey = input.date ? input.date.slice(0, 7) : 'any';
  const canCache = !input.notes;
  const cache = canCache ? getDefaultCache(deps) : undefined;
  const cacheKeyUrl = new URL(`${url.origin}/__cache/ai-place-tips`);
  cacheKeyUrl.searchParams.set('title', input.title.toLowerCase());
  cacheKeyUrl.searchParams.set('city', input.city.toLowerCase());
  cacheKeyUrl.searchParams.set('category', input.category.toLowerCase());
  cacheKeyUrl.searchParams.set('month', monthKey);
  const cacheKey = new Request(cacheKeyUrl.toString(), { method: 'GET' });

  if (cache) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      const headers = new Headers(cached.headers);
      applySecurityHeaders(headers);
      applyCorsHeaders(headers, corsOrigin);
      headers.set('X-Andia-Cache', 'HIT');
      return new Response(cached.body, {
        status: cached.status,
        headers,
      });
    }
  }

  const generalLimited = await checkRateLimit(request, env.RATE_LIMITER, {
    periodSeconds: GENERAL_RATE_LIMIT_PERIOD_SECONDS,
    failClosed: true,
    route: '/api/ai/place-tips',
    unavailableMessage: 'Local AI tips are unavailable.',
    corsOrigin,
  });
  if (generalLimited) return generalLimited;

  const aiLimited = await checkRateLimit(request, env.AI_RATE_LIMITER, {
    periodSeconds: AI_RATE_LIMIT_PERIOD_SECONDS,
    failClosed: true,
    route: '/api/ai/place-tips',
    unavailableMessage: 'Local AI tips are unavailable.',
    corsOrigin,
  });
  if (aiLimited) return aiLimited;

  const model = (env.AI_MODEL?.trim() || DEFAULT_AI_MODEL) as keyof AiModels;
  const systemPrompt =
    'You are a concise, practical travel companion for a trip in Italy. ' +
    'Return ONLY valid JSON matching the requested schema. Keep each field short (1-2 sentences), ' +
    'specific, warm, and genuinely useful for someone walking the city.';
  const userPrompt = [
    `Place: ${input.title}`,
    `City: ${input.city}`,
    `Category: ${input.category}`,
    input.date ? `Date: ${input.date}` : null,
    input.notes ? `Traveler notes: ${input.notes}` : null,
    'Provide: summary, bestTime, nearbyFood, transitTip, and localEtiquette.',
  ]
    .filter(Boolean)
    .join('\n');

  let rawResult: unknown;
  try {
    rawResult = await env.AI.run(model, {
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: PLACE_TIPS_SCHEMA,
      },
      max_tokens: 450,
    });
  } catch (error) {
    logError({
      message: 'workers ai place-tips failed',
      route: '/api/ai/place-tips',
      error: error instanceof Error ? error.message : String(error),
    });
    return jsonResponse(
      { error: 'Unable to generate local tips right now.' },
      { status: 502, corsOrigin },
    );
  }

  const tips = parseAiTips(rawResult);
  if (!tips) {
    logError({
      message: 'workers ai returned malformed place-tips output',
      route: '/api/ai/place-tips',
    });
    return jsonResponse(
      { error: 'AI response could not be parsed. Please try again.' },
      { status: 502, corsOrigin },
    );
  }

  const payload: PlaceTipsResponse = { ...tips, cached: false };
  const response = jsonResponse(payload, {
    status: 200,
    corsOrigin,
    cacheControl: canCache ? TIPS_CACHE_CONTROL : 'no-store',
    extraHeaders: { 'X-Andia-Cache': 'MISS' },
  });

  if (cache) {
    const cachedPayload: PlaceTipsResponse = { ...tips, cached: true };
    const cacheCopy = jsonResponse(cachedPayload, {
      status: 200,
      cacheControl: TIPS_CACHE_CONTROL,
    });
    ctx.waitUntil(cache.put(cacheKey, cacheCopy));
  }

  return response;
}
