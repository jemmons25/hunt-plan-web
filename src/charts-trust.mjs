// The data-trust figures on /data-status/, /sources/ and /sources/<state>/: what is loaded, what each agency prints for
// its hunts, when it published the files, and one free number traced to the agency's own line. Everything is counted at
// build time from the public hunt records and the source records the hunt pages cite, so a data sync redraws it.
// Free figures only. A date or a number the records don't hold is counted as missing, never filled in.
import { LIVE_STATES } from './states.mjs';
import { appManifest } from './guide-pages.mjs';
import { sourceFilesOf, stateCounts } from './state-pages.mjs';
import { westernState } from './western-data.mjs';
import { WESTERN_SLUGS } from './western-slugs.mjs';
import { stateCtx, tagCountText } from './hunt-common.mjs';
import { esc, extLink, fmtInt, isBlank, plural } from './hunt-html.mjs';
import { CHART_ASSETS, MONTHS, MONTH_NAMES, barList, chartCard } from '../public/js/charts.js';

export const TRUST_CSS = { styles: ['/trust.css'] };
export const TRUST_ASSETS = `${CHART_ASSETS}\n<script type="module" src="/js/trust-table.js"></script>`;

const memo = (fn) => {
  const m = new Map();
  return (k) => (m.has(k) ? m : m.set(k, fn(k))).get(k);
};
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/* ------------------------------------------------------------- source files -- */

/** A record's date as "YYYY-MM-DD" or "YYYY-MM", or null when the agency states none. Never guessed from anything else. */
export function publishedDate(v) {
  const s = String(v ?? '').trim();
  const iso = /^(\d{4})-(0[1-9]|1[0-2])(?:-(\d{2}))?(?!\d)/.exec(s);
  if (iso) return iso[0];
  const m = /^([A-Z][a-z]+) (\d{4})$/.exec(s);
  const i = m ? MONTH_NAMES.indexOf(m[1]) : -1;
  return i < 0 ? null : `${m[2]}-${String(i + 1).padStart(2, '0')}`;
}
/** "December 14, 2026", or "February 2026" when only the month is known. */
export function dateWords(d, short = false) {
  const [y, m, day] = String(d).split('-').map(Number);
  const name = (short ? MONTHS : MONTH_NAMES)[m - 1];
  return day ? `${name} ${day}, ${y}` : `${name} ${y}`;
}

/** Every agency file a state's records cite: [{ title, date (or null), read (or null) }], one per file. */
export const agencyFiles = memo((slug) => {
  const s = LIVE_STATES.find((x) => x.slug === slug);
  const out = new Map();
  const urls = new Set();
  const put = (key, f) => {
    const read = String(f.retrieved_utc || f.retrieved || '').slice(0, 10);
    if (!out.has(key)) out.set(key, { title: f.title || key, date: publishedDate(f.published), read: /^\d{4}-\d{2}-\d{2}$/.test(read) ? read : null });
    if (f.url) urls.add(f.url);
  };
  if (!WESTERN_SLUGS.includes(slug)) {
    const app = stateCtx(slug).sourcesApp || {};
    for (const [k, f] of Object.entries((app.sourceRecord && app.sourceRecord.files) || {})) put(k, f);
    // Oregon's app data names its ODFW files instead of keeping one record per file.
    if (!out.size) {
      for (const m of Object.values(app.fileMetadata || {})) {
        const x = { ...((m && (m.meta || m.metadata)) || {}), ...(m || {}) };
        for (const name of [...(x.source_files || []), ...(x.sourceFiles || [])]) put(name, {});
        if (typeof x.source === 'string') put(x.source.split(';')[0], { published: x.published, url: x.url });
      }
      for (const h of stateCtx(slug).hunts) if (h.details && !isBlank(h.details.sourceFile)) put(h.details.sourceFile, {});
    }
  }
  for (const [k, f] of Object.entries(sourceFilesOf(slug).files)) if (!out.has(k)) put(k, f);
  for (const f of s.sources || []) if (!urls.has(f.url)) put(f.url, { ...f, title: f.label });
  return [...out.values()];
});

const manifestOf = (slug) => ((appManifest() || {}).states || []).find((m) => m.slug === slug) || null;

/** Freshness of a state's files: { files, dated: [newest first], undated, newest, read }. */
export const freshness = memo((slug) => {
  const files = agencyFiles(slug);
  const dated = files.filter((f) => f.date).sort((a, b) => b.date.localeCompare(a.date));
  const reads = files.map((f) => f.read).filter(Boolean).sort();
  const m = manifestOf(slug);
  return { files: files.length, dated, undated: files.length - dated.length, newest: dated.length ? dated[0].date : null, read: reads.pop() || (m && publishedDate(m.verifiedAt)) || null };
});

