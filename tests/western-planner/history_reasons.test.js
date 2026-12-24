// History matched by species as well as hunt number (real Wyoming and Montana planner.json slices:
// fixtures/_planner_real/WY and MT, app slices in fixtures/state-data-real), and the three shapes of null reasons.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { loadStates, evaluateHunt, createProfile, addHunter, nullReasonFor, validatePlanner, plannerShape } from '../../engine/western/index.js';
import { FX, TODAY } from './helpers.js';

const { bundles } = loadStates(['WY', 'MT'], { appRoots: [path.join(FX, 'state-data-real', '{st}', 'app')], plannerRoot: path.join(FX, '_planner_real'), drawsFallbackRoots: [] });

function nr() {
  const p = createProfile();
  addHunter(p, { name: 'Joe', home_state: 'OR', age: 44, weapons: ['archery', 'rifle', 'muzzleloader'] });
  return p.hunters[0];
}
const historyOf = (b, ref) => b.planner.history.find((h) => `${b.state}/planner.json#history[${h._index}]` === ref.replace(/\.years\(\d+\)$/, ''));

// Montana's deer B history has only 2026, the year odds.json already gives, so no history line is read for it.
for (const [st, key, species, other, readsHistory] of [['WY', 'WY:001-1:elk', 'elk', 'bighorn sheep', true], ['MT', 'MT:100-00:elk', 'elk', 'deer', true], ['MT', 'MT:100-00:deer', 'deer', 'elk', false]]) {
  test(`${st} ${key}: history is this species' only, though ${other} shares the hunt number`, () => {
    const b = bundles[st];
    assert.ok(b.planner.history.some((h) => h.hunt_id === key.split(':')[1] && h.species === other), `the fixture has ${other} history for the same number`);
    const hunt = b.huntsById.get(key);
    assert.ok(hunt.history.length > 0);
    assert.ok(hunt.history.every((h) => h.species === species));
    const ev = evaluateHunt(b, hunt, { hunter: nr(), today: TODAY });
    const refs = [...ev.pools.flatMap((p) => [p.pool_ref, p._ref, ...(p.also_refs || [])]), ...ev.earlier_years.map((y) => y.record_id), ...Object.values(ev.record_ids).flat()]
      .filter((x) => typeof x === 'string' && /history\[/.test(x));
    if (readsHistory) assert.ok(refs.length > 0, 'some history is read');
    for (const r of refs) assert.equal(historyOf(b, r).species, species, r);
  });
}

test('null reasons: null_reasons {}, <field>_null_reason / <field>_reason and null_reason are all read, in load and shape', () => {
  const base = { hunt_id: 'X', species: 'elk', source: { file: 'f' } };
  assert.equal(nullReasonFor({ ...base, wilderness: null, null_reasons: { wilderness: 'a' } }, 'wilderness'), 'a');
  assert.equal(nullReasonFor({ ...base, wilderness: null, wilderness_null_reason: 'b' }, 'wilderness'), 'b');
  assert.equal(nullReasonFor({ ...base, wilderness: null, wilderness_reason: 'c' }, 'wilderness'), 'c');
  assert.equal(nullReasonFor({ ...base, wilderness: null, null_reason: 'd' }, 'wilderness'), 'd');
  assert.equal(nullReasonFor({ ...base, wilderness: null, null_reason: { wilderness: 'e' } }, 'wilderness'), 'e');
  assert.equal(nullReasonFor({ ...base, wilderness: null }, 'wilderness'), null);
  const planner = (f) => ({ state: 'ZZ', point_systems: [], history: [], costs: [], hunt_features: [{ ...base, ...f }], gaps: [] });
  const nullWarnings = (pl) => validatePlanner(pl).warnings.filter((w) => /"wilderness" is null with no reason/.test(w));
  assert.equal(nullWarnings(planner({ wilderness: null })).length, 1);
  for (const f of [{ null_reasons: { wilderness: 'r' } }, { wilderness_null_reason: 'r' }, { wilderness_reason: 'r' }, { null_reason: 'r' }]) {
    assert.equal(nullWarnings(planner({ wilderness: null, ...f })).length, 0, JSON.stringify(f));
    const shaped = plannerShape('ZZ', planner({ wilderness: null, ...f }), 'Agency').planner;
    assert.equal(shaped.hunt_features[0].null_reasons.wilderness, 'r', JSON.stringify(f));
  }
});

test('"same code, description reworded" is a fourth match word: no warning, shown as a same-code match with both descriptions', () => {
  const b = bundles.MT;
  assert.ok(!b.report.warnings.some((w) => /is not one of the format's words/.test(w)), 'no format warning');
  const hunt = b.huntsById.get('MT:004-01:deer');
  assert.ok(hunt.history.some((h) => h.match === 'same code, description reworded'));
  const ev = evaluateHunt(b, hunt, { hunter: nr(), today: TODAY });
  const old = ev.earlier_years.filter((y) => y.match === 'same code, description reworded' && y.year <= 2025);
  assert.ok(old.length > 0, 'earlier years under the reworded description are shown');
  for (const y of old) {
    assert.equal(y.match_shown_as, 'same code');
    assert.equal(y.description_then, '004-01');
    assert.equal(y.description_now, '004-01 WT');
    assert.equal(y.description_words, `Same hunt code; the agency printed "004-01" in ${y.year} and prints "004-01 WT" now.`);
  }
});
