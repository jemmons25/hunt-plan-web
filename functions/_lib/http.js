// JSON responses, request body parsing and method dispatch for Pages Functions.

export class HttpError extends Error {
  constructor(status, message, { field, headers, code } = {}) {
    super(message);
    this.status = status;
    this.field = field;
    this.headers = headers;
    this.code = code;
  }
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  });
}

export function errorResponse(status, message, { field, headers, code } = {}) {
  const body = { error: message };
  if (field) body.field = field;
  if (code) body.code = code;
  return json(body, status, headers || {});
}

const encoder = new TextEncoder();

/** Parse a JSON object body. Requires a JSON content type (also a CSRF defence). */
export async function readJson(request, maxBytes = 16 * 1024) {
  const type = (request.headers.get('content-type') || '').toLowerCase();
  if (!type.startsWith('application/json')) {
    throw new HttpError(415, 'Content-Type must be application/json');
  }
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpError(413, 'Request body is too large');
  }
  const text = await request.text();
  if (encoder.encode(text).length > maxBytes) throw new HttpError(413, 'Request body is too large');
  if (!text.trim()) return {};
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpError(400, 'Request body is not valid JSON');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
  return body;
}

/**
 * Build an onRequest handler that dispatches by HTTP method.
 * HttpError thrown by a handler becomes a JSON error response; anything else
 * propagates to the middleware, which returns a generic 500.
 */
export function methods(map) {
  const allow = Object.keys(map).join(', ');
  return async (context) => {
    const method = context.request.method.toUpperCase();
    const handler = map[method];
    if (!handler) {
      return errorResponse(405, 'Method not allowed', { headers: { allow } });
    }
    try {
      return await handler(context);
    } catch (err) {
      if (err instanceof HttpError) {
        return errorResponse(err.status, err.message, err);
      }
      throw err;
    }
  };
}

/** Client IP as reported by Cloudflare (falls back to a constant locally). */
export function clientIp(request) {
  return (
    request.headers.get('cf-connecting-ip') ||
    (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
    'unknown'
  );
}

/** Canonical public origin of the site: SITE_URL if set, else the request origin. */
export function siteOrigin(env, request) {
  if (env && env.SITE_URL) {
    try {
      return new URL(env.SITE_URL).origin;
    } catch {
      /* fall through */
    }
  }
  return new URL(request.url).origin;
}