/* ---------------------------------------------------------------- coverage -- */

export const FIELDS = [
  ['season', 'Season dates', 'Dates'],
  ['weapon', 'Weapon', 'Weapon'],
  ['bag', 'Bag limit', 'Bag limit'],
  ['units', 'Unit or area', 'Unit'],
  ['drawTags', 'Tag number, draw hunts', 'Draw tags'],
];
const count = (list, f) => ({ n: list.filter(f).length, of: list.length });

/** How many of a state's current hunts print each field: { hunts, season: { n, of }, ... }, or null without hunts. */
export const coverage = memo((slug) => {
  let list;
  if (WESTERN_SLUGS.includes(slug)) {
    const st = westernState(slug);
    if (!st) return null;
    list = st.hunts.filter((h) => h.current !== false).map((h) => ({
      season: (h.season_dates || []).some((d) => !isBlank(d.open) || !isBlank(d.close) || !isBlank(d.text)),
      weapon: !isBlank(h.weapon) || !isBlank(h.weapons),
      bag: !isBlank(h.bag_limit),
      units: !isBlank(h.units),
      kind: h.kind,
      tags: isNum(h.tags_total) || isNum(h.tags_resident) || isNum(h.tags_nonresident) || !!h.tags_as_printed || (h.tags_basis === 'by_line' && (h.lines || []).some((l) => isNum(l.tags_total))),
    }));
  } else {
    list = stateCtx(slug).hunts.map((h) => {
      const d = h.details || {};
      const t = tagCountText(h);
      return {
        season: !isBlank(d.seasonDatesText) || !isBlank(h.seasonStart),
        weapon: !isBlank(h.weapon),
        bag: !isBlank(h.bagLimit),
        units: !isBlank(h.units) || !isBlank(d.huntArea),
        kind: d.isGeneral === true ? 'general' : 'draw',
        tags: t !== null && t !== 'GEN', // the app's own mark for a general season
      };
    });
  }
  if (!list.length) return null;
  const draw = list.filter((h) => h.kind === 'draw');
  return {
    hunts: list.length,
    season: count(list, (h) => h.season),
    weapon: count(list, (h) => h.weapon),
    bag: count(list, (h) => h.bag),
    units: count(list, (h) => h.units),
    drawTags: count(draw, (h) => h.tags),
    otherTags: count(list.filter((h) => h.kind !== 'draw'), (h) => h.tags),
  };
});

/** Whole percent, rounded so that only a full count reads 100% and only none reads 0%. */
export function sharePct({ n, of }) {
  if (!of) return null;
  const p = Math.floor((n / of) * 100);
  return n && !p ? 1 : p;
}

/* ------------------------------------------------------------------ tables -- */

const sortHead = (cols) => cols.map((c, i) => `<th scope="col"${i ? ' class="tr-n"' : ''}>${c}</th>`).join('');
const huntStates = () => LIVE_STATES.filter((s) => coverage(s.slug));
const stateCell = (s, base = '') => `<th scope="row" data-v="${esc(s.name)}"><a href="/${base}${s.slug}/">${esc(s.name)}</a></th>`;

/** What is loaded: hunts, draws, rules and agency files per state, each column a bar against its own largest. */
export function loadedChart() {
  const rows = LIVE_STATES.map((s) => {
    const c = stateCounts(s);
    return { s, v: [c.hunts, c.draws, c.rules, freshness(s.slug).files || null] };
  });
  const tops = [0, 1, 2, 3].map((i) => Math.max(1, ...rows.map((r) => r.v[i] || 0)));
  const words = ['hunts', 'draw records', 'rule records', 'agency files'];
  return chartCard({
    title: 'What is loaded for each state',
    sub: 'Records in this build. Choose a column heading to sort.',
    cls: 'chart-wide',
    body: `<table class="tr-table" data-sort><caption class="visually-hidden">Records loaded for each state</caption><thead><tr>${sortHead(['State', 'Hunts', 'Draws', 'Rules', 'Agency files'])}</tr></thead><tbody>${rows
      .map((r) => `<tr>${stateCell(r.s)}${r.v.map((v, i) => (isNum(v) ? `<td data-v="${v}" data-tip="${esc(`${r.s.name}: ${fmtInt(v)} ${words[i]}`)}"><span class="tr-val">${fmtInt(v)}</span><span class="tr-bar" aria-hidden="true"><i style="width:${Math.max(1, (v / tops[i]) * 100).toFixed(1)}%"></i></span></td>` : '<td data-v="-1" class="tr-none">Not loaded</td>')).join('')}</tr>`)
      .join('')}</tbody></table>`,
    note: 'Each bar is measured against the largest figure in its own column. Some agencies publish a separate page for each hunt, so they have many more files. States split their hunts differently, so more hunt numbers doesn’t mean more tags.',
  });
}

