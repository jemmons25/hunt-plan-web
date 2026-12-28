// The site's navigation: header menus, the phone's quick links and /menu/ (every page, also the header's fallback
// when JavaScript is off). Order and names were set by the owner: Dashboard, Hunt Explorer, Draw Odds, Maps, Compare,
// Application Planner, My Points, Deadlines, Regulations. Hunt Explorer is the Hunt Finder at /hunts/.
//
// An item is [href or list of hrefs, label, one line]. With a list, the first page that is in this build is used; an
// item with no page in this build is left out, so the header never links to a 404.
import { esc, pageHead } from './hunt-html.mjs';

export const NAV = [
  { id: 'dashboard', label: 'Dashboard', href: ['/dashboard/'] },
  {
    id: 'hunts', label: 'Hunts', items: [
      ['/hunts/', 'Hunt Explorer', 'Search and filter every hunt'],
      [['/draw-odds/', '/tools/draw-odds/'], 'Draw Odds', 'Past draw results at your points'],
      [['/maps/', '/oregon/map/'], 'Maps', 'Units, land and hunts on a map'],
      ['/search/', 'Search', 'Ask for a hunt in plain words'],
      ['/compare/', 'Compare', 'Up to four hunts side by side'],
      ['/youth/hunts/', 'Youth Hunts', 'Every youth hunt, with all the filters'],
      ['/youth/', 'Youth programs', 'Mentored hunts, early points and prices'],
      ['/access/', 'Hunting access', 'Programs that open private land'],
      ['/states/', 'States', 'All 12 western states'],
    ],
  },
  {
    id: 'plan', label: 'Plan', items: [
      ['/start/', 'Find my hunts', 'A few questions, then a short, medium and long plan'],
      ['/plan/', 'Application Planner', 'What to apply for, when, and what it costs'],
      ['/points/', 'My Points', 'Your points in every state'],
      ['/budget/', 'Budget', 'What a year of applications costs'],
      ['/calendar/', 'Calendar', 'Draws and seasons, month by month'],
      ['/five-year-plan/', 'Five-Year Plan', 'Oregon and Idaho, year by year'],
      ['/tools/', 'Tools', 'Second choice, target hunts and more'],
      ['/strategy/', 'Strategy', 'How to turn odds into a plan'],
    ],
  },
  { id: 'deadlines', label: 'Deadlines', href: ['/deadlines/'] },
  {
    id: 'rules', label: 'Regulations', items: [
      ['/rules/', 'Regulations by state', 'Each agency’s rules, by topic'],
      ['/draw-systems/', 'How each draw works', 'Points, random draws and splits'],
      ['/glossary/', 'Glossary', 'Hunting words in plain English'],
      ['/learn/', 'Learn', 'Start here if you are new'],
    ],
  },
  {
    id: 'more', label: 'More', items: [
      ['/data-quality/', 'Data quality', 'What is complete and what is missing'],
      ['/data-status/', 'Data status', 'What is loaded, and when'],
      ['/sources/', 'Official sources', 'The agency files behind every number'],
      ['/pricing/', 'Pricing', 'What is free and what is Pro'],
      ['/apps/', 'Apps', 'HuntPlan on your phone'],
      ['/support/', 'Support', 'Help and contact'],
    ],
  },
];

/** The phone's always-visible row: [href, short label, group it stands for]. */
export const QUICK = [
  ['/dashboard/', 'Dashboard'],
  ['/hunts/', 'Hunts'],
  ['/deadlines/', 'Deadlines'],
  ['/plan/', 'Plan'],
  ['/points/', 'Points'],
];

const firstOf = (href, has) => [].concat(href).find(has) || null;

/** NAV with only the pages this build has: groups of { href, label, about }, or a plain link. Empty groups go. */
export function navFor(has) {
  return NAV.map((g) => {
    if (g.href) { const href = firstOf(g.href, has); return href && { id: g.id, label: g.label, href }; }
    const items = g.items.map(([h, label, about]) => ({ href: firstOf(h, has), label, about })).filter((x) => x.href);
    return items.length ? { id: g.id, label: g.label, items } : null;
  }).filter(Boolean);
}

/** The link the page belongs to: the longest href the path starts with (/oregon/map/ is Maps, not Oregon). */
export function currentHref(groups, path) {
  const all = groups.flatMap((g) => (g.items ? g.items.map((x) => x.href) : [g.href]));
  return all.filter((h) => path.startsWith(h)).sort((a, b) => b.length - a.length)[0] || null;
}

