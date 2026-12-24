import { SITE } from '../site.config.mjs';
import { LIVE_STATES } from './states.mjs';

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const DISCLAIMER =
  'HuntPlan is an independent hunting-planning service and is not affiliated with, endorsed by, or an official service of any state or federal wildlife agency. Regulations, season dates, hunt codes, draw information and other government-derived information should always be verified with the applicable wildlife agency before applying or hunting.';

// Header nav. `wide` items are hidden on phones (they stay in the footer) so the phone row stays short.
const NAV = [
  ['/states/', 'States'],
  ['/hunts/', 'Hunt Finder'],
  ['/strategy/', 'Strategy', 'wide'],
  ['/tools/', 'Tools'],
  ['/learn/', 'Learn', 'wide'],
  ['/pricing/', 'Pricing'],
  ['/support/', 'Support', 'wide'],
];

// Routes that exist in this build (build.mjs calls setRoutes before rendering). Links to sections that other
// page modules add (/tools/, /learn/, /faq/, /<state>/map/) are only shown once their page exists, so the nav
// never links to a 404. Unknown (null) → every link is shown.
let ROUTES = null;
export function setRoutes(paths) {
  ROUTES = new Set([...paths].map((p) => '/' + String(p).replace(/^\/+/, '')));
}
const has = (href) => !ROUTES || ROUTES.has(href);
const link = (href, label) => (has(href) ? `<a href="${href}">${esc(label)}</a>` : '');

export const LOGO = `<svg class="logo-mark" viewBox="0 0 32 32" aria-hidden="true"><path d="M3 26 12 9l5 9 3-5 9 13z" fill="currentColor"/><circle cx="23" cy="8" r="2.6" fill="var(--accent)"/></svg>`;

export function disclaimerBlock() {
  return `<aside class="disclaimer" role="note"><strong>Independent service.</strong> ${esc(DISCLAIMER)} <a href="/disclaimer/">Read more</a></aside>`;
}

// JSON-LD structured data. `<script type="application/ld+json">` is a data block,
// not executable script, so it is unaffected by the CSP's script-src.
export const jsonLd = (obj) =>
  `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;

const absUrl = (href) => (/^https?:/.test(href) ? href : SITE.url + href);

// BreadcrumbList for [[href, label], ...] (same shape as crumbs()).
export const breadcrumbJsonLd = (items) =>
  jsonLd({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([href, label], i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: String(label),
      item: absUrl(href),
    })),
  });

const homeJsonLd = () =>
  jsonLd({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${SITE.url}/#organization`,
        name: SITE.name,
        url: `${SITE.url}/`,
        logo: `${SITE.url}/apple-touch-icon.png`,
        email: SITE.supportEmail,
        contactPoint: { '@type': 'ContactPoint', contactType: 'customer support', email: SITE.supportEmail, url: `${SITE.url}/support/` },
      },
      {
        '@type': 'WebSite',
        '@id': `${SITE.url}/#website`,
        name: SITE.name,
        url: `${SITE.url}/`,
        description: SITE.description,
        publisher: { '@id': `${SITE.url}/#organization` },
        inLanguage: 'en-US',
      },
    ],
  });

// Page fields: { path, title, description, body, bodyClass?, noindex? }
// `styles`: optional extra stylesheets for this page (e.g. ['/hunts.css']), linked in <head> so the page renders
// styled on first paint. Page modules may also keep linking their sheet in the body; both work.
export function layout({ path, title, description, body, bodyClass = '', noindex = false, styles = [] }) {
  const fullTitle = path === '' ? `${SITE.name} — ${SITE.tagline}` : `${title} | ${SITE.name}`;
  const canonical = `${SITE.url}/${path}`;
  const desc = description || SITE.description;
  const indexMeta = noindex
    ? '<meta name="robots" content="noindex">'
    : `<link rel="canonical" href="${esc(canonical)}">`;
  const navLinks = NAV.filter(([href]) => has(href))
    .map(([href, label, wide]) => `<a href="${href}"${wide ? ' class="nav-wide"' : ''}${('/' + path).startsWith(href) ? ' aria-current="page"' : ''}>${label}</a>`)
    .join('');
  const extraCss = [...new Set(styles)]
    .filter((h) => typeof h === 'string' && /^\/[\w./-]+\.css$/.test(h) && h !== '/styles.css')
    .map((h) => `<link rel="stylesheet" href="${esc(h)}">`)
    .join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(desc)}">
