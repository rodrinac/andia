import {
  hasPathTraversal,
  jsonResponse,
  logInfo,
  preflightResponse,
  resolveCorsOrigin,
} from './http.ts';
import { handleAiAlbumCaptions } from './routes/ai-album-captions.ts';
import { handleAiPlaceTips } from './routes/ai-place-tips.ts';
import { handlePlacesSearch } from './routes/places-search.ts';
import type { WorkerDeps, WorkerRuntimeEnv } from './types.ts';

export async function handleRequest(
  request: Request,
  env: WorkerRuntimeEnv,
  ctx: ExecutionContext,
  deps?: WorkerDeps,
): Promise<Response> {
  const url = new URL(request.url);
  const corsOrigin = resolveCorsOrigin(env.CORS_ALLOW_ORIGIN);

  if (hasPathTraversal(url.pathname)) {
    return jsonResponse({ error: 'Invalid request path.' }, { status: 400, corsOrigin });
  }

  if (request.method === 'OPTIONS') {
    return preflightResponse(corsOrigin);
  }

  logInfo({
    message: 'incoming request',
    method: request.method,
    path: url.pathname,
  });

  if (url.pathname === '/health') {
    if (request.method !== 'GET') {
      return jsonResponse(
        { error: 'Method not allowed.' },
        { status: 405, corsOrigin, extraHeaders: { Allow: 'GET, OPTIONS' } },
      );
    }
    return jsonResponse(
      { status: 'ok', version: env.APP_VERSION || '1.0.0' },
      { status: 200, corsOrigin },
    );
  }

  if (url.pathname === '/api/places/search') {
    return handlePlacesSearch(request, url, env, ctx, corsOrigin, deps);
  }

  if (url.pathname === '/api/ai/place-tips') {
    return handleAiPlaceTips(request, url, env, ctx, corsOrigin, deps);
  }

  if (url.pathname === '/api/ai/album-captions') {
    return handleAiAlbumCaptions(request, env, corsOrigin);
  }

  return jsonResponse({ error: 'Not found.' }, { status: 404, corsOrigin });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return handleRequest(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
