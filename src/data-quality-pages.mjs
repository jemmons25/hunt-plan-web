// /data-quality/: what is missing, what is doubtful and what is waiting for a person, for all 12 states. Every number is
// counted at build time from the data itself and leads to the list of records behind it.
//
//   pages()        the page (noindex; linked from /data-status/)
//   emit(out)      dist/data/quality/<slug>.json: the incomplete hunts behind the numbers, read by public/js/quality.js
//   stateQuality(slug)  { slug, hunts, complete, missing: { <field>: n }, of: { <field>: n }, rows }
//   recordsDoc(q)  the JSON file: { slug, state, fields: { key: words }, hunts: [[code, number, species, name, fields as digits]] }
//
// The JSON and the page say only THAT a draw report or harvest figure is missing, never what a published one says:
// those figures are Pro (docs/WESTERN-DATA.md section 3).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { esc, pageHead } from './layout.mjs';
import { LIVE_STATES } from './states.mjs';
import { loadHunts } from './data.mjs';
import { westernPaid, westernState } from './western-data.mjs';
import { WESTERN_SLUGS } from './western-slugs.mjs';
import { westernReports } from './finder-reports.mjs';
import { FACTS, PRIORITY, factsOf, isBlank } from './data-rules.mjs';
import { appRow, indexState } from './hunt-index.mjs';
import { classWords } from '../scripts/lib/source-check-core.mjs';
import { barList, chartCard } from '../public/js/charts.js';
import { TRUST_ASSETS, dateWords, sharePct } from './charts-trust.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const REG = join(ROOT, 'data', 'registry');
const readJson = (f, none = null) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : none);
const fmt = (n) => Number(n).toLocaleString('en-US');
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const list = (v) => (Array.isArray(v) ? v : []);

/** Every field on the page: the required facts, then the two kinds of agency report. [key, words, short words] */
export const FIELDS = Object.freeze([
  ...FACTS.map(([k, words]) => [k, words, { season: 'Dates', units: 'Unit', weapon: 'Weapon', bag: 'Bag limit', tags: 'Draw tags', price: 'Price', source: 'Source' }[k]]),
  ['draw', 'Draw report', 'Draw report'],
  ['harvest', 'Harvest report', 'Harvest report'],
]);
const REQUIRED = new Set(FACTS.map(([k]) => k));

/** Is there a draw report line with figures, and a harvest figure of the hunt's own? null = does not apply. */
export function reportsOf(pub, paid, slug) {
  const odds = list(pub.odds);
  const r = paid ? westernReports(paid, slug, pub.species) : {};
  const f = (paid && paid.features) || {};
  return {
    draw: pub.kind === 'draw' ? odds.some((o) => isBlank(o.no_odds_reason)) : null,
    harvest: isNum(f.harvest_success_published) || r.hunters !== undefined || r.taken !== undefined,
  };
}

/** Counts from [{ code, id, species, name, facts: { field: true | false | null } }]. Pure. */
export function tally(slug, hunts) {
  const missing = {};
  const of = {};
  for (const [k] of FIELDS) {
    of[k] = hunts.filter((h) => typeof h.facts[k] === 'boolean').length;
    missing[k] = hunts.filter((h) => h.facts[k] === false).length;
  }
  const gaps = (h) => FIELDS.map(([k], i) => (h.facts[k] === false ? i : -1)).filter((i) => i >= 0);
  const rows = hunts.map((h) => ({ ...h, gaps: gaps(h) })).filter((h) => h.gaps.length);
  const incomplete = hunts.filter((h) => [...REQUIRED].some((k) => h.facts[k] === false)).length;
  return { slug, hunts: hunts.length, complete: hunts.length - incomplete, incomplete, missing, of, rows };
}

const memo = new Map();
export function stateQuality(slug) {
  if (!memo.has(slug)) memo.set(slug, load(slug));
  return memo.get(slug);
}

