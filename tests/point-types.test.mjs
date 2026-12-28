// Montana keeps points per license ("Elk Permit (5 points)", "Elk B License (1 point)" on MyFWP): public/js/point-types.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { LICENSE_POINTS, licenseBundle, licenseLabel, licenseProfile, licenseTypeOf, pointGroups, splitLicensePoints } from '../public/js/point-types.js';
import { boxesFor, pointsHeld } from '../public/js/my-hunter.js';
import { withPoint } from '../public/js/western-plan-lib.js';
import { hunterFrom, withHunter } from '../public/js/finder-hunter.js';
import { heldPoints } from '../public/js/odds-model.js';
import { pointStates } from '../src/points-data.mjs';
import { evaluateHunt } from '../engine/western/evaluate.js';
import { joinBundle } from '../engine/western/adapter.js';
import { speciesMatches } from '../engine/western/normalize.js';

const T = LICENSE_POINTS.MT;
const old = { [T.system]: { elk: 5, moose: 2 }, [T.id]: { 'elk b license': 1 } };
const split = { [T.system]: { moose: 2 }, [T.id]: { 'elk permit': 5, 'elk b license': 1 } };
const profile = (points) => ({ hunters: [{ id: 'h', name: 'Me', home_state: 'OR', weapons: ['rifle'], points }] });

test('a number kept for the animal alone goes to its licenses, never over one already entered', () => {
  const before = JSON.stringify(old);
  assert.deepEqual(splitLicensePoints('MT', old), split);
  assert.equal(JSON.stringify(old), before, 'the stored profile is not changed by reading it');
  assert.deepEqual(splitLicensePoints('NV', { 'NV-BG-BONUS': { elk: 5 } }), { 'NV-BG-BONUS': { elk: 5 } });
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
  assert.equal(licenseTypeOf('MT', [{ license_type_on_application: 'Elk B License' }]), 'elk b license');
  assert.equal(licenseTypeOf('MT', [{ license_type_on_application: 'General Elk License' }]), null);
  assert.equal(licenseTypeOf('NV', [{ license_type_on_application: 'Elk B License' }]), null);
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
  for (const [, name] of T.types) assert.ok(records.includes(name), name);
  const named = [...T.types.map(([, n]) => n), ...Object.values(T.names)];
  for (const name of records) assert.ok(named.includes(name), name);
});

test('the planner uses each hunt’s own license points', { skip }, () => {
  const read = (f) => JSON.parse(readFileSync(new URL(f, cache), 'utf8'));
  const meta = read('meta.json');
  const parts = readdirSync(cache).filter((f) => /^pub-elk(-\d+)?\.json$/.test(f)).map((f) => ({ pub: read(f), paid: null }));
  const bundle = licenseBundle(joinBundle(meta, parts));
  const hunter = licenseProfile(profile({ MT: old })).hunters[0];
  const seen = {};
  for (const h of bundle.hunts) {
    const type = licenseTypeOf('MT', h.draws);
    if (type) (seen[type] ||= new Set()).add(evaluateHunt(bundle, h, { hunter, today: '2026-12-28' }).points);
  }
  assert.deepEqual(Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, [...v]])), { 'elk permit': [5], 'elk b license': [1] });
});
