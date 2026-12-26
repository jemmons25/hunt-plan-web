// Figures and markup for /pricing/, /apps/, /apps/<state>/ and /<state>/premium-hunts/ (docs/CHARTS.md).
//
// Coverage counts HUNTS whose record holds a kind of Pro figure. It reads the paid files at build time and gives back
// counts only: no applicant number, percent, point level or harvest figure ever leaves this module.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadHunts } from './data.mjs';
import { LIVE_STATES } from './states.mjs';
import { WESTERN_CACHE_DIR, westernState } from './western-data.mjs';
import { WESTERN_SLUGS } from './western-slugs.mjs';
import { esc } from './hunt-html.mjs';
import { HUNTS_CSS, stateCtx, videoTour } from './hunt-common.mjs';
import { chartCard } from '../public/js/charts.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const int = (n) => n.toLocaleString('en-US');
const pct = (n, of) => (of ? Math.round((n / of) * 10000) / 100 : 0);
export const PRICING_STYLES = { styles: ['/charts.css', '/marketing.css', '/pricing.css'] };
export const CHARTS_UI = '<script type="module" src="/js/charts-ui.js"></script>';

/* ------------------------------------------------------------ coverage -- */

/**
 * What one western hunt's paid record holds:
 *   draw     'full' (a draw percent, or both applicants and tags drawn, at any point level), 'part' (only one of the
 *            two, for example applicants without how many of them drew) or null
 *   years    draw results (tags drawn or a percent, not applicants alone) for two or more different years
 *   harvest  a harvest success percent from the agency
 */
export function westernHuntCoverage(h) {
  const rows = (h.odds || []).map((o) => ({
    year: o.odds_year,
    figs: [
      [o.applicants_first_choice, o.tags_drawn_first_choice, o.odds_pct_published ?? (o.extra && o.extra.odds_pct_published_text ? 0 : null)],
      ...(o.by_point_level || []).map((x) => [x.applicants, x.drawn, x.odds_pct_published]),
    ],
  }));
  const some = (test) => rows.some((r) => r.figs.some(test));
  const draw = some(([a, d, p]) => isNum(p) || (isNum(a) && isNum(d))) ? 'full' : some(([a, d]) => isNum(a) || isNum(d)) ? 'part' : null;
  const years = new Set(rows.filter((r) => isNum(r.year) && r.figs.some(([, d, p]) => isNum(d) || isNum(p))).map((r) => r.year));
  for (const x of h.history || [])
    for (const y of x.years || []) if (isNum(y.year) && [y.drawn, y.drawn_all_choices, y.odds_pct_published].some(isNum)) years.add(y.year);
  return { draw, years: years.size > 1, harvest: !!h.features && isNum(h.features.harvest_success_published) };
}

/** The same for an app-pack hunt (Oregon, Idaho; data/states/<slug>/<year>.json). */
export function appHuntCoverage(h) {
  const d = h.details || {};
  const any = (o) => !!o && Object.values(o).some(isNum);
  const draw = any(h.applicants) && any(h.successful) ? 'full' : any(h.applicants) || any(h.successful) ? 'part' : null;
  const years = new Set(draw ? [h.drawYear ?? h.year] : []);
  if (isNum(d.firstChoiceApplicants2025)) years.add(2025);
  for (const y of d.historicDrawTrend || []) if (isNum(y.year) && [y.totalApps, y.residentApps, y.totalDrawn].some(isNum)) years.add(y.year);
  return { draw, years: years.size > 1, harvest: isNum(h.harvestSuccess) || /\d/.test(String(d.successRateLabel ?? '')) };
}

