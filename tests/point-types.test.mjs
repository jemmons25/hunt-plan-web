// Points kept per license or hunt category (Montana, Nevada, Washington, Utah bear): public/js/point-types.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { LICENSE_POINTS, licenseBundle, licenseLabel, licenseProfile, licenseTypeOf, pointGroups, splitLicensePoints } from '../public/js/point-types.js';
import { boxesFor, pointsHeld } from '../public/js/my-hunter.js';
import { withPoint } from '../public/js/western-plan-lib.js';
import { hunterFrom, withHunter } from '../public/js/finder-hunter.js';
import { heldPoints } from '../public/js/odds-model.js';
import { pointStates } from '../src/points-data.mjs';
import { evaluateHunt, pointSystemFor } from '../engine/western/evaluate.js';
import { joinBundle } from '../engine/western/adapter.js';
import { speciesMatches } from '../engine/western/normalize.js';

const [T] = LICENSE_POINTS.MT.sets;
const NAMES = LICENSE_POINTS.MT.names[T.system];
const old = { [T.system]: { elk: 5, moose: 2 }, [T.id]: { 'elk b license': 1 } };
const split = { [T.system]: { moose: 2 }, [T.id]: { 'elk permit': 5, 'elk b license': 1 } };
const profile = (points) => ({ hunters: [{ id: 'h', name: 'Me', home_state: 'OR', weapons: ['rifle'], points }] });

test('a number kept for the animal alone goes to its licenses, never over one already entered', () => {
  const before = JSON.stringify(old);
  assert.deepEqual(splitLicensePoints('MT', old), split);
  assert.equal(JSON.stringify(old), before, 'the stored profile is not changed by reading it');
  assert.deepEqual(splitLicensePoints('AZ', { 'AZ-BONUS': { elk: 5 } }), { 'AZ-BONUS': { elk: 5 } });
});

test('changing or clearing one license leaves the other alone, and a cleared box stays empty', () => {
  assert.deepEqual(withPoint({ MT: old }, 'MT', T.id, 'elk b license', 3).MT[T.id], { 'elk permit': 5, 'elk b license': 3 });
  const cleared = withPoint({ MT: { [T.system]: { elk: 5 } } }, 'MT', T.id, 'elk permit', null);
  assert.deepEqual(cleared, { MT: { [T.id]: { 'elk b license': 5 } } });
  const p = withHunter(profile({ MT: old }), { held: { [`MT~${T.id}~elk permit`]: '' } });
  assert.equal(hunterFrom(p).held[`MT~${T.id}~elk permit`], undefined);
});

test('the Hunt Explorer and a hunt page read the hunt’s own license', () => {
  const held = hunterFrom(profile({ MT: old })).held;
  assert.equal(held[`MT~${T.id}~elk permit`], '5');
  assert.equal(held[`MT~${T.id}~elk b license`], '1');
  assert.equal(held[`MT~${T.system}~elk`], undefined);
  const elk = (s) => s === 'elk';
  assert.equal(heldPoints(profile({ MT: old }), 'MT', elk, 'elk b license'), 1);
  assert.equal(heldPoints(profile({ MT: { [T.id]: { 'elk permit': 5 } } }), 'MT', () => true, 'elk b license'), null, 'Elk Permit points are not offered for an Elk B License');
  assert.equal(heldPoints(profile({ MT: { [T.id]: { 'elk permit': 5 } } }), 'MT', () => true), null, 'nor for a general license');
});

test('license names come from the draws; a general license has none', () => {
  assert.equal(licenseTypeOf('MT', { draws: [{ license_type_on_application: 'Elk B License' }] }), 'elk b license');
  assert.equal(licenseTypeOf('MT', { draws: [{ license_type_on_application: 'General Elk License' }] }), null);
  assert.equal(licenseTypeOf('NV', { draws: [{ license_type_on_application: 'Elk B License' }] }), null);
  assert.equal(licenseLabel(T.id, 'antelope b license'), 'Antelope B License');
});

const cache = new URL('../.cache/western-planner/montana/', import.meta.url);
const skip = existsSync(cache) ? false : 'no planner cache';

test('My Points: one box per license, in FWP’s words, each once', { skip }, () => {
  const mt = pointStates().find((s) => s.slug === 'montana');
  const c = { home: 'OR', species: ['deer', 'elk', 'pronghorn', 'moose'], points: { MT: old }, nra: false };
  const boxes = boxesFor(mt, c, c.species, speciesMatches, '2026-12-28');
  assert.deepEqual(boxes.map((b) => [b.label, b.value]), [['Nonresident Combination License', null], ['Deer Permit', null], ['Deer B License', null], ['Elk Permit', 5], ['Elk B License', 1], ['Antelope License', null], ['Antelope B License', null], ['Moose License', 2]]);
  assert.deepEqual(pointGroups('MT', boxes).map((g) => [g.title, g.list.length]), [['Bonus points', 7], ['Preference points', 1]]);
  assert.deepEqual(pointsHeld([mt], c)[0].items, [{ label: 'Moose License', value: 2 }, { label: 'Elk Permit', value: 5 }, { label: 'Elk B License', value: 1 }]);
  assert.equal(boxesFor(mt, { ...c, home: 'MT' }, ['elk'], speciesMatches, '2026-12-28').length, 2, 'a resident has no combination license box');
});

