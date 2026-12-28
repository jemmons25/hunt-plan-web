// Engine unit tests. All hunt data used here is SYNTHETIC fixture data from
// tests/fixtures/engine/ (hunt codes FIXTURE-###) — never real hunts.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { getAdapter, listAdapters, buildMultiStatePlan } from '../engine/index.js';
import {
  computeOdds,
  oddsFromCounts,
  classifyByOdds,
  findOverlaps,
  findOverlapsDetailed,
  rankHunts,
  cumulativeOdds,
  residencyOf,
  strategyCategory,
  latestByHuntKey,
  yearRange,
  ODDS_THRESHOLDS,
} from '../engine/common.js';
import { targetPoints, OREGON_RULES, pointsFor } from '../engine/oregon.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/engine/${name}.json`, import.meta.url), 'utf8')).hunts;
const OR = load('oregon');
const ID = load('idaho');
const NM = load('new-mexico');
const byCode = (list, code) => list.find((h) => h.huntCode === code);

const resident = (points = {}) => ({ residency: 'resident', points });
const nonresident = (points = {}) => ({ residency: 'nonresident', points });

/** Recursively assert that no key named "points"/"pointsAfter" appears. */
function assertNoPoints(value, path = '$') {
  if (Array.isArray(value)) return value.forEach((v, i) => assertNoPoints(v, `${path}[${i}]`));
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      assert.ok(k !== 'points' && k !== 'pointsAfter', `unexpected points at ${path}.${k}`);
      assertNoPoints(v, `${path}.${k}`);
    }
  }
}

