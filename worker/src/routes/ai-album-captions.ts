import { jsonResponse, logError, readBoundedJsonBody } from '../http.ts';
import {
  AI_RATE_LIMIT_PERIOD_SECONDS,
  checkRateLimit,
  GENERAL_RATE_LIMIT_PERIOD_SECONDS,
} from '../rate-limit.ts';
import type {
  AlbumCaptionsRequest,
  AlbumCaptionsResponse,
  AlbumStopInput,
  CaptionTone,
  SlideCaption,
  WorkerRuntimeEnv,
} from '../types.ts';

const MAX_BODY_BYTES = 16 * 1024;
const MAX_STOPS = 25;
const ALLOWED_TONES = new Set<CaptionTone>(['warm', 'playful', 'editorial']);
const DEFAULT_AI_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

const ALBUM_CAPTIONS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['albumTitle', 'journalBlurb', 'instagramCaption', 'hashtags', 'slideCaptions'],
  properties: {
    albumTitle: { type: 'string' },
    journalBlurb: { type: 'string' },
    instagramCaption: { type: 'string' },
    hashtags: {
      type: 'array',
      items: { type: 'string' },
    },
    slideCaptions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['stopTitle', 'caption'],
        properties: {
          stopTitle: { type: 'string' },
          caption: { type: 'string' },
        },
      },
    },
  },
} as const;

function validateRequest(
  data: unknown,
): { ok: true; value: AlbumCaptionsRequest } | { ok: false; error: string } {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }
  const input = data as Record<string, unknown>;
  const tripTitle = typeof input.tripTitle === 'string' ? input.tripTitle.trim() : '';
  if (tripTitle.length < 1 || tripTitle.length > 100) {
    return { ok: false, error: 'Field "tripTitle" must be between 1 and 100 characters.' };
  }

  const rawDestinations = Array.isArray(input.destinations) ? input.destinations : [];
  const destinations = rawDestinations
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0 && entry.length <= 60)
    .slice(0, 10);

  const rawTone = typeof input.tone === 'string' ? input.tone.trim().toLowerCase() : 'warm';
  const tone: CaptionTone = ALLOWED_TONES.has(rawTone as CaptionTone)
    ? (rawTone as CaptionTone)
    : 'warm';

  if (!Array.isArray(input.stops) || input.stops.length === 0) {
    return { ok: false, error: 'Field "stops" must contain at least 1 stop.' };
  }
  if (input.stops.length > MAX_STOPS) {
    return { ok: false, error: `Field "stops" must contain ${MAX_STOPS} stops or fewer.` };
  }

  const stops: AlbumStopInput[] = [];
  for (const rawStop of input.stops) {
    if (!rawStop || typeof rawStop !== 'object' || Array.isArray(rawStop)) {
      return { ok: false, error: 'Each stop must be an object.' };
    }
    const stopObj = rawStop as Record<string, unknown>;
    const title = typeof stopObj.title === 'string' ? stopObj.title.trim() : '';
    const city = typeof stopObj.city === 'string' ? stopObj.city.trim() : '';
    if (!title || title.length > 120 || !city || city.length > 80) {
      return { ok: false, error: 'Each stop requires valid "title" and "city" fields.' };
    }
    const category =
      typeof stopObj.category === 'string' && stopObj.category.trim().length > 0
        ? stopObj.category.trim().slice(0, 40)
        : undefined;
    const date =
      typeof stopObj.date === 'string' && stopObj.date.trim().length > 0
        ? stopObj.date.trim().slice(0, 20)
        : undefined;
    const notes =
      typeof stopObj.notes === 'string' && stopObj.notes.trim().length > 0
        ? stopObj.notes.trim().slice(0, 200)
        : undefined;

    stops.push({
      title,
      city,
      ...(category ? { category } : {}),
      ...(date ? { date } : {}),
      ...(notes ? { notes } : {}),
    });
  }

  return {
    ok: true,
    value: { tripTitle, destinations, tone, stops },
  };
}

function safeJsonParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function parseAlbumCaptions(raw: unknown): AlbumCaptionsResponse | null {
  const candidate =
    raw && typeof raw === 'object' && 'response' in raw
      ? (raw as { response: unknown }).response
      : raw;
  const parsed = typeof candidate === 'string' ? safeJsonParse(candidate) : candidate;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  const obj = parsed as Record<string, unknown>;
  const albumTitle = typeof obj.albumTitle === 'string' ? obj.albumTitle.trim() : '';
  const journalBlurb = typeof obj.journalBlurb === 'string' ? obj.journalBlurb.trim() : '';
  const instagramCaption =
    typeof obj.instagramCaption === 'string' ? obj.instagramCaption.trim() : '';

  if (!albumTitle || !journalBlurb || !instagramCaption) {
    return null;
  }

  const hashtags = Array.isArray(obj.hashtags)
    ? obj.hashtags
        .filter((tag): tag is string => typeof tag === 'string')
        .map((tag) => tag.trim())
        .filter(Boolean)
        .map((tag) => (tag.startsWith('#') ? tag : `#${tag.replace(/\s+/g, '')}`))
        .slice(0, 12)
    : [];

  const slideCaptions: SlideCaption[] = Array.isArray(obj.slideCaptions)
    ? obj.slideCaptions
        .map((entry) => {
          if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
          const record = entry as Record<string, unknown>;
          const stopTitle = typeof record.stopTitle === 'string' ? record.stopTitle.trim() : '';
          const caption = typeof record.caption === 'string' ? record.caption.trim() : '';
          if (!stopTitle || !caption) return null;
          return { stopTitle, caption };
        })
        .filter((entry): entry is SlideCaption => entry !== null)
        .slice(0, MAX_STOPS)
    : [];

  return {
    albumTitle,
    journalBlurb,
    instagramCaption,
    hashtags,
    slideCaptions,
  };
}

export async function handleAiAlbumCaptions(
  request: Request,
  env: WorkerRuntimeEnv,
  corsOrigin: string | null,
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

  const generalLimited = await checkRateLimit(request, env.RATE_LIMITER, {
    periodSeconds: GENERAL_RATE_LIMIT_PERIOD_SECONDS,
    failClosed: true,
    route: '/api/ai/album-captions',
    unavailableMessage: 'AI album captions are unavailable.',
    corsOrigin,
  });
  if (generalLimited) return generalLimited;

  const aiLimited = await checkRateLimit(request, env.AI_RATE_LIMITER, {
    periodSeconds: AI_RATE_LIMIT_PERIOD_SECONDS,
    failClosed: true,
    route: '/api/ai/album-captions',
    unavailableMessage: 'AI album captions are unavailable.',
    corsOrigin,
  });
  if (aiLimited) return aiLimited;

  const input = validated.value;
  const model = (env.AI_MODEL?.trim() || DEFAULT_AI_MODEL) as keyof AiModels;
  const toneDescriptions: Record<CaptionTone, string> = {
    warm: 'warm, personal, sunlit travel-journal voice',
    playful: 'lighthearted, fun, upbeat voice with subtle charm',
    editorial: 'crisp, magazine-style, evocative travel-essay voice',
  };

  const stopLines = input.stops
    .map((stop, index) => {
      const details = [stop.city, stop.category, stop.date, stop.notes].filter(Boolean).join(' · ');
      return `${index + 1}. ${stop.title} (${details})`;
    })
    .join('\n');

  const systemPrompt =
    'You write travel album copy for Andia, a personal travel journal app. ' +
    `Use a ${toneDescriptions[input.tone ?? 'warm']}. ` +
    'Return ONLY valid JSON matching the requested schema. Avoid clichés and keep hashtags concise (5 to 8 tags).';

  const userPrompt = [
    `Trip: ${input.tripTitle}`,
    input.destinations.length > 0 ? `Destinations: ${input.destinations.join(', ')}` : null,
    'Stops:',
    stopLines,
    'Generate albumTitle, journalBlurb (2-3 sentences), instagramCaption (ready to post), hashtags, and concise slideCaptions (one per stop, up to 10 key stops).',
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
        json_schema: ALBUM_CAPTIONS_SCHEMA,
      },
      max_tokens: 600,
    });
  } catch (error) {
    logError({
      message: 'workers ai album-captions failed',
      route: '/api/ai/album-captions',
      error: error instanceof Error ? error.message : String(error),
    });
    return jsonResponse(
      { error: 'Unable to draft album captions right now.' },
      { status: 502, corsOrigin },
    );
  }

  const captions = parseAlbumCaptions(rawResult);
  if (!captions) {
    logError({
      message: 'workers ai returned malformed album-captions output',
      route: '/api/ai/album-captions',
    });
    return jsonResponse(
      { error: 'AI response could not be parsed. Please try again.' },
      { status: 502, corsOrigin },
    );
  }

  return jsonResponse(captions, {
    status: 200,
    corsOrigin,
    cacheControl: 'no-store',
  });
}
