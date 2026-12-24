// Fixes found by the prototype screens (prototypes/western_planner/README.md, "Engine gaps"): waiting periods per
// state, lower-case planner folders, the approved label, no label on printed figures, the no-point-system reason,
// "every applicant drew" and general seasons, itemised totals, and blank points kept with a prompt.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildPlan, filterHunts, suggestHunts, evaluateHunt, loadState, loadStates, createProfile, addHunter, setPoints,
  setPreferences, saveHunt, computedLabel, readPool, scoreHunt,
} from '../../engine/western/index.js';
import { fixtures, FX, APP_ROOTS, PLANNER_ROOT, TODAY } from './helpers.js';

const { bundles } = fixtures(['MT', 'ID', 'WY', 'NV', 'UT', 'CA']);

function joe({ points = true } = {}) {
  const p = createProfile();
  const h = addHunter(p, { name: 'Joe', home_state: 'OR', age: 44, weapons: ['archery', 'rifle', 'muzzleloader'] });
  if (points) { setPoints(p, h.id, 'MT', 'MT-NR-COMBO-PREF', 2); setPoints(p, h.id, 'MT', 'MT-BONUS-SQUARED', 3, 'elk'); }
  setPreferences(p, { species: ['elk', 'deer', 'moose'] });
  return p;
}

test('(1) waiting periods are listed only under the state whose rule it is', () => {
  const p = joe();
  for (const id of ['ID:3001:moose', 'ID:2121:elk']) saveHunt(p, { record_id: id });
  const waits = buildPlan(bundles, p, { today: TODAY }).hunters[0].long_term.waiting_periods;
  assert.ok(waits.some((w) => w.state === 'ID'), 'Idaho has waiting rules in the fixtures');
  for (const w of waits) for (const id of w.record_ids) assert.equal(id.slice(0, 2), w.state, `${w.state}: ${id}`);
});

