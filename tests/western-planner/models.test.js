// Each draw model reads its rules from planner.json point_systems and the agency's printed table only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MODELS, modelFor, readPool, computedLabel, evaluateHunt, createProfile, addHunter, setPoints } from '../../engine/western/index.js';
import { fixtures, TODAY } from './helpers.js';

const { bundles } = fixtures(['MT', 'ID', 'WY', 'NV', 'UT', 'CA']);
const sys = (st, id) => bundles[st].planner.point_systems.find((s) => s.system_id === id);
const hunt = (st, id) => bundles[st].huntsById.get(id);

function hunterWith(points) {
  const p = createProfile();
  const h = addHunter(p, { name: 'Test hunter', home_state: 'OR', weapons: ['archery', 'rifle', 'muzzleloader'] });
  for (const [st, id, v, sp] of points) setPoints(p, h.id, st, id, v, sp);
  return p.hunters[0];
}

test('there is one model per point-system kind, and an unknown kind falls back to "other"', () => {
  assert.deepEqual(Object.keys(MODELS).sort(), ['bonus', 'bonus_squared', 'hybrid', 'loyalty', 'none', 'other', 'preference', 'weighted']);
  assert.equal(modelFor({ kind: 'something new' }).kind, 'other');
  assert.equal(modelFor(null).kind, 'other');
});

test('none (Idaho): the overall published figure, said to be not by point level, and no years-until', () => {
  const h = hunterWith([]);
  const ev = evaluateHunt(bundles.ID, hunt('ID', 'ID:2121:elk'), { hunter: h, today: TODAY });
  assert.equal(ev.point_system.kind, 'none');
  assert.equal(ev.points, 0);
  assert.equal(ev.chance.status, 'overall_only');
  assert.equal(ev.chance.applicants, 132);
  assert.equal(ev.chance.drawn, 4);
  assert.equal(ev.chance.odds_pct_published, 3);
  assert.equal(ev.chance.chance_source, 'published');
  assert.equal(ev.chance.not_by_point_level, false); // no points at all, so there is no point level to speak of
  assert.equal(ev.years_until.years, null);
  assert.match(ev.years_until.reason, /No points/);
  assert.match(ev.point_system.describe, /IDFG does not use any point system/);
});

test('preference (Montana nonresident combination): the agency line at your points, with the 75/25 split read from planner.json', () => {
  const h = hunterWith([['MT', 'MT-NR-COMBO-PREF', 2]]);
  const ev = evaluateHunt(bundles.MT, hunt('MT', 'MT:411-general-elk-2:elk'), { hunter: h, today: TODAY });
  assert.equal(ev.point_system.system_id, 'MT-NR-COMBO-PREF');
  assert.equal(ev.chance.status, 'by_point_level');
  assert.equal(ev.chance.odds_pct_published, 75.77);
  assert.match(ev.chance.words, /2 PP \(your 2 points\): 7281 of 9609 drew/);
  assert.match(ev.point_system.describe, /75% in order of points \(most points first\); 25% at random to applicants with no points/);
  assert.match(ev.point_system.describe, /No one may hold more than 3 points/);
  // A printed group ("2.2 – 3 PP") holds 2.5 points; the cap stops years-until past 3.
  const at25 = evaluateHunt(bundles.MT, hunt('MT', 'MT:411-general-elk-2:elk'), { hunter: h, today: TODAY, pointsOverride: 2.5 });
  assert.equal(at25.chance.odds_pct_published, 100);
  assert.match(at25.chance.words, /2\.2 – 3 PP \(your 2\.5 points\)/);
});

test('preference (Wyoming nonresident): the same kind, but Wyoming\'s own split and first-choice rule', () => {
  const h = hunterWith([['WY', 'WY-NR-ELK-PREF', 5, 'elk']]);
  const ev = evaluateHunt(bundles.WY, hunt('WY', 'WY:007-1:elk'), { hunter: h, today: TODAY });
  assert.equal(ev.point_system.kind, 'preference');
  assert.match(ev.point_system.describe, /25% at random to all applicants, whatever their points/);
  assert.doesNotMatch(ev.point_system.describe, /applicants with no points/);
  assert.match(ev.point_system.describe, /first choice/);
  // WGFD prints "< 14" as one row; 5 points sit in it, and WGFD's own 0% is shown.
  assert.equal(ev.chance.status, 'by_point_level');
  assert.equal(ev.chance.chance_pct, 0);
  assert.match(ev.chance.words, /< 14 \(your 5 points\)/);
  // The random pool is shown beside it with its own figures (WGFD prints applicants, not drawn).
  const random = ev.pools.find((p) => p.pool === 'Nonresident Random');
  assert.ok(random);
  assert.equal(random.status, 'drawn_not_published');
  assert.equal(random.chance_pct, null);
  assert.match(random.words, /not by point level/); // a points drawing printed only as a total says so
});