${indexMeta}
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(SITE.name)}">
<meta property="og:title" content="${esc(fullTitle)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${esc(SITE.url)}/og-image.png">
<meta name="theme-color" content="#1f2a22">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bitter:wght@500;600;700&family=Inter:wght@400;500;600&display=swap">
<link rel="stylesheet" href="/styles.css">
${extraCss}
${path === '' ? homeJsonLd() : ''}
</head>
<body class="${bodyClass}">
<a class="skip" href="#main">Skip to content</a>
<header class="site-header">
  <div class="wrap header-inner">
    <a class="brand" href="/">${LOGO}<span>HuntPlan</span></a>
    <nav class="main-nav" aria-label="Main">${navLinks}</nav>
    <a class="btn btn-sm btn-accent header-cta" href="/account/">Sign in</a>
  </div>
</header>
<main id="main">
${body}
</main>
<footer class="site-footer">
  <div class="wrap">
    <div class="footer-grid">
      <div class="footer-brand">
        <a class="brand" href="/">${LOGO}<span>HuntPlan</span></a>
        <p>${esc(SITE.tagline)}</p>
      </div>
      <div><h2>States</h2>${LIVE_STATES.map((s) => `<a href="/${s.slug}/">${esc(s.name)}</a>${link(`/${s.slug}/map/`, `${s.name} maps`)}`).join('')}<a href="/states/">All states</a></div>
      <div><h2>Product</h2><a href="/strategy/">Strategy</a><a href="/hunts/">Hunt Finder</a>${link('/tools/', 'Tools')}${link('/learn/', 'Learn')}<a href="/five-year-plan/">Five-Year Plan</a>${link('/plan/', 'Western planner')}<a href="/pricing/">Pricing</a><a href="/apps/">Apps</a></div>
      <div><h2>Data</h2><a href="/sources/">Official sources</a><a href="/methodology/">Data methodology</a><a href="/data-status/">Data status</a><a href="/report-data/">Report incorrect data</a><a href="/disclaimer/">Government disclaimer</a></div>
      <div><h2>Help &amp; legal</h2>${link('/faq/', 'FAQ')}<a href="/support/">Support center</a>${link('/link/', 'Link your app')}<a href="/privacy/">Privacy Policy</a><a href="/privacy-choices/">Privacy choices</a><a href="/terms/">Terms of Use</a><a href="/delete-account/">Delete account</a><a href="/compliance/">Compliance center</a></div>
    </div>
    <p class="footer-disclaimer">${esc(DISCLAIMER)}</p>
    <p class="footer-meta">&copy; ${new Date().getFullYear()} ${esc(SITE.legalEntity)} · Build ${esc(SITE.version)}</p>
  </div>
</footer>
</body>
</html>
`;
}

// Small helpers for page bodies
export const pageHead = (eyebrow, h1, lead) => `
<section class="page-head topo">
  <div class="wrap">
    ${eyebrow ? `<p class="eyebrow">${eyebrow}</p>` : ''}
    <h1>${h1}</h1>
    ${lead ? `<p class="lead">${lead}</p>` : ''}
  </div>
</section>`;

// Visible breadcrumb trail + matching BreadcrumbList JSON-LD.
export const crumbs = (items) =>
  breadcrumbJsonLd(items) +
  `<nav class="crumbs wrap" aria-label="Breadcrumb">${items
    .map(([href, label], i) => (i === items.length - 1 ? `<span aria-current="page">${esc(label)}</span>` : `<a href="${href}">${esc(label)}</a>`))
    .join('<span class="sep">/</span>')}</nav>`;
