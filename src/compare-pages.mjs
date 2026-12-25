// /compare/ and /budget/, and the small public files behind them (all of it already public on the hunt pages):
//   dist/data/compare/codes.json   every current hunt's number, name and animal, to add a hunt by its number
//   dist/data/compare/<slug>.json  per hunt: agency number, name, bag limit words, and the agency page it was read from
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crumbs, disclaimerBlock, esc, pageHead } from './layout.mjs';
import { STATES } from './states.mjs';
import { finderStates } from './finder-states.mjs';
import { textFilter, westernState } from './western-data.mjs';
import { withholdPaidText } from './western-fields.mjs';
import { codeSlug, WESTERN } from './western-slugs.mjs';
import { cancelledOf, closedTo, legalAnimal, obtainOf, obtainWords, seasonRows, youthWords, groupWords } from '../public/js/hunt-terms.js';
import { seasonParts } from './western-hunt-render.mjs';
import { appHuntNumber, huntNumber } from './hunt-top.mjs';

const APPS = ['oregon', 'idaho'];
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** Shared words kept once: → [index of the word]. */
function shelf() {
  const list = [];
  const at = new Map();
  return { list, put: (v) => { if (!v) return -1; const k = typeof v === 'string' ? v : JSON.stringify(v); if (!at.has(k)) { at.set(k, list.length); list.push(v); } return at.get(k); } };
}
/** 0 = the agency prints this number, 1 = listed under this name, 2 = the agency prints no number. */
const numberOf = (n) => [String(n.number || n.label), n.number ? 0 : n.none ? 2 : 1];

/** What a hunt's list row can't say: every open window, words for dates, cancelled, no drawing, the legal animal. */
function moreOf(h) {
  const cancelled = cancelledOf(h);
  const parts = seasonParts(h);
  const ranges = seasonRows(h).filter((r) => r.open && r.close).map((r) => [r.open, r.close]);
  const legal = legalAnimal(h);
  const obtain = { R: obtainOf(h, 'R'), NR: obtainOf(h, 'NR') };
  const closed = closedTo(h);
  const youth = youthWords(h) || groupWords(h);
  const out = {
    ...(cancelled ? { cancelled: cancelled.text } : {}),
    ...(parts.length > 1 || seasonRows(h).some((r) => r.note) ? { season: parts, ranges } : {}),
    ...(legal ? { legal } : {}),
    ...(obtain.R || obtain.NR ? { obtain: Object.fromEntries(Object.entries(obtain).filter(([, o]) => o).map(([r, o]) => [r, obtainWords(o)])) } : {}),
    ...(closed.R ? { closedR: true } : {}),
    ...(youth ? { youth } : {}),
  };
  return Object.keys(out).length ? out : null;
}
/** The state's draw records in short, for the same deadline the hunt page shows (public/js/hunt-deadline.js). */
const drawsOf = (draws) => draws.map((d) => ({
  draw_id: d.draw_id, name: d.name, kind: d.kind, ...(d.draw_order ? { draw_kind: d.draw_kind, draw_order: d.draw_order } : {}), residency: d.residency, season_year: d.season_year,
  apply_close: d.apply_close && (d.apply_close.date || d.apply_close.as_printed) ? { date: d.apply_close.date ?? null, time: d.apply_close.time ?? null, time_zone: d.apply_close.time_zone ?? null, ...(d.apply_close.date ? {} : { as_printed: String(d.apply_close.as_printed).slice(0, 80) }) } : null,
}));

/** One state's file. rows: [{ code, number, kind, name, species, bag, src: { file, page, url, title } }]. */
export function factsDoc(slug, rows, { draws = null } = {}) {
  const species = shelf();
  const bags = shelf();
  const sources = shelf();
  const hunts = {};
  for (const r of rows) hunts[r.code] = [r.number, r.kind, r.name, species.put(r.species), bags.put(r.bag), sources.put(r.src), r.page ?? null, ...(r.more ? [r.more] : [])];
  return { slug, species: species.list, bags: bags.list, sources: sources.list, ...(draws ? { draws } : {}), hunts };
}

