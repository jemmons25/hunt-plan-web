// Planning tools (engine/tools/): verbatim-copy checks and parity with the mobile apps.
//
// 1. Source: every declaration in engine/tools/core.js, engine/tools/<state>-pack.js and engine/tools/app-format.js
//    must be the app's own text (app/App.js, states/<pack>/src/pack/*.js, app/src/core/format.js).
// 2. Behaviour: the app's own files run in a node:vm sandbox (its state pack modules with their real data/hunts.json,
//    plus App.js's tool functions extracted from App.js at test time). The website's engine/tools run on the website's
//    data (data/states/<state>/<newest year>.json HuntYear.details). Every tool is compared across all hunts and realistic
//    inputs; the target is 0 mismatches.
// The app repo is read-only (APP_REPO_DIR, else ../app-latest, ../app-ms, ../ORHUNTPLAN; see tests/app-checkout.mjs);
// the parity part is skipped when it is not found, and fails first with a clear message when the checkout is not at
// the commit data/app was synced from.
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, resolve, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { transformModule } from '../scripts/lib/pack-sandbox.mjs';
import { createTools, TOOLS, toolAppliesTo, toolByKey, TOOL_STATE_SLUGS } from '../engine/tools/index.js';
import { CORE_NAMES, CORE_PACK_NAMES } from '../engine/tools/core.js';
import { findAppCheckout } from './app-checkout.mjs';
import { applyWebsiteChanges } from './helpers/app-changes.mjs';
import { withPublished2026 } from '../engine/oregon.js';
import { dataYear } from '../src/data.mjs';
import { TOOL_RECORD_FIELDS, toolRecord } from '../engine/tools/fields.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(HERE, '..');
const APP = findAppCheckout(HERE, ['app/App.js', 'states/or/src/pack/rules.js']);
const APP_DIR = APP.dir;
const STATES = { oregon: 'or', idaho: 'id' };

// ---------------------------------------------------------------------------
// Declaration extraction (top-level `function NAME(` / `const NAME =` at column 0, to the matching close).
function stripLine(line) {
  let out = '';
  let q = null;
  for (let k = 0; k < line.length; k++) {
    const c = line[k];
    if (q) { if (c === '\\') { k++; continue; } if (c === q) q = null; continue; }
    if (c === '/' && line[k + 1] === '/') break;
    if (c === "'" || c === '"' || c === '`') { q = c; continue; }
    if (c === '/' && /[=(,:!&|?{};]\s*$/.test(out)) {
      let r = k + 1; let cls = false;
      for (; r < line.length; r++) { const d = line[r]; if (d === '\\') { r++; continue; } if (d === '[') cls = true; else if (d === ']') cls = false; else if (d === '/' && !cls) break; }
      k = r; continue;
    }
    out += c;
  }
  return out;
}
function topLevelDecls(src) {
  const lines = src.split('\n');
  const decls = new Map();
  for (let i = 0; i < lines.length; i++) {
    const m = /^(?:export\s+)?(?:(?:async\s+)?function\s+([\w$]+)\s*\(|(?:const|let)\s+([\w$]+)\s*=)/.exec(lines[i]);
    if (!m) continue;
    const name = m[1] || m[2];
    const isFn = !!m[1];
    let depth = 0; let started = false; let end = -1;
    for (let j = i; j < lines.length; j++) {
      for (const ch of stripLine(lines[j])) {
        if ('{(['.includes(ch)) { depth++; started = true; } else if ('})]'.includes(ch)) depth--;
      }
      if (started && depth <= 0) {
        if (isFn) { end = j; break; }
        if (/;\s*(\/\/.*)?$/.test(lines[j]) || /[}\]]\s*$/.test(lines[j])) { end = j; break; }
      }
      if (!started && !isFn && /;\s*$/.test(lines[j])) { end = j; break; }
    }
    if (end < 0) continue;
    if (!decls.has(name)) decls.set(name, lines.slice(i, end + 1).join('\n').replace(/^export\s+/, ''));
    i = end;
  }
  return decls;
}

