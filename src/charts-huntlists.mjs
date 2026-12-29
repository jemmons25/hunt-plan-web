// The hunt lists' charts, filter bar and sort keys (/<state>/hunts/, /<state>/hunts/species/<species>/).
// Used by src/western-hunt-pages.mjs, src/hunt-pages.mjs and huntRowsTable (src/hunt-common.mjs). Free figures only:
// numbers of hunts, season dates, weapons and tag counts. The browser side is public/js/huntlists-table.js.
//
// Each hunt becomes one plain record (westernFacts / appFacts):
//   { spans: [[from, to]], partial, seasons: [{ span, weapons }], weapon, tags, tagKey, current }
// A span is in days of the hunting year (0 = July 1), so a season reads the same in every data year, and agencies that
// print no year sort with the rest. `to` < `from` runs over July 1. A season the agency gives in words only has no
// span; it is never guessed at, and the list keeps it at the end when sorted by date.
import { esc, isBlank, num, plural, NOT_PUBLISHED } from './hunt-html.mjs';
import { WEAPONS, WEAPON_WORDS, isoRanges, textRanges, weaponClasses, fromAppHunt } from '../public/js/finder-core.js';
import { HUNT_YEAR, MONTHS, MONTH_NAMES, chartCard, heatKey, heatStep, heatTable, tagBins, tagColumns } from '../public/js/charts.js';
import { seasonRanges } from '../public/js/compare-core.js';
import { cancelledOf, seasonRows } from '../public/js/hunt-terms.js';
import { monthSpan } from '../public/js/huntlists-table.js';

export const LIST_STYLES = ['/hunts.css', '/charts.css', '/huntlists.css'];
export const LIST_SCRIPTS = '<script type="module" src="/js/charts-ui.js"></script>\n<script type="module" src="/js/huntlists-table.js"></script>';
/** Fewest hunts for a species' own charts to be worth their space. */
export const CHART_MIN = 20;
/** Fewest hunts on a page for the filter bar. */
export const TOOLS_MIN = 6;

const cap = (s) => s[0].toUpperCase() + s.slice(1);
const DAY = 86400000;

/* ------------------------------------------------------------ seasons -- */

/** Day of the hunting year (0 = July 1) for a day number since 1970; Feb 29 counts as Feb 28. */
function huntDay(day) {
  const d = new Date(day * DAY);
  const m = d.getUTCMonth();
  const dom = m === 1 ? Math.min(d.getUTCDate(), 28) : d.getUTCDate();
  return ((Date.UTC(2025, m, dom) - Date.UTC(2025, 0, 1)) / DAY - 181 + 365) % 365;
}
const spanOf = (r) => (r.end - r.start >= 364 ? [0, 364] : [huntDay(r.start), huntDay(r.end)]);

const DATE_WORDS = /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec)[a-z]*\.?\s*\d{1,2}(?:\s*[-–]\s*(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec)[a-z]*\.?\s*)?\d{1,2})?/g;
const ALL_YEAR = /^(?:no closed season|y ?ear[- ]round)\.?$/i;
// Words that only name a part of the season; any other word ("closed to archery", "may be announced") is left unread.
const PART_WORDS = /\b(?:spring|summer|fall|winter|seasons?|or|one|two|any|only|bears?|bulls?|cows?|caribou|bucks?|does?|deer|rams?|ewes?|billies|nannies)\b/gi;
/** Day ranges from an agency's season words, only when the words are dates and nothing else that matters; else null. */
export function dateOnlyRanges(text, year) {
  const t = String(text ?? '').trim();
  if (ALL_YEAR.test(t)) return [{ start: 0, end: 364 }];
  const found = textRanges(t, year);
  if (!found.length || found.some((r) => r.end < r.start)) return null;
  const rest = t.replace(DATE_WORDS, ' ').replace(/\b20\d\d\b/g, ' ').replace(PART_WORDS, ' ');
  return /[a-z0-9]/i.test(rest) ? null : found;
}

/* ------------------------------------------------------------ weapons -- */

const words = (h) => weaponClasses(h).classes;
// The weapon a season row is for: its own words, else a season named for archery, else the hunt's weapons.
function rowWeapons(row, hunt, archeryElsewhere) {
  if (!isBlank(row.weapon) && typeof row.weapon === 'string') return words(row.weapon);
  if (isArchery(row)) return ['archery'];
  const all = words(hunt);
  return archeryElsewhere && all.length > 1 ? all.filter((w) => w !== 'archery') : all;
}
const isArchery = (r) => [r.season, r.label, r.kind].some((x) => typeof x === 'string' && /archery/i.test(x));

