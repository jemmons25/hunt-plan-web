// The free charts' figures (docs/CHARTS.md). Everything is counted at build time from the same public hunt rows the
// Hunt Finder uses (public/js/finder-core.js): numbers of hunts, their season months and their published tag counts.
// Nothing paid is read here (no applicants, tags drawn, odds or harvest), tag figures are never added together, and a
// hunt with no published figure is left out and counted in the caption.
import { LIVE_STATES } from './states.mjs';
import { WESTERN_SLUGS } from './western-slugs.mjs';
import { westernState } from './western-data.mjs';
import { huntFinderRow } from './western-emit.mjs';
import { stateCtx } from './hunt-common.mjs';
import { esc, isBlank, num, plural } from './hunt-html.mjs';
import { BIG_GAME_GROUPS, fromAppHunt, fromWesternRow } from '../public/js/finder-core.js';
import {
  CHART_ASSETS, HUNT_YEAR, MONTHS, MONTH_NAMES, barList, chartCard, columns, heatKey, heatTable, splitBar, tagBins, tagColumns,
} from '../public/js/charts.js';

import { finderHref, halfAtOrUnder, huntsByWeapon } from './charts-statepage.mjs';

export { CHART_ASSETS };

const COLS = HUNT_YEAR.map((m) => MONTHS[m - 1]);
const COL_NAMES = HUNT_YEAR.map((m) => MONTH_NAMES[m - 1]);
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const OTHER = 'Birds, small game and other';

const cache = new Map();
/** A state's current hunts as { group, months, tags, species }, or [] without data. */
export function chartHunts(slug) {
  if (cache.has(slug)) return cache.get(slug);
  const s = LIVE_STATES.find((x) => x.slug === slug);
  let recs = [];
  if (s && WESTERN_SLUGS.includes(slug)) {
    const st = westernState(slug);
    recs = st ? st.hunts.map((h) => fromWesternRow(huntFinderRow(h), null, s)) : [];
  } else if (s) recs = stateCtx(slug).hunts.map((h) => fromAppHunt(h, s));
  const out = recs.filter((r) => r.current).map((r) => ({ group: BIG_GAME_GROUPS.includes(r.group) ? cap(r.group) : OTHER, months: r.months, tags: r.tags.total, species: r.species }));
  cache.set(slug, out);
  return out;
}

const monthCounts = (hunts) => HUNT_YEAR.map((m) => hunts.filter((h) => h.months.includes(m)).length);
/** Hunts by species group, most hunts first, the "other" group last. */
export function bySpeciesGroup(hunts) {
  const m = new Map();
  for (const h of hunts) m.set(h.group, [...(m.get(h.group) || []), h]);
  return [...m].map(([label, list]) => ({ label, list })).sort((a, b) => (a.label === OTHER) - (b.label === OTHER) || b.list.length - a.list.length || a.label.localeCompare(b.label));
}

const binCache = new Map();
/** Whole-hunt tag bins for each species of a state's hunts (public/js/charts.js tagCompare). */
export function tagBinsBySpecies(slug) {
  if (binCache.has(slug)) return binCache.get(slug);
  const m = {};
  for (const h of chartHunts(slug)) if (h.species) (m[h.species] ||= []).push(h.tags);
  const out = Object.fromEntries(Object.entries(m).map(([k, v]) => [k, tagBins(v)]));
  binCache.set(slug, out);
  return out;
}

