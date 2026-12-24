// Small HTML helpers with no imports, shared by the static build (src/layout.mjs, src/hunt-common.mjs) and the
// Pages Function that renders the western states' hunt pages (functions/[state]/hunts/[code].js through
// src/western-hunt-render.mjs). Keep this file free of node: imports and of process.env: it runs in Workers.

// One shared formatter each (building an Intl formatter per call was the build's top hotspot). Same output.
const INT_FMT = new Intl.NumberFormat('en-US');
const DATE_FMT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const DATE_MEMO = new Map();

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const DISCLAIMER =
  'HuntPlan is an independent hunting-planning service and is not affiliated with, endorsed by, or an official service of any state or federal wildlife agency. Regulations, season dates, hunt codes, draw information and other government-derived information should always be verified with the applicable wildlife agency before applying or hunting.';

export function disclaimerBlock() {
  return `<aside class="disclaimer" role="note"><strong>Independent service.</strong> ${esc(DISCLAIMER)} <a href="/disclaimer/">Read more</a></aside>`;
}

// JSON-LD structured data. `<script type="application/ld+json">` is a data block,
// not executable script, so it is unaffected by the CSP's script-src.
export const jsonLd = (obj) =>
  `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;

/** BreadcrumbList for [[href, label], ...] with absolute URLs on siteUrl. */
export const breadcrumbJsonLdFor = (items, siteUrl) =>
  jsonLd({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([href, label], i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: String(label),
      item: /^https?:/.test(href) ? href : siteUrl + href,
    })),
  });

/** Visible breadcrumb trail + matching BreadcrumbList JSON-LD. */
export const crumbsFor = (items, siteUrl) =>
  breadcrumbJsonLdFor(items, siteUrl) +
  `<nav class="crumbs wrap" aria-label="Breadcrumb">${items
    .map(([href, label], i) => (i === items.length - 1 ? `<span aria-current="page">${esc(label)}</span>` : `<a href="${href}">${esc(label)}</a>`))
    .join('<span class="sep">/</span>')}</nav>`;

export const pageHead = (eyebrow, h1, lead) => `
<section class="page-head topo">
  <div class="wrap">
    ${eyebrow ? `<p class="eyebrow">${eyebrow}</p>` : ''}
    <h1>${h1}</h1>
    ${lead ? `<p class="lead">${lead}</p>` : ''}
  </div>
</section>`;

// ---------------------------------------------------------------------------
// Value helpers. The app writes "N/A" (and "", null) when the agency published nothing. On the website that
// reads "Not published"; nothing is ever turned into 0.

export const NOT_PUBLISHED = 'Not published';
export const isBlank = (v) =>
  v === null || v === undefined || (typeof v === 'string' && (v.trim() === '' || /^n\/?a$/i.test(v.trim()))) || (Array.isArray(v) && !v.length);
export const shown = (v, fallback = NOT_PUBLISHED) => (isBlank(v) ? fallback : Array.isArray(v) ? v.join(', ') : String(v));
export const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
export const fmtInt = (v) => {
  const n = num(v);
  return n === null ? null : INT_FMT.format(Math.round(n));
};
export const fmtPct = (v) => {
  const n = num(v);
  if (n === null) return null;
  return `${n.toFixed(n % 1 === 0 ? 0 : n < 1 ? 2 : 1)}%`;
};
export const plural = (n, word, many = `${word}s`) => `${INT_FMT.format(n)} ${n === 1 ? word : many}`;
export const fmtDate = (d) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ''));
  if (!m) return d ? String(d) : null;
  let out = DATE_MEMO.get(m[0]);
  if (out === undefined) {
    out = DATE_FMT.format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])));
    if (DATE_MEMO.size < 5000) DATE_MEMO.set(m[0], out);
  }
  return out;
};

/** Definition list (`.facts`) from [[label, value, rawHtml?]]; rows with value undefined are skipped. */
export const factsList = (rows, cls = '') =>
  `<dl class="facts ${cls}">${rows
    .filter((r) => r && r[1] !== undefined)
    .map(([k, v, html]) => `<div><dt>${esc(k)}</dt><dd>${html ? v : esc(shown(v))}</dd></div>`)
    .join('')}</dl>`;

export const extLink = (url, label) =>
  /^https?:\/\//.test(String(url || '')) ? `<a href="${esc(url)}" rel="noopener">${esc(label || url)}</a>` : esc(label || '');

export const HUNTS_CSS = '<link rel="stylesheet" href="/hunts.css">';

/**
 * The locked "Pro" panel. `ctaText` (optional) replaces the "Included with a <state> subscription" line, for states
 * no app sells on its own yet (the western states are in the all-states plan).
 */
export const proLock = (title, items, s, id = '', extraAttrs = '', ctaText = null) =>
  `<section class="pro-lock" ${id ? `id="${esc(id)}"` : ''} ${extraAttrs} aria-labelledby="${esc(id || 'pro')}-h">
  <div class="pro-lock-head"><span class="pill pill-pro">Pro</span><h2 id="${esc(id || 'pro')}-h">${esc(title)}</h2></div>
  <ul class="checks">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
  <p class="pro-lock-cta"><span>${ctaText != null ? esc(ctaText) : `Included with ${/^[AEIOU]/i.test(s.name) ? 'an' : 'a'} ${esc(s.name)} subscription, the same as Pro in the ${esc(s.name)} app.`}</span> <a class="btn btn-accent btn-sm" href="/pricing/">See plans</a> <a class="btn btn-ghost btn-ghost-dark btn-sm" href="/account/">Sign in</a></p>
</section>`;
