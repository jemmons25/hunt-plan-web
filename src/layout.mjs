import { SITE } from '../site.config.mjs';
import { LIVE_STATES } from './states.mjs';
import { CROSS_STATE } from './western-slugs.mjs';
import { esc, DISCLAIMER, disclaimerBlock, jsonLd, breadcrumbJsonLdFor, crumbsFor, pageHead } from './hunt-html.mjs';

// Pure helpers live in src/hunt-html.mjs (also used by the western hunt-page Function); re-exported here.
export { esc, DISCLAIMER, disclaimerBlock, jsonLd, pageHead };

// Header nav. `wide` items are hidden on phones (they stay in the footer) so the phone row stays short.
// Strategy stays in the footer (Plan & hunt) so the header holds the cross-state hubs.
const NAV = [
  ['/states/', 'States'],
  ['/hunts/', 'Hunt Finder'],
  ['/deadlines/', 'Deadlines'],
  ['/plan/', 'Plan'],
  ['/rules/', 'Rules'],
  ['/tools/', 'Tools', 'wide'],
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
// A state's best page in this build: its overview, else its hunt list, else its rules (western states get their
// overview from another module; until it exists the footer links the page that does).
const stateHref = (slug) => [`/${slug}/`, `/${slug}/hunts/`, `/${slug}/rules/`].find(has) || null;
const FOOTER_STATES = [...LIVE_STATES.map((s) => ({ slug: s.slug, name: s.name })), ...CROSS_STATE.map((s) => ({ slug: s.slug, name: s.name }))]
  .filter((s, i, a) => a.findIndex((x) => x.slug === s.slug) === i)
  .sort((a, b) => (a.slug === 'oregon' ? -1 : b.slug === 'oregon' ? 1 : a.name.localeCompare(b.name)));

export const LOGO = `<svg class="logo-mark" viewBox="0 0 32 32" aria-hidden="true"><path d="M3 26 12 9l5 9 3-5 9 13z" fill="currentColor"/><circle cx="23" cy="8" r="2.6" fill="var(--accent)"/></svg>`;

// BreadcrumbList for [[href, label], ...] (same shape as crumbs()).
export const breadcrumbJsonLd = (items) => breadcrumbJsonLdFor(items, SITE.url);

const homeJsonLd = (desc) =>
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
        name: `Western ${SITE.name}`,
        alternateName: SITE.name,
        url: `${SITE.url}/`,
        description: desc || SITE.description,
        publisher: { '@id': `${SITE.url}/#organization` },
        inLanguage: 'en-US',
      },
    ],
  });

// Page fields: { path, title, description, body, bodyClass?, noindex? }
// `styles`: optional extra stylesheets for this page (e.g. ['/hunts.css']), linked in <head> so the page renders
// styled on first paint. Page modules may also keep linking their sheet in the body; both work.
export function layout({ path, title, description, body, bodyClass = '', noindex = false, styles = [] }) {
  const fullTitle = path === '' ? `Western ${SITE.name} — ${SITE.tagline}` : `${title} | ${SITE.name}`;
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
<meta property="og:image:alt" content="${esc(SITE.name)}: ${esc(SITE.tagline)}">
<meta property="og:locale" content="en_US">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(fullTitle)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="theme-color" content="#1f2a22">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="preload" href="/fonts/inter-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/bitter-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/styles.css">
${extraCss}
${path === '' ? homeJsonLd(desc) : ''}
<script type="module" src="/js/header.js"></script>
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
        <p class="footer-sub">Western HuntPlan: hunts, deadlines, point systems and rules for ${FOOTER_STATES.length} western states, from each wildlife agency’s own records.</p>
      </div>
      <div class="footer-states"><h2>States</h2><div class="footer-state-list">${FOOTER_STATES.map((s) => { const h = stateHref(s.slug); return h ? `<a href="${h}">${esc(s.name)}</a>` : ''; }).join('')}</div><a href="/states/">All states</a>${LIVE_STATES.map((s) => link(`/${s.slug}/map/`, `${s.name} maps`)).join('')}</div>
      <div><h2>Plan &amp; hunt</h2><a href="/hunts/">Hunt Finder</a>${link('/deadlines/', 'Draw deadlines')}${link('/plan/', 'Western planner')}<a href="/five-year-plan/">Five-Year Plan</a><a href="/strategy/">Strategy</a>${link('/tools/', 'Tools')}${link('/access/', 'Hunting access')}${link('/youth/', 'Youth hunting')}${link('/rules/', 'Rules by state')}${link('/glossary/', 'Glossary')}${link('/learn/', 'Learn')}<a href="/pricing/">Pricing</a><a href="/apps/">Apps</a></div>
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

// Visible breadcrumb trail + matching BreadcrumbList JSON-LD.
export const crumbs = (items) => crumbsFor(items, SITE.url);

/** True when the build has this route (or routes are not known yet). For page bodies rendered after setRoutes. */
export const hasRoute = (href) => has(href);