/** What the agencies print: the share of each state's hunts with each field in the record. */
export function coverageChart() {
  const step = (p) => (p === 100 ? 5 : p >= 90 ? 4 : p >= 60 ? 3 : p >= 30 ? 2 : p > 0 ? 1 : 0);
  return chartCard({
    title: 'How much is published, and what is missing',
    sub: 'Percent of each state’s current hunts with the field in the agency’s record. Choose a column heading to sort.',
    cls: 'chart-wide',
    body: `<table class="tr-table tr-cover" data-sort><caption class="visually-hidden">Percent of hunts with each field published, by state</caption><thead><tr>${sortHead(['State', ...FIELDS.map(([, long, short]) => `<span class="tr-long">${esc(long)}</span><span class="tr-short">${esc(short)}</span>`)])}</tr></thead><tbody>${huntStates()
      .map((s) => {
        const c = coverage(s.slug);
        return `<tr>${stateCell(s, 'sources/')}${FIELDS.map(([k, long]) => {
          const p = sharePct(c[k]);
          return p === null ? '<td data-v="-1" class="tr-none">None</td>' : `<td data-v="${c[k].n / c[k].of}" class="q${step(p)}" data-tip="${esc(`${s.name}, ${long.toLowerCase()}: ${fmtInt(c[k].n)} of ${fmtInt(c[k].of)} hunts`)}">${p}%</td>`;
        }).join('')}</tr>`;
      })
      .join('')}</tbody></table>`,
    note: 'A percent is rounded down, so 100% means every hunt. A gap means the agency printed no figure for that hunt, printed one for several hunts together, or points to another document. We leave it blank and never estimate it. “Unlimited” counts as a published tag number.',
  });
}

/** One state's coverage as bars, with general seasons' tag numbers apart from draw hunts'. */
export function stateCoverageChart(s) {
  const c = coverage(s.slug);
  if (!c) return '';
  const rows = [...FIELDS.map(([k, long]) => [long, c[k]]), ['Tag number, other hunts', c.otherTags]].filter(([, x]) => x.of);
  return chartCard({
    title: `What ${s.agencyShort} prints for each hunt`,
    sub: `Percent of ${s.name}’s ${plural(c.hunts, 'current hunt')} with the field in the record`,
    body: barList(rows.map(([label, x]) => ({ label, value: sharePct(x), tip: `${label}: ${fmtInt(x.n)} of ${fmtInt(x.of)} hunts` })), { max: 100, format: (p) => `${p}%` }),
    note: `Rounded down, so 100% means every hunt. A missing figure is shown as not published on the hunt’s page.${c.otherTags.of ? ' Other hunts are mostly general seasons, which often have no tag limit to print.' : ''}`,
  });
}

/* --------------------------------------------------------------- freshness -- */

const DAY = 86400000;
const midDay = (d) => Date.parse(`${d.length === 7 ? `${d}-15` : d}T00:00:00Z`) / DAY;

/** The 12 calendar months ending with the newest read date: { start, end (days), months: ["Jan", ...] }. */
export function freshWindow(last) {
  const [y, m] = last.split('-').map(Number);
  const at = (i) => Date.UTC(y, m - 12 + i, 1);
  return { start: at(0) / DAY, end: at(12) / DAY, months: Array.from({ length: 12 }, (_, i) => { const d = new Date(at(i)); return { label: MONTHS[d.getUTCMonth()], year: d.getUTCFullYear() }; }) };
}

function track(f, w) {
  const at = (d) => (((midDay(d) - w.start) / (w.end - w.start)) * 100).toFixed(1);
  const seen = new Map();
  for (const x of f.dated) if (midDay(x.date) >= w.start && midDay(x.date) < w.end) seen.set(x.date, [...(seen.get(x.date) || []), x.title]);
  const dots = [...seen].map(([d, t]) => `<i class="tr-dot${d === f.newest ? ' is-new' : ''}" style="left:${at(d)}%" data-tip="${esc(`${dateWords(d)}: ${t[0].length > 90 ? `${t[0].slice(0, 88)}…` : t[0]}${t.length > 1 ? ` and ${t.length - 1} more` : ''}`)}"></i>`);
  const read = f.read && midDay(f.read) >= w.start && midDay(f.read) < w.end ? `<i class="tr-read" style="left:${at(f.read)}%"></i>` : '';
  return `<span class="tr-track" aria-hidden="true">${read}${dots.join('')}</span>`;
}

