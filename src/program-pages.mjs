// Hunting access and youth programs, from the state wildlife agencies' own pages.
//
//   /<slug>/access/   places the state opens to hunters: walk-in land, ranch permission, wildlife areas, permits
//   /<slug>/youth/    youth hunts, seasons, licenses, set-asides, mentored hunts, clinics and age rules
//   /access/ /youth/  every state side by side, with a link to each
//
// Data: data/programs/<slug>.json, one record per program: { name, kind, what, who, ages, how, cost, size, season,
// dates, units, species, url, map_url, quote, page_date, past_dates }. Each record was read from the page at `url`,
// and `quote` is that page's own line; a record whose quote was not found on its page is not in the file. `what` is
// HuntPlan's short summary. A field the page did not print is absent, and the page says nothing about it.
// past_dates: the dates printed on the agency's page had already gone by when it was read.
// A state with empty lists has a page that says why and links to the agency (Nevada's site refuses automated reading).

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIVE_STATES } from './states.mjs';
import { esc, pageHead, crumbs, disclaimerBlock } from './layout.mjs';
import { fmtDate } from './hunt-common.mjs';

const DIR = join(resolve(fileURLToPath(new URL('..', import.meta.url))), 'data', 'programs');
const STYLES = ['/hunts.css', '/programs.css'];
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** kind → [heading, one line under it], in page order. */
export const KINDS = {
  access: {
    'walk-in': ['Walk-in and enrolled private land', 'Private land the state program opens to hunters on foot or by its posted rules.'],
    'block-management': ['Block Management', 'Private land opened through Montana’s cooperative program.'],
    permission: ['Permission slips and private land', 'Land you can hunt once you have the permission or permit named here.'],
    reservation: ['Reservations and access drawings', 'Places where you reserve a day or draw a spot.'],
    'wildlife-area': ['State wildlife areas', 'Land the wildlife agency runs, with its entry rules and closures.'],
    'state-land': ['State trust land and parks', 'Other state land and the terms for hunting it.'],
    'ranch-permit': ['Ranch and landowner tag programs', 'Tags or hunts that go through a ranch or landowner.'],
    'travel-management': ['Road and travel rules', 'Where and when motor vehicles are limited.'],
    other: ['Other access programs and rules', ''],
  },
  youth: {
    'youth-hunt': ['Youth-only hunts', 'Hunts open only to young hunters.'],
    season: ['Youth seasons', 'Extra or earlier days for young hunters.'],
    'draw-advantage': ['Help in the draw', 'Tags set aside for youth, youth points and passing a tag to a child.'],
    mentored: ['Mentored and first-time hunts', 'Hunting with a mentor, often before hunter education.'],
    license: ['Youth licenses and prices', ''],
    clinic: ['Clinics, camps and organized hunts', ''],
    education: ['Hunter education', ''],
    other: ['Age rules and other programs', ''],
  },
};

const TOPIC = {
  access: { title: 'Hunting Access Programs', crumb: 'Hunting access', noun: 'access program or rule', nouns: 'access programs and rules', other: 'youth', otherLabel: 'Youth hunting' },
  youth: { title: 'Youth Hunting Programs', crumb: 'Youth hunting', noun: 'youth program or rule', nouns: 'youth programs and rules', other: 'access', otherLabel: 'Hunting access' },
};

const FIELDS = [
  ['ages', 'Ages'],
  ['who', 'Who'],
  ['dates', 'Dates'],
  ['season', 'Season'],
  ['how', 'How'],
  ['cost', 'Cost'],
  ['size', 'Size'],
  ['units', 'Units'],
];

// A shorter quote is only a fragment kept to prove the record; it says nothing a reader can use.
const QUOTE_MIN = 45;

const cache = new Map();
export function programs(slug) {
  if (!cache.has(slug)) {
    const file = join(DIR, `${slug}.json`);
    cache.set(slug, existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);
  }
  return cache.get(slug);
}

/** The records of one topic in page order: [[kind, records]]. A kind the page doesn't know goes under "other". */
export function grouped(slug, topic) {
  const list = (programs(slug) || {})[topic] || [];
  const kinds = Object.keys(KINDS[topic]);
  return kinds.map((k) => [k, list.filter((e) => (kinds.includes(e.kind) ? e.kind : 'other') === k)]).filter(([, l]) => l.length);
}

const pageDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? fmtDate(v) : v);
const host = (url) => new URL(url).hostname.replace(/^www\./, '');
/** Where a link goes, in words: the site's address, or the agency's name when its file sits on a storage host. */
export const whereWords = (url, s) => (/amazonaws\.com$|cloudfront\.net$|blob\.core\.windows\.net$|storage\.googleapis\.com$/.test(host(url)) ? `${s.agencyShort}’s website` : host(url));

