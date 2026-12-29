import { jsonResponse, logError } from './http.ts';

export const GENERAL_RATE_LIMIT_PERIOD_SECONDS = 10;
export const AI_RATE_LIMIT_PERIOD_SECONDS = 60;
export const UPLOAD_RATE_LIMIT_PERIOD_SECONDS = 60;

export async function checkRateLimit(
  request: Request,
  limiter: RateLimit | undefined,
  options: {
    periodSeconds: number;
    failClosed: boolean;
    route: string;
    unavailableMessage: string;
    corsOrigin: string | null;
  },
): Promise<Response | null> {
  if (!limiter) {
    logError({
      message: 'rate limiter binding unavailable',
      reason: 'rate_limiter_unavailable',
      route: options.route,
      failClosed: options.failClosed,
    });
    if (options.failClosed) {
      return jsonResponse(
        { error: options.unavailableMessage },
        { status: 503, corsOrigin: options.corsOrigin },
      );
    }
    return null;
  }

  const clientIp = request.headers.get('CF-Connecting-IP')?.trim();
  if (!clientIp) {
    return jsonResponse(
      {
        error: 'Rate limit exceeded. Please retry shortly.',
        parameters: { retry_after: options.periodSeconds },
      },
      {
        status: 429,
        corsOrigin: options.corsOrigin,
        extraHeaders: { 'Retry-After': String(options.periodSeconds) },
      },
    );
  }

  try {
    const result = await limiter.limit({ key: clientIp });
    if (!result.success) {
      return jsonResponse(
        {
          error: 'Too many requests. Please wait before trying again.',
          parameters: { retry_after: options.periodSeconds },
        },
        {
          status: 429,
          corsOrigin: options.corsOrigin,
          extraHeaders: { 'Retry-After': String(options.periodSeconds) },
        },
      );
    }
  } catch (error) {
    logError({
      message: 'rate limiter check threw',
      route: options.route,
      error: error instanceof Error ? error.message : String(error),
    });
    return jsonResponse(
      {
        error: 'Rate limit check failed. Please retry shortly.',
        parameters: { retry_after: options.periodSeconds },
      },
      {
        status: 429,
        corsOrigin: options.corsOrigin,
        extraHeaders: { 'Retry-After': String(options.periodSeconds) },
      },
    );
  }

  return null;
}