/* --------------------------------------------------------------- tags -- */

/** One printed tag figure as a sort key: a number, 'u' for unlimited, or null (nothing to rank by). */
function tagKeyOf(v) {
  if (isBlank(v)) return null;
  if (/^unl(imited|\.)?\b/i.test(String(v).trim())) return 'u';
  return num(String(v).replace(/^\s*up to\s+/i, '').replace(/,/g, ''));
}
/** The largest of several separate figures. They are never added together. */
const largest = (keys) => (keys.includes('u') ? 'u' : keys.some((k) => k !== null) ? Math.max(...keys.filter((k) => k !== null)) : null);
/** A western hunt's tag sort key, read in the same order as tagsSummary (src/western-hunt-render.mjs). */
export function westernTagKey(h) {
  if (!isBlank(h.tags_total)) return tagKeyOf(h.tags_total);
  if (!isBlank(h.tags_resident) || !isBlank(h.tags_nonresident)) return largest([tagKeyOf(h.tags_resident), tagKeyOf(h.tags_nonresident)]);
  if (!isBlank(h.tags_as_printed)) return tagKeyOf(h.tags_as_printed);
  if (h.tags_basis !== 'by_line') return null;
  return largest((h.lines || []).filter((l) => !(l.extra && l.extra.is_whole_hunt_total === true)).map((l) => westernTagKey({ ...l, tags_basis: null })));
}

/* ------------------------------------------------------------ records -- */

function facts({ rows, weapon, tagKey, tags, current }) {
  const seasons = [];
  let partial = false;
  for (const r of rows) {
    if (r.ranges) for (const x of r.ranges) seasons.push({ span: spanOf(x), weapons: r.weapons });
    if (!r.ranges || r.partial) partial = true;
  }
  const seen = new Set();
  const spans = seasons.map((s) => s.span).filter((s) => !seen.has(s.join()) && seen.add(s.join())).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return { spans, partial, seasons, weapon: isBlank(weapon) ? null : String(weapon), tags, tagKey, current };
}

export function westernFacts(h) {
  const list = (cancelledOf(h) ? [] : seasonRows(h)).filter((r) => r && (r.open || r.close || !isBlank(r.text)));
  const rows = list.map((r) => {
    const iso = isoRanges([r]);
    // An opening date with no closing date still sorts; it is drawn as nothing.
    const open = !iso.length && r.open ? isoRanges([{ open: r.open, close: r.open }]) : [];
    const ranges = iso.length ? iso : open.length ? open : dateOnlyRanges(r.text, h.year);
    return { ranges, partial: open.length > 0, weapons: rowWeapons(r, h.weapon, list.some((x) => x !== r && isArchery(x))) };
  });
  return facts({ rows, weapon: h.weapon, tagKey: westernTagKey(h), tags: typeof h.tags_total === 'number' ? h.tags_total : null, current: h.current !== false });
}

/** Oregon and Idaho. `s` = the state, `weapon` = the weapon as the page prints it, `tagText` = the tags as printed. */
export function appFacts(h, s, { weapon, tagText }) {
  const rec = fromAppHunt(h, s);
  const ranges = seasonRanges(rec);
  const list = (h.details && Array.isArray(h.details.seasonDates) ? h.details.seasonDates : []).filter(Boolean);
  const rows = list.length
    ? list.map((r) => ({ ranges: isoRanges([r]).length ? isoRanges([r]) : null, weapons: rowWeapons(r, weapon, false) }))
    : ranges.length ? [{ ranges, weapons: words(weapon) }] : [];
  return facts({ rows, weapon, tagKey: tagKeyOf(tagText), tags: typeof rec.tags.total === 'number' ? rec.tags.total : null, current: true });
}

/* ------------------------------------------------------- table markup -- */

/** Attribute for a season cell: its spans ("63-91,100-110"), with "~" when some of the season is in words only. */
export const seasonAttr = (f) => (f.spans.length ? ` data-s="${f.spans.map((x) => x.join('-')).join()}${f.partial ? '~' : ''}"` : '');
/**
 * Attribute for a season cell whose seasons are for different weapons ("0:63-91,1:100-110", weapon number in WEAPONS):
 * a hunt with an archery season in September and a rifle season in October is no rifle hunt in September.
 */