test('every license box is one FWP prints on its applications, and none is missing', { skip }, () => {
  const { records } = JSON.parse(readFileSync(new URL('meta.json', cache), 'utf8')).planner.point_systems.reduce((o, s) => (s.system_id === T.system ? { records: s.applies_to.licenses } : o), {});
  for (const { label } of T.types) assert.ok(records.includes(label), label);
  const named = [...T.types.map((x) => x.label), ...Object.values(NAMES)];
  for (const name of records) assert.ok(named.includes(name), name);
});

test('the planner uses each hunt’s own license points', { skip }, () => {
  const read = (f) => JSON.parse(readFileSync(new URL(f, cache), 'utf8'));
  const meta = read('meta.json');
  const parts = readdirSync(cache).filter((f) => /^pub-elk(-\d+)?\.json$/.test(f)).map((f) => ({ pub: read(f), paid: null }));
  const bundle = licenseBundle(joinBundle(meta, parts), pointSystemFor);
  const hunter = licenseProfile(profile({ MT: old })).hunters[0];
  const seen = {};
  for (const h of bundle.hunts) {
    const type = licenseTypeOf('MT', h);
    // Five Elk B Licenses are sold over the counter: no drawing, so no points.
    if (type && h.draws.every((d) => /^MT-OTC/.test(d.draw_id))) { assert.equal(evaluateHunt(bundle, h, { hunter, today: '2026-12-28' }).points, null, h.record_id); continue; }
    if (type) (seen[type] ||= new Set()).add(evaluateHunt(bundle, h, { hunter, today: '2026-12-28' }).points);
  }
  assert.deepEqual(Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, [...v]])), { 'elk permit': [5], 'elk b license': [1] });
});

/* ------------------------------------------------ Nevada, Washington, Utah bear -- */

const setFor = (st, key) => LICENSE_POINTS[st].sets.find((x) => x.types.some((y) => y.key === key));

test('Nevada: one number for all big game goes to every category; junior points are the adult category’s', () => {
  const p = splitLicensePoints('NV', { 'NV-BG-BONUS': 3, 'NV-TURKEY-BONUS': { 'wild turkey': 1 }, 'NV-BG-BONUS.TYPE': { 'elk - antlered': 7, 'mule deer - antlered (junior)': 4 } });
  assert.equal(p['NV-BG-BONUS'], undefined);
  assert.deepEqual(p['NV-TURKEY-BONUS'], { 'wild turkey': 1 });
  assert.equal(p['NV-BG-BONUS.TYPE']['elk - antlered'], 7);
  assert.equal(p['NV-BG-BONUS.TYPE']['elk - antlerless'], 3);
  assert.equal(p['NV-BG-BONUS.TYPE']['mule deer - antlered'], 4, 'NAC 502.4187');
  assert.ok(!Object.keys(p['NV-BG-BONUS.TYPE']).some((k) => /junior/.test(k)));
});

test('a key is in one set only, and every id fits the profile’s own rules', () => {
  const keys = Object.values(LICENSE_POINTS).flatMap((t) => t.sets.flatMap((s) => s.types.map((x) => x.key)));
  assert.equal(new Set(keys).size, keys.length);
  for (const [st, t] of Object.entries(LICENSE_POINTS)) for (const s of t.sets) for (const { key } of s.types) {
    assert.ok(key.length <= 60, key);
    const made = Object.keys(licenseProfile(profile({ [st]: { [s.id]: { [key]: 1 } } })).hunters[0].points[st]);
    assert.ok(made.length === 1 && /^[A-Za-z0-9_.:-]{1,80}$/.test(made[0]), made[0]);
  }
});

