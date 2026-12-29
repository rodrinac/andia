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
import {
  handleSharedMediaObject,
  handleSharedMediaUrls,
  handleSignedMediaDownload,
} from './routes/shared-media.ts';
import {
  handleSharedChanges,
  handleSharedLinksRevoke,
  handleSharedLinksRotate,
  handleSharedRoot,
} from './routes/shared-trips.ts';
import type { WorkerDeps, WorkerRuntimeEnv } from './types.ts';

function sanitizeLogPath(pathname: string): string {
  if (pathname.startsWith('/m/')) {
    return '/m/:key';
  }
  if (pathname.startsWith('/api/shared/media/') && pathname !== '/api/shared/media/urls') {
    return pathname.endsWith('/thumb')
      ? '/api/shared/media/:mediaId/thumb'
      : '/api/shared/media/:mediaId';
  }
  return pathname;
}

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
    path: sanitizeLogPath(url.pathname),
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

  if (url.pathname === '/api/shared') {
    return handleSharedRoot(request, url, env, corsOrigin, deps);
  }

  if (url.pathname === '/api/shared/changes') {
    return handleSharedChanges(request, url, env, corsOrigin, deps);
  }

  if (url.pathname === '/api/shared/links/rotate') {
    return handleSharedLinksRotate(request, env, corsOrigin, deps);
  }

  if (url.pathname === '/api/shared/links') {
    return handleSharedLinksRevoke(request, env, corsOrigin, deps);
  }

  if (url.pathname === '/api/shared/media/urls') {
    return handleSharedMediaUrls(request, url, env, corsOrigin, deps);
  }

  if (url.pathname.startsWith('/api/shared/media/')) {
    const rest = url.pathname.slice('/api/shared/media/'.length);
    const thumbMatch = rest.match(/^([^/]+)\/thumb$/);
    if (thumbMatch) {
      return handleSharedMediaObject(request, env, corsOrigin, thumbMatch[1], 'thumb', deps);
    }
    if (rest.length > 0 && !rest.includes('/')) {
      return handleSharedMediaObject(request, env, corsOrigin, rest, 'original', deps);
    }
  }

  if (url.pathname.startsWith('/m/')) {
    return handleSignedMediaDownload(request, url, env, corsOrigin, deps);
  }

  return jsonResponse({ error: 'Not found.' }, { status: 404, corsOrigin });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return handleRequest(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