export const seasonWeaponAttr = (f) => {
  const own = words(f.weapon).sort().join();
  if (!f.seasons.some((s) => s.weapons.length && [...s.weapons].sort().join() !== own)) return '';
  return ` data-sw="${[...new Set(f.seasons.flatMap((s) => s.weapons.map((w) => `${WEAPONS.indexOf(w)}:${s.span.join('-')}`)))].join()}"`;
};
/** Attribute for a name cell: the hunt's units, so "unit 61" finds it whatever its name says. */
export const unitAttr = (units) => {
  const list = (Array.isArray(units) ? units : []).filter((u) => !isBlank(u));
  return list.length ? ` data-u="${esc(list.join('|'))}"` : '';
};
/** Attribute for a tags cell, only where the printed text isn't itself the number to sort by. */
export const tagAttr = (f, text) => (f.tagKey === null || String(f.tagKey) === String(text).replace(/,/g, '') ? '' : ` data-t="${f.tagKey}"`);

const HEADS = { h: 'Hunt number', n: 'Name', p: 'Species', w: 'Weapon', s: 'Season', t: 'Tags', y: 'Year' };
/** Table head. cols: keys of HEADS; `labels` renames a column. */
export const listHead = (cols, labels = {}) =>
  `<thead><tr>${cols.map((c) => `<th scope="col" data-k="${c}">${esc(labels[c] || HEADS[c])}</th>`).join('')}</tr></thead>`;

/** Weapon choices for the filter: weapon classes in the Hunt Finder's words, then agency words that name no class. */
export function weaponOptions(texts) {
  const distinct = [...new Set(texts.map((t) => (isBlank(t) ? NOT_PUBLISHED : String(t))))];
  const of = new Map(distinct.map((t) => [t, words(t)]));
  const classes = WEAPONS.map((c) => ({ label: cap(WEAPON_WORDS[c]), id: WEAPONS.indexOf(c), texts: distinct.filter((t) => of.get(t).includes(c)) })).filter((x) => x.texts.length);
  const rest = distinct.filter((t) => !of.get(t).length && t !== NOT_PUBLISHED).sort((a, b) => a.localeCompare(b)).map((t) => ({ label: cap(t), texts: [t] }));
  return [...classes, ...rest, ...(distinct.includes(NOT_PUBLISHED) ? [{ label: 'Weapon not published', texts: [NOT_PUBLISHED] }] : [])];
}

const field = (id, label, control) => `<div class="hl-field hl-${id}"><label for="hl-${id}">${label}</label>${control}</div>`;
/** The filter and sort bar. It needs the script, so /huntlists.css hides it where scripting is off. */
export function listTools(recs) {
  const w = weaponOptions(recs.map((f) => f.weapon));
  const n = recs.length;
  if (n < TOOLS_MIN) return '';
  return `<form class="hl-tools" id="hl-tools" role="search" aria-label="Filter and sort these hunts">
${field('q', 'Find a hunt', '<input id="hl-q" type="search" placeholder="Number, name or unit" autocomplete="off" spellcheck="false">')}
${field('w', 'Weapon', `<select id="hl-w"><option value="">Any</option>${w.map((o, i) => `<option value="${i + 1}" data-w="${esc(o.texts.join('|'))}"${o.id === undefined ? '' : ` data-c="${o.id}"`}>${esc(o.label)}</option>`).join('')}</select>`)}
${field('m', 'Open in', `<select id="hl-m"><option value="">Any month</option>${HUNT_YEAR.map((m, i) => `<option value="${i + 1}">${MONTH_NAMES[m - 1]}</option>`).join('')}</select>`)}
${field('o', 'Sort by', '<select id="hl-o"><option value="h1">Hunt number</option><option value="s1">Season start (from July)</option><option value="t-1">Most tags</option><option value="t1">Fewest tags</option><option value="w1">Weapon</option><option value="n1">Name</option><option value="h-1" hidden>Hunt number, last first</option><option value="s-1" hidden>Season start, latest first</option><option value="w-1" hidden>Weapon, Z to A</option><option value="n-1" hidden>Name, Z to A</option></select>')}
<div class="hl-foot"><p class="hl-status" id="hl-status" role="status">${esc(plural(n, 'hunt'))}</p><button type="reset" class="hl-clear" hidden>Clear</button></div>
</form>`;
}

/* ------------------------------------------------------------- charts -- */

const COLS = HUNT_YEAR.map((m) => MONTHS[m - 1]);
const COL_NAMES = HUNT_YEAR.map((m) => MONTH_NAMES[m - 1]);
const openIn = (spans, i) => spans.some((s) => monthSpan(s, i));
const monthly = (list) => HUNT_YEAR.map((_, i) => list.filter((spans) => openIn(spans, i)).length);
const undatedNote = (n) => (n ? ` ${esc(plural(n, 'hunt'))} with no plain calendar dates ${n === 1 ? 'is' : 'are'} left out.` : '');