const RAW = { MT: 'montana', NV: 'nevada', WA: 'washington', UT: 'utah' };
const rawOf = (slug) => JSON.parse(readFileSync(new URL(`../.cache/western/${slug}/hunts.pub.json`, import.meta.url), 'utf8'));
const bundleOf = (slug) => {
  const dir = new URL(`../.cache/western-planner/${slug}/`, import.meta.url);
  const read = (f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
  return joinBundle(read('meta.json'), readdirSync(dir).filter((f) => /^pub-(deer|elk|pronghorn|moose|bear|bighorn-sheep|mountain-goat|turkey)(-\d+)?\.json$/.test(f)).map((f) => ({ pub: read(f), paid: null })));
};

test('categories are read right from what the agency prints beside each hunt', { skip }, () => {
  const list = (x) => (Array.isArray(x) ? x : x.hunts);
  for (const h of list(rawOf('nevada'))) {
    const x = ((h.lines || [])[0] || {}).extra || {};
    const type = licenseTypeOf('NV', h);
    if (!type || x.class === undefined) continue;
    assert.equal(type, `${h.species} - ${String(x.class).replace(/\b(only|primitive)\b/gi, '').trim().toLowerCase()}`, h.name);
    assert.ok(!x.management_hunt && !x.depredation_hunt, h.name);
  }
  let pursuit = 0;
  for (const h of list(rawOf('utah'))) {
    const type = licenseTypeOf('UT', h);
    if (!type) continue;
    const x = ((h.lines || [])[0] || {}).extra || {};
    assert.equal(type === 'black bear pursuit', /pursuit/i.test(x.hunt_type || ''), `${h.hunt_id} ${x.hunt_type}`);
    if (type === 'black bear pursuit') pursuit += 1;
  }
  assert.ok(pursuit > 0);
});

test('every hunt drawn with split points has a category, every category has a hunt, and resident-only ones are resident only', { skip }, () => {
  for (const [st, slug] of Object.entries(RAW)) {
    const bundle = bundleOf(slug);
    const used = {};
    for (const h of bundle.hunts) for (const r of ['R', 'NR']) {
      const { system } = pointSystemFor(bundle, h, r);
      const s = system && LICENSE_POINTS[st].sets.find((x) => x.system === system.system_id);
      if (!s || (r === 'NR' ? h.closed_to_nonresidents : h.closed_to_residents)) continue;
      const type = licenseTypeOf(st, h);
      const single = (LICENSE_POINTS[st].names || {})[s.system];
      if (!type) { assert.ok(single && single[h.species], `${h.record_id} ${h.name}`); continue; }
      assert.equal(setFor(st, type), s, h.record_id);
      (used[type] ||= new Set()).add(r);
    }
    for (const s of LICENSE_POINTS[st].sets) for (const x of s.types) {
      assert.ok(used[x.key], `${st} ${x.key} has no hunt`);
      assert.equal(!used[x.key].has('NR'), x.res === 'R', `${st} ${x.key} residency`);
    }
  }
});

test('the planner uses each category’s own points in every state, and none where the agency uses none', { skip }, () => {
  for (const [st, slug] of Object.entries(RAW)) {
    const bundle = bundleOf(slug);
    const before = new Map(bundle.hunts.map((h) => [h.record_id, ['R', 'NR'].map((r) => (pointSystemFor(bundle, h, r).system || {}).system_id)]));
    const points = {};
    let n = 0;
    const want = {};
    for (const s of LICENSE_POINTS[st].sets) { points[s.id] = {}; for (const { key } of s.types) points[s.id][key] = want[key] = (n += 1); }
    licenseBundle(bundle, pointSystemFor);
    for (const [i, home] of ['X', 'Y'].entries()) {
      const p = profile({ [st]: points });
      p.hunters[0].home_state = home === 'X' ? st : 'OR';
      const [hunter] = licenseProfile(p).hunters;
      for (const h of bundle.hunts) {
        const was = before.get(h.record_id)[i];
        const now = (pointSystemFor(bundle, h, i ? 'NR' : 'R').system || {}).system_id;
        const type = licenseTypeOf(st, h);
        if (type && setFor(st, type).system === was) assert.equal(evaluateHunt(bundle, h, { hunter, today: '2026-12-28' }).points, want[type], h.record_id);
        else assert.equal(now, was, `${h.record_id}: unchanged`);
      }
    }
  }
});

test('My Points in Nevada, Washington and Utah: the agency’s names, no second list, special categories folded', { skip }, () => {
  const states = pointStates();
  const at = (slug, home, species, points = {}) => boxesFor(states.find((s) => s.slug === slug), { home, species, points, nra: false }, species, speciesMatches, '2026-12-28');
  assert.deepEqual(at('nevada', 'OR', ['elk', 'deer'], { NV: { 'NV-BG-BONUS': 2 } }).map((b) => [b.label, b.value]), [['Mule Deer - Antlered', 2], ['Elk - Antlered', 2], ['Elk - Antlerless', 2]]);
  assert.ok(at('nevada', 'NV', ['elk']).some((b) => b.label === 'Elk - Spike'));
  assert.ok(at('nevada', 'NV', ['turkey']).length === 1);
  const wa = at('washington', 'WA', ['elk'], { WA: { 'WA-SPECIAL-PERMIT-ELK': { elk: 4 } } });
  assert.deepEqual(wa.map((b) => b.label), ['Quality Elk', 'Bull Elk', 'Antlerless Elk', 'Elk - Youth Hunters', 'Elk - Hunters 65 and Over', 'Elk - Disabled Hunters', 'Elk - Master Hunters']);
  assert.ok(wa.every((b) => b.value === 4));
  assert.deepEqual(pointGroups('WA', wa).map((g) => [!!g.fold, g.list.length]), [[false, 3], [true, 4]]);
  assert.deepEqual(at('utah', 'UT', ['bear']).map((b) => b.label), ['Limited-entry bear', 'Restricted bear pursuit']);
});