const cache = new Map();
/** { slug, name, abbr, hunts, earlier, full, part, years, harvest } for one state, or null without its data. */
export function coverage(slug) {
  if (cache.has(slug)) return cache.get(slug);
  const s = LIVE_STATES.find((x) => x.slug === slug);
  let list = null;
  let earlier = 0;
  if (s && WESTERN_SLUGS.includes(slug)) {
    const st = westernState(slug);
    const file = join(WESTERN_CACHE_DIR(), slug, 'hunts.paid.json');
    if (st && existsSync(file)) {
      // Parsed here and let go (westernPaid() would keep all ten states' paid files in memory).
      const paid = JSON.parse(readFileSync(file, 'utf8')).hunts;
      list = st.hunts.map((h) => westernHuntCoverage(paid[h.code] || {}));
      earlier = st.hunts.filter((h) => h.current === false).length;
    }
  } else if (s) {
    const hunts = loadHunts(slug).filter((h) => !(h.details && h.details.shownInApp === false));
    if (hunts.length) list = hunts.map(appHuntCoverage);
  }
  const n = (f) => list.filter(f).length;
  const out = list && {
    slug, name: s.name, abbr: s.abbr, hunts: list.length, earlier,
    full: n((x) => x.draw === 'full'), part: n((x) => x.draw === 'part'), years: n((x) => x.years), harvest: n((x) => x.harvest),
  };
  cache.set(slug, out);
  return out;
}
/** Every state with data, the most hunts with draw figures first. */
export const coverageRows = () =>
  LIVE_STATES.map((s) => coverage(s.slug)).filter(Boolean).sort((a, b) => b.full + b.part - (a.full + a.part) || a.name.localeCompare(b.name));

const meter = (parts, of, tip) =>
  `<span class="cv-track" aria-hidden="true"${tip ? ` data-tip="${esc(tip)}"` : ''}>${parts.filter(([n]) => n > 0).map(([n, cls]) => `<span class="${cls}" style="width:${pct(n, of)}%"></span>`).join('')}</span>`;
const KEY = '<ul class="ch-legend cv-key"><li><span class="ch-key c-usfs"></span>Applicants and tags drawn, or a draw percent</li><li><span class="ch-key c-blm"></span>Only part of that, such as applicants</li></ul>';

/** The coverage table: one row a state, one bar for each kind of Pro figure, as a share of that state's hunts.
 * `soldIn`: the states whose Pro can be bought today, listed first. */
export function coverageChart(all, { soldIn = [] } = {}) {
  if (!all.length) return '';
  const rows = [...all.filter((r) => soldIn.includes(r.slug)), ...all.filter((r) => !soldIn.includes(r.slug))];
  const cell = (r, label, parts) => {
    const n = parts.reduce((t, [v]) => t + v, 0);
    return `<td data-label="${esc(label)}"><strong>${int(n)}</strong>${meter(parts, r.hunts, `${r.name}: ${int(n)} of ${int(r.hunts)} hunts`)}</td>`;
  };
  const earlier = rows.filter((r) => r.earlier);
  return chartCard({
    title: 'Hunts with Pro figures loaded today, by state',
    sub: 'Each bar is the share of that state’s hunts',
    cls: 'cv',
    body: `${KEY}<table class="cv-table"><thead><tr><th scope="col">State</th><th scope="col">Hunts, free</th><th scope="col">Latest draw results</th><th scope="col">Two or more years</th><th scope="col">Harvest success</th></tr></thead><tbody>${rows
      .map((r) => `<tr><th scope="row"><a href="/${esc(r.slug)}/">${esc(r.name)}</a><span class="cv-sale${soldIn.includes(r.slug) ? ' is-on' : ''}">${soldIn.includes(r.slug) ? 'Pro in the app now' : 'Pro has no price yet'}</span></th><td data-label="Hunts, free"><strong>${int(r.hunts)}</strong></td>${cell(r, 'Latest draw results', [[r.full, 'c-usfs'], [r.part, 'c-blm']])}${cell(r, 'Two or more years', [[r.years, 'c-usfs']])}${cell(r, 'Harvest success', [[r.harvest, 'c-usfs']])}</tr>`)
      .join('')}</tbody></table>`,
    note: `Many hunts have no draw results because their tags are sold without a draw, or the hunt is new. A 0 means HuntPlan holds none for that state: the agency doesn’t publish it for each hunt, or it isn’t loaded yet.${earlier.map((r) => ` ${esc(r.name)}’s count includes ${int(r.earlier)} earlier hunt numbers kept for their draw history.`).join('')} These counts take in every hunt with any draw figure. <a href="/draw-odds/">Draw odds</a> counts only this season’s hunts where we can show how many people drew, so some of its numbers are a little lower.`,
  });
}