export function westernRows(slug) {
  const st = westernState(slug);
  if (!st) return [];
  const path = join(process.cwd(), 'data', 'western', 'sources', `${slug}.json`);
  const files = existsSync(path) ? read(path).files || {} : {};
  const hide = textFilter(slug);
  return st.hunts.filter((h) => h.current !== false).map((h) => {
    const [number, kind] = numberOf(huntNumber(h));
    const src = (h.lines && h.lines[0] && h.lines[0].source) || {};
    const f = files[src.file] || null;
    // The hunt's own bag words, or each area line's when they differ. Agency text with a paid figure in it stays out.
    const words = [h.bag_limit, ...(h.bag_limit ? [] : (h.lines || []).map((l) => l.bag_limit))].filter((x) => typeof x === 'string' && x.trim());
    const bag = withholdPaidText(slug, { bag: [...new Set(words.map(clean))].join('; ') }, hide).bag;
    return { code: h.code, number, kind, name: clean(h.name || h.hunt_id), species: h.species || '', bag: typeof bag === 'string' ? bag : '', src: f && f.url ? { url: f.url, title: clean(f.title || src.file) } : null, page: src.page ?? null, more: moreOf(h) };
  });
}
function appRows(out, slug) {
  const dir = join(out, 'data', slug);
  if (!existsSync(dir)) return [];
  const year = readdirSync(dir).filter((f) => /^\d{4}\.json$/.test(f)).sort().pop();
  if (!year) return [];
  return read(join(dir, year)).hunts.filter((h) => !(h.details && h.details.shownInApp === false)).map((h) => {
    const [number, kind] = numberOf(appHuntNumber(h.huntCode));
    const d = h.details || {};
    const a = d.agencySource && d.agencySource.url ? d.agencySource : null;
    return { code: codeSlug(h.huntCode), number, kind, name: clean(h.name), species: h.species || '', bag: clean(h.bagLimit), src: a ? { url: a.url, title: clean(a.title || a.file || 'Agency regulations') } : null, page: a ? a.pdfPage ?? null : d.regulationPage ?? null };
  });
}

export function emit(out) {
  const dir = join(out, 'data', 'compare');
  mkdirSync(dir, { recursive: true });
  const codes = {};
  for (const slug of [...APPS, ...WESTERN.map((w) => w.slug)]) {
    const rows = APPS.includes(slug) ? appRows(out, slug) : westernRows(slug);
    if (!rows.length) continue;
    writeFileSync(join(dir, `${slug}.json`), JSON.stringify(factsDoc(slug, rows, { draws: APPS.includes(slug) ? null : drawsOf(westernState(slug).draws || []) })));
    codes[slug] = rows.map((r) => [r.code, r.number, r.name, r.species]);
  }
  writeFileSync(join(dir, 'codes.json'), JSON.stringify(codes));
}

/** Every state's name, points and agency for the page scripts. */
function stateList() {
  const list = finderStates(STATES.filter((s) => APPS.includes(s.slug)), { huntCount: () => 1 });
  return list.map(({ slug, name, abbr, hasPoints, source, agency }) => ({ slug, name, abbr, hasPoints, source, agency, rules: slug === 'oregon' ? '/oregon/guide/' : `/${slug}/rules/` }));
}

export function pages() {
  const states = esc(JSON.stringify(stateList()));
  return [
    {
      path: 'compare/',
      title: 'Compare hunts from 12 western states side by side',
      description: 'Put up to four western hunts side by side: seasons on one calendar with overlapping days marked, what each costs, tags, deadlines and rules, by official hunt number.',
      styles: ['/app.css', '/hunts.css', '/finder.css', '/charts.css', '/hunt-top.css', '/compare.css'],
      body: `${crumbs([['/', 'Home'], ['/hunts/', 'Hunt Explorer'], ['/compare/', 'Compare']])}
${pageHead('Hunt Explorer', 'Compare hunts', 'Up to four hunts from any of the 12 states, side by side: dates, costs, tags, deadlines and rules.')}
<section class="section hf-page"><div class="wrap">
  <div id="compare" data-states='${states}'>
    <div class="empty-state"><h2>Pick hunts to compare</h2><p>Add hunts from the <a href="/hunts/">Hunt Explorer</a>, then compare them here. Comparison needs JavaScript.</p></div>
  </div>
  ${disclaimerBlock()}
</div></section>
<script type="module" src="/js/compare.js"></script>
<script type="module" src="/js/charts-ui.js"></script>`,
    },
    {
      path: 'budget/',
      title: 'Yearly application budget for western hunts',
      description: 'Add up a year of applications across 12 western states: what you pay up front, what comes back, what is lost if you draw nothing, and what it costs if you draw it all.',
      styles: ['/app.css', '/hunts.css', '/finder.css', '/charts.css', '/hunt-top.css', '/dashboard.css', '/compare.css'],
      body: `${crumbs([['/', 'Home'], ['/dashboard/', 'Dashboard'], ['/budget/', 'Budget']])}
${pageHead('', 'Application budget', 'What a year of applications costs: up front, what comes back, and the total if you draw every hunt.')}
<section class="section"><div class="wrap">
  <div id="budget" data-states='${states}'>
    <noscript><p class="callout">The budget needs JavaScript. Every <a href="/hunts/">hunt page</a> shows what that hunt costs.</p></noscript>
    <p class="small bud-loading">Adding up your hunts…</p>
  </div>
  ${disclaimerBlock()}
</div></section>
<script type="module" src="/js/budget.js"></script>
<script type="module" src="/js/charts-ui.js"></script>`,
    },
  ];
}