function load(slug) {
  if (WESTERN_SLUGS.includes(slug)) {
    const st = westernState(slug);
    if (!st) return null;
    const paid = (westernPaid(slug) || {}).hunts || {};
    const src = readJson(join(ROOT, 'data', 'western', 'sources', `${slug}.json`), { files: {} }).files;
    const urls = new Set(Object.keys(src).filter((f) => src[f].url));
    const bundle = { state: st.st, planner: st.plannerPublic, drawsById: new Map(list(st.draws).map((d) => [d.draw_id, d])) };
    return tally(slug, st.hunts.filter((h) => h.current !== false).map((h) => ({
      code: h.code, id: h.hunt_id || h.code, species: h.species, name: h.name || list(h.units).join(', '),
      facts: { ...factsOf(h, { bundle, urls }), ...reportsOf(h, paid[h.code], slug) },
    })));
  }
  // Oregon and Idaho: the app's own files. The app keeps fees apart from hunts, so a price is not counted per hunt.
  // Hunts the app keeps but does not show (Idaho mountain lion and wolf seasons) are left out, as on every other page, and
  // counted in `hidden`, so this page and the home page give the same number.
  const all = loadHunts(slug);
  const hunts = all.filter((h) => !(h.details && h.details.shownInApp === false));
  if (!hunts.length) return null;
  const hidden = all.filter((h) => !hunts.includes(h));
  return { hidden, ...tally(slug, hunts.map((h) => {
    const row = appRow(h);
    const d = h.details || {};
    const has = (o) => !!o && Object.values(o).some(isNum);
    return {
      code: row.c, id: row.id, species: h.species, name: h.name,
      facts: {
        season: row.s.length > 0, units: row.u.length > 0 || !isBlank(d.huntArea), weapon: !isBlank(h.weapon), bag: !isBlank(h.bagLimit),
        tags: row.k === 'draw' ? isNum(h.tags) : null, price: null, source: !isBlank(d.sourceFile) || list(h.sourceIds).length > 0,
        draw: row.k === 'draw' ? has(h.applicants) : null, harvest: isNum(h.harvestSuccess),
      },
    };
  })) };
}

export const recordsDoc = (q, state) => ({
  slug: q.slug, state, fields: Object.fromEntries(FIELDS.map(([k, w]) => [k, w])),
  hunts: q.rows.map((h) => [h.code, String(h.id ?? ''), h.species || '', String(h.name || '').replace(/\s+/g, ' ').slice(0, 90), h.gaps.join('')]),
});

/** What the source checker last saw in one state: { last, checked, ok, waiting: [{ entry, review }] }. */
export function sourceState(reg, snap) {
  const recs = Object.entries((snap && snap.sources) || {});
  const byId = new Map(list(reg && reg.sources).map((e) => [e.id, e]));
  return {
    sources: byId.size,
    last: recs.map(([, r]) => r.last_checked).filter(Boolean).sort().pop() || null,
    checked: recs.filter(([id, r]) => byId.has(id) && r.status !== 'skipped').length,
    waiting: recs.filter(([id, r]) => r.review && byId.has(id)).map(([id, r]) => ({ entry: byId.get(id), review: r.review })),
  };
}

/** Newest first: source checks, hunt data updates and the app data changelog, one line each. Pure. */
export function auditLog({ runs = [], changelog = [], imports = [], reviewed = [] }, stateName = (s) => s) {
  const out = [];
  const count = (n, one) => `${fmt(n)} ${one}${n === 1 ? '' : 's'}`;
  for (const r of runs) {
    if (r.kind === 'source check') out.push({ at: r.at, what: 'Agency source check', detail: `${count(r.checked, 'source')} checked: ${Object.entries(r.counts || {}).map(([k, n]) => `${fmt(n)} ${classWords(k).toLowerCase().replace(/ \(.*\)/, '')}`).join(', ')}.` });
    else if (r.kind === 'hunt data update') out.push({ at: r.at, what: r.first ? 'First hunt index saved' : 'Hunt data updated', detail: `${count(r.hunts, 'hunt')} in ${r.states} states${r.first ? ', the copy later updates are compared with' : ''}${isNum(r.added) ? `: ${fmt(r.added)} added, ${fmt(r.removed)} removed, ${fmt(r.changed)} changed` : ''}.` });
  }
  for (const c of changelog) out.push({ at: c.date, what: `${stateName(c.state)} app data`, detail: c.summary });
  for (const m of imports) out.push({ at: m.at, what: `${stateName(m.slug)} import`, detail: `${count(m.hunts, 'hunt')} on the current list.` });
  for (const r of reviewed) out.push({ at: r.at, what: 'Source change read', detail: `${stateName(r.slug)}: ${r.title}${r.note ? `. ${r.note}` : ''}` });
  const seen = new Set();
  return out.filter((x) => x.at && !seen.has(`${x.at.slice(0, 10)}|${x.what}|${x.detail}`) && seen.add(`${x.at.slice(0, 10)}|${x.what}|${x.detail}`)).sort((a, b) => b.at.localeCompare(a.at));
}

/* --------------------------------------------------------------------- page -- */