describe('common', () => {
  test('oddsFromCounts handles null, zero and caps at 1', () => {
    assert.equal(oddsFromCounts(10, 100), 0.1);
    assert.equal(oddsFromCounts(null, 100), null);
    assert.equal(oddsFromCounts(10, 0), null);
    assert.equal(oddsFromCounts(10, null), null);
    assert.equal(oddsFromCounts(300, 100), 1);
  });

  test('computeOdds prefers residency split, falls back to pooled, labels basis', () => {
    const h = byCode(ID, 'FIXTURE-101');
    const r = computeOdds(h, 'resident');
    assert.equal(r.odds, 0.75);
    assert.equal(r.confidence, 'historical');
    assert.match(r.basis, /resident/);
    const pooled = computeOdds(byCode(ID, 'FIXTURE-103'), 'nonresident');
    assert.equal(pooled.odds, 0.25);
    assert.match(pooled.basis, /pooled/);
  });

  test('computeOdds returns insufficient-data for missing/zero data and missing residency', () => {
    for (const [h, res] of [[byCode(ID, 'FIXTURE-104'), 'resident'], [byCode(NM, 'FIXTURE-204'), 'resident'], [byCode(ID, 'FIXTURE-101'), null]]) {
      const r = computeOdds(h, res);
      assert.equal(r.odds, null);
      assert.equal(r.confidence, 'insufficient-data');
      assert.ok(r.basis.length > 0);
    }
    const residentOnly = byCode(OR, 'FIXTURE-005');
    assert.equal(computeOdds(residentOnly, 'nonresident').confidence, 'insufficient-data');
  });

  test('classifyByOdds uses documented thresholds', () => {
    assert.equal(classifyByOdds(ODDS_THRESHOLDS.REALISTIC), 'realistic');
    assert.equal(classifyByOdds(ODDS_THRESHOLDS.STRETCH), 'stretch');
    assert.equal(classifyByOdds(0.01), 'long-shot');
    assert.equal(classifyByOdds(null), 'unknown');
  });

  test('residencyOf supports string and per-state object', () => {
    assert.equal(residencyOf({ residency: 'resident' }), 'resident');
    assert.equal(residencyOf({ residency: { idaho: 'nonresident' } }, 'idaho'), 'nonresident');
    assert.equal(residencyOf({ residency: 'alien' }), null);
  });

  test('findOverlaps detects season overlap and skips undated hunts', () => {
    const ov = findOverlaps([byCode(OR, 'FIXTURE-001'), byCode(OR, 'FIXTURE-002'), byCode(OR, 'FIXTURE-004'), byCode(OR, 'FIXTURE-005')]);
    const pairs = ov.map((o) => [o.a, o.b].sort().join('|')).sort();
    assert.deepEqual(pairs, ['oregon-2025-FIXTURE-001|oregon-2025-FIXTURE-004', 'oregon-2025-FIXTURE-002|oregon-2025-FIXTURE-004']);
    const o14 = ov.find((o) => o.a.endsWith('001') || o.b.endsWith('001'));
    assert.equal(o14.overlapStart, '2025-10-25');
    assert.equal(o14.overlapEnd, '2025-11-02');
    assert.equal(o14.days, 9);
    const det = findOverlapsDetailed([byCode(OR, 'FIXTURE-005'), byCode(OR, 'FIXTURE-001')]);
    assert.deepEqual(det.undated, ['oregon-2025-FIXTURE-005']);
    assert.equal(det.overlaps.length, 0);
  });

  test('findOverlaps ignoreYear compares calendar dates across data years and wraps New Year', () => {
    const a = { id: 'A', seasonStart: '2024-10-01', seasonEnd: '2024-10-10' };
    const b = { id: 'B', seasonStart: '2025-10-05', seasonEnd: '2025-10-20' };
    assert.equal(findOverlaps([a, b]).length, 0);
    assert.equal(findOverlaps([a, b], { ignoreYear: true }).length, 1);
    const winter = { id: 'W', seasonStart: '2025-12-20', seasonEnd: '2026-01-10' };
    const jan = { id: 'J', seasonStart: '2025-01-05', seasonEnd: '2025-01-15' };
    assert.equal(findOverlaps([winter, jan], { ignoreYear: true }).length, 1);
  });

  test('rankHunts orders by classification then odds, not percentage only', () => {
    const ranked = rankHunts(OR, resident({ elk: 5 }), getAdapter('oregon'));
    assert.deepEqual(ranked.map((r) => r.classification), ['realistic', 'stretch', 'long-shot', 'long-shot', 'unknown']);
    assert.equal(ranked[0].huntId, 'oregon-2025-FIXTURE-002');
  });

  test('cumulativeOdds, strategyCategory, latestByHuntKey, yearRange', () => {
    assert.equal(cumulativeOdds(0.5, 2), 0.75);
    assert.equal(cumulativeOdds(null, 5), null);
    assert.equal(strategyCategory('realistic', { odds: 0.9 }), 'likely');
    assert.equal(strategyCategory('realistic', { odds: 0.6, annual: true }), 'annual-opportunity');
    assert.equal(strategyCategory('build'), 'build-points');
    assert.equal(strategyCategory('unknown'), 'unknown');
    const older = { ...byCode(ID, 'FIXTURE-101'), year: 2024, id: 'old' };
    assert.equal(latestByHuntKey([older, byCode(ID, 'FIXTURE-101')]).length, 1);
    assert.equal(latestByHuntKey([older, byCode(ID, 'FIXTURE-101')])[0].year, 2025);
    assert.deepEqual(yearRange(2026, 3), [2026, 2027, 2028]);
  });
});

describe('registry', () => {
  test('getAdapter / listAdapters', () => {
    assert.equal(getAdapter('oregon').state, 'oregon');
    assert.equal(getAdapter('New Mexico').state, 'new-mexico');
    assert.equal(getAdapter('montana'), null);
    assert.equal(getAdapter(undefined), null);
    assert.deepEqual(listAdapters().map((a) => a.state), ['oregon', 'idaho', 'new-mexico']);
    for (const a of listAdapters()) {
      for (const fn of ['drawOdds', 'classify', 'recommend', 'projectYears']) assert.equal(typeof a[fn], 'function');
    }
    assert.equal(getAdapter('oregon').hasPoints, true);
    assert.equal(getAdapter('idaho').hasPoints, false);
    assert.equal(getAdapter('new-mexico').hasPoints, false);
    assert.equal(getAdapter('new-mexico').maxChoices, 3);
  });
});