/** The charts on a state's page. Species and weapons open the Hunt Finder with that filter. '' without data. */
export function stateCharts(s) {
  const hunts = chartHunts(s.slug);
  if (!hunts.length) return '';
  const n = (v) => v.toLocaleString('en-US');
  // A group named for another animal takes the agency's own name (Alaska's sheep are all Dall sheep).
  const named = (g) => {
    const own = [...new Set(g.list.map((h) => h.species))];
    const word = g.label.toLowerCase().split(' ')[0];
    return g.label !== OTHER && own.length === 1 && own[0] && !own[0].toLowerCase().includes(word) ? cap(own[0]) : g.label;
  };
  const groups = bySpeciesGroup(hunts).map((g) => ({ ...g, label: named(g), href: g.label === OTHER ? `/${s.slug}/hunts/` : finderHref(s.slug, { species: g.label.toLowerCase() }) }));
  const dated = hunts.filter((h) => h.months.length).length;
  const undated = hunts.length - dated;
  const bins = tagBins(hunts.map((h) => h.tags));
  const tagged = bins.reduce((a, b) => a + b, 0);
  const half = halfAtOrUnder(hunts.map((h) => h.tags));
  const weapons = huntsByWeapon(s.slug);
  const byMonth = monthCounts(hunts);
  const top = Math.max(...byMonth);
  const busiest = byMonth.filter((v) => v === top).length === 1 ? COL_NAMES[byMonth.indexOf(top)] : '';
  return `${CHART_ASSETS}
<h2 class="h-sub" id="charts">${esc(s.name)} at a glance</h2>
<div class="chart-grid sp-charts">
${chartCard({ title: 'What you can hunt', sub: `${n(hunts.length)} ${s.dataYear ? '' : 'current '}hunts by species. Pick one to see its hunts.`, body: barList(groups.map((g) => ({ label: g.label, href: g.href, value: g.list.length, tip: `${g.label}: ${plural(g.list.length, 'hunt')}` }))) })}
${chartCard({
    title: 'What you can carry',
    sub: 'Hunts by weapon, from the agency’s own weapon words',
    body: barList(weapons.rows.map((w) => ({ label: w.label, href: finderHref(s.slug, { weapons: w.weapon }), value: w.count, tip: `${w.label}: ${plural(w.count, 'hunt')}` }))),
    note: `A hunt open to two weapons counts in both.${weapons.unread ? ` ${esc(plural(weapons.unread, 'hunt'))} with no weapon the chart can read ${weapons.unread === 1 ? 'is' : 'are'} left out.` : ''}`,
  })}
${chartCard({ title: 'How many tags a hunt has', sub: half === null ? '' : `Half of the hunts with a tag number have ${n(half)} ${half === 1 ? 'tag' : 'tags'} or fewer.`, body: tagged ? tagColumns(bins) : '', note: `Each column counts hunts, not tags: ${esc(plural(tagged, 'hunt'))} with a published tag number.${hunts.length > tagged ? ` ${esc(n(hunts.length - tagged))} more print none, print “unlimited”, or print a different number for each area.` : ''}` })}
${chartCard({
    title: 'When the seasons run',
    sub: `${busiest ? `${busiest} is the busiest month: ${n(top)} of the ${n(dated)} hunts with dates have a season day in it.` : 'Hunts with at least one season day in the month'}`,
    cls: 'chart-wide',
    body: heatTable(groups.map((g) => ({ label: g.label, values: monthCounts(g.list) })), COLS, { corner: 'Species', caption: `${s.name} hunts open in each month, by species`, colNames: COL_NAMES, perRow: true }),
    note: `${heatKey('Fewer', 'More')} Each species is shaded against its own busiest month. A hunt open in two months counts in both.${undated ? ` ${esc(plural(undated, 'hunt'))} with no season dates the charts can read ${undated === 1 ? 'is' : 'are'} left out.` : ''}`,
  })}
</div>`;
}

const withData = () => LIVE_STATES.filter((s) => chartHunts(s.slug).length);

/** Every state's hunts by month (home page). */
export function westSeasonChart() {
  const states = withData();
  const undated = states.reduce((n, s) => n + chartHunts(s.slug).filter((h) => !h.months.length).length, 0);
  return chartCard({
    title: 'When the West is hunting',
    sub: 'Hunts with at least one season day in the month, from July to June',
    cls: 'chart-wide',
    body: heatTable(states.map((s) => ({ label: s.name, href: `/${s.slug}/`, values: monthCounts(chartHunts(s.slug)) })), COLS, { corner: 'State', caption: 'Hunts open in each month, by state', colNames: COL_NAMES, perRow: true }),
    note: `${heatKey('Fewer', 'More')} Each state is shaded against its own busiest month. A hunt open in two months counts in both.${undated ? ` ${esc(plural(undated, 'hunt'))} with no season dates the charts can read are left out.` : ''}`,
  });
}

/** Ranked hunts by state (home page). rows: [{ slug, name, hunts }] from src/home-facts.mjs. */
export function statesBarChart(rows) {
  const list = rows.filter((r) => r.hunts > 0).sort((a, b) => b.hunts - a.hunts);
  return chartCard({
    title: 'Hunts in each state',
    sub: 'Every hunt number HuntPlan holds',
    body: barList(list.map((r) => ({ label: r.name, href: `/${r.slug}/`, value: r.hunts, tip: `${r.name}: ${plural(r.hunts, 'hunt')}` }))),
    note: 'States split their hunts differently, so more hunt numbers doesn’t mean more tags.',
  });
}

/** Big game species against states (/states/). */
export function speciesByStateChart() {
  const states = withData();
  const count = (s, g) => chartHunts(s.slug).filter((h) => h.group === g).length;
  const rows = BIG_GAME_GROUPS.map(cap)
    .map((g) => ({ label: g, values: states.map((s) => count(s, g)) }))
    .sort((a, b) => b.values.filter(Boolean).length - a.values.filter(Boolean).length || b.values.reduce((x, y) => x + y, 0) - a.values.reduce((x, y) => x + y, 0));
  if (!states.length) return '';
  return chartCard({
    title: 'Which state has what',
    sub: 'Number of hunts for each big game species',
    body: heatTable(rows, states.map((s) => s.abbr), { corner: 'Species', caption: 'Hunts for each big game species, by state', colNames: states.map((s) => s.name) }),
    note: `${heatKey('Fewer', 'More')} Counted by hunt number in this site’s data. A 0 means no hunt number here, which isn’t always the same as no season.`,
  });
}