/** When the agencies published the files HuntPlan read. `only` = one state's slug. */
export function freshChart({ only = null, level = 'h3' } = {}) {
  const rows = LIVE_STATES.filter((s) => !only || s.slug === only).map((s) => ({ s, f: freshness(s.slug) })).filter((r) => r.f.files);
  const last = rows.map((r) => r.f.read).filter(Boolean).sort().pop();
  if (!last || (only && !rows[0].f.dated.length)) return '';
  const w = freshWindow(last);
  const old = (f) => f.dated.filter((x) => midDay(x.date) < w.start).length;
  return chartCard({
    title: only ? `When ${rows[0].s.agencyShort} published the files we read` : 'How fresh the agency files are',
    sub: `Each dot is a date the agency put on a file, ${w.months[0].label} ${w.months[0].year} to ${w.months[11].label} ${w.months[11].year}. The line is the day we last read the files.`,
    cls: 'chart-wide',
    level,
    body: `<ul class="tr-fresh">${rows
      .map(({ s, f }) => `<li>${only ? '' : `<span class="tr-name"><a href="/sources/${s.slug}/">${esc(s.name)}</a></span>`}${track(f, w)}<span class="tr-when">${f.newest ? `<strong>Newest: ${esc(dateWords(f.newest, true))}</strong>` : '<strong>No dates printed</strong>'}<span>${esc([f.read ? `Read ${dateWords(f.read, true)}` : '', f.dated.length ? `${fmtInt(f.dated.length)} of ${plural(f.files, 'file')} dated` : plural(f.files, 'file'), old(f) ? `${old(f)} from before ${w.months[0].label} ${w.months[0].year}` : ''].filter(Boolean).join(' · '))}</span></span></li>`)
      .join('')}<li class="tr-axis" aria-hidden="true">${only ? '' : '<span></span>'}<span class="tr-months">${w.months.map((m) => `<span>${m.label}</span>`).join('')}</span><span></span></li></ul>`,
    note: 'Many agency files carry no publication date, most often web pages. We say so and don’t guess one. A file with only a month sits in the middle of that month.',
  });
}

/* ------------------------------------------------------------------- trace -- */

const reEsc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const token = (t) => new RegExp(`(?<![\\w,.-])${reEsc(t)}(?![\\w-]|[,.]\\d)`, 'g');
const hits = (line, t) => (t ? (line.match(token(t)) || []).length : 0);
const MAX_LINE = 180;

/**
 * One hunt of the state whose published tag number can be read straight off the agency's own line, or null. Picked by
 * rule, so it stays true after a sync: a current hunt with one line, where the hunt number and the tag number are each
 * printed exactly once, the season is printed on it too and the agency file is public. Deer and elk, then tag numbers of
 * two digits or more, come first.
 */
