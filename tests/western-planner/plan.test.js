// Suggestions with the weapon flag, and the three-state plan for a nonresident archery + rifle + muzzleloader
// hunter. Every plan line must trace to records that exist in the fixtures.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  suggestHunts, buildPlan, lineRecordIds, createProfile, addHunter, setPoints, setPreferences, saveHunt, addParty,
  STRATEGIES, computedLabel, evaluateHunt,
} from '../../engine/western/index.js';
import { fixtures, TODAY, resolveRecordId } from './helpers.js';

const { bundles: all } = fixtures(['MT', 'ID', 'WY', 'NV', 'UT', 'CA']);
const three = { MT: all.MT, ID: all.ID, WY: all.WY };

function joe() {
  const p = createProfile();
  const h = addHunter(p, { name: 'Joe', home_state: 'OR', age: 44, weapons: ['archery', 'rifle', 'muzzleloader'] });
  setPoints(p, h.id, 'MT', 'MT-NR-COMBO-PREF', 2);
  setPoints(p, h.id, 'MT', 'MT-BONUS-SQUARED', 3, 'elk');
  setPoints(p, h.id, 'WY', 'WY-NR-ELK-PREF', 5, 'elk');
  setPoints(p, h.id, 'WY', 'WY-NR-MOOSE-PREF', 2, 'moose');
  setPreferences(p, { species: ['elk', 'moose'], months: [9, 10, 11], certainty: 'Moderate 75%+', budget_per_year: 6000, travel: { states: ['MT', 'WY', 'ID'] } });
  return { p, h: p.hunters[0] };
}

function everyLine(H) {
  return [
    ...H.short_term.apply, ...H.short_term.over_the_counter, ...H.short_term.points_only, ...H.short_term.blocked,
    ...H.medium_term.lines, ...H.long_term.lines, ...H.long_term.point_purchases_by_year,
  ];
}

test('suggestions outside the hunter\'s weapons are included and flagged "Not one of your weapons: <weapon>"', () => {
  const p = createProfile();
  const h = addHunter(p, { name: 'Bow hunter', home_state: 'OR', weapons: ['archery'] });
  setPreferences(p, { species: ['elk'] });
  const s = suggestHunts({ MT: all.MT }, p, { hunterId: h.id, today: TODAY, perGroup: 10, limit: 50 });
  const rifleOnly = s.suggestions.find((x) => x.record_id === 'MT:250-46:elk');
  assert.ok(rifleOnly, '250-46 (no archery season) is still suggested');
  assert.match(rifleOnly.weapon_flag, /^Not one of your weapons: /);
  assert.match(rifleOnly.weapon_flag, /rifle/);
  const bow = s.suggestions.find((x) => x.record_id === 'MT:410-21:elk');
  assert.equal(bow.weapon_flag, null);
  // A flagged hunt ranks below the same kind of hunt in the hunter's own weapon.
  assert.ok(s.suggestions.indexOf(bow) < s.suggestions.indexOf(rifleOnly));
  // Left out entirely only when asked.
  const strict = suggestHunts({ MT: all.MT }, p, { hunterId: h.id, today: TODAY, perGroup: 10, includeOtherWeapons: false });
  assert.ok(!strict.suggestions.some((x) => x.weapon_flag));
  assert.ok(strict.left_out.weapon > 0);
});

test('a suggestion says why in plain words from the records, and shows the step first', () => {
  const { p, h } = joe();
  const s = suggestHunts(all, p, { hunterId: h.id, today: TODAY, limit: 30 });
  assert.ok(s.suggestions.length > 0);
  for (const x of s.suggestions) {
    assert.ok(Array.isArray(x.why) && x.why.length > 0, x.record_id);
    for (const id of lineRecordIds(x)) assert.ok(resolveRecordId(id), `${x.record_id}: ${id}`);
    assert.equal(x.ranking.computed_label, 'Ranked by HuntPlan from the figures shown. Not an agency ranking.');
  }
  const mt = s.suggestions.find((x) => x.state === 'MT' && x.step_draws.some((d) => d.draw_id === 'MT-NR-COMBO-2026'));
  assert.ok(mt, 'a Montana permit suggestion carries the combination step');
  assert.ok(mt.steps.some((w) => /Combination License/.test(w)));
  // States the hunter didn't name still come up (Nevada, Utah), ranked lower but present.
  assert.ok(s.suggestions.some((x) => !['MT', 'WY', 'ID'].includes(x.state)));
});