/**
 * Application deadlines in the 12 months from `now`. dates: ISO application deadlines, one per draw, never a past
 * season's (src/deadlines-pages.mjs applyDeadlines).
 */
export function deadlineChart(dates, { now = new Date(), title = 'Application deadlines by month' } = {}) {
  const months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1)));
  const items = months.map((d, i) => {
    const key = d.toISOString().slice(0, 7);
    const n = dates.filter((x) => x.slice(0, 7) === key).length;
    const y = d.getUTCFullYear();
    return { label: `${MONTHS[d.getUTCMonth()]}${i === 0 || d.getUTCMonth() === 0 ? ` ${y}` : ''}`, value: n, attrs: ` data-month="${key}"`, tip: `${MONTH_NAMES[d.getUTCMonth()]} ${y}: ${plural(n, 'deadline')}` };
  });
  if (!items.some((x) => x.value)) return '';
  return chartCard({
    title,
    sub: 'Draws whose agency has published the date',
    body: columns(items, { cls: 'ch-months' }),
    note: 'Agencies are still publishing next season’s dates, so the later months will fill in.',
  });
}

/* ---------------------------------------------------------------- land -- */

const IDFG = [
  ['U.S. Forest Service', 'c-usfs', /forest service/i],
  ['State of Idaho', 'c-state', /^state of idaho/i],
  ['BLM', 'c-blm', /land management/i],
  ['Private', 'c-private', /^private/i],
];

/** Who manages the land, for one land row (Oregon's dataset or IDFG's printed percents). '' without usable figures. */
export function landChart(row) {
  if (!row) return '';
  if (Array.isArray(row.idfg_land_by_manager)) return row.idfg_land_by_manager_usable === false ? '' : idfgLandChart(row.idfg_land_by_manager);
  const v = (k) => (isBlank(row[k]) ? null : num(row[k]));
  if (v('known_public_pct') === null || v('private_or_unknown_pct') === null) return '';
  return chartCard({
    title: 'Who manages the land',
    body: splitBar(
      [
        { label: 'U.S. Forest Service', cls: 'c-usfs', value: v('usfs_pct') },
        { label: 'State', cls: 'c-state', value: v('state_pct') },
        { label: 'BLM', cls: 'c-blm', value: v('blm_pct') },
        { label: 'Other public', cls: 'c-other', value: v('other_public_pct') },
        { label: 'Private or unknown', cls: 'c-private', value: v('private_or_unknown_pct') },
      ],
      { label: 'Percent of the area' }
    ),
  });
}

/** managers: IDFG's own rows [{ manager, pct, printed }]. The small managers share one block, named as a sum. */
export function idfgLandChart(managers) {
  const list = (managers || []).filter((m) => typeof m.pct === 'number');
  const used = new Set();
  const parts = IDFG.map(([label, cls, re]) => {
    const m = list.find((x) => re.test(x.manager));
    if (m) used.add(m);
    return m ? { label, cls, value: m.pct, printed: m.printed } : null;
  }).filter(Boolean);
  const rest = list.filter((m) => !used.has(m));
  const sum = Math.round(rest.reduce((n, m) => n + m.pct, 0) * 100) / 100;
  if (sum > 0) parts.splice(parts.findIndex((p) => p.cls === 'c-private') < 0 ? parts.length : parts.length - 1, 0, { label: rest.length === 1 ? rest[0].manager : `${rest.length} other managers together`, cls: 'c-other', value: sum });
  return chartCard({ title: 'Who manages the land', body: splitBar(parts, { label: 'Percent of the area' }) });
}

/** The units with the most known public land (/oregon/units/). '' where the agency publishes no public-land percent. */
export function publicLandChart(units, { top = 12 } = {}) {
  const rows = units
    .map((u) => ({ u, pct: u.landOwnership && u.landOwnership[0] && !isBlank(u.landOwnership[0].known_public_pct) ? num(u.landOwnership[0].known_public_pct) : null }))
    .filter((x) => x.pct !== null)
    .sort((a, b) => b.pct - a.pct);
  if (rows.length < top) return '';
  const pct = (n) => `${n.toLocaleString('en-US', { maximumFractionDigits: 1 })}%`;
  return `${CHART_ASSETS}${chartCard({
    title: `The ${top} units with the most public land`,
    sub: 'Known public land, percent of the unit',
    body: barList(rows.slice(0, top).map(({ u, pct: p }) => ({ label: u.label, href: `/${u.path}`, value: p, tip: `${u.label}: ${pct(p)} known public land` })), { format: pct, max: 100 }),
    note: 'Public land isn’t always reachable: check access on the unit’s page.',
  })}`;
}