test('bonus squared (Nevada): the entries formula comes from planner.json, the chance from NDOW\'s table', () => {
  const h = hunterWith([['NV', 'NV-BONUS', 7]]);
  const nvHunt = bundles.NV.huntsById.get('NV:2251:pronghorn#011');
  assert.ok(nvHunt, 'fixture has the 2251 line whose lowest level drawn is 7');
  const ev = evaluateHunt(bundles.NV, nvHunt, { hunter: h, today: TODAY });
  assert.equal(ev.point_system.kind, 'bonus_squared');
  assert.equal(ev.point_system.entries.entries, 50); // (7²) + 1, NDOW's own words
  assert.match(ev.point_system.entries.basis, /\(BP²\) \+ 1/);
  assert.equal(ev.chance.status, 'by_point_level');
  assert.equal(ev.years_until.years, 0);
  // Montana's bonus-squared system has no entries_formula (FWP's two examples disagree), so no entry count.
  const mt = modelFor(sys('MT', 'MT-BONUS-SQUARED')).entries(sys('MT', 'MT-BONUS-SQUARED'), 3);
  assert.equal(mt.entries, null);
});

test('bonus: entries follow the formula given, and change when the formula does (no state rule built in)', () => {
  const bonus = modelFor({ kind: 'bonus' });
  assert.equal(bonus.entries({ entries_formula: { per_point: 1, plus: 1 } }, 4).entries, 5);
  assert.equal(bonus.entries({ entries_formula: { per_point: 2, plus: 0 } }, 4).entries, 8);
  assert.equal(bonus.entries({}, 4).entries, null);
});

test('hybrid (Utah): 50% to the most points and 50% in the bonus drawing, read from planner.json', () => {
  const h = hunterWith([['UT', 'UT-LE-BONUS', 28]]);
  const ev = evaluateHunt(bundles.UT, hunt('UT', 'UT:EB3000:elk'), { hunter: h, today: TODAY });
  assert.equal(ev.point_system.kind, 'hybrid');
  assert.match(ev.point_system.describe, /50% to the applicants with the most points; 50% at random, with more entries for more points/);
  assert.match(ev.point_system.describe, /Fifty percent of the permits/);
  assert.equal(ev.chance.status, 'by_point_level');
  assert.equal(ev.chance.applicants, 3);
  assert.equal(ev.chance.drawn, 1);
  assert.equal(ev.chance.chance_source, 'computed');
  assert.equal(ev.chance.computed_label, computedLabel('Utah Division of Wildlife Resources'));
});

test('weighted, loyalty and other read the same published table and never simulate a drawing', () => {
  // Synthetic systems (no state uses these kinds in the fixtures); the pool is Utah's real EB3000 line.
  const pools = hunt('UT', 'UT:EB3000:elk').odds.NR;
  for (const kind of ['weighted', 'loyalty', 'other']) {
    const m = MODELS[kind];
    const c = m.chance(pools, 29, 'Utah Division of Wildlife Resources');
    assert.equal(c.primary.status, 'by_point_level', kind);
    assert.equal(c.primary.drawn, 1);
    assert.equal(c.primary.applicants, 1);
    assert.equal(c.primary.chance_pct, 100);
    const d = m.describe({ kind, system_id: 'X' }, 'Utah Division of Wildlife Resources');
    assert.equal(typeof d, 'string');
  }
  // A level the agency did not print is not filled in.
  const gap = MODELS.weighted.chance(pools, 40, 'Utah Division of Wildlife Resources');
  assert.equal(gap.primary.status, 'no_line_at_your_points');
  assert.equal(gap.primary.chance_pct, null);
  assert.match(gap.primary.words, /does not fill the gap/);
});

test('a pool with no figures says "not published" in the agency\'s words', () => {
  const r = readPool({ residency: 'NR', odds_year: null, by_point_level: [], no_odds_reason: 'over the counter: no drawing' }, 3, 'Montana Fish, Wildlife & Parks');
  assert.equal(r.status, 'not_published');
  assert.equal(r.chance_pct, null);
  assert.equal(r.words, 'over the counter: no drawing');
  const r2 = readPool({ residency: 'NR', by_point_level: [] }, 3, 'Some Agency');
  assert.match(r2.words, /not published by Some Agency/);
});

test('every derived figure carries the computed label, word for word', () => {
  assert.equal(computedLabel('Nevada Department of Wildlife'), "Worked out by HuntPlan from the agency's counts. Not published by Nevada Department of Wildlife.");
  const h = hunterWith([['MT', 'MT-BONUS-SQUARED', 1, 'elk']]);
  const ev = evaluateHunt(bundles.MT, hunt('MT', 'MT:410-21:elk'), { hunter: h, today: TODAY });
  assert.equal(ev.years_until.computed_label, computedLabel('Montana Fish, Wildlife & Parks'));
  if (ev.chance.chance_source === 'computed') assert.equal(ev.chance.computed_label, computedLabel('Montana Fish, Wildlife & Parks'));
});