/** The search box as a plain form (works without JavaScript up to the page it opens). `id` keeps its label its own. */
export const searchBox = (id, cls = '') => `<form class="searchbox${cls ? ` ${cls}` : ''}" action="/search/" role="search"><label class="visually-hidden" for="sb-${id}">Search every hunt in your own words</label><input id="sb-${id}" type="search" name="q" maxlength="300" autocomplete="off" placeholder="Try: October elk in Idaho"><button type="submit" class="btn btn-sm btn-accent">Search</button></form>`;

const caret = '<span class="nav-caret" aria-hidden="true"></span>';
export const themePick = () => '<div class="theme-pick" data-theme-pick hidden><span>Colors</span><div role="group" aria-label="Colors"><button type="button" data-theme-set="system" aria-pressed="true">System</button><button type="button" data-theme-set="light" aria-pressed="false">Light</button><button type="button" data-theme-set="dark" aria-pressed="false">Dark</button></div></div>';

/** Header navigation for one page. `path` starts with "/". */
export function headerNav(path, has) {
  const groups = navFor(has);
  const here = currentHref(groups, path);
  const cur = (href) => (href === here ? ' aria-current="page"' : '');
  const menu = has('/menu/');
  const main = groups.map((g) => {
    if (!g.items) return `<a class="nav-top${g.href === here ? ' is-here' : ''}" href="${esc(g.href)}"${cur(g.href)}>${esc(g.label)}</a>`;
    const on = g.items.some((x) => x.href === here) ? ' is-here' : '';
    return `<div class="nav-group"><a class="nav-top${on}" href="${menu ? `/menu/#${g.id}` : esc(g.items[0].href)}" data-nav="nav-${g.id}">${esc(g.label)}${caret}</a>`
      + `<div class="nav-panel" id="nav-${g.id}"><p class="nav-h">${esc(g.label)}</p><ul>${g.items.map((x) => `<li><a href="${esc(x.href)}"${cur(x.href)}><b>${esc(x.label)}</b><span>${esc(x.about)}</span></a></li>`).join('')}</ul>${g.id === 'more' ? themePick() : ''}</div></div>`;
  }).join('');
  const quick = QUICK.filter(([h]) => has(h)).map(([h, label]) => `<a href="${h}"${cur(h)}>${label}</a>`).join('');
  return {
    main: `<nav class="site-nav" id="site-nav" aria-label="Main">${has('/search/') ? searchBox('menu', 'nav-search') : ''}${main}</nav>`,
    quick: `<nav class="quick-nav" aria-label="Quick links">${quick}</nav>`,
    menuButton: `<a class="menu-btn" href="${menu ? '/menu/' : '#footer'}" data-menu="site-nav"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>Menu</a>`,
    search: has('/search/') ? '<a class="nav-icon" href="/search/" aria-label="Search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.8-4.8"/></svg></a>' : '',
  };
}

/** /menu/: the header's groups as a page. */
export function menuBody(has) {
  return `${pageHead('', 'All pages', 'Everything on HuntPlan, in one list.')}
<section class="section"><div class="wrap">${has('/search/') ? searchBox('page') : ''}<div class="menu-page">${navFor(has).map((g) => {
    const items = g.items || [{ href: g.href, label: g.label, about: g.id === 'dashboard' ? 'Your deadlines, points and saved hunts' : 'What is open and what closes next' }];
    return `<section id="${g.id}" aria-labelledby="m-${g.id}"><h2 id="m-${g.id}">${esc(g.label)}</h2><ul>${items.map((x) => `<li><a href="${esc(x.href)}"><b>${esc(x.label)}</b><span>${esc(x.about)}</span></a></li>`).join('')}</ul></section>`;
  }).join('')}<section id="account" aria-labelledby="m-account"><h2 id="m-account">Account and help</h2><ul>${[['/account/', 'Account', 'Sign in, hunters and saved hunts'], ['/faq/', 'Questions and answers', 'Short answers to common questions'], ['/report-data/', 'Report incorrect data', 'Tell us about a wrong number'], ['/compliance/', 'Compliance center', 'Privacy, terms and legal pages']].filter(([h]) => has(h)).map(([h, l, a]) => `<li><a href="${h}"><b>${l}</b><span>${a}</span></a></li>`).join('')}</ul></section></div></div></section>`;
}