describe('oregon', () => {
  const or = getAdapter('oregon');

  test('rule constants are documented and sum to 1', () => {
    assert.equal(OREGON_RULES.pointPoolShare + OREGON_RULES.randomPoolShare, 1);
    assert.equal(OREGON_RULES.pointPoolShare, 0.75);
  });

  test('classify by pointsDrawn: realistic / stretch / build / long-shot', () => {
    const h = byCode(OR, 'FIXTURE-001'); // resident 4–6, nonresident 8–10
    assert.equal(or.classify(h, resident({ elk: 6 })), 'realistic');
    assert.equal(or.classify(h, resident({ Elk: 7 })), 'realistic');
    assert.equal(or.classify(h, resident({ elk: 4 })), 'stretch');
    assert.equal(or.classify(h, resident({ elk: 1 })), 'build');
    assert.equal(or.classify(h, resident({})), 'long-shot');
    assert.equal(or.classify(h, nonresident({ elk: 8 })), 'stretch');
    assert.equal(or.classify(h, { residency: 'resident', points: { oregon: { elk: 6 } } }), 'realistic');
  });

  test('premium hunts are always long-shot, regardless of points', () => {
    const p = byCode(OR, 'FIXTURE-004');
    assert.equal(or.classify(p, resident({ elk: 99 })), 'long-shot');
    assert.equal(or.classify(p, resident()), 'long-shot');
    const d = or.drawOdds(p, resident());
    assert.equal(d.odds, 0.0025);
    assert.match(d.basis, /Premium/);
  });

  test('no points-drawn data and no counts → unknown + insufficient-data', () => {
    const h = byCode(OR, 'FIXTURE-005');
    assert.equal(or.classify(h, resident({ pronghorn: 3 })), 'unknown');
    assert.equal(or.drawOdds(h, resident()).confidence, 'insufficient-data');
    assert.equal(targetPoints(h, 'resident').points, null);
    // nonresident pointsDrawn null → falls back to historical rate
    assert.equal(or.classify(byCode(OR, 'FIXTURE-003'), nonresident({ deer: 0 })), 'long-shot');
  });

  test('targetPoints uses historical max by residency', () => {
    const t = targetPoints(byCode(OR, 'FIXTURE-001'), 'nonresident');
    assert.deepEqual([t.points, t.min, t.max, t.year, t.confidence], [10, 8, 10, 2025, 'historical']);
    assert.equal(targetPoints(byCode(OR, 'FIXTURE-004'), 'resident').points, null);
  });

  test('recommend: first choice uses points, second only where tags are left after first choices, premium as long-shot', () => {
    const roles = (list) => Object.fromEntries(or.recommend(list, resident({ elk: 5 }), {}).choices.map((c) => [c.role, c.huntId]));
    const plain = roles(OR);
    assert.equal(plain.first, 'oregon-2025-FIXTURE-001');
    assert.equal(plain.second, undefined, 'good odds as a first choice say nothing about a second choice');
    assert.equal(plain['long-shot'], 'oregon-2025-FIXTURE-004');
    const elk = byCode(OR, 'FIXTURE-001').species;
    const with2 = (extra) => OR.map((h) => (h.huntCode === 'FIXTURE-002' ? { ...h, species: elk, ...extra } : h));
    assert.equal(roles(with2({ secondChoicePct: 80 })).second, 'oregon-2025-FIXTURE-002');
    assert.equal(roles(with2({ secondChoicePct: 0 })).second, undefined);
    assert.equal(roles(with2({ secondChoicePct: 80, species: 'Pronghorn' })).second, undefined, 'all choices on one application are one species');
    assert.ok(or.recommend(OR, resident({ elk: 5 }), {}).notes.some((n) => /verify/i.test(n)));
  });

  test('recommend honours a target hunt and species goals', () => {
    const rec = or.recommend(OR, resident({ deer: 2 }), { targetHuntIds: ['oregon-2025-FIXTURE-003'], species: ['deer'] });
    assert.equal(rec.choices[0].huntId, 'oregon-2025-FIXTURE-003');
    assert.equal(rec.choices[0].role, 'first');
    assert.ok(rec.choices.every((c) => c.huntId === 'oregon-2025-FIXTURE-003'));
  });

  test('projectYears: build → apply → burn with +1 per year and reset after draw', () => {
    const p = or.projectYears(resident({ elk: 2 }), { startYear: 2026, target: byCode(OR, 'FIXTURE-001') }, 6);
    assert.deepEqual(p.map((x) => x.year), [2026, 2027, 2028, 2029, 2030, 2031]);
    assert.deepEqual(p.map((x) => x.action), ['build', 'build', 'apply', 'apply', 'burn', 'build']);
    assert.deepEqual(p.map((x) => x.points), [2, 3, 4, 5, 6, 0]);
    assert.equal(p[4].pointsAfter, 0);
    assert.equal(p[4].huntId, 'oregon-2025-FIXTURE-001');
  });

  test('projectYears: user overrides and no-target / no-data cases', () => {
    const p = or.projectYears(resident({ elk: 6 }), { startYear: 2026, target: byCode(OR, 'FIXTURE-001'), actions: { 2026: 'build' } }, 2);
    assert.deepEqual(p.map((x) => x.action), ['build', 'burn']);
    assert.deepEqual(p.map((x) => x.points), [6, 7]);
    const none = or.projectYears(resident(), { startYear: 2026, species: 'elk' }, 3);
    assert.deepEqual(none.map((x) => [x.action, x.points]), [['build', 0], ['build', 1], ['build', 2]]);
    const nd = or.projectYears(resident(), { startYear: 2026, target: byCode(OR, 'FIXTURE-005') }, 1);
    assert.equal(nd[0].action, 'apply');
    assert.match(nd[0].note, /Insufficient/);
    assert.equal(or.projectYears(resident(), { startYear: 2026 }).length, 5);
  });

  test('pointsFor floors and ignores non-numbers', () => {
    assert.equal(pointsFor({ points: { elk: 3.7 } }, 'Elk'), 3);
    assert.equal(pointsFor({ points: { elk: 'x' } }, 'elk'), 0);
  });
});