function card(e, s) {
  const facts = FIELDS.filter(([k]) => e[k]).map(([k, label]) => `<div><dt>${label}</dt><dd><span data-verbatim>${esc(cap(e[k]))}</span></dd></div>`);
  if (e.species.length) facts.push(`<div><dt>Animals</dt><dd>${esc(cap(e.species.join(', ')))}</dd></div>`);
  return `<article class="pg-card">
<h3>${esc(e.name)}</h3>
${e.past_dates ? '<p class="pg-past">The dates on the agency’s page have passed. Check that this area is still open before you go.</p>' : ''}
<p>${esc(e.what)}</p>
<details><summary>Details<span class="visually-hidden">: ${esc(e.name)}</span></summary>
${facts.length ? `<dl class="facts facts-tight">${facts.join('')}</dl>` : ''}
${e.quote.length >= QUOTE_MIN ? `<blockquote><q data-verbatim>${esc(e.quote)}</q></blockquote>` : ''}</details>
<p class="small"><a href="${esc(e.url)}" rel="noopener">Read it on ${esc(whereWords(e.url, s))}<span class="visually-hidden">: ${esc(e.name)}</span></a>${e.map_url ? ` · <a href="${esc(e.map_url)}" rel="noopener">Map<span class="visually-hidden">: ${esc(e.name)}</span></a>` : ''}${e.page_date ? ` · Page dated: <span data-verbatim>${esc(pageDate(e.page_date))}</span>` : ''}</p>
</article>`;
}

function statePage(s, topic) {
  const t = TOPIC[topic];
  const doc = programs(s.slug);
  const groups = grouped(s.slug, topic);
  const n = groups.reduce((a, [, l]) => a + l.length, 0);
  const head = [['/', 'Home'], [`/${s.slug}/`, s.name], [`/${s.slug}/${topic}/`, t.crumb]];
  const lead = n
    ? `${plural(n, t.noun, t.nouns)} from ${esc(s.agencyShort)}’s own pages, each with a link to the page.`
    : `${esc(s.agencyShort)}’s website doesn’t allow automated reading, so HuntPlan has not listed its programs.`;
  const body = n
    ? `<nav class="jump" aria-label="On this page">${groups.map(([k, l]) => `<a href="#${k}">${esc(KINDS[topic][k][0])} <span>${l.length}</span></a>`).join('')}</nav>
${groups
  .map(([k, l]) => `<section aria-labelledby="${k}"><h2 class="h-sub" id="${k}">${esc(KINDS[topic][k][0])}</h2>${KINDS[topic][k][1] ? `<p>${esc(KINDS[topic][k][1])}</p>` : ''}
<div class="pg-grid">${l.map((e) => card(e, s)).join('\n')}</div></section>`)
  .join('\n')}`
    : `<div class="callout"><strong>Not available here.</strong> Look on the agency’s own site: <a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agency)}</a>.</div>`;
  return {
    path: `${s.slug}/${topic}/`,
    title: `${s.name} ${t.title}`,
    description: n
      ? `${plural(n, `${s.name} ${t.noun}`, `${s.name} ${t.nouns}`)} from ${s.agencyShort}: ${groups.slice(0, 3).map(([k]) => KINDS[topic][k][0].toLowerCase()).join(', ')}, each with a link to the agency’s page.`
      : `Where to find ${s.name}’s ${t.nouns} on ${s.agencyShort}’s own website.`,
    styles: STYLES,
    body: `${crumbs(head)}
${pageHead(`${esc(s.name)} · ${esc(t.crumb)}`, `${esc(s.name)} ${t.title.toLowerCase()}`, lead)}
<section class="section"><div class="wrap">
${body}
<p class="small">Pages read ${esc(fmtDate(doc.checked))}. Programs, dates and prices change, and this may not be every program ${esc(s.agencyShort)} runs. Confirm with <a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agencyShort)}</a> before you go.</p>
<p><a href="/${s.slug}/${t.other}/">${esc(s.name)} ${t.otherLabel.toLowerCase()} →</a> · <a href="/${topic}/">${esc(t.crumb)} in every state →</a> · <a href="/${s.slug}/hunts/">${esc(s.name)} hunts →</a></p>
${disclaimerBlock()}
</div></section>`,
  };
}

function indexPage(topic, states) {
  const t = TOPIC[topic];
  const total = states.reduce((a, s) => a + programs(s.slug)[topic].length, 0);
  const listed = states.filter((s) => programs(s.slug)[topic].length).length;
  return {
    path: `${topic}/`,
    title: `${t.title} by State`,
    description: `${total} ${t.nouns} in ${listed} western states, from each wildlife agency’s own pages.`,
    styles: STYLES,
    body: `${crumbs([['/', 'Home'], [`/${topic}/`, t.crumb]])}
${pageHead(esc(t.crumb), `${cap(t.title.toLowerCase())} by state`, `${total} ${t.nouns} in ${listed} western states, from each wildlife agency’s own pages.`)}
<section class="section"><div class="wrap">
<div class="pg-grid">${states
      .map((s) => {
        const groups = grouped(s.slug, topic);
        return `<article class="pg-card"><h2 class="h-sub"><a href="/${s.slug}/${topic}/">${esc(s.name)}</a></h2>
${groups.length ? `<ul class="pg-kinds">${groups.map(([k, l]) => `<li><a href="/${s.slug}/${topic}/#${k}"><span class="visually-hidden">${esc(s.name)}: </span>${esc(KINDS[topic][k][0])}</a> <span class="small">${l.length}</span></li>`).join('')}</ul>` : `<p>Not listed here. ${esc(s.agencyShort)}’s website doesn’t allow automated reading.</p>`}</article>`;
      })
      .join('\n')}</div>
<p><a href="/${t.other}/">${esc(t.otherLabel)} in every state →</a></p>
${disclaimerBlock()}
</div></section>`,
  };
}

export function pages() {
  const states = LIVE_STATES.filter((s) => programs(s.slug)).sort((a, b) => a.name.localeCompare(b.name));
  if (!states.length) return [];
  return ['access', 'youth'].flatMap((topic) => [indexPage(topic, states), ...states.map((s) => statePage(s, topic))]);
}