test('three-state plan (MT, ID, WY) for a nonresident archery + rifle + muzzleloader hunter', () => {
  const { p, h } = joe();
  const plan = buildPlan(three, p, { today: TODAY });
  assert.equal(plan.format, 'WHP-PLAN');
  assert.equal(plan.plan_year, 2027);
  const H = plan.hunters[0];
  assert.equal(H.hunter_id, h.id);
  assert.deepEqual(H.weapons, ['archery', 'rifle', 'muzzleloader']);

  // Short term: something to apply for in each state, each with why and the draws it uses.
  assert.deepEqual([...new Set(H.short_term.apply.map((l) => l.state))].sort(), ['ID', 'MT', 'WY']);
  for (const l of H.short_term.apply) {
    assert.ok(l.why_chosen, l.record_id);
    assert.ok(l.main_draw_ids.length, l.record_id);
    assert.equal(l.residency, 'NR');
  }
  // Deadlines in date order (dates not yet out go last, with the last published date beside them).
  const dates = H.short_term.deadlines.map((d) => d.apply_close || '9999');
  assert.deepEqual(dates, [...dates].sort());
  assert.ok(H.short_term.deadlines.filter((d) => d.status === 'dates not out yet').every((d) => d.last_published));
  // Cost from planner.json costs, labelled as HuntPlan's sum.
  assert.ok(H.short_term.cost.to_apply > 0);
  assert.equal(H.short_term.cost.computed_label, "Added up by HuntPlan from Montana Fish, Wildlife & Parks', Idaho Department of Fish and Game's and Wyoming Game and Fish Department's printed fees.");

  // Points only: never for a species the plan already applies for in that system; one or the other is allowed.
  assert.ok(H.short_term.apply.some((l) => l.point_system.system_id === 'WY-NR-MOOSE-PREF'));
  for (const x of H.short_term.points_only) assert.ok(!H.short_term.apply.some((l) => l.state === x.state && l.species === x.species && l.point_system.system_id === x.system_id), x.system_id);

  // Medium and long term: years until counts from the latest published lowest level, never a forecast.
  const later = [...H.medium_term.lines, ...H.long_term.lines].filter((l) => l.years_until && l.years_until.years !== null && l.years_until.years !== undefined);
  assert.ok(later.length > 0);
  for (const l of later) {
    assert.ok(l.years_until.counted_from && Number.isFinite(l.years_until.counted_from.lowest_point_level_drawn), l.record_id);
    assert.match(l.years_until.not_a_forecast, /not a forecast/i);
    assert.equal(l.years_until.computed_label, computedLabel(l.agency));
  }
  // Earlier years are shown beside the latest one where planner.json history has them (Montana 410-21).
  for (const l of [...H.short_term.apply, ...H.medium_term.lines, ...H.long_term.lines]) {
    assert.ok(Array.isArray(l.earlier_years), l.record_id);
    assert.ok(l.earlier_years.every((y) => y.year !== l.chance.odds_year), `${l.record_id}: the latest year is not repeated as an earlier year`);
  }
  // Long term: hard hunts (under 10% in the agency's figures) and the yearly point purchases with cost.
  assert.ok(H.long_term.lines.some((l) => l.species_group === 'moose' || /moose/.test(l.species)));
  assert.ok(H.long_term.point_purchases_by_year.length > 0);
  assert.ok(H.long_term.yearly_cost.every((y) => /^Added up by HuntPlan from .* printed fees\.$/.test(y.computed_label)), JSON.stringify(H.long_term.yearly_cost.map((y) => y.computed_label)));
  assert.ok(H.long_term.waiting_periods.some((w) => /Five-year wait|not drawn for moose/i.test(w.words)));

  // Every line traces to its source records, and every record id names a record in the fixtures.
  for (const l of everyLine(H)) {
    const ids = lineRecordIds(l);
    assert.ok(ids.length > 0, `${l.record_id || l.system_id}: no record ids`);
    for (const id of ids) assert.ok(resolveRecordId(id), `${l.record_id || l.towards}: ${id} does not resolve`);
  }
  for (const d of H.short_term.deadlines) for (const id of d.record_ids) assert.ok(resolveRecordId(id), id);
  assert.match(plan.rules.never_simulated, /No drawing is simulated/);
});