// ---------------------------------------------------------------------------
describe('tools catalogue (no app repo needed)', () => {
  test('every tool names its states; points-only tools never apply to Idaho', () => {
    assert.ok(TOOLS.length >= 6);
    for (const t of TOOLS) {
      assert.ok(t.key && t.title && t.summary && t.app, t.key);
      assert.ok(t.states.every((s) => TOOL_STATE_SLUGS.includes(s)));
      if (t.pointsOnly) assert.equal(toolAppliesTo(t, 'idaho'), false, `${t.key} is points-only`);
    }
    assert.equal(toolByKey('nope'), null);
    assert.equal(createTools('montana', []), null);
  });

  test('tools on an empty hunt list never invent a hunt or a number', () => {
    for (const slug of TOOL_STATE_SLUGS) {
      const t = createTools(slug, []);
      assert.equal(t.drawOdds({ code: 'X1' }).found, false);
      assert.equal(t.seed({ code: 'X1' }).found, false);
      assert.equal(t.overlapPressure({ code: 'X1' }).found, false);
      assert.deepEqual(t.secondChoiceSearch({ species: 'Elk' }), []);
      assert.equal(t.targetHunt({ target: { huntNumber: 'X1' } }).found, false);
    }
  });

  test('the seed tool shows no applicant or point estimate for a hunt with no published count', () => {
    const src = readFileSync(join(WEB, 'engine/tools/oregon-pack.js'), 'utf8');
    assert.doesNotMatch(src, /applicants: \d|estimatedPoints: \d|legacyCode/);
    const t = createTools('oregon', [{ huntNumber: 'TC101', species: 'Pronghorn', huntName: 'Trout Creek', tagsAuthorized2026: 10 }]);
    const { result } = t.seed({ code: 'TC101', pointsAppliedWith: '5' });
    assert.equal(result.incomplete, true);
    assert.equal(result.applicants, null);
    assert.equal(result.applicantNote, 'No first-choice applicant count is loaded for this hunt yet.');
  });

  test('toolRecord keeps only the listed fields and never adds a value', () => {
    const r = toolRecord({ huntNumber: 'A', species: 'Elk', unlistedField: 1, tagsAuthorized2026: null });
    assert.deepEqual(Object.keys(r).sort(), ['huntNumber', 'species', 'tagsAuthorized2026'].filter((k) => TOOL_RECORD_FIELDS.includes(k)).sort());
    assert.equal(toolRecord(null), null);
  });
});

