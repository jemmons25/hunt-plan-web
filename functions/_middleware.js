// Runs for every request routed to Functions (see public/_routes.json).
// 1. Blocks direct access to /_data/* (full paid hunt data; read only via env.ASSETS by /api/hunts).
// 2. CSRF: state-changing /api/* requests must come from this site's origin.
// 3. Security headers on API responses.
// 4. Uncaught errors → JSON 500 with no stack trace.

import { isSameOrigin, needsCsrfCheck } from './_lib/csrf.js';
import { errorResponse } from './_lib/http.js';

const API_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'cross-origin-resource-policy': 'same-origin',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-robots-tag': 'noindex',
};

export function isDataPath(pathname) {
  let p = pathname;
  try {
    p = decodeURIComponent(pathname);
  } catch {
    /* keep raw */
  }
  p = p.replace(/\\/g, '/').replace(/\/{2,}/g, '/').toLowerCase();
  return /^\/_data(\/|$)/.test(p);
}

function withApiHeaders(response) {
  const res = new Response(response.body, response);
  for (const [k, v] of Object.entries(API_HEADERS)) if (!res.headers.has(k)) res.headers.set(k, v);
  if (!res.headers.has('cache-control')) res.headers.set('cache-control', 'no-store');
  return res;
}

export async function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);

  if (isDataPath(url.pathname)) {
    return new Response('Not found', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
    });
  }

  if (!url.pathname.startsWith('/api/')) return context.next();

  if (needsCsrfCheck(request) && !isSameOrigin(request, context.env)) {
    return withApiHeaders(errorResponse(403, 'Cross-site request blocked', { code: 'csrf' }));
  }

  try {
    return withApiHeaders(await context.next());
  } catch (err) {
    console.error('[api] unhandled error', request.method, url.pathname, err && err.message);
    return withApiHeaders(errorResponse(500, 'Something went wrong. Please try again.', { code: 'internal' }));
  }
}