/** Hunts open each month by the weapon each season allows. rows: [{ label, values }] */
export function weaponMonths(recs) {
  const by = new Map();
  for (const f of recs) {
    const mine = new Map();
    for (const s of f.seasons) for (const w of s.weapons.length ? s.weapons : ['other']) mine.set(w, [...(mine.get(w) || []), s.span]);
    for (const [w, spans] of mine) by.set(w, [...(by.get(w) || []), spans]);
  }
  return ['rifle', ...WEAPONS.filter((w) => w !== 'rifle'), 'other']
    .filter((w) => by.has(w))
    .map((w) => ({ label: w === 'other' ? 'Other or not printed' : cap(WEAPON_WORDS[w]), values: monthly(by.get(w)) }));
}

/** One species' charts: when each weapon hunts, and how many tags the hunts have. '' for a short list. */
export function speciesCharts({ recs: all, label, level = 'h2' }) {
  const recs = all.filter((f) => f.current);
  if (recs.length < CHART_MIN) return '';
  const rows = weaponMonths(recs);
  const undated = recs.filter((f) => !f.spans.length).length;
  const bins = tagBins(recs.map((f) => f.tags));
  const tagged = bins.reduce((a, b) => a + b, 0);
  const heat = rows.length
    ? chartCard({
        title: `When you can hunt ${label}`,
        sub: 'Hunts with a season day in the month, by weapon',
        level,
        body: heatTable(rows, COLS, { corner: 'Weapon', caption: `${cap(label)} hunts open in each month, by weapon`, colNames: COL_NAMES }),
        note: `${heatKey('Fewer', 'More')} A hunt open in two months, or to two weapons, counts in each.${undatedNote(undated)}`,
      })
    : '';
  const tags = tagged >= CHART_MIN / 2
    ? chartCard({
        title: 'How many tags each hunt has',
        sub: 'Number of hunts, by the size of the hunt’s tag number',
        level,
        body: tagColumns(bins),
        note: `${esc(plural(tagged, 'hunt'))} with one published tag number.${recs.length > tagged ? ` ${esc((recs.length - tagged).toLocaleString('en-US'))} more print none, or don’t print a single number.` : ''}`,
      })
    : '';
  if (!heat && !tags) return '';
  return `<div class="hl-charts${heat && tags ? '' : ' hl-one'}">${heat}${tags}</div>`;
}

/**
 * The species index at the top of a state's hunt list: every species, its number of hunts and the months it is open.
 * list: [{ label, href, count, recs }]. It is also the page's species navigation, so every species has a row.
 */
export function speciesIndex(list, { state }) {
  const undated = list.reduce((n, s) => n + s.recs.filter((f) => f.current && !f.spans.length).length, 0);
  const earlier = list.reduce((n, s) => n + s.recs.filter((f) => !f.current).length, 0);
  const row = (s) => {
    const values = monthly(s.recs.filter((f) => f.current).map((f) => f.spans));
    const top = Math.max(...values);
    return `<tr><th scope="row"><a href="${esc(s.href)}">${esc(s.label)}</a></th><td class="hl-n">${s.count.toLocaleString('en-US')}</td>${top
      ? values.map((v, i) => `<td class="q${heatStep(v, top)}" data-tip="${esc(`${s.label}, ${COL_NAMES[i]}: ${plural(v, 'hunt')} open`)}"><span>${v.toLocaleString('en-US')}</span></td>`).join('')
      : '<td colspan="12" class="hl-none">No plain calendar dates</td>'}</tr>`;
  };
  return chartCard({
    title: `Pick a species, see when it’s open`,
    sub: 'Hunts with a season day in the month',
    level: 'h2',
    cls: 'hl-index',
    body: `<nav class="ch-heat-wrap" aria-label="Species"><table class="ch-heat ch-heat-m"><caption class="visually-hidden">${esc(state)} hunts by species, and how many are open in each month</caption><thead><tr><th scope="col">Species</th><th scope="col" class="hl-n">Hunts</th>${COLS.map((c, i) => `<th scope="col"><abbr title="${COL_NAMES[i]}">${c[0]}<span class="ch-rest">${c.slice(1)}</span></abbr></th>`).join('')}</tr></thead><tbody>${list.map(row).join('')}</tbody></table></nav>`,
    note: `${heatKey('Fewer', 'More')} Each species is shaded against its own busiest month.${undatedNote(undated)}${earlier ? ` ${esc(plural(earlier, 'earlier hunt number'))} ${earlier === 1 ? 'is' : 'are'} in the hunt totals but not in the months.` : ''}`,
  });
}