// ---------------------------------------------------------------------------
describe('verbatim copies of the app code', { skip: APP_DIR ? false : 'app repo not found (set APP_REPO_DIR)' }, () => {
  const read = (p) => readFileSync(join(APP_DIR, p), 'utf8');
  const mine = (p) => readFileSync(join(WEB, p), 'utf8');

  test('engine/tools/core.js: every declaration is App.js text', () => {
    const app = topLevelDecls(read('app/App.js'));
    const web = topLevelDecls(mine('engine/tools/core.js').replace(/^export function createCore\(pack, HUNTS\) \{$/m, ''));
    const diff = [];
    for (const name of CORE_NAMES) {
      if (!web.has(name)) diff.push(`${name}: missing in core.js`);
      else if (web.get(name) !== app.get(name)) diff.push(`${name}: differs from App.js`);
    }
    assert.deepEqual(diff, []);
    assert.ok(CORE_NAMES.length >= 100);
  });

  test('engine/tools/app-format.js is app/src/core/format.js', () => {
    const app = topLevelDecls(read('app/src/core/format.js'));
    const web = topLevelDecls(mine('engine/tools/app-format.js'));
    assert.deepEqual([...web.keys()].sort(), [...app.keys()].sort());
    for (const [k, v] of web) assert.equal(v, app.get(k), k);
  });

  for (const [slug, code] of Object.entries(STATES)) {
    test(`engine/tools/${slug}-pack.js: every declaration is the ${code} pack's text`, () => {
      const files = ['rules.js', 'species.js', 'identity.js', 'units.js', 'maps.js', 'data.js'].map((f) => topLevelDecls(code === 'or' && f === 'rules.js' ? applyWebsiteChanges(read(`states/${code}/src/pack/${f}`)) : read(`states/${code}/src/pack/${f}`)));
      const web = topLevelDecls(mine(`engine/tools/${slug}-pack.js`).replace(/^export function create\w+Pack\(huntsPayload\) \{$/m, ''));
      const diff = [];
      let n = 0;
      for (const [name, text] of web) {
        if (/^create\w+Pack$/.test(name)) continue;
        if (name === 'SEED_APPLICANT_ESTIMATES') { assert.equal(text, 'const SEED_APPLICANT_ESTIMATES = {};', 'no hand-made estimate in a public file'); continue; }
        const src = files.find((f) => f.has(name));
        if (!src) diff.push(`${name}: not in the app pack`);
        else if (src.get(name) !== text) diff.push(`${name}: differs from the app`);
        n++;
      }
      assert.deepEqual(diff, []);
      assert.ok(n > 30, `${n} declarations`);
    });
  }
});

// ---------------------------------------------------------------------------
// The app in a sandbox.

/** Load the app's state pack modules (and App.js tool functions) in one vm context. */
function appSandbox(code) {
  const ctx = vm.createContext({}, { codeGeneration: { strings: false, wasm: false } });
  const cache = new Map();
  const STUB = vm.runInContext('(() => { const s = new Proxy(function () {}, { get(t, k) { if (k === Symbol.toPrimitive) return () => ""; if (k === "__esModule") return false; return s; }, apply() { return undefined; }, construct() { return {}; } }); return s; })()', ctx);
  const helpers = vm.runInContext('({ def: (m) => (m && typeof m === "object" && "default" in m ? m.default : m), star: (t, m) => { for (const k of Object.keys(m || {})) if (k !== "default") t[k] = m[k]; }, json: (text) => JSON.parse(text) })', ctx);
  const resolveFile = (p) => [p, `${p}.js`, `${p}.json`, join(p, 'index.js')].find((t) => existsSync(t) && statSync(t).isFile()) || null;
  function load(abs) {
    if (cache.has(abs)) return cache.get(abs).exports;
    if (abs.endsWith('.json')) {
      const v = helpers.json(readFileSync(abs, 'utf8'));
      cache.set(abs, { exports: v });
      return v;
    }
    const module = vm.runInContext('({ exports: {} })', ctx);
    cache.set(abs, module);
    const req = (spec) => {
      if (!spec.startsWith('.')) return STUB;
      const target = resolve(dirname(abs), spec);
      if (/\.(png|jpe?g|gif|webp|svg|mp4|mov|mp3|ttf|otf|pdf)$/i.test(extname(target))) return vm.runInContext('({})', ctx);
      if (/purchases[^/]*\.json$/i.test(target)) return vm.runInContext('({})', ctx);
      const file = resolveFile(target);
      if (!file) throw new Error(`sandbox: cannot resolve ${spec} from ${abs}`);
      return load(file);
    };
    const fn = vm.compileFunction(transformModule(abs.endsWith('states/or/src/pack/rules.js') ? applyWebsiteChanges(readFileSync(abs, 'utf8')) : readFileSync(abs, 'utf8')), ['module', 'exports', 'require', '__req', '__default', '__star'], { parsingContext: ctx, filename: abs });
    fn(module, module.exports, req, req, helpers.def, helpers.star);
    return module.exports;
  }
  const P = (f) => join(APP_DIR, `states/${code}/src/pack/${f}`);
  const pack = vm.runInContext('({})', ctx);
  for (const f of ['data.js', 'identity.js', 'species.js', 'rules.js', 'units.js', 'maps.js']) helpers.star(pack, load(P(f)));
  // The website leaves out the app's hand-made applicant and point estimates (engine/tools/oregon-pack.js), so the app is
  // compared without them.
  for (const k of Object.keys(pack.SEED_APPLICANT_ESTIMATES || {})) delete pack.SEED_APPLICANT_ESTIMATES[k];
  helpers.star(pack, load(join(APP_DIR, 'app/src/core/format.js')));
  // Both sides read ODFW's published 2026 results where the record holds them (engine/oregon.js withPublished2026).
  if (code === 'or') for (const h of pack.HUNTS) Object.assign(h, withPublished2026(h));
  // App.js: the same declarations core.js copies, taken from App.js itself.
  const app = topLevelDecls(readFileSync(join(APP_DIR, 'app/App.js'), 'utf8'));
  const body = CORE_NAMES.map((n) => {
    if (!app.has(n)) throw new Error(`App.js has no ${n}`);
    return app.get(n);
  }).join('\n\n');
  const factory = vm.runInContext(`(function (pack, HUNTS) { const { ${CORE_PACK_NAMES.join(', ')} } = pack;\n${body}\nreturn { ${CORE_NAMES.join(', ')} }; })`, ctx, { filename: 'App.js (extracted)' });
  const core = factory(pack, pack.HUNTS);
  const stringify = vm.runInContext(`(function (v) { return JSON.stringify(v, ${REPLACER_SRC}); })`, ctx);
  return { pack, core, stringify, ctx };
}

// Hunt records become "H:<huntNumber>" so two copies of the same hunt compare equal; functions are dropped.
const REPLACER_SRC = `function (k, x) { if (typeof x === 'function') return undefined; if (x && typeof x === 'object' && !Array.isArray(x) && 'huntNumber' in x && 'species' in x && ('huntName' in x || 'weaponType' in x)) return 'H:' + x.huntNumber; if (typeof x === 'number' && !Number.isFinite(x)) return 'NUM:' + String(x); return x; }`;
// eslint-disable-next-line no-new-func
const webStringify = (v) => JSON.stringify(v, vm.runInNewContext(`(${REPLACER_SRC})`));

function webRecords(slug) {
  return JSON.parse(readFileSync(join(WEB, `data/states/${slug}/${dataYear(slug)}.json`), 'utf8')).hunts.map((h) => h.details);
}

/** Realistic parties: one adult, a party of mixed points, and a youth with mentor points. */
function parties(pack, slug) {
  const keys = Object.values(pack.POINT_KEYS);
  const mk = (name, pts, extra = {}) => ({ ...pack.makeHunter(1), id: name, name, selected: true, points: Object.fromEntries(keys.map((k) => [k, String(pts)])), ...extra });
  if (slug === 'idaho') return [[mk('Pat', 0)], [mk('Pat', 0), mk('Sam', 0, { weaponPreferences: ['Archery'] })]];
  return [
    [mk('Pat', 0)],
    [mk('Pat', 4)],
    [mk('Pat', 9), mk('Sam', 6)],
    [mk('Pat', 16)],
    [mk('Kid', 2, { youthHunter: true, age: '12', mentorPoints: '3' }), mk('Dad', 7)],
    [mk('Pat', 12, { weaponPreferences: ['Archery'] })],
  ];
}

describe('parity with the mobile apps: planning tools', { skip: APP_DIR ? false : 'app repo not found (set APP_REPO_DIR)' }, () => {
  test('the app checkout is the commit the website data was synced from', () => {
    assert.ok(!APP.stale, APP.message);
  });

  const ctx = {};
  before(() => {
    for (const [slug, code] of Object.entries(STATES)) {
      const app = appSandbox(code);
      const records = webRecords(slug);
      const web = createTools(slug, records);
      ctx[slug] = { app, web, records };
    }
  });

  function compare(slug, label, items, appFn, webFn) {
    const { app } = ctx[slug];
    let checks = 0;
    const mismatches = [];
    for (const item of items) {
      checks++;
      let a; let w;
      try { a = app.stringify(appFn(item)); } catch (e) { a = `THROW ${e.message}`; }
      try { w = webStringify(webFn(item)); } catch (e) { w = `THROW ${e.message}`; }
      if (a !== w) mismatches.push({ label, item: typeof item === 'object' ? webStringify(item).slice(0, 200) : item, app: String(a).slice(0, 300), web: String(w).slice(0, 300) });
    }
    console.log(`# ${slug} ${label}: ${checks} checks, ${mismatches.length} mismatches`);
    return { checks, mismatches };
  }

  for (const slug of Object.keys(STATES)) {
    test(`${slug}: the website builds the app's hunt list (same hunts, same order, same records)`, () => {
      const { app, web } = ctx[slug];
      assert.equal(app.stringify(Array.from(app.pack.HUNTS, (h) => String(h.huntNumber))), webStringify(web.HUNTS.map((h) => String(h.huntNumber))));
      // record content: every app field is the website's value; the website only adds its sync fields
      const DROPPED = new Set(['searchBlob', 'legacySearchText']);
      const ADDED = new Set(['drawOddsFiles', 'countsFrom', 'recapVideoKey', 'shownInApp']);
      const bad = [];
      web.HUNTS.forEach((h, i) => {
        const a = app.pack.HUNTS[i];
        for (const k of Object.keys(a)) if (!DROPPED.has(k) && JSON.stringify(a[k]) !== JSON.stringify(h[k])) bad.push(`${h.huntNumber}.${k}`);
        for (const k of Object.keys(h)) if (!(k in a) && !ADDED.has(k)) bad.push(`${h.huntNumber}.${k} (extra)`);
      });
      assert.deepEqual(bad.slice(0, 5), []);
    });

    test(`${slug}: pack functions per hunt (draw chance, strategy path, second choice, seed, years to draw)`, () => {
      const { app, web } = ctx[slug];
      const A = app.pack; const W = web.pack;
      const codes = Array.from(A.HUNTS, (h) => String(h.huntNumber));
      const items = [];
      const pts = slug === 'idaho' ? [0] : [0, 1, 3, 5, 8, 12, 16, 20, 25];
      for (const c of codes) for (const p of pts) items.push({ c, p });
      const fA = (c) => A.findHuntForSeedCalculator(c);
      const fW = (c) => W.findHuntForSeedCalculator(c);
      const per = (h, p, P, R) => [
        P.drawChanceNumber(h, p), P.drawChanceLabelForHunt(h, p, R), P.strategyMilestoneForHunt(h, p, R), P.estimateDrawForHuntWithPoints(h, p, 2027),
        P.secondChoiceChanceNumber(h), P.isSecondChoiceViable(h), P.secondChoiceSummaryText(h), P.secondChoiceOutlookLabel(h), P.secondChoiceOutlookDetail(h),
        P.getCurrentDrawLevel(h), P.getPointCreepValue(h), P.combinedDrawChanceLabel(h, h, p), P.plannerHuntPlainDescription(h), P.terrainStyleForHunt(h),
        P.targetPointsDisplay(h, R), P.randomOddsSummaryForHunt(h, R), P.planningOddsForResidency(h, p, R), P.isBigThreeElkHunt(h),
        P.calculateSeedResult(h, { pointsAppliedWith: String(p), seedNumber: '5418307', applicationNumber: String(5418307 + p * 1311), distanceAbove: '' }),
        P.calculateSeedResult(h, { pointsAppliedWith: '', seedNumber: '', applicationNumber: '', distanceAbove: String(p * 25000) }),
      ];
      const results = [];
      for (const R of ['Resident', 'Nonresident']) {
        results.push(compare(slug, `per-hunt ${R}`, items, ({ c, p }) => per(fA(c), p, A, R), ({ c, p }) => per(fW(c), p, W, R)));
      }
      const mm = results.flatMap((r) => r.mismatches);
      assert.deepEqual(mm.slice(0, 3), []);
    });

    test(`${slug}: party tools (draw odds checker, combined odds, target hunts, better path options)`, () => {
      const { app, web } = ctx[slug];
      const A = app.pack; const W = web.pack;
      const codes = Array.from(A.HUNTS, (h) => String(h.huntNumber));
      const groups = parties(W, slug);
      const items = [];
      for (const c of codes) groups.forEach((g, gi) => items.push({ c, gi, year: gi % 2 ? '2029' : '2027' }));
      const names = (g) => g.filter((h) => h.selected).map((h) => h.name || 'Unnamed Hunter');
      const run = (P, C, { c, gi, year }) => {
        const hunters = groups[gi];
        const h = P.findHuntForSeedCalculator(c);
        const sel = names(hunters);
        const pts = P.effectivePointsForHunt(h, hunters, sel, year, year);
        const target = { ...h, selectedHunters: sel };
        return [
          pts, P.drawChanceNumber(h, pts), P.strategyMilestoneForHunt(h, pts, 'Resident').summary,
          C.combinedDrawChanceText(h.huntNumber, h.huntNumber, h.species, hunters, sel, year, year, false),
          C.plainEnglishDrawNote(h, pts, 'Resident'), C.plainEnglishDrawNote(h, pts, 'Nonresident'),
          P.calculateTargetDrawYear(P.getCanonicalHunt(target), hunters, target, year),
          P.mentorUseDecisionForDraw(h, hunters, sel, year, 2027, 90), C.youthMentorStrategyNote(h, hunters, sel, year, 2027, 90),
          P.getSelectedHunterObjects(hunters, sel).map((x) => C.formatHunterPointsLine(x, h.species, year, year)),
        ];
      };
      const r1 = compare(slug, 'party per hunt', items, (it) => run(A, app.core, it), (it) => run(W, web.core, it));
      // Better Path Options scans the whole list per call: every hunt for one party, a sample for the others.
      const bItems = [];
      for (const c of codes) bItems.push({ c, gi: slug === 'idaho' ? 0 : 2 });
      codes.filter((_, i) => i % 9 === 0).forEach((c) => groups.forEach((_, gi) => bItems.push({ c, gi })));
      const better = (P, C, { c, gi }) => { const h = P.findHuntForSeedCalculator(c); const t = { ...h, selectedHunters: names(groups[gi]) }; return C.findBetterPathOptions(P.getCanonicalHunt(t), groups[gi], t, '2027'); };
      const r2 = compare(slug, 'better path options', bItems, (it) => better(A, app.core, it), (it) => better(W, web.core, it));
      assert.deepEqual([...r1.mismatches, ...r2.mismatches].slice(0, 3), []);
    });

    test(`${slug}: website tool functions equal the app screens (resident), and nonresident never reads the resident table`, () => {
      const { app, web } = ctx[slug];
      const A = app.pack; const C = app.core;
      const codes = Array.from(A.HUNTS, (h) => String(h.huntNumber));
      const groups = parties(web.pack, slug);
      const mm = [];
      let n = 0;
      for (const c of codes) {
        groups.forEach((hunters, gi) => {
          n++;
          const year = gi % 2 ? '2028' : '2027';
          const w = web.drawOdds({ code: c, hunters, year, residency: 'Resident' });
          const h = A.findHuntForSeedCalculator(c);
          const sel = hunters.filter((x) => x.selected).map((x) => x.name || 'Unnamed Hunter');
          const pts = A.effectivePointsForHunt(h, hunters, sel, year, year);
          const expect = [pts, A.formatChance(A.drawChanceNumber(h, pts)), A.strategyMilestoneForHunt(h, pts, 'Resident').summary,
            A.isSecondChoiceViable(h) ? A.formatChance(A.secondChoiceChanceNumber(h)) : 'Not a true second-choice leftover',
            C.combinedDrawChanceText(h.huntNumber, h.huntNumber, h.species, hunters, sel, year, year, false)];
          const got = [w.points, w.firstText, w.path.summary, w.secondText, w.combinedText];
          if (app.stringify(expect) !== webStringify(got)) mm.push({ c, gi, expect, got });
          // resident combinedText helper reproduces App.js combinedDrawChanceText exactly
          const helper = web.combinedText(web.findHunt(c), web.findHunt(c), web.pack.effectivePointsForHuntWithMentorFlag(web.findHunt(c), hunters, sel, year, year, false), 'Resident');
          if (helper !== w.combinedText) mm.push({ c, gi, why: 'combinedText helper', helper, got: w.combinedText });
          // nonresident: the app's own nonresident table
          const nr = web.drawOdds({ code: c, hunters, year, residency: 'Nonresident' });
          const label = A.planningOddsForResidency(h, slug === 'idaho' ? 0 : pts, 'Nonresident').label;
          const num = label === 'GEN' ? 100 : (Number.isFinite(Number(String(label).replace('%', ''))) ? Number(String(label).replace('%', '')) : null);
          if (webStringify(nr.firstChance) !== app.stringify(num)) mm.push({ c, gi, why: 'nonresident first chance', label, got: nr.firstChance });
        });
      }
      console.log(`# ${slug} draw-odds tool: ${n} checks, ${mm.length} mismatches`);
      assert.deepEqual(mm.slice(0, 3), []);
    });

    test(`${slug}: overlapping pressure and second-choice search for every hunt / species`, () => {
      const { app, web } = ctx[slug];
      const A = app.pack;
      const codes = Array.from(A.HUNTS, (h) => String(h.huntNumber));
      const r1 = compare(slug, 'overlap pressure', codes,
        (c) => { const rows = app.core.getOverlapPressureHunts(A.findHuntForSeedCalculator(c)); return [rows, rows.reduce((s, r) => s + app.core.tagsValue(app.core.currentTags(r.hunt)), 0), app.core.getRelatedHunts(A.findHuntForSeedCalculator(c))]; },
        (c) => { const rows = web.core.getOverlapPressureHunts(web.findHunt(c)); return [rows, rows.reduce((s, r) => s + web.core.tagsValue(web.core.currentTags(r.hunt)), 0), web.core.getRelatedHunts(web.findHunt(c))]; });
      // second-choice search: the app screen's filter + sort, per species × weapon × query
      const items = [];
      for (const species of A.SPECIES) for (const weapon of [['All'], ['Archery'], ['Rifle', 'Muzzleloader']]) for (const query of ['', 'cr', 'unit', String(codes[0]).slice(0, 2)]) items.push({ species, weapon, query });
      const appSecond = ({ species, weapon, query }) => {
        const queryText = String(query || '').trim().toLowerCase();
        const queryCompact = app.core.normalizeSearchCode(queryText);
        return A.HUNTS.filter((hunt) => hunt.species === species)
          // The app screen passes hunt.weaponType here, which matches no hunt; the web tool passes the hunt (see secondChoiceSearch).
          .filter((hunt) => app.core.weaponMatches(hunt, weapon))
          .filter((hunt) => A.isSecondChoiceViable(hunt))
          .filter((hunt) => !app.core.isAiExcludedHunt(hunt, []))
          .filter((hunt) => {
            if (!queryText && !queryCompact) return true;
            const haystack = [hunt.huntNumber, hunt.unitName, hunt.huntArea, hunt.huntName, hunt.travelManagementArea, hunt.tmaAreaNames].filter(Boolean).join(' ').toLowerCase();
            return haystack.includes(queryText) || (queryCompact && app.core.normalizeSearchCode(haystack).includes(queryCompact));
          })
          .sort((a, b) => A.secondChoiceChanceNumber(b) - A.secondChoiceChanceNumber(a) || String(a.huntNumber).localeCompare(String(b.huntNumber), undefined, { numeric: true }))
          .slice(0, 100).map((h) => [h, A.formatChance(A.secondChoiceChanceNumber(h))]);
      };
      const r2 = compare(slug, 'second-choice search', items, appSecond, (it) => web.secondChoiceSearch({ ...it, hunters: [] }).map((r) => [r.hunt, r.chanceText]));
      assert.deepEqual([...r1.mismatches, ...r2.mismatches].slice(0, 3), []);
    });

    test(`${slug}: My Hunt Plan advisor (buildAiPlanRows) for realistic parties and answers`, () => {
      const { app, web } = ctx[slug];
      const A = app.pack; const C = app.core;
      const groups = parties(web.pack, slug);
      const answersList = [
        {},
        { strategy: ['Trophy Hunt'], hunterType: ['Trophy Hunter'] },
        { strategy: ['Draw ASAP'], hunterType: ['Meat Hunter'], seasonStyle: ['Early (Aug-Sept)'] },
        { strategy: ['Annual Hunter'], pointStrategy: ['Hunt second choice while building'], huntStyle: ['More glassing / visibility'] },
        { strategy: ['Balanced 10-Year'], hunterType: ['Family Hunter'], includedSpecies: [A.AI_SPECIES_PLAN_OPTIONS[0], A.AI_SPECIES_PLAN_OPTIONS[1]] },
        { strategy: ['Youth Priority'], hunterType: ['Opportunist'], locationStyle: ['Go anywhere for best hunt'] },
      ];
      const items = [];
      answersList.forEach((answers, ai) => {
        const gi = ai % groups.length;
        const includedOne = A.AI_SPECIES_PLAN_OPTIONS[ai % A.AI_SPECIES_PLAN_OPTIONS.length];
        items.push({ gi, answers: ai === 0 ? answers : { includedSpecies: [includedOne], ...answers }, planLength: ai === 4 ? '10 years' : '5 years', weapon: ai === 3 ? ['Archery'] : ['All'], extra: ai === 1 ? { refreshOffsets: { [`2028-${includedOne}`]: 2 }, lockedStrategyYears: { [`2027-${includedOne}`]: true } } : {} });
      });
      const run = (P, Core, it, tools) => {
        const hunters = groups[it.gi];
        // App.js renderAiHuntPlanner's aiPrefs, written out from the app screen
        const pick = (group, options) => { const cur = Array.isArray(it.answers[group]) ? it.answers[group].filter((x) => options.includes(x)) : []; return cur.length ? cur : options; };
        const prefs = {
          pointStrategy: pick('pointStrategy', Core.AI_POINT_STRATEGIES), groupStyle: pick('groupStyle', Core.AI_GROUP_STYLES), huntStyle: pick('huntStyle', Core.AI_HUNT_STYLES),
          locationStyle: pick('locationStyle', Core.AI_LOCATION_STYLES), season: pick('seasonStyle', Core.AI_SEASON_STYLES), certainty: 'Conservative 90%+', bagFilter: ['All'],
          strategy: pick('strategy', Core.AI_STRATEGIES), hunterType: pick('hunterType', Core.AI_HUNTER_TYPES), includedSpecies: pick('includedSpecies', P.AI_SPECIES_PLAN_OPTIONS),
          coordinateSpecies: true, maxControlledHuntsPerYear: 1, refreshOffsets: it.extra.refreshOffsets || {}, yearHunterSelections: {},
          weights: { drawOdds: 7, pointUse: 6, groupStrategy: 5, huntStyle: 5, seasonPref: 5 }, lockedApplications: [], lockedStrategyYears: it.extra.lockedStrategyYears || {}, rejectedHuntKeys: {},
        };
        if (tools) return tools.myHuntPlan({ hunters, planLength: it.planLength, year: '2027', weapon: it.weapon, answers: it.answers, includeYouthHunts: true, ...it.extra }).rows;
        return Core.buildAiPlanRows({ hunters, targetHunts: [], planLength: it.planLength, strategy: prefs.strategy[0], selectedSpecies: 'Elk', selectedWeapon: it.weapon, currentYear: '2027', prefs });
      };
      const r = compare(slug, 'my hunt plan', items, (it) => run(A, C, it, null), (it) => run(web.pack, web.core, it, web));
      assert.deepEqual(r.mismatches.slice(0, 2), []);
    });

    test(`${slug}: tool records (engine/tools/fields.js) give the same tool results as full records`, () => {
      const { web, records } = ctx[slug];
      const slim = createTools(slug, records.map(toolRecord));
      const groups = parties(web.pack, slug);
      const codes = records.map((r) => String(r.huntNumber));
      const mm = [];
      codes.forEach((c, i) => {
        const hunters = groups[i % groups.length];
        for (const residency of ['Resident', 'Nonresident']) {
          const a = webStringify([web.drawOdds({ code: c, hunters, residency }), web.seed({ code: c, pointsAppliedWith: '6', distanceAbove: '90000' }).result, web.targetHunt({ target: { huntNumber: c, selectedHunters: hunters.map((h) => h.name) }, hunters }), web.overlapPressure({ code: c, residency }).rows]);
          const b = webStringify([slim.drawOdds({ code: c, hunters, residency }), slim.seed({ code: c, pointsAppliedWith: '6', distanceAbove: '90000' }).result, slim.targetHunt({ target: { huntNumber: c, selectedHunters: hunters.map((h) => h.name) }, hunters }), slim.overlapPressure({ code: c, residency }).rows]);
          if (a !== b) mm.push({ c, residency });
        }
      });
      const plan = (t) => webStringify(t.myHuntPlan({ hunters: groups[0], answers: { strategy: ['Balanced 5-Year'] } }).rows);
      if (plan(web) !== plan(slim)) mm.push({ why: 'my hunt plan' });
      console.log(`# ${slug} tool records: ${codes.length * 2 + 1} checks, ${mm.length} mismatches`);
      assert.deepEqual(mm.slice(0, 3), []);
    });
  }

  test('Idaho: points-only tools give the Idaho app\'s own "not available" wording, never points', () => {
    const { web } = ctx.idaho;
    const c = String(web.HUNTS.find((h) => !h.isGeneral).huntNumber);
    const s = web.seed({ code: c, pointsAppliedWith: '5' });
    assert.equal(s.available, false);
    assert.equal(s.result.incomplete, true);
    assert.match(s.result.applicantNote, /Not available in Idaho/);
    const t = web.targetHunt({ target: { huntNumber: c, selectedHunters: [] }, hunters: [] });
    assert.equal(t.calc.estimatedDrawYear, 'Not used in Idaho: no points');
    assert.deepEqual(t.better, []);
    const d = web.drawOdds({ code: c, hunters: parties(web.pack, 'idaho')[0] });
    assert.equal(d.points, 0);
  });
});
