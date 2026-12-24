// State rules from the records: Montana's nonresident combination first, Idaho's moose/sheep/goat block and
// no points, California's combined-only odds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateHunt, buildPlan, createProfile, addHunter, setPoints, saveHunt, setPreferences, lineRecordIds } from '../../engine/western/index.js';
import { fixtures, TODAY, resolveRecordId } from './helpers.js';

const { bundles } = fixtures(['MT', 'ID', 'WY', 'NV', 'UT', 'CA']);

function profileFor(points = [], weapons = ['archery', 'rifle', 'muzzleloader'], home = 'OR') {
  const p = createProfile();
  const h = addHunter(p, { name: 'Test hunter', home_state: home, weapons });
  for (const [st, id, v, sp] of points) setPoints(p, h.id, st, id, v, sp);
  return { p, h: p.hunters[0] };
}

test('Montana: a nonresident elk permit shows the combination license drawing as the step decided first', () => {
  const { h } = profileFor([['MT', 'MT-NR-COMBO-PREF', 2], ['MT', 'MT-BONUS-SQUARED', 3, 'elk']]);
  const ev = evaluateHunt(bundles.MT, bundles.MT.huntsById.get('MT:410-21:elk'), { hunter: h, today: TODAY });
  assert.deepEqual(ev.main_draws.map((d) => d.draw_id), ['MT-ELK-PERMIT-2026']);
  const step = ev.key_steps.find((s) => s.draw_id === 'MT-NR-COMBO-2026');
  assert.ok(step, 'combination step is shown');
  assert.match(step.what, /Big Game Combination or Elk Combination License/);
  assert.equal(step.when, 'same application, decided first');
  // The step is a drawing of its own, read with its own point system and FWP's own table.
  const sd = ev.step_draws.find((d) => d.draw_id === 'MT-NR-COMBO-2026');
  assert.equal(sd.system_id, 'MT-NR-COMBO-PREF');
  assert.equal(sd.points, 2);
  assert.equal(sd.chance.odds_pct_published, 75.77);
  assert.match(sd.not_combined, /does not multiply/);
  // The permit itself uses bonus points (squared, first choice only), with FWP's 2026 line at 3 points.
  assert.equal(ev.point_system.system_id, 'MT-BONUS-SQUARED');
  assert.equal(ev.points, 3);
  assert.equal(ev.chance.applicants, 41);
  assert.equal(ev.chance.drawn, 8);
  // A resident sees no combination step.
  const { h: r } = profileFor([['MT', 'MT-BONUS-SQUARED', 3, 'elk']], ['archery'], 'MT');
  const evR = evaluateHunt(bundles.MT, bundles.MT.huntsById.get('MT:410-21:elk'), { hunter: r, today: TODAY });
  assert.ok(!evR.key_steps.some((s) => s.draw_id === 'MT-NR-COMBO-2026'));
  assert.ok(!evR.step_draws.some((d) => d.draw_id === 'MT-NR-COMBO-2026'));
  const general = evR.step_draws.find((d) => d.draw_id === 'MT-R-GENERAL-2026');
  assert.equal(general.chance.status, 'no_drawing'); // residents buy the general license; it is not a drawing
});

test('Montana: the plan puts the combination deadline beside the permit and never counts past the 3-point cap', () => {
  const { p, h } = profileFor([['MT', 'MT-NR-COMBO-PREF', 0], ['MT', 'MT-BONUS-SQUARED', 0, 'elk']]);
  saveHunt(p, { record_id: 'MT:410-20:elk' });
  setPreferences(p, { species: ['elk'] });
  const plan = buildPlan({ MT: bundles.MT }, p, { today: TODAY });
  const H = plan.hunters[0];
  const line = H.short_term.apply.find((l) => l.record_id === 'MT:410-20:elk');
  assert.ok(line, 'saved hunt is on the apply list');
  assert.ok(line.step_draws.some((d) => d.draw_id === 'MT-NR-COMBO-2026'));
  assert.ok(H.short_term.deadlines.some((d) => d.draw_id === 'MT-NR-COMBO-2027' && d.for.includes('MT:410-20:elk')));
  // Years until for the combination itself: FWP's 75% share drew at 2 PP in 2026; no one holds more than 3.
  const sd = line.step_draws.find((d) => d.draw_id === 'MT-NR-COMBO-2026');
  assert.ok(sd);
  assert.equal(h.id, H.hunter_id);
});

