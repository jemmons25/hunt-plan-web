// CSRF protection for state-changing API requests: the browser-sent Origin
// header must match this site. (Requests also must be application/json, which
// a cross-site HTML form cannot send without a CORS preflight.)

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Server-to-server endpoints authenticated by their own secret, not a cookie.
const EXEMPT_PATHS = new Set(['/api/revenuecat/webhook']);

export function needsCsrfCheck(request) {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return false;
  const path = new URL(request.url).pathname.replace(/\/+$/, '');
  return !EXEMPT_PATHS.has(path);
}

export function allowedOrigins(request, env) {
  const set = new Set([new URL(request.url).origin]);
  if (env && env.SITE_URL) {
    try {
      set.add(new URL(env.SITE_URL).origin);
    } catch {
      /* ignore malformed SITE_URL */
    }
  }
  return set;
}

export function isSameOrigin(request, env) {
  const origin = request.headers.get('origin');
  if (origin) return origin !== 'null' && allowedOrigins(request, env).has(origin);
  // Some privacy tools strip Origin; Fetch Metadata is an equally strong signal.
  return request.headers.get('sec-fetch-site') === 'same-origin';
}