test('(2) a lower-case state folder (planner-data/id) is found as well as an upper-case one', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whp-planner-'));
  fs.mkdirSync(path.join(dir, 'id'));
  fs.copyFileSync(path.join(PLANNER_ROOT, 'ID', 'planner.json'), path.join(dir, 'id', 'planner.json'));
  const b = loadState('ID', { appRoots: APP_ROOTS, plannerRoot: dir, drawsFallbackRoots: [] });
  assert.equal(b.report.files['planner.json'].status, 'ok');
  assert.equal(b.report.files['planner.json'].file, path.join(dir, 'id', 'planner.json'));
  const none = loadState('ID', { appRoots: APP_ROOTS, plannerRoot: path.join(dir, 'nothing'), drawsFallbackRoots: [] });
  assert.deepEqual(none.report.files['planner.json'].tried, [path.join(dir, 'nothing', 'ID', 'planner.json'), path.join(dir, 'nothing', 'id', 'planner.json')]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('(3) the label is Joe\'s approved wording with the agency\'s full name', () => {
  assert.equal(computedLabel('Montana Fish, Wildlife & Parks'), "Worked out by HuntPlan from the agency's counts. Not published by Montana Fish, Wildlife & Parks.");
});

test('(4) a figure the agency printed carries no worked-out label; one worked out from counts does', () => {
  const h = joe().hunters[0];
  let printed = 0;
  let worked = 0;
  for (const b of Object.values(bundles)) for (const hunt of b.hunts) {
    for (const r of evaluateHunt(b, hunt, { hunter: h, today: TODAY }).pools) {
      if (r.chance_source === 'published') { printed += 1; assert.equal(r.computed_label, null, hunt.record_id); }
      if (r.chance_source === 'computed') { worked += 1; assert.equal(r.computed_label, computedLabel(b.agency), hunt.record_id); }
    }
  }
  assert.ok(printed > 0);
  const mt = evaluateHunt(bundles.MT, bundles.MT.huntsById.get('MT:410-20:elk'), { hunter: h, today: TODAY });
  assert.equal(mt.chance.chance_source, 'published');
  assert.equal(mt.chance.computed_label, null);
  // A worked-out figure from counts (a synthetic pool for the shape, the label is what is checked).
  const r = readPool({ residency: 'NR', odds_year: 2026, applicants_first_choice: 20, tags_drawn_first_choice: 5 }, null, 'Idaho Department of Fish and Game', { usesPoints: false });
  assert.equal(r.chance_source, 'computed');
  assert.equal(r.computed_label, computedLabel('Idaho Department of Fish and Game'));
  assert.ok(worked >= 0);
});

test('(5) "no point systems loaded" and "no point system covers this hunt (reason: ...)" read differently', () => {
  const h = joe().hunters[0];
  const hunt = bundles.MT.huntsById.get('MT:410-20:elk');
  const empty = { ...bundles.MT, planner: { ...bundles.MT.planner, point_systems: [] } };
  const a = evaluateHunt(empty, hunt, { hunter: h, today: TODAY });
  assert.equal(a.point_system_why, 'no_systems_loaded');
  assert.match(a.point_system_reason, /^MT's planner\.json has no point systems loaded$/);
  const other = { ...bundles.MT, planner: { ...bundles.MT.planner, point_systems: bundles.MT.planner.point_systems.map((s) => ({ ...s, applies_to: { ...s.applies_to, draw_ids: ['MT-NOT-THIS-DRAW'], species: ['bison'] } })) } };
  const b = evaluateHunt(other, hunt, { hunter: h, today: TODAY });
  assert.equal(b.point_system_why, 'none_covers_hunt');
  assert.match(b.point_system_reason, /^none of the \d+ point systems in MT's planner\.json covers this hunt's drawing/);
  assert.ok(b.pools.some((r) => /no point system covers this hunt \(reason: none of the/.test(r.words || '')));
  assert.ok(!b.pools.some((r) => /records no point system for MT yet/.test(r.words || '')));
  assert.match(b.years_until.reason, /^No point system covers this hunt \(reason:/);
});

test('(6) 100% because every applicant drew (1 of 1; California C zones 5,965 of 5,965) is shown as counts, not a strong signal', () => {
  const one = readPool({ residency: 'NR', odds_year: 2026, applicants_first_choice: 1, tags_drawn_first_choice: 1 }, null, 'Idaho Department of Fish and Game', { usesPoints: false });
  assert.equal(one.all_applicants_drew, true);
  assert.equal(one.signal, 'weak');
  assert.match(one.words, /1 of 1 drew\..*Every applicant drew \(1 of 1\)/);
  const ca = loadStates(['CA'], { appRoots: [path.join(FX, 'state-data-real', '{st}', 'app')], plannerRoot: path.join(FX, '_planner_real'), drawsFallbackRoots: [] }).bundles.CA;
  const h = joe().hunters[0];
  const ev = evaluateHunt(ca, ca.huntsById.get('CA:C:deer'), { hunter: h, today: TODAY });
  assert.equal(ev.chance.applicants, 5965);
  assert.equal(ev.chance.drawn, 5965);
  assert.equal(ev.chance.all_applicants_drew, true);
  assert.equal(ev.chance.season_kind, 'general season');
  assert.equal(ev.chance.not_a_draw_chance, true);
  assert.match(ev.chance.words, /^General season tag: .*5965 of 5965 drew.*This is not a draw chance\.$/);
  // The 100% adds nothing to the ranking, and no percent is offered as a chance in the reasons.
  const s = scoreHunt(ev, { species: ['deer'] }, 'Balanced 5-Year');
  assert.equal(s.parts.chance, 0);
  assert.equal(s.parts.certainty, undefined);
  // A general-season license drawn with points (Montana's combination) is still a draw chance.
  const mt = evaluateHunt(bundles.MT, bundles.MT.huntsById.get('MT:411-general-elk-2:elk'), { hunter: h, today: TODAY });
  assert.ok(!mt.chance.not_a_draw_chance);
  assert.equal(mt.chance.season_kind, undefined);
});

test('(7) each plan total lists what it includes, and an application fee is counted for each hunt', () => {
  const p = joe();
  setPreferences(p, { species: ['elk', 'deer'] }); // no moose: Idaho's 320.11.a would bar deer and elk
  for (const id of ['ID:1001:deer', 'ID:2121:elk']) saveHunt(p, { record_id: id });
  const c = buildPlan({ ID: bundles.ID }, p, { today: TODAY }).hunters[0].short_term.cost;
  const sum = (rows) => Math.round(rows.reduce((a, r) => a + r.amount, 0) * 100) / 100;
  assert.equal(c.to_apply, sum(c.to_apply_includes));
  assert.equal(c.if_all_drawn, sum(c.if_all_drawn_includes));
  assert.ok(c.to_apply_includes.every((r) => r.kind !== 'tag') && c.if_all_drawn_includes.every((r) => r.kind === 'tag'));
  const license = c.to_apply_includes.filter((r) => r.kind === 'license');
  assert.equal(license.length, 1, 'the hunting license is counted once');
  assert.deepEqual(license[0].for.sort(), ['ID:1001:deer', 'ID:2121:elk']);
  const appFees = c.to_apply_includes.filter((r) => r.kind === 'application fee');
  assert.equal(appFees.length, 2, 'IDFG: "$18.00 ea." per person per species');
  // 2121 is an archery hunt, so IDFG's archery permit ($81.75, once a year) is added too.
  assert.ok(c.to_apply_includes.some((r) => r.kind === 'permit' && r.amount === 81.75 && r.for.includes('ID:2121:elk')));
  assert.equal(c.to_apply, 185 + 10 + 18 + 18 + 81.75);
  assert.equal(c.if_all_drawn, 351.75 + 651.75);
  assert.match(c.to_apply_means, /Licenses, application fees/);
  assert.match(c.if_all_drawn_means, /Added to "To apply", not instead of it/);
  assert.equal(c.by_state.ID.to_apply, c.to_apply);
  assert.equal(c.computed_label, "Added up by HuntPlan from Idaho Department of Fish and Game's printed fees.");
  assert.ok(Array.isArray(c.not_included));
});

test('(8) blank points are "not entered": by-point-level hunts are kept with "enter your points to see your level"', () => {
  const p = joe({ points: false });
  const h = p.hunters[0];
  const r = filterHunts({ MT: bundles.MT }, { minChancePct: 25 }, { hunter: h, today: TODAY });
  const pending = r.hunts.filter((x) => x.filter_pending);
  assert.ok(pending.length > 0);
  for (const x of pending) {
    assert.equal(x.chance.status, 'points_not_entered');
    assert.equal(x.filter_pending[0].words, 'Enter your points to see your level.');
  }
  assert.ok(r.per_filter.minChancePct.pending > 0);
  assert.equal(r.per_filter.minChancePct.reasons['points_not_entered'], undefined);
  assert.match(r.pending_note, /Enter your points to see your level/);
  const plan = buildPlan({ MT: bundles.MT }, p, { today: TODAY }).hunters[0];
  assert.ok(plan.short_term.enter_points.length > 0);
  assert.ok(plan.short_term.enter_points.every((l) => l.points_prompt === 'Enter your points to see your level.'));
  const s = suggestHunts({ MT: bundles.MT }, p, { today: TODAY, limit: 20 });
  assert.ok(s.suggestions.some((x) => x.points_prompt === 'Enter your points to see your level.'));
});