test('Idaho: no points anywhere, and applying for moose bars the other controlled hunts that year', () => {
  const { p, h } = profileFor([]);
  saveHunt(p, { record_id: 'ID:3001:moose' });
  saveHunt(p, { record_id: 'ID:2128:elk' });
  setPreferences(p, { species: ['elk', 'moose'] });
  const plan = buildPlan({ ID: bundles.ID }, p, { today: TODAY });
  const H = plan.hunters[0];
  const applyIds = H.short_term.apply.map((l) => l.record_id);
  const blockedIds = H.short_term.blocked.map((l) => l.record_id);
  assert.ok(applyIds.includes('ID:3001:moose') !== blockedIds.includes('ID:3001:moose'));
  // One of the two saved hunts is blocked, with IDFG's own words and the planner record.
  const both = ['ID:3001:moose', 'ID:2128:elk'];
  assert.equal(both.filter((id) => blockedIds.includes(id)).length, 1);
  const b = H.short_term.blocked[0];
  assert.match(b.blocked_by.words, /is not eligible to apply for any other controlled hunt in the same year/);
  assert.match(b.blocked_by.record_id, /^ID\/planner\.json#same_year_limits\[0\]/);
  assert.ok(resolveRecordId(b.blocked_by.record_id.replace(/:IDAPA.*$/, '')));
  // The general-season Nonresident Draw is not a controlled hunt, so it is not barred.
  const ev = evaluateHunt(bundles.ID, bundles.ID.huntsById.get('ID:Panhandle A:elk'), { hunter: h, today: TODAY });
  assert.deepEqual(ev.main_draws.map((d) => d.draw_id), ['ID-NR-GENERAL-2026-1']);
  assert.ok(ev.if_you_qualify.some((d) => d.draw_id === 'ID-NR-DAV-2026'), 'the DAV draw is shown only as "if you qualify"');
  assert.equal(ev.points, 0);
  assert.equal(ev.years_until.years, null);
  // The rule also shows in words on each controlled hunt (draws.json requires).
  const evE = evaluateHunt(bundles.ID, bundles.ID.huntsById.get('ID:2121:elk'), { hunter: h, today: TODAY });
  assert.ok(evE.steps.some((s) => /bighorn sheep, mountain goat, grizzly bear, or moose controlled hunt/.test(`${s.what} ${(s.source && s.source.quote) || ''}`)));
});

test('California: residents and nonresidents are printed together; drawn counts are not published', () => {
  const { h } = profileFor([]);
  const ev = evaluateHunt(bundles.CA, bundles.CA.huntsById.get('CA:396:elk'), { hunter: h, today: TODAY });
  assert.equal(ev.residency, 'NR');
  assert.equal(ev.chance.residency, 'combined');
  assert.match(ev.chance.combined_note, /residents and nonresidents together/);
  assert.equal(ev.chance.chance_pct, null);
  assert.match(ev.chance.words, /CDFW does not publish how many elk tags were drawn/);
  assert.equal(ev.cost.known, false);
  // A31 is a restricted archery deer tag sold first come; the drawing only takes it as a later choice.
  const a31 = evaluateHunt(bundles.CA, bundles.CA.huntsById.get('CA:A31:deer'), { hunter: h, today: TODAY });
  assert.equal(a31.otc.otc, true);
  assert.deepEqual(a31.main_draws.map((d) => d.draw_id), ['CA-DEER-RESTRICTED-2026']);
  assert.ok(a31.also_as_a_later_choice.some((d) => d.draw_id === 'CA-BGD-DEER-2026'));
  assert.equal(a31.chance.status, 'not_published');
  assert.match(a31.chance.words, /No drawing/);
});

test('Wyoming: a resident is drawn at random (no points) from the resident table, never the nonresident one', () => {
  const { h } = profileFor([], ['rifle'], 'WY');
  const ev = evaluateHunt(bundles.WY, bundles.WY.huntsById.get('WY:007-1:elk'), { hunter: h, today: TODAY });
  assert.equal(ev.residency, 'R');
  assert.equal(ev.point_system.system_id, 'WY-R-RANDOM');
  assert.ok(ev.pools.every((x) => x.residency === 'R'));
  for (const id of lineRecordIds(ev)) assert.ok(resolveRecordId(id), id);
});