describe('idaho', () => {
  const id = getAdapter('idaho');

  test('odds and classification from tags/applicants; zero applicants → unknown', () => {
    assert.equal(id.drawOdds(byCode(ID, 'FIXTURE-101'), resident()).odds, 0.75);
    assert.equal(id.classify(byCode(ID, 'FIXTURE-101'), resident()), 'realistic');
    assert.equal(id.classify(byCode(ID, 'FIXTURE-102'), resident()), 'long-shot');
    assert.equal(id.classify(byCode(ID, 'FIXTURE-103'), resident()), 'stretch');
    assert.equal(id.classify(byCode(ID, 'FIXTURE-104'), resident()), 'unknown');
    assert.equal(id.drawOdds(byCode(ID, 'FIXTURE-104'), resident()).confidence, 'insufficient-data');
  });

  test('points held by the hunter never change Idaho results', () => {
    for (const h of ID) {
      assert.deepEqual(id.drawOdds(h, resident({ elk: 20 })), id.drawOdds(h, resident()));
      assert.equal(id.classify(h, resident({ elk: 20 })), id.classify(h, resident()));
      assert.notEqual(id.classify(h, resident({ elk: 20 })), 'build');
    }
  });

  test('recommend balances high odds with long shots and notes no points', () => {
    const rec = id.recommend(ID, resident(), {});
    assert.equal(rec.choices[0].role, 'first');
    assert.equal(rec.choices[0].huntId, 'idaho-2025-FIXTURE-101');
    assert.ok(rec.choices.some((c) => c.role === 'long-shot' && c.huntId === 'idaho-2025-FIXTURE-102'));
    assert.ok(rec.notes.some((n) => /No Preference Point System/.test(n)));
    assert.ok(rec.notes.some((n) => /Annual opportunity/i.test(n)));
    const ls = id.recommend(ID, resident(), { preferLongShot: true });
    assert.deepEqual(ls.choices[0], { ...ls.choices[0], role: 'first', huntId: 'idaho-2025-FIXTURE-102' });
    const same = ID.map((h) => ({ ...h, species: 'Elk' }));
    const ls2 = id.recommend(same, resident(), { preferLongShot: true });
    assert.deepEqual(ls2.choices.slice(0, 2).map((c) => [c.role, c.huntId]), [['first', 'idaho-2025-FIXTURE-102'], ['second', 'idaho-2025-FIXTURE-101']], 'a second choice is on the same application, so the same species');
  });

  test('projectYears returns random every year and never points', () => {
    const p = id.projectYears(resident({ elk: 9 }), { startYear: 2026, hunts: [byCode(ID, 'FIXTURE-101')] }, 5);
    assert.equal(p.length, 5);
    assert.ok(p.every((x) => x.action === 'random'));
    assert.equal(p[0].odds, 0.75);
    assert.equal(p[1].cumulativeOdds, 0.9375);
    assertNoPoints(p);
    assertNoPoints(id.recommend(ID, resident({ elk: 9 }), {}));
  });
});