/** One state's coverage as five or fewer bars (/apps/<state>/). '' without data. */
export function stateCoverageChart(slug) {
  const r = coverage(slug);
  if (!r) return '';
  const row = (label, parts, free = false) => {
    const n = parts.reduce((t, [v]) => t + v, 0);
    return `<li><span class="cv-name">${esc(label)} <span class="cv-tier${free ? '' : ' is-pro'}">${free ? 'Free' : 'Pro'}</span></span>${meter(parts, r.hunts, `${label}: ${int(n)} of ${int(r.hunts)} hunts`)}<strong>${int(n)}</strong></li>`;
  };
  return chartCard({
    title: `What HuntPlan holds for ${r.name}`,
    sub: 'Number of hunts with each kind of figure',
    cls: 'cv',
    body: `<ul class="cv-list">${row('Hunts with a page', [[r.hunts, 'c-usfs']], true)}${row('Latest draw results', [[r.full, 'c-usfs'], [r.part, 'c-blm']])}${row('Draw results for two or more years', [[r.years, 'c-usfs']])}${row('Harvest success', [[r.harvest, 'c-usfs']])}</ul>${r.part ? KEY : ''}`,
    note: `Hunts sold without a draw have no draw results. A 0 means HuntPlan holds none: the agency doesn’t publish it for each hunt, or it isn’t loaded yet.${r.earlier ? ` ${int(r.earlier)} of these are earlier hunt numbers kept for their draw history.` : ''}`,
  });
}

/** The first unit tour in the app's own list, to watch on the app's page. '' where the state has none. */
export function featuredTour(slug) {
  const v = [...stateCtx(slug).videos.values()][0];
  return v ? `${HUNTS_CSS}${videoTour(v, { headingLevel: 'h3' })}` : '';
}

/* ------------------------------------------------------- premium hunts -- */

export const PREMIUM_SPECIES = [['Premium Buck Deer', 'Buck deer', 'c-blm'], ['Premium Elk', 'Elk', 'c-usfs'], ['Premium Pronghorn', 'Pronghorn', 'c-state']];

/**
 * One square a hunt, grouped by species. list: [{ species, code, place, tags }] with a published tag count each.
 * The squares are for the eye; the counts and every code are text beside them and in the tables below.
 */
export function premiumSquares(list, year) {
  if (!list.length) return '';
  const tags = [...new Set(list.map((p) => p.tags))];
  const each = tags.length === 1 ? `${int(tags[0])} ${tags[0] === 1 ? 'tag' : 'tags'}` : null;
  const known = PREMIUM_SPECIES.map(([k]) => k);
  const groups = [...PREMIUM_SPECIES, ...[...new Set(list.map((p) => p.species))].filter((k) => !known.includes(k)).map((k) => [k, k, 'c-other'])];
  return chartCard({
    title: each ? `Every ${year} premium hunt has ${each}` : `${year} premium hunts by species`,
    sub: 'One square is one hunt',
    level: 'h2',
    cls: 'pm-chart',
    body: `<ul class="pm-groups">${groups
      .map(([k, label, cls]) => {
        const g = list.filter((p) => p.species === k);
        if (!g.length) return '';
        return `<li><p class="pm-count"><strong>${int(g.length)}</strong> ${esc(label)} ${g.length === 1 ? 'hunt' : 'hunts'}</p><div class="pm-squares" aria-hidden="true">${g.map((p) => `<i class="${cls}" data-tip="${esc(`${p.code} · ${p.place} · ${int(p.tags)} ${p.tags === 1 ? 'tag' : 'tags'}`)}"></i>`).join('')}</div></li>`;
      })
      .join('')}</ul>`,
  });
}
