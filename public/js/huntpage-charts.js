// Figures the two Pro panels share (hunt-detail.js, western-hunt.js): result tiles and charts by point level.
// Pure string builders over the record the API returned. Nothing is estimated: a level with no figure is left out
// of the chart and said so, and every figure is also in the table under it.
import { chartCard, columns } from './charts.js';

const escMap = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => escMap[c]);

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** A percent rounded to nothing when somebody did draw reads "Under 0.1%", never 0%. */
export const pctText = (v, drawn, digits = 1) => ((v === 0 && drawn > 0) || (v > 0 && v < 0.05) ? 'Under 0.1%' : `${v.toLocaleString('en-US', { maximumFractionDigits: digits })}%`);

/** Every table that can scroll sideways, reachable by keyboard and named by its own headings (unique on the page). */
export function focusTables(html, prefix = 'Table') {
  let n = 0;
  return html.replace(/<div class="table-scroll">(<table[^>]*><thead><tr>)([\s\S]*?)<\/tr>/g, (all, open, heads) => {
    const names = [...heads.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => m[1].replace(/<[^>]*>/g, '')).slice(0, 3).join(', ');
    return `<div class="table-scroll" tabindex="0" role="region" aria-label="${prefix} ${++n}: ${names}">${open}${heads}</tr>`;
  });
}

/** tiles: [[label, html, big?]] */
export const statTiles = (tiles) =>
  `<dl class="pro-stats">${tiles.map(([k, v, big]) => `<div${big ? ' class="is-big"' : ''}><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>`;

/** The level as the agency prints it: "12", "< 16", "1.2 – 3 PP", or preference + weighted points ("3+15"). */
export function levelLabel(r) {
  const x = r.extra || {};
  if (!isNum(r.point_level)) return String(x.point_group_printed ?? x.point_level_printed ?? '').trim() || 'Not published';
  return String(r.point_level);
}
/** Where a level sorts: its own number, or the first number of the printed range ("< 16" sits just under 16). */
export function levelOrder(r) {
  if (isNum(r.point_level)) return r.point_level + (r.extra && isNum(r.extra.weighted_points) ? r.extra.weighted_points / 1000 : 0);
  const s = levelLabel(r);
  const m = /\d*\.?\d+/.exec(s);
  if (!m) return -1;
  return Number(m[0]) - (/^<\s*=/.test(s) ? 0.0001 : /^</.test(s) ? 0.001 : 0);
}

/** Groups the agency draws apart (Utah's adult and youth): [[name|null, rows]]. */
export function levelPools(rows) {
  const m = new Map();
  for (const r of rows) {
    const k = (r.extra && r.extra.pool) || null;
    m.set(k, [...(m.get(k) || []), r]);
  }
  return m.size > 1 ? [...m] : [[null, rows]];
}

/** A chart of zeros says less than a sentence. */
export const nobodyDrew = (levels, who = null) => `<p>Nobody drew at any of the ${levels} point levels with applicants${who ? ` (${esc(who)})` : ''}.</p>`;

const thin = (n) => (n > 40 ? 10 : n > 24 ? 5 : n > 12 ? 2 : 1);

/**
 * Percent drawn by level, else (the agency prints applicants but never who drew) applicants by level. '' when there
 * is nothing to compare. rows: by_point_level records.
 */
export function levelChart(rows, { pool = null } = {}) {
  const sorted = [...rows].sort((a, b) => levelOrder(a) - levelOrder(b));
  const own = sorted.some((r) => isNum(r.odds_pct_published));
  const key = own ? 'odds_pct_published' : 'drawn_pct_computed';
  const has = sorted.filter((r) => isNum(r[key]));
  const used = has.filter((r) => r.applicants !== 0);
  const weighted = used.some((r) => r.extra && isNum(r.extra.weighted_points));
  const name = (r) => (r.extra && isNum(r.extra.weighted_points) ? `${r.point_level}+${r.extra.weighted_points}` : levelLabel(r).replace(/\s*PP$/i, ''));
  const say = (r) => {
    if (r.extra && isNum(r.extra.weighted_points)) return `${r.point_level} points and ${r.extra.weighted_points} weighted`;
    const l = name(r);
    return `${l} ${l === '1' ? 'point' : 'points'}`;
  };
  const who = pool ? ` (${pool})` : '';
  if (used.length > 1 && used.every((r) => r[key] === 0 && !r.drawn)) return nobodyDrew(used.length, pool);
  if (used.length > 1 && new Set(used.map(name)).size === used.length) {
    const every = thin(used.length);
    const notes = [];
    if (used.length < has.length) notes.push('Levels where nobody applied are left out.');
    if (weighted) notes.push('3+5 means 3 preference points and 5 weighted points.');
    return chartCard({
      title: `Percent drawn at each point level${who}`,
      sub: own ? 'The agency’s own percent, by points held' : 'Worked out by HuntPlan from the agency’s counts, by points held',
      level: 'h5',
      body: columns(
        used.map((r, i) => ({ label: name(r), value: r[key], show: used.length <= 8, tick: i % every === 0, tip: `${say(r)}: ${pctText(r[key], r.drawn, 2)}${isNum(r.applicants) ? ` of ${r.applicants.toLocaleString('en-US')} applicants` : ''}` })),
        { format: (v) => pctText(v, 0), max: 100, cls: 'ch-odds' }
      ),
      note: notes.join(' '),
    });
  }
  const apps = sorted.filter((r) => isNum(r.applicants));
  if (has.length || apps.filter((r) => r.applicants > 0).length < 2 || new Set(apps.map(name)).size !== apps.length) return '';
  const every = thin(apps.length);
  return chartCard({
    title: `Applicants at each point level${who}`,
    sub: 'The agency prints who applied, not who drew',
    level: 'h5',
    body: columns(apps.map((r, i) => ({ label: name(r), value: r.applicants, show: apps.length <= 12, tick: i % every === 0, tip: `${say(r)}: ${r.applicants.toLocaleString('en-US')} ${r.applicants === 1 ? 'applicant' : 'applicants'}` })), { cls: 'ch-odds' }),
  });
}