describe('new mexico', () => {
  const nm = getAdapter('new-mexico');

  test('odds by residency pool', () => {
    const h = byCode(NM, 'FIXTURE-202');
    assert.equal(nm.drawOdds(h, resident()).odds, 0.3);
    assert.equal(nm.drawOdds(h, nonresident()).odds, 0.1);
    assert.equal(nm.classify(h, resident()), 'stretch');
    assert.equal(nm.classify(h, nonresident()), 'long-shot');
    assert.equal(nm.classify(byCode(NM, 'FIXTURE-204'), resident()), 'unknown');
  });

  test('recommend orders 3 choices long shot → realistic', () => {
    const rec = nm.recommend(NM, resident(), {});
    assert.deepEqual(rec.choices.map((c) => c.role), ['first', 'second', 'third']);
    assert.deepEqual(rec.choices.map((c) => c.huntId), ['new-mexico-2025-FIXTURE-201', 'new-mexico-2025-FIXTURE-202', 'new-mexico-2025-FIXTURE-203']);
    assert.ok(rec.choices.length <= nm.maxChoices);
    assert.ok(!rec.choices.some((c) => c.huntId === 'new-mexico-2025-FIXTURE-204'), 'no-data hunt not recommended');
    assert.ok(rec.notes.some((n) => /No Preference Point System/.test(n)));
    assertNoPoints(rec);
  });

  test('projectYears random every year, insufficient data carried through', () => {
    const p = nm.projectYears(resident({ elk: 4 }), { startYear: 2026, hunts: [byCode(NM, 'FIXTURE-204')] });
    assert.equal(p.length, 5);
    assert.ok(p.every((x) => x.action === 'random' && x.odds === null && x.confidence === 'insufficient-data'));
    assertNoPoints(p);
    const skip = nm.projectYears(resident(), { startYear: 2026, hunts: [byCode(NM, 'FIXTURE-203')], skip: { 2027: true } }, 3);
    assert.equal(skip[1].odds, null);
    assert.equal(skip[2].cumulativeOdds, cumulativeOdds(0.8, 2));
  });
});