const nameOfState = (slug) => (LIVE_STATES.find((s) => s.slug === slug) || { name: slug }).name;
/** One sentence per state whose app keeps hunts it does not show: "37 Idaho gray wolf and mountain lion seasons". */
export function hiddenLine(qs) {
  return qs.filter((q) => list(q.hidden).length).map((q) => {
    const kinds = [...new Set(q.hidden.map((h) => String(h.species).toLowerCase()))].sort();
    const n = q.hidden.length;
    return `${fmt(n)} more ${nameOfState(q.slug)} record${n === 1 ? '' : 's'} (${kinds.join(' and ')} seasons) ${n === 1 ? 'is' : 'are'} kept in our files but not shown in the app or on this site, so ${n === 1 ? 'it is' : 'they are'} not counted here.`;
  }).join(' ');
}


const link = (slug, field, n, label) => `<a class="dq-n" href="/data-quality/?state=${slug}&amp;missing=${field}#records" aria-label="${esc(label)}">${fmt(n)}</a>`;
const sortTable = (caption, cols, rows, cls = '') => `<div class="dq-scroll" role="region" aria-label="${esc(caption)}" tabindex="0"><table class="tr-table dq-table ${cls}" data-sort><caption class="visually-hidden">${esc(caption)}</caption><thead><tr>${cols.map((c, i) => `<th scope="col"${i ? ' class="tr-n"' : ''}>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
const safeUrl = (u) => (/^https?:\/\//.test(u || '') ? u : null);
const out = (u, text) => (safeUrl(u) ? `<a href="${esc(u)}" rel="noopener">${esc(text)}</a>` : esc(text));

function body() {
  const states = LIVE_STATES.map((s) => ({ s, q: stateQuality(s.slug), w: sourceState(readJson(join(REG, `${s.slug}.json`)), readJson(join(REG, 'snapshots', `${s.slug}.json`))) })).filter((x) => x.q);
  const name = (slug) => (LIVE_STATES.find((s) => s.slug === slug) || { name: slug === '_shared' ? 'All states' : slug }).name;
  const shared = sourceState(readJson(join(REG, '_shared.json')), readJson(join(REG, 'snapshots', '_shared.json')));
  const disc = list(readJson(join(REG, 'discrepancies.json'), { items: [] }).items).sort((a, b) => a.priority - b.priority || a.state.localeCompare(b.state));
  const open = disc.filter((d) => d.status !== 'fixed');
  const sum = (f) => states.reduce((n, x) => n + f(x), 0);
  const total = sum((x) => x.q.hunts);
  const waiting = sum((x) => x.w.waiting.length) + shared.waiting.length;
  const tiles = [
    [fmt(total), `hunts on the current lists of ${states.length} states`],
    [fmt(sum((x) => x.q.complete)), 'have every required fact'],
    [fmt(open.length), 'open discrepancies'],
    [fmt(waiting), 'agency sources to read again'],
  ];
  const th = (s) => `<th scope="row" data-v="${esc(s.name)}"><a href="/${s.slug}/">${esc(s.name)}</a></th>`;
  const none = (words, v = -1) => `<td data-v="${v}" class="tr-none">${words}</td>`;

  const overview = states.map(({ s, q, w }) => {
    const d = open.filter((x) => x.state === s.slug).length;
    return `<tr>${th(s)}${w.last ? `<td data-v="${Date.parse(w.last)}">${esc(dateWords(w.last.slice(0, 10), true))}<span class="dq-sub">${fmt(w.checked)} of ${fmt(w.sources)} sources</span></td>` : none('Not checked yet', 0)}<td data-v="${q.hunts}">${fmt(q.hunts)}</td><td data-v="${q.complete}">${fmt(q.complete)}<span class="dq-sub">${sharePct({ n: q.complete, of: q.hunts })}%</span></td><td data-v="${q.incomplete}">${q.incomplete ? link(s.slug, 'any', q.incomplete, `${s.name}: list ${fmt(q.incomplete)} incomplete hunts`) : 'None'}</td><td data-v="${d}">${d ? `<a class="dq-n" href="#discrepancies" aria-label="${esc(`${s.name}: ${d} open discrepancies`)}">${d}</a>` : 'None'}</td><td data-v="${w.waiting.length}">${w.waiting.length ? `<a class="dq-n" href="#updates-${s.slug}" aria-label="${esc(`${s.name}: ${w.waiting.length} source updates to read`)}">${w.waiting.length}</a>` : 'None'}</td></tr>`;
  });
  const missing = states.map(({ s, q }) => `<tr>${th(s)}${FIELDS.map(([k, words]) => (!q.of[k] ? none(k === 'price' ? 'Not counted' : 'None apply') : q.missing[k] ? `<td data-v="${q.missing[k]}">${link(s.slug, k, q.missing[k], `${s.name}, ${words.toLowerCase()} missing: list ${fmt(q.missing[k])} hunts`)}<span class="dq-sub">of ${fmt(q.of[k])}</span></td>` : `<td data-v="0" class="dq-ok">0</td>`)).join('')}</tr>`);
  const worst = [...states].filter((x) => x.q.incomplete).sort((a, b) => b.q.incomplete / b.q.hunts - a.q.incomplete / a.q.hunts);
  const byField = FIELDS.map(([k, words]) => ({ k, words, n: sum((x) => x.q.missing[k]), of: sum((x) => x.q.of[k]) })).filter((x) => x.n).sort((a, b) => b.n - a.n);

  const rec = (d) => {
    const st = states.find((x) => x.s.slug === d.state);
    const known = st && indexHas(d.state, d.record);
    return known ? `<a href="/${d.state}/hunts/${esc(d.record)}/">${esc(d.record.toUpperCase())}</a>` : esc(d.record);
  };
  const updates = [...states.map((x) => ({ slug: x.s.slug, name: x.s.name, w: x.w })), { slug: '_shared', name: 'All states', w: shared }].filter((x) => x.w.waiting.length);
  const manifest = readJson(join(ROOT, 'data', 'western', 'manifest.json'), { states: {} }).states;
  const reviewed = [...LIVE_STATES.map((s) => s.slug), '_shared'].flatMap((slug) => {
    const reg = readJson(join(REG, `${slug}.json`), { sources: [] }).sources;
    return Object.entries(readJson(join(REG, 'snapshots', `${slug}.json`), { sources: {} }).sources).flatMap(([id, r]) => list(r.reviewed).map((x) => ({ ...x, slug, title: (reg.find((e) => e.id === id) || { title: id }).title })));
  });
  const log = auditLog({
    runs: readJson(join(REG, 'runs.json'), []), changelog: readJson(join(ROOT, 'data', 'CHANGELOG.json'), []), reviewed,
    imports: states.filter((x) => WESTERN_SLUGS.includes(x.s.slug) && (manifest[x.s.slug] || {}).generated).map((x) => ({ slug: x.s.slug, at: manifest[x.s.slug].generated, hunts: x.q.hunts })),
  }, name);
  const logRow = (x) => `<tr><td>${esc(dateWords(x.at.slice(0, 10), true))}</td><td>${esc(x.what)}</td><td>${esc(x.detail)}</td></tr>`;

  return `${pageHead('Data', 'Data quality', 'What is missing, what looks wrong, and which agency pages have changed since we read them.')}
<section class="section section-tight"><div class="wrap">
  ${TRUST_ASSETS}
  <script type="module" src="/js/quality.js"></script>
  <dl class="tr-stats dq-stats">${tiles.map(([v, k]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
  <h2 class="h-sub">State by state</h2>
  <p>A hunt is complete when it has season dates, a unit or area, a weapon, a bag limit, a price, the agency’s file and, for a draw, a tag number. Choose a number to see its records.</p>
  ${hiddenLine(states.map((x) => x.q)) ? `<p class="small" id="not-shown">The ${fmt(total)} hunts are the same hunts the home page counts. ${esc(hiddenLine(states.map((x) => x.q)))} For those seasons, use the agency’s own booklet.</p>` : ''}
  ${sortTable('Checks and complete records by state', ['State', 'Sources last checked', 'Hunts', 'Complete', 'Incomplete', 'Discrepancies', 'Source updates'], overview)}
  <h2 class="h-sub" id="missing">What is missing</h2>
  <div class="dq-two">
  ${chartCard({ title: 'Hunts missing each fact, all states', sub: 'Choose a name to list the hunts.', body: barList(byField.map((x) => ({ label: x.words, value: x.n, href: `/data-quality/?missing=${x.k}#records`, tip: `${x.words}: missing for ${fmt(x.n)} of ${fmt(x.of)} hunts it applies to` }))) })}
  ${chartCard({ title: 'Share of hunts with a gap', sub: 'Percent of each state’s hunts without one or more required facts.', body: barList(worst.map(({ s, q }) => ({ label: s.name, value: sharePct({ n: q.incomplete, of: q.hunts }), href: `/data-quality/?state=${s.slug}&missing=any#records`, tip: `${s.name}: ${fmt(q.incomplete)} of ${fmt(q.hunts)} hunts` })), { max: 100, format: (p) => `${p}%` }) })}
  </div>
  ${sortTable('Hunts missing each fact, by state', ['State', ...FIELDS.map((f) => f[2])], missing, 'dq-missing')}
  <p class="small">Most gaps are figures the agency does not print for that hunt. We leave them blank and never estimate them. A new hunt has no draw or harvest report until the agency publishes its first one. Many agencies report harvest by unit or herd, not by hunt; “harvest report” counts hunts with a figure of their own. Oregon and Idaho prices are kept in the fee tables and not joined to each hunt, so they are not counted here.</p>
  <h2 class="h-sub" id="records">The records</h2>
  <form class="dq-form" id="dq-form" hidden><label>State<select name="state"><option value="all">All states</option>${states.map(({ s }) => `<option value="${s.slug}">${esc(s.name)}</option>`).join('')}</select></label><label>Missing<select name="missing"><option value="any">Any required fact</option>${FIELDS.map(([k, w]) => `<option value="${k}">${esc(w)}</option>`).join('')}</select></label></form>
  <div id="dq-records" aria-live="polite"><p>The list needs JavaScript. The same records as files: ${states.map(({ s }) => `<a href="/data/quality/${s.slug}.json">${esc(s.name)}</a>`).join(' · ')}</p></div>
  <h2 class="h-sub" id="discrepancies">Open discrepancies</h2>
  <p>Places where our record and the agency’s page disagree, or where the agency’s own pages disagree.</p>
  ${open.length ? `<ul class="dq-list">${open.map((d) => `<li><p class="dq-head"><span class="dq-tag dq-p${Number(d.priority)}">${esc(PRIORITY[d.priority].split(':')[0])}</span> <strong>${esc(name(d.state))}: ${rec(d)}</strong> <span class="small">${esc(d.status.replace(/^./, (c) => c.toUpperCase()))}, noted ${esc(dateWords(d.date, true))}</span></p><dl><div><dt>Ours</dt><dd>${esc(d.ours)}</dd></div><div><dt>Agency</dt><dd>${esc(d.agency)}. ${out(d.url, 'Agency page')}</dd></div>${d.note ? `<div><dt>Next step</dt><dd>${esc(d.note)}</dd></div>` : ''}</dl></li>`).join('')}</ul>` : '<p>None open.</p>'}
  <h2 class="h-sub" id="updates">Agency sources to read again</h2>
  <p>A changed page never changes our hunt data by itself. A person reads it first.</p>
  ${updates.length ? updates.map((x) => `<details class="tr-more dq-updates" id="updates-${x.slug}"><summary>${esc(x.name)}: ${x.w.waiting.length} to read</summary><ul>${x.w.waiting.map(({ entry: e, review: r }) => `<li>${out(e.url, e.title)}<br><span class="small">${esc(classWords(r.class))}${r.class === 'moved' ? '' : `: ${esc(r.note || '')}`} · ${esc(dateWords(r.since.slice(0, 10), true))}</span></li>`).join('')}</ul></details>`).join('') : '<p>Nothing is waiting.</p>'}
  <h2 class="h-sub" id="log">Audit log</h2>
  <div class="dq-scroll" role="region" aria-label="Audit log" tabindex="0"><table class="table dq-log"><thead><tr><th scope="col">Date</th><th scope="col">What</th><th scope="col">Detail</th></tr></thead><tbody>${log.slice(0, 40).map(logRow).join('')}</tbody></table></div>
  <p class="small">See <a href="/data-status/">Data status</a> for what is loaded, or <a href="/report-data/">report a wrong number</a>.</p>
</div></section>`;
}

const codes = new Map();
function indexHas(slug, code) {
  if (!codes.has(slug)) codes.set(slug, new Set(((indexState(slug) || {}).hunts || []).map((h) => h.c)));
  return codes.get(slug).has(code);
}

export function pages() {
  if (!LIVE_STATES.some((s) => stateQuality(s.slug))) return [];
  return [{ path: 'data-quality/', title: 'Data Quality', description: 'What is missing or doubtful in HuntPlan’s hunt data, state by state, and which agency sources changed.', body: body(), noindex: true, styles: ['/trust.css', '/quality.css'] }];
}

export function emit(outDir) {
  const dir = join(outDir, 'data', 'quality');
  mkdirSync(dir, { recursive: true });
  for (const s of LIVE_STATES) {
    const q = stateQuality(s.slug);
    if (q) writeFileSync(join(dir, `${s.slug}.json`), JSON.stringify(recordsDoc(q, s.name)));
  }
}
