// Runs for every request routed to Functions (see public/_routes.json).
// 1. Blocks direct access to /_data/* (full paid hunt data; read only via env.ASSETS by /api/hunts).
//    public/_routes.json sends "/_*" and the encoded or doubled-slash spellings of it ("//*", "/%5F*", "/%2F*",
//    "/%5C*" …) here, because the static asset server decodes them to /_data/… and would serve the file
//    (seen in `wrangler pages dev`: /%5Fdata/w/index.json and //_data/w/index.json returned 200 with only
//    "/_data/*" routed). isDataPath() decodes and normalises them. scripts/qa.mjs --functions checks every spelling.
//    Some spellings ("/oregon/..%2F_data/…") are resolved by the asset server before any Function runs, so this
//    block is a second line only: the paid files themselves are AES-GCM encrypted (functions/_lib/sealed.js).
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
  // Resolve "." and ".." segments the way the asset server does ("/oregon/..%2F_data/…" is /_data/…).
  const out = [];
  for (const seg of p.split('/')) {
    if (seg === '..') out.pop();
    else if (seg !== '.') out.push(seg);
  }
  p = '/' + out.filter((x, i) => i > 0 || x).join('/');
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