describe('buildMultiStatePlan', () => {
  const huntsByState = { oregon: OR, idaho: ID, 'new-mexico': NM, montana: [] };
  const profiles = [
    { id: 'h1', name: 'Fixture Hunter One', residency: 'resident', homeState: 'oregon', points: { oregon: { elk: 5 } } },
    { id: 'h2', name: 'Fixture Hunter Two', residency: { oregon: 'resident', idaho: 'nonresident', 'new-mexico': 'nonresident' }, points: { elk: 2 } },
  ];

  test('builds a JSON-serialisable five-year plan per hunter', () => {
    const plan = buildMultiStatePlan(profiles, huntsByState, {}, 2026);
    assert.deepEqual(plan.years, [2026, 2027, 2028, 2029, 2030]);
    assert.equal(plan.hunters.length, 2);
    assert.deepEqual(JSON.parse(JSON.stringify(plan)), plan);
    assert.ok(plan.warnings.some((w) => w.type === 'unsupported-state' && w.state === 'montana'));
    assert.equal(plan.data.oregon.hasPoints, true);
    assert.match(plan.disclaimer, /not guarantees/);
    const h1 = plan.hunters[0];
    assert.equal(h1.states.idaho.residency, 'nonresident');
    assert.equal(h1.states.oregon.residency, 'resident');
    assert.equal(h1.years.length, 5);
  });

  test('points appear only on Oregon rows; ID/NM rows are random with no points', () => {
    const plan = buildMultiStatePlan(profiles, huntsByState, {}, 2026);
    for (const h of plan.hunters) {
      assertNoPoints(h.states.idaho);
      assertNoPoints(h.states['new-mexico']);
      for (const y of h.years) {
        for (const a of y.applications) {
          if (a.state !== 'oregon') {
            assert.equal(a.action, 'random');
            assert.ok(!('points' in a));
          }
          assert.ok(['historical', 'insufficient-data'].includes(a.confidence));
          assert.ok(a.oddsBasis || a.odds === null);
        }
      }
    }
    const h1First = plan.hunters[0].years[0].applications.find((a) => a.state === 'oregon' && a.choice === 'first');
    assert.equal(h1First.huntId, 'oregon-2025-FIXTURE-001');
    assert.equal(h1First.points, 5);
    assert.equal(h1First.action, 'apply');
    // Hunter one: 5 → apply (2026), 6 → burn (2027), then reset.
    const h1y2 = plan.hunters[0].years[1].applications.find((a) => a.state === 'oregon' && a.choice === 'first');
    assert.equal(h1y2.action, 'burn');
  });

  test('flags overlaps within a plan year', () => {
    const plan = buildMultiStatePlan(profiles.slice(0, 1), huntsByState, {}, 2026, 1);
    const ov = plan.hunters[0].years[0].overlaps;
    assert.ok(ov.length > 0);
    assert.ok(ov.some((o) => [o.a, o.b].includes('oregon-2025-FIXTURE-004')));
    assert.ok(ov.every((o) => typeof o.note === 'string' && o.days > 0));
  });

  test('party output for multiple hunters; null for one', () => {
    const plan = buildMultiStatePlan(profiles, huntsByState, {}, 2026, 2);
    assert.deepEqual(plan.party.hunterIds, ['h1', 'h2']);
    assert.ok(plan.party.sharedHunts.some((s) => s.state === 'oregon'));
    assert.ok(plan.party.notes.length >= 1);
    assert.equal(buildMultiStatePlan(profiles.slice(0, 1), huntsByState, {}, 2026, 1).party, null);
  });

  test('empty data → Data Coming Soon; no hunters → warning; per-hunter goals', () => {
    const plan = buildMultiStatePlan([], { idaho: [] }, {}, 2026);
    assert.equal(plan.data.idaho.status, 'data-coming-soon');
    assert.ok(plan.warnings.some((w) => w.type === 'data-coming-soon'));
    assert.ok(plan.warnings.some((w) => w.type === 'no-hunters'));
    const g = buildMultiStatePlan(profiles.slice(0, 1), { idaho: ID }, { byHunter: { h1: { species: ['deer'] } } }, 2026, 1);
    assert.ok(g.hunters[0].years[0].applications.every((a) => a.species === 'Deer'));
  });
});

