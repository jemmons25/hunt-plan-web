// GET /<western slug>/hunts/<code>/ — one western-state hunt page, rendered on request (docs/WESTERN-HUNTS.md).
// The 10 new states have ~15,500 hunts, over Cloudflare Pages' 20,000-file limit as static pages, so the page is
// built here from the public shards (functions/_lib/western.js) with the same HTML module the tests run
// (src/western-hunt-render.mjs) and the build's page shell (dist/_data/w/site.json), so the header, footer and
// <head> match the static pages exactly. Public fields only; the paid section is filled in the browser by
// /js/western-hunt.js from GET /api/w/hunt for entitled users.
//
// public/_routes.json sends only /<western slug>/hunts/* here (minus the static lists). Anything else, and any
// state that is not western (Oregon and Idaho hunt pages are static), goes on to the static assets.
import { isWesternSlug, loadWesternDraws, loadWesternHunt, loadWesternIndex, normalizeWesternCode, westernAssetJson } from '../../_lib/western.js';
import { renderHuntPage, renderNotFound } from '../../../src/western-hunt-render.mjs';
import { todayIn } from '../../../public/js/deadlines-core.js';

const RESERVED = new Set(['species']);

function htmlResponse(site, html, status, extra = {}) {
  const headers = new Headers();
  for (const [k, v] of Object.entries((site && site.headers) || {})) headers.set(k, v);
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('cache-control', status === 200 ? 'public, max-age=300, stale-while-revalidate=3600' : 'no-store');
  if (status !== 200) headers.set('x-robots-tag', 'noindex');
  for (const [k, v] of Object.entries(extra)) headers.set(k, v);
  return new Response(html, { status, headers });
}

export async function onRequest(context) {
  const { request, params } = context;
  const slug = String(params.state || '');
  const raw = String(params.code || '');
  if (!isWesternSlug(slug) || RESERVED.has(raw)) return context.next();
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD', 'content-type': 'text/plain; charset=utf-8' } });
  }
  const url = new URL(request.url);
  const code = normalizeWesternCode(raw);
  // One URL per hunt: lower case, trailing slash.
  if (code && (code !== raw || !url.pathname.endsWith('/'))) {
    return Response.redirect(new URL(`/${slug}/hunts/${code}/${url.search}`, url).toString(), 301);
  }

  const site = await westernAssetJson(context, '/_data/w/site.json');
  if (!site || !site.page) return context.next(); // no western build data: let the static 404 answer
  const meta = await westernAssetJson(context, `/_data/w/${slug}/pub/page.json`);
  const index = await loadWesternIndex(context, slug);
  if (!meta || !index || !code || !Object.prototype.hasOwnProperty.call(index.codes, code)) {
    const nf = renderNotFound({ site, meta, slug, code: raw });
    return htmlResponse(site, request.method === 'HEAD' ? null : nf.html, 404);
  }
  const [hunt, draws, costs] = await Promise.all([loadWesternHunt(context, slug, code), loadWesternDraws(context, slug), westernAssetJson(context, `/data/w/${slug}/costs.json`)]);
  if (!hunt) {
    const nf = renderNotFound({ site, meta, slug, code: raw });
    return htmlResponse(site, request.method === 'HEAD' ? null : nf.html, 404);
  }
  const page = renderHuntPage({ site, meta, hunt, draws, costs, today: todayIn(slug, new Date()) });
  return htmlResponse(site, request.method === 'HEAD' ? null : page.html, 200);
}
