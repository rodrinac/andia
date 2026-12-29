export const ALLOWED_METHODS = 'GET, POST, PUT, DELETE, OPTIONS';
export const ALLOWED_HEADERS = 'Content-Type, Authorization, X-Place-Id';
export const MAX_PREFLIGHT_AGE = '86400';

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
};

export function resolveCorsOrigin(configuredOrigin: string | undefined): string | null {
  const trimmed = configuredOrigin?.trim();
  if (!trimmed || trimmed === '*' || trimmed.includes(',')) {
    return null;
  }
  return trimmed;
}

export function applySecurityHeaders(headers: Headers): void {
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(key, value);
  }
}

export function applyCorsHeaders(headers: Headers, corsOrigin: string | null): void {
  if (!corsOrigin) return;
  headers.set('Access-Control-Allow-Origin', corsOrigin);
  headers.set('Vary', 'Origin');
}

export function preflightResponse(corsOrigin: string | null): Response {
  const headers = new Headers();
  applySecurityHeaders(headers);
  applyCorsHeaders(headers, corsOrigin);
  headers.set('Access-Control-Allow-Methods', ALLOWED_METHODS);
  headers.set('Access-Control-Allow-Headers', ALLOWED_HEADERS);
  headers.set('Access-Control-Max-Age', MAX_PREFLIGHT_AGE);
  return new Response(null, { status: 204, headers });
}

export function jsonResponse(
  body: unknown,
  init: {
    status?: number;
    corsOrigin?: string | null;
    cacheControl?: string;
    extraHeaders?: Record<string, string>;
  } = {},
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': init.cacheControl ?? 'no-store',
  });
  applySecurityHeaders(headers);
  applyCorsHeaders(headers, init.corsOrigin ?? null);
  if (init.extraHeaders) {
    for (const [key, value] of Object.entries(init.extraHeaders)) {
      headers.set(key, value);
    }
  }
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers,
  });
}

export function hasPathTraversal(rawPathname: string): boolean {
  if (rawPathname.includes('..')) {
    return true;
  }
  try {
    const decoded = decodeURIComponent(rawPathname);
    return decoded.includes('..') || decoded.includes('\\');
  } catch {
    return true;
  }
}

export async function readBoundedJsonBody(
  request: Request,
  maxBytes: number,
): Promise<{ ok: true; data: unknown } | { ok: false; status: 400 | 413; error: string }> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      return { ok: false, status: 413, error: 'Request body is too large.' };
    }
  }

  if (!request.body) {
    return { ok: false, status: 400, error: 'Request body is required.' };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return { ok: false, status: 413, error: 'Request body is too large.' };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, error: 'Unable to read request body.' };
  }

  if (totalBytes === 0) {
    return { ok: false, status: 400, error: 'Request body is empty.' };
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const text = new TextDecoder().decode(merged);
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, error: 'Request body must be valid JSON.' };
  }
}

export function logInfo(fields: Record<string, unknown>): void {
  console.log(JSON.stringify(fields));
}

export function logError(fields: Record<string, unknown>): void {
  console.error(JSON.stringify(fields));
}