// ---------------------------------------------------------------------------
// Parity with the mobile apps. The app repo is read-only (APP_REPO_DIR, else ../app-latest or ../app-ms; tests/app-checkout.mjs); its own rules.js,
// plugins/nonResident and app/src/core/format.js are run in a node:vm sandbox (React Native imports stubbed) on the
// app's own data/hunts.json records. The website engine runs on data/states/<state>/<year>.json (HuntYear.details).
// Every hunt × residency × points 0..max(20, highest point row + 1) must give the same label AND detail text.
import vm from 'node:vm';
import { existsSync } from 'node:fs';
import { join as pathJoin, resolve as pathResolve, dirname as pathDirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as orEngine from '../engine/oregon.js';
import * as idEngine from '../engine/idaho.js';
import { findAppCheckout } from './app-checkout.mjs';
import { applyWebsiteChanges } from './helpers/app-changes.mjs';
import { dataYear } from '../src/data.mjs';

const HERE = pathDirname(fileURLToPath(import.meta.url));
const APP = findAppCheckout(HERE, ['states/or/src/pack/rules.js']);
const APP_DIR = APP.dir;

/** ESM → script: drop imports, un-export declarations; returns { src, names }. */
function esmToScript(src) {
  const names = [...src.matchAll(/^export (?:function|const|let) (\w+)/gm)].map((m) => m[1]);
  const body = src.replace(/^import .*?;\s*$/gm, '').replace(/^export (function|const|let) /gm, '$1 ');
  return { body, names };
}

/** Load one pack's rules.js in a sandbox. Returns the module's exports. */
function loadAppRules(pack) {
  const read = (p) => readFileSync(pathJoin(APP_DIR, p), 'utf8');
  const ctx = vm.createContext({}, { codeGeneration: { strings: false, wasm: false } });
  const fmt = esmToScript(read('app/src/core/format.js'));
  const format = vm.runInContext(`(function(){${fmt.body}\nreturn {${fmt.names.join(',')}};})()`, ctx);
  const plugin = {};
  const pluginPath = `states/${pack}/plugins/nonResident/index.js`;
  if (existsSync(pathJoin(APP_DIR, pluginPath))) {
    const m = { exports: {} };
    vm.runInContext(`(function(module, exports){${read(pluginPath)}\n})`, ctx)(m, m.exports);
    Object.assign(plugin, m.exports);
  }
  const source = read(`states/${pack}/src/pack/rules.js`);
  const rules = esmToScript(pack === 'or' ? applyWebsiteChanges(source) : source);
  const factory = vm.runInContext(
    `(function(require, formatChance, formatPercent, getSelectedHunterObjects, pointValue, POINT_KEYS, HUNTS){${rules.body}\nreturn {${rules.names.join(',')}};})`,
    ctx,
  );
  const req = (p) => { if (/plugins\/nonResident/.test(p)) return plugin; throw new Error(`sandbox: require ${p}`); };
  return factory(req, format.formatChance, format.formatPercent, format.getSelectedHunterObjects, format.pointValue, {}, []);
}

function parity(pack, slug, engine) {
  const app = loadAppRules(pack);
  const appHunts = JSON.parse(readFileSync(pathJoin(APP_DIR, `states/${pack}/data/hunts.json`), 'utf8')).hunts;
  const web = JSON.parse(readFileSync(new URL(`../data/states/${slug}/${dataYear(slug)}.json`, import.meta.url), 'utf8')).hunts;
  const byNumber = new Map(web.map((h) => [String(h.details.huntNumber), h]));
  let checks = 0;
  const mismatches = [];
  for (const raw of appHunts) {
    // Both sides read ODFW's published 2026 results where the record holds them (engine/oregon.js withPublished2026).
    const appHunt = engine === orEngine ? orEngine.withPublished2026(raw) : raw;
    const h = byNumber.get(String(appHunt.huntNumber));
    if (!h) { mismatches.push({ hunt: appHunt.huntNumber, why: 'missing on website' }); continue; }
    const table = engine.oddsTable(h);
    const max = engine === orEngine ? Math.max(20, Math.floor(orEngine.maxPointRow(appHunt)) + 1) : 20;
    for (const R of ['Resident', 'Nonresident']) {
      const r = R.toLowerCase();
      for (let p = 0; p <= max + 2; p++) {
        checks++;
        const a = app.planningOddsForResidency(appHunt, p, R);
        const w = engine.appOdds(h.details, p, r);
        const d = engine.adapter.drawOdds(h, { residency: r, points: { [h.details.pointKey || h.species]: p } });
        const t = { ...h, details: undefined, pointKey: h.details.pointKey, appOdds: table };
        const tl = engine.adapter.drawOdds(t, { residency: r, points: { [h.details.pointKey || h.species]: p } });
        if (a.label !== w.label || a.detail !== w.detail || d.label !== a.label || d.basis !== a.detail || tl.label !== a.label) {
          mismatches.push({ hunt: appHunt.huntNumber, residency: R, points: p, app: a, web: w, table: tl.label });
        }
      }
    }
    // second choice uses the same rules
    if (app.secondChoiceChanceNumber(appHunt) !== (engine === orEngine ? orEngine.secondChoiceChanceNumber(h.details) : idEngine.secondChoiceChanceNumber(h.details))) {
      mismatches.push({ hunt: appHunt.huntNumber, why: 'secondChoiceChanceNumber' });
    }
  }
  return { checks, hunts: appHunts.length, mismatches };
}

describe('parity with the mobile apps (app rules run in a sandbox)', { skip: APP_DIR ? false : 'app repo not found (set APP_REPO_DIR)' }, () => {
  test('the app checkout is the commit the website data was synced from', () => {
    assert.ok(!APP.stale, APP.message);
  });

  test('Oregon: every hunt × residency × points gives the app\'s label and detail', () => {
    const r = parity('or', 'oregon', orEngine);
    console.log(`# parity oregon: ${r.hunts} hunts, ${r.checks} checks, ${r.mismatches.length} mismatches`);
    assert.equal(r.hunts, 652);
    assert.deepEqual(r.mismatches.slice(0, 5), []);
  });
  test('Idaho: every hunt × residency gives the app\'s label and detail (no points)', () => {
    const r = parity('id', 'idaho', idEngine);
    console.log(`# parity idaho: ${r.hunts} hunts, ${r.checks} checks, ${r.mismatches.length} mismatches`);
    assert.equal(r.hunts, 850);
    assert.deepEqual(r.mismatches.slice(0, 5), []);
  });
});

describe('app odds in the engine (synthetic FIXTURE records)', () => {
  const orRow = {
    id: 'oregon-2026-fixture-a', huntCode: 'FIXTURE-A', year: 2026, species: 'Elk', residency: 'both', drawType: 'preference-point', pointKey: 'elk',
    appOdds: { maxPoints: 3, Resident: ['1%', '5%', '80%', '100%'], Nonresident: ['NO APPS', 'NO APPS', '0%', 'Unavailable'], target: { Resident: 3, Nonresident: null } },
  };
  test('labels and odds come from the app table; above the last row the last label holds', async () => {
    const { oddsFromLabel } = await import('../engine/common.js');
    assert.equal(oddsFromLabel('0.6%'), 0.006);
    assert.equal(oddsFromLabel('100%'), 1);
    for (const l of ['GEN', 'N/A', 'NO APPS', 'Unavailable', 'Varies by unit', '', null]) assert.equal(oddsFromLabel(l), null);
    const or = getAdapter('oregon');
    let d = or.drawOdds(orRow, resident({ elk: 2 }));
    assert.equal(d.label, '80%');
    assert.equal(d.odds, 0.8);
    assert.equal(d.confidence, 'historical');
    assert.equal(d.source, 'app');
    assert.equal(or.drawOdds(orRow, resident({ Elk: 9 })).label, '100%', 'species name works too; clamps to last row');
    d = or.drawOdds(orRow, nonresident({ elk: 0 }));
    assert.equal(d.label, 'NO APPS');
    assert.equal(d.odds, null);
    assert.equal(d.confidence, 'insufficient-data');
    assert.equal(or.classify(orRow, resident({ elk: 1 })), 'build', '5% and 2 points below the app target');
    assert.equal(or.classify(orRow, resident({ elk: 3 })), 'realistic');
    assert.equal(or.classify(orRow, nonresident({ elk: 0 })), 'unknown');
  });
  test('a public-only copy of the app record never produces app odds', () => {
    const or = getAdapter('oregon');
    const pub = { ...orRow, appOdds: undefined, details: { huntNumber: 'FIXTURE-A', seasonDatesText: 'x', pointKey: 'elk' } };
    const d = or.drawOdds(pub, resident({ elk: 2 }));
    assert.notEqual(d.source, 'app');
    assert.equal(d.odds, null);
  });
  test('Idaho app odds never carry points', () => {
    const id = getAdapter('idaho');
    const row = { id: 'idaho-2026-fixture-b', huntCode: 'FIXTURE-B', year: 2026, species: 'Moose', residency: 'both', drawType: 'random', appOdds: { maxPoints: 0, Resident: ['12.5%'], Nonresident: ['3%'] } };
    const d = id.drawOdds(row, { residency: 'nonresident', points: { Moose: 12 } });
    assert.equal(d.label, '3%');
    assert.equal(d.odds, 0.03);
    assertNoPoints(d);
    assertNoPoints(id.projectYears(resident(), { hunts: [row] }, 5));
  });
});