export const traceHunt = memo((slug) => {
  const files = sourceFilesOf(slug).files;
  let list = [];
  if (WESTERN_SLUGS.includes(slug)) {
    const st = westernState(slug);
    list = ((st && st.hunts) || [])
      .filter((h) => h.current !== false && h.kind === 'draw' && h.tags_basis === 'line' && (h.lines || []).length === 1)
      .map((h) => {
        const src = h.lines[0].source || {};
        const f = files[src.file] || {};
        return { code: h.hunt_id, path: `${slug}/hunts/${h.code}/`, species: h.species, name: h.name, tags: h.tags_total, season: ((h.season_dates || [])[0] || {}).text, line: src.line, page: src.page, url: f.url, title: f.title, published: publishedDate(f.published) };
      });
  } else {
    const ctx = stateCtx(slug);
    const rec = (ctx.sourcesApp && ctx.sourcesApp.sourceRecord && ctx.sourcesApp.sourceRecord.files) || {};
    list = ctx.hunts.filter((h) => h.details && h.details.agencySource).map((h) => {
      const a = h.details.agencySource;
      const f = rec[a.file] || {};
      return { code: String(h.huntCode), path: ctx.huntByCode.get(String(h.huntCode)).path, species: h.species, name: h.name, tags: h.tags, season: h.details.seasonDatesText, line: a.line, page: a.pdfPage, url: a.url || f.url, title: f.title || a.file, published: publishedDate(f.published) };
    });
  }
  let best = null;
  for (const h of list) {
    if (!isNum(h.tags) || h.tags < 1 || !h.line || h.line.length > MAX_LINE || /[{}<>\n]/.test(h.line) || !/^https:\/\//.test(h.url || '') || !Number.isInteger(h.page)) continue;
    if (hits(h.line, h.code) !== 1) continue;
    const printed = [String(h.tags), fmtInt(h.tags)].find((t) => hits(h.line, t) === 1);
    if (!printed || printed === h.code) continue;
    const season = h.season && hits(h.line, h.season) === 1 ? h.season : null;
    const score = (season ? 4 : 0) + (/elk|deer/i.test(h.species || '') ? 2 : 0) + (h.tags >= 10 ? 1 : 0);
    if (score >= 4 && (!best || score > best.score)) best = { ...h, printed, season, score };
  }
  return best;
});

/** The agency line with the hunt number, season and tag number marked. */
export function markLine(t) {
  const parts = [[t.code, 'tr-m-code'], [t.season, 'tr-m-season'], [t.printed, 'tr-m-tags']].filter(([x]) => x);
  const spots = parts.map(([x, cls]) => ({ at: t.line.search(token(x)), len: x.length, cls })).sort((a, b) => a.at - b.at);
  let out = '';
  let pos = 0;
  for (const s of spots) {
    if (s.at < pos) continue;
    out += `${esc(t.line.slice(pos, s.at))}<mark class="${s.cls}">${esc(t.line.slice(s.at, s.at + s.len))}</mark>`;
    pos = s.at + s.len;
  }
  return out + esc(t.line.slice(pos));
}

/** The worked example: a hunt's tag number, the agency file it came from, and the line itself. '' when none qualifies. */
export function traceFigure(slug, { title = 'Follow one number back to the agency' } = {}) {
  const t = traceHunt(slug);
  const s = LIVE_STATES.find((x) => x.slug === slug);
  if (!t) return '';
  const name = t.name && !t.name.includes(t.code) ? ` · ${t.name}` : '';
  return `<section class="tr-trace" aria-labelledby="trace-h"><h2 id="trace-h">${esc(title)}</h2>
<ol>
<li><p class="tr-step">On the hunt page</p><p class="tr-big">${esc(fmtInt(t.tags))} <span>${t.tags === 1 ? 'tag' : 'tags'}</span></p><p><a href="/${esc(t.path)}">${esc(s.name)} hunt ${esc(t.code)}</a>${esc(name)}<br><span class="small">${esc(cap(t.species))}</span></p></li>
<li><p class="tr-step">In the agency’s file</p><p class="tr-doc">${extLink(t.url, t.title)}</p><p class="small">${esc(s.agencyShort)} · page ${esc(t.page)} of the file · ${t.published ? `published ${esc(dateWords(t.published))}` : 'no publication date printed'}</p></li>
<li><p class="tr-step">The line it prints</p><p class="tr-line">${markLine(t)}</p><ul class="tr-key"><li><mark class="tr-m-code">Hunt number</mark></li>${t.season ? '<li><mark class="tr-m-season">Season</mark></li>' : ''}<li><mark class="tr-m-tags">Tags</mark></li></ul></li>
</ol></section>`;
}
const cap = (v) => String(v || '').replace(/^./, (c) => c.toUpperCase());

/** The first state, in the site's order, with the fullest example; the home of the example on the all-state pages. */
export function bestTrace(skip = []) {
  return LIVE_STATES.filter((s) => !skip.includes(s.slug) && traceHunt(s.slug)).sort((a, b) => traceHunt(b.slug).score - traceHunt(a.slug).score)[0]?.slug || null;
}

/** Three headline counts for the top of /data-status/. */
export function trustStats() {
  const states = huntStates();
  const hunts = LIVE_STATES.reduce((n, s) => n + (stateCounts(s).hunts || 0), 0);
  const files = LIVE_STATES.reduce((n, s) => n + freshness(s.slug).files, 0);
  const newest = LIVE_STATES.map((s) => ({ s, d: freshness(s.slug).newest })).filter((x) => x.d).sort((a, b) => b.d.localeCompare(a.d))[0];
  const items = [
    [fmtInt(hunts), `hunts loaded in ${plural(states.length, 'state')}`],
    [fmtInt(files), 'agency files and pages cited'],
    newest ? [dateWords(newest.d, true), `newest agency file, from ${newest.s.name}`] : null,
  ].filter(Boolean);
  return `<dl class="tr-stats">${items.map(([v, k]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
}

/** The facts line on a state's card on /sources/. */
export function sourceCardFacts(s) {
  const f = freshness(s.slug);
  if (!f.files) return '';
  return `<dl class="tr-card"><div><dt>Files cited</dt><dd>${esc(fmtInt(f.files))}</dd></div><div><dt>Newest dated file</dt><dd>${f.newest ? esc(dateWords(f.newest, true)) : 'None dated'}</dd></div></dl>`;
}