test('earlier years are shown beside the latest published year, from planner.json history (Montana 2022-2025 beside 2026)', () => {
  const p = createProfile();
  const h = addHunter(p, { name: 'Joe', home_state: 'OR', weapons: ['archery', 'rifle', 'muzzleloader'] });
  setPoints(p, h.id, 'MT', 'MT-NR-COMBO-PREF', 2);
  setPoints(p, h.id, 'MT', 'MT-BONUS-SQUARED', 4, 'elk');
  setPreferences(p, { species: ['elk'] });
  saveHunt(p, { record_id: 'MT:410-20:elk' });
  const H = buildPlan({ MT: all.MT }, p, { today: TODAY }).hunters[0];
  const line = [...H.short_term.apply, ...H.medium_term.lines, ...H.long_term.lines].find((l) => l.record_id === 'MT:410-20:elk');
  assert.ok(line);
  assert.equal(line.chance.odds_year, 2026);
  assert.equal(line.years_until.counted_from.year, 2026);
  assert.equal(line.years_until.counted_from.lowest_point_level_drawn, 8);
  assert.equal(line.years_until.years, 4);
  // FWP's own earlier years, as printed (2025: no nonresident drew, so no lowest level).
  assert.deepEqual(line.earlier_years.map((y) => [y.year, y.lowest_point_level_drawn]), [[2025, null], [2024, 11], [2023, 9], [2022, 9]]);
  for (const y of line.earlier_years) assert.ok(resolveRecordId(y.record_id), y.record_id);
  // Nevada: the app odds are NDOW's 2025 tables, and the planner history's 2025 line is the same year, so nothing is repeated.
  const q = createProfile();
  const n = addHunter(q, { name: 'Joe', home_state: 'OR', weapons: ['rifle'] });
  setPoints(q, n.id, 'NV', 'NV-BONUS', 5);
  const ev = evaluateHunt(all.NV, all.NV.huntsById.get('NV:2251:pronghorn#011'), { hunter: q.hunters[0], today: TODAY });
  assert.equal(ev.chance.odds_year, 2025);
  assert.deepEqual(ev.earlier_years, []);
});

test('strategy presets are Oregon\'s cards, and each changes the plan by its own rule', () => {
  assert.deepEqual(STRATEGIES.map((s) => s.key), ['Draw ASAP', 'Annual Hunter', 'Trophy Hunt', 'Balanced 5-Year', 'Balanced 10-Year', 'Youth Priority']);
  const { p } = joe();
  const asap = buildPlan(three, p, { today: TODAY, strategy: 'Draw ASAP' }).hunters[0];
  const trophy = buildPlan(three, p, { today: TODAY, strategy: 'Trophy Hunt' }).hunters[0];
  assert.equal(asap.strategy.key, 'Draw ASAP');
  assert.equal(asap.threshold_pct, 75); // the hunter's certainty (Moderate 75%+) is used first, as in Oregon
  assert.ok(trophy.short_term.apply.some((l) => /Trophy Hunt/.test(l.why_chosen)));
});

test('a party plan applies the state\'s own party rule, or says it has none', () => {
  const { p, h } = joe();
  const b = addHunter(p, { name: 'Brother', home_state: 'OR', weapons: ['rifle'] });
  setPoints(p, b.id, 'MT', 'MT-NR-COMBO-PREF', 1);
  setPoints(p, b.id, 'MT', 'MT-BONUS-SQUARED', 0, 'elk');
  setPoints(p, b.id, 'WY', 'WY-NR-ELK-PREF', 2, 'elk');
  addParty(p, { name: 'Joe and Brother', hunter_ids: [h.id, b.id] });
  const plan = buildPlan(three, p, { today: TODAY });
  const party = plan.parties[0];
  assert.equal(party.members.length, 2);
  for (const l of party.short_term) {
    assert.equal(l.members.length, 2);
    for (const id of lineRecordIds(l)) assert.ok(resolveRecordId(id), id);
  }
  // Wyoming averages party points to the 4th decimal (WGFD's words): (5 + 2) / 2 = 3.5.
  const wy = party.short_term.find((l) => l.state === 'WY');
  assert.ok(wy);
  assert.equal(wy.party_points.points, 3.5);
  assert.equal(wy.party_points.decimals, 4);
  assert.match(wy.party_points.source, /averaged to the 4th decimal point/);
  // Montana's combination: (2 + 1) / 2 = 1.5, and FWP's .2 - 1.8 PP group drew 0% in 2026, so it is not offered as ready.
  assert.ok(!party.short_term.some((l) => l.record_id === 'MT:411-general-elk-2:elk'));
  // Idaho has no points: the party simply applies together.
  const id = party.short_term.find((l) => l.state === 'ID');
  assert.equal(id.party_points.points, 0);
});

test('the yearly budget leaves out the lowest-ranked lines and says so; saved hunts are never dropped', () => {
  const { p } = joe();
  saveHunt(p, { record_id: 'WY:025-1:moose' });
  setPreferences(p, { budget_per_year: 500 });
  const H = buildPlan(three, p, { today: TODAY }).hunters[0];
  assert.ok(H.short_term.over_budget.length > 0);
  const last = H.short_term.over_budget.at(-1);
  assert.ok(H.short_term.over_budget.slice(0, -1).every((o) => /Over your \$500 yearly budget/.test(o.words)));
  assert.match(last.words, /^Without these, applying (still )?costs \$/); // added up again, shared licenses included
  assert.ok(!H.short_term.over_budget.some((o) => o.record_id === 'WY:025-1:moose'));
});
