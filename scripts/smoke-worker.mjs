const baseUrl = process.env.SMOKE_API_ORIGIN?.trim();
const corsAllowOrigin = process.env.SMOKE_CORS_ALLOW_ORIGIN?.trim() || '';

if (!baseUrl) {
  console.error('SMOKE_API_ORIGIN is required.');
  process.exit(1);
}

const normalizedOrigin = baseUrl.replace(/\/+$/, '');
const apiBaseUrl = `${normalizedOrigin}/api`;

const assert = (condition, message) => {
  if (!condition) {
    throw new Error(message);
  }
};

const fetchJson = async (url, options = {}) => {
  const response = await fetch(url, options);
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { response, body };
};

const assertCorsHeaders = (response, label) => {
  assert(
    response.headers.get('access-control-allow-origin') === corsAllowOrigin,
    `${label} did not return the configured origin`,
  );
  assert(response.headers.get('vary') === 'Origin', `${label} did not include Vary: Origin`);
};

const run = async () => {
  const health = await fetchJson(`${normalizedOrigin}/health`);
  assert(health.response.status === 200, `GET /health returned ${health.response.status}`);
  assert(health.body?.status === 'ok', 'GET /health did not return { status: "ok" }');

  const searchUrl = `${apiBaseUrl}/places/search?q=Colosseum&city=Rome`;
  const firstSearch = await fetchJson(searchUrl, {
    headers: corsAllowOrigin ? { Origin: corsAllowOrigin } : {},
  });
  assert(
    firstSearch.response.status === 200,
    `GET /api/places/search returned ${firstSearch.response.status}`,
  );
  assert(
    firstSearch.response.headers.get('cache-control') === 'public, max-age=86400',
    'Place search response did not return the expected cache header',
  );
  assert(
    Array.isArray(firstSearch.body?.results) && firstSearch.body.results.length > 0,
    'Place search returned no results for Colosseum, Rome',
  );

  const secondSearch = await fetchJson(searchUrl, {
    headers: corsAllowOrigin ? { Origin: corsAllowOrigin } : {},
  });
  assert(secondSearch.response.status === 200, 'Repeated place search request failed');

  const invalidQuery = await fetchJson(`${apiBaseUrl}/places/search?q=Colosseum&unknown=1`, {
    headers: corsAllowOrigin ? { Origin: corsAllowOrigin } : {},
  });
  assert(
    invalidQuery.response.status === 400,
    `Invalid query returned ${invalidQuery.response.status}`,
  );

  const invalidPath = await fetchJson(`${normalizedOrigin}/api/..%2f..%2fetc/passwd`, {
    headers: corsAllowOrigin ? { Origin: corsAllowOrigin } : {},
  });
  assert(
    invalidPath.response.status === 400,
    `Invalid path returned ${invalidPath.response.status}`,
  );

  const invalidMethod = await fetchJson(`${normalizedOrigin}/health`, {
    method: 'POST',
    headers: corsAllowOrigin ? { Origin: corsAllowOrigin } : {},
  });
  assert(
    invalidMethod.response.status === 405,
    `POST /health returned ${invalidMethod.response.status}`,
  );

  if (corsAllowOrigin) {
    assertCorsHeaders(health.response, '/health');
    assertCorsHeaders(firstSearch.response, 'places search GET');
    assertCorsHeaders(invalidQuery.response, 'invalid query response');

    const preflight = await fetch(`${apiBaseUrl}/places/search`, {
      method: 'OPTIONS',
      headers: {
        Origin: corsAllowOrigin,
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'Content-Type',
      },
    });
    assert(preflight.status === 204, `Preflight returned ${preflight.status}`);
    assertCorsHeaders(preflight, 'places search preflight');
    assert(
      preflight.headers.get('access-control-allow-methods') === 'GET, POST, OPTIONS',
      'Preflight returned unexpected allowed methods',
    );
    assert(
      preflight.headers.get('access-control-allow-headers') === 'Content-Type',
      'Preflight returned unexpected allowed headers',
    );
  }

  console.log('Andia Cloudflare Worker smoke tests passed.');
};

await run();
