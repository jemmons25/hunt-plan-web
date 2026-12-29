// The site's navigation: header menus, the phone's quick links and /menu/ (every page, also the header's fallback
// when JavaScript is off). Order and names were set by the owner: Dashboard, Hunt Explorer, Draw Odds, Maps, Compare,
// Application Planner, My Points, Deadlines, Regulations. Hunt Explorer is the Hunt Finder at /hunts/.
//
// An item is [href or list of hrefs, label, one line]. With a list, the first page that is in this build is used; an
// item with no page in this build is left out, so the header never links to a 404. The `main` first items of a group are
// the ones most hunters need; the rest are listed after them under “Also here”.
import { esc, pageHead } from './hunt-html.mjs';

export const NAV = [
  { id: 'dashboard', label: 'Dashboard', href: ['/dashboard/'] },
  {
    id: 'hunts', label: 'Hunts', main: 4, items: [
      ['/hunts/', 'Hunt Explorer', 'Search and filter every hunt'],
      [['/draw-odds/', '/tools/draw-odds/'], 'Draw Odds', 'Past draw results at your points'],
      [['/maps/', '/oregon/map/'], 'Maps', 'Units, land and hunts on a map'],
      ['/compare/', 'Compare', 'Up to four hunts side by side'],
      ['/search/', 'Search', 'Ask for a hunt in plain words'],
      ['/youth/hunts/', 'Youth Hunts', 'Every youth hunt, with all the filters'],
      ['/youth/', 'Youth programs', 'Mentored hunts, early points and prices'],
      ['/access/', 'Hunting access', 'Programs that open private land'],
      ['/states/', 'States', 'All 12 western states'],
    ],
  },
  {
    id: 'plan', label: 'Plan', main: 4, items: [
      ['/start/', 'Find my hunts', 'A few questions, then a short, medium and long plan'],
      ['/plan/', 'Application Planner', 'What to apply for, when, and what it costs'],
      ['/points/', 'My Points', 'Your points in every state'],
      ['/party-plan/', '20-Year Party Plan', 'Everyone you hunt with, on one plan'],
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
      ['/learn/', 'Learn', 'How points and odds work, state by state'],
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
  ['/points/', 'Points'],
  ['/plan/', 'Plan'],
  ['/deadlines/', 'Deadlines'],
];

/** The path through the site, in order. `on`: the pages that belong to the step. The home page, the line at the top of
 *  those pages and the link at their end are all built from this list. */
export const STEPS = [
  { label: 'Find hunts you like', about: 'Answer a few questions and see hunts that fit you. Or browse every hunt yourself.', href: '/start/', go: 'Answer a few questions', also: ['/hunts/', 'Browse every hunt'], on: ['/start/', '/hunts/', '/search/', '/compare/'] },
  { label: 'Enter your points', about: 'Type in the points you hold in each state. None yet is fine: some states have no points at all.', href: '/points/', go: 'Enter my points', also: ['/draw-odds/', 'See draw odds'], on: ['/points/', '/draw-odds/'] },
  { label: 'Build your plan', about: 'Pick your states and animals. See each deadline and what each hunt costs.', href: '/plan/', go: 'Build my plan', also: ['/budget/', 'See my yearly cost'], on: ['/plan/', '/budget/', '/party-plan/'] },
  { label: 'Apply on time', about: 'See what closes next. You apply with the state agency, not on HuntPlan.', href: '/deadlines/', go: 'See deadlines', also: ['/calendar/', 'Open the calendar'], on: ['/deadlines/', '/calendar/'] },
];

/** { top, end } for a page on the path: "Step 2 of 4" above it and the next step after it. Empty strings elsewhere. */
export function stepsFor(path, has) {
  const steps = STEPS.filter((s) => has(s.href));
  const i = steps.findIndex((s) => s.on.includes(path));
  if (i < 0) return { top: '', end: '' };
  const next = steps[i + 1] || (has('/dashboard/') ? { label: 'Keep track on your dashboard', about: 'Your deadlines, points and saved hunts on one page.', href: '/dashboard/', go: 'Open my dashboard' } : null);
  const last = i === steps.length - 1;
  return {
    top: `<nav class="step-line" aria-label="Steps"><div class="wrap"><span><b>Step ${i + 1} of ${steps.length}</b> ${esc(steps[i].label)}</span>${next ? `<a href="${esc(next.href)}">${last ? '' : 'Next: '}${esc(last ? 'My dashboard' : next.label)}</a>` : ''}</div></nav>`,
    end: next ? `<section class="step-next" aria-labelledby="step-next-h"><div class="wrap"><div><h2 id="step-next-h">${last ? '' : 'Next: '}${esc(next.label)}</h2><p>${esc(next.about)}</p></div><a class="btn btn-accent" href="${esc(next.href)}">${esc(next.go)}</a></div></section>` : '',
  };
}

const firstOf = (href, has) => [].concat(href).find(has) || null;

/** NAV with only the pages this build has: groups of { href, label, about }, or a plain link. Empty groups go. */
export function navFor(has) {
  return NAV.map((g) => {
    if (g.href) { const href = firstOf(g.href, has); return href && { id: g.id, label: g.label, href }; }
    const items = g.items.map(([h, label, about]) => ({ href: firstOf(h, has), label, about })).filter((x) => x.href);
    if (!items.length) return null;
    const main = g.main ? g.items.slice(0, g.main).filter(([h]) => firstOf(h, has)).length : items.length;
    return { id: g.id, label: g.label, items, main };
  }).filter(Boolean);
}

/** The link the page belongs to: the longest href the path starts with (/oregon/map/ is Maps, not Oregon). */
export function currentHref(groups, path) {
  const all = groups.flatMap((g) => (g.items ? g.items.map((x) => x.href) : [g.href]));
  return all.filter((h) => path.startsWith(h)).sort((a, b) => b.length - a.length)[0] || null;
}

/** The search box as a plain form (works without JavaScript up to the page it opens). `id` keeps its label its own. */
export const searchBox = (id, cls = '', name = '') => `<form class="searchbox${cls ? ` ${cls}` : ''}" action="/search/" role="search"${name ? ` aria-label="${esc(name)}"` : ''}><label class="visually-hidden" for="sb-${id}">Search every hunt in your own words</label><input id="sb-${id}" type="search" name="q" maxlength="300" autocomplete="off" placeholder="Try: October elk in Idaho"><button type="submit" class="btn btn-sm btn-accent">Search</button></form>`;

const caret = '<span class="nav-caret" aria-hidden="true"></span>';
export const themePick = () => '<div class="theme-pick" data-theme-pick hidden><span>Colors</span><div role="group" aria-label="Colors"><button type="button" data-theme-set="system" aria-pressed="true">System</button><button type="button" data-theme-set="light" aria-pressed="false">Light</button><button type="button" data-theme-set="dark" aria-pressed="false">Dark</button></div></div>';

/** Header navigation for one page. `path` starts with "/". */
export function headerNav(path, has) {
  const groups = navFor(has);
  const here = currentHref(groups, path);
  const cur = (href) => (href === here ? ' aria-current="page"' : '');
  const menu = has('/menu/');
  const panelList = (items) => `<ul>${items.map((x) => `<li><a href="${esc(x.href)}"${cur(x.href)}><b>${esc(x.label)}</b><span>${esc(x.about)}</span></a></li>`).join('')}</ul>`;
  const main = groups.map((g) => {
    if (!g.items) return `<a class="nav-top${g.href === here ? ' is-here' : ''}" href="${esc(g.href)}"${cur(g.href)}>${esc(g.label)}</a>`;
    const on = g.items.some((x) => x.href === here) ? ' is-here' : '';
    return `<div class="nav-group"><a class="nav-top${on}" href="${menu ? `/menu/#${g.id}` : esc(g.items[0].href)}" data-nav="nav-${g.id}">${esc(g.label)}${caret}</a>`
      + `<div class="nav-panel" id="nav-${g.id}"><p class="nav-h">${esc(g.label)}</p>${panelList(g.items.slice(0, g.main))}${g.items.length > g.main ? `<p class="nav-also">Also here</p>${panelList(g.items.slice(g.main))}` : ''}${g.id === 'more' ? themePick() : ''}</div></div>`;
  }).join('');
  const quick = QUICK.filter(([h]) => has(h)).map(([h, label]) => `<a href="${h}"${cur(h)}>${label}</a>`).join('');
  return {
    main: `<nav class="site-nav" id="site-nav" aria-label="Main">${has('/start/') ? '<a class="nav-start" href="/start/"><b>Not sure where to start?</b> Answer a few questions</a>' : ''}${has('/search/') ? searchBox('menu', 'nav-search') : ''}${main}</nav>`,
    quick: `<nav class="quick-nav" aria-label="Quick links">${quick}</nav>`,
    menuButton: `<a class="menu-btn" href="${menu ? '/menu/' : '#footer'}" data-menu="site-nav"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="mb-bars" d="M4 7h16M4 12h16M4 17h16"/><path class="mb-x" d="M6 6l12 12M18 6 6 18"/></svg><span class="mb-bars">Menu</span><span class="mb-x">Close</span></a>`,
    search: has('/search/') ? '<a class="nav-icon" href="/search/" aria-label="Search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.8-4.8"/></svg><span class="nav-icon-t" aria-hidden="true">Search</span></a>' : '',
    searchPanel: has('/search/') ? `<div class="head-search" id="head-search" hidden><div class="wrap">${searchBox('head', '', 'Search from the header')}</div></div>` : '',
  };
}

/** What people come to do, in their words, and the page that does it. */
const TASKS = [
  ['/start/', 'I’m new. Where do I start?'],
  ['/hunts/', 'I want to look through the hunts'],
  ['/draw-odds/', 'What can I draw with my points?'],
  ['/plan/', 'What should I apply for each year?'],
  ['/party-plan/', 'We hunt as a group. Where do we go each year?'],
  ['/deadlines/', 'When do I have to apply?'],
  ['/budget/', 'What will it cost me?'],
  ['/youth/hunts/', 'I’m planning for a kid'],
  ['/draw-systems/', 'How do points work?'],
];

/** /menu/: the header's groups as a page. */
export function menuBody(has) {
  return `${pageHead('', 'All pages', 'Everything on HuntPlan, in one list.')}
<section class="section"><div class="wrap">${has('/search/') ? searchBox('page') : ''}<section class="menu-tasks" aria-labelledby="m-tasks"><h2 id="m-tasks">What do you want to do?</h2><ul>${TASKS.filter(([h]) => has(h)).map(([h, l]) => `<li><a href="${h}">${l}</a></li>`).join('')}</ul></section><div class="menu-page">${navFor(has).map((g) => {
    const items = g.items || [{ href: g.href, label: g.label, about: g.id === 'dashboard' ? 'Your deadlines, points and saved hunts' : 'What is open and what closes next' }];
    return `<section id="${g.id}" aria-labelledby="m-${g.id}"><h2 id="m-${g.id}">${esc(g.label)}</h2><ul>${items.map((x) => `<li><a href="${esc(x.href)}"><b>${esc(x.label)}</b><span>${esc(x.about)}</span></a></li>`).join('')}</ul></section>`;
  }).join('')}<section id="account" aria-labelledby="m-account"><h2 id="m-account">Account and help</h2><ul>${[['/account/', 'Account', 'Sign in, hunters and saved hunts'], ['/faq/', 'Questions and answers', 'Short answers to common questions'], ['/report-data/', 'Report incorrect data', 'Tell us about a wrong number'], ['/compliance/', 'Compliance center', 'Privacy, terms and legal pages']].filter(([h]) => has(h)).map(([h, l, a]) => `<li><a href="${h}"><b>${l}</b><span>${a}</span></a></li>`).join('')}</ul></section></div></div></section>`;
}
