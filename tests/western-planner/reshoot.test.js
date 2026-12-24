// Fixes from the 11-state prototype re-shoot (prototypes/western_planner/README.md, "Engine problems found"):
// California's trophy object as printed words, plan_for: false hunts in Find, weak figures sorted after real draw
// chances, no applicants at a level, fewer than five applicants, the cost label, and an id on Idaho's words-only rule.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  loadStates, evaluateHunt, filterHunts, buildPlan, createProfile, addHunter, setPreferences, trophyFigures, costLabel, computedLabel,
} from '../../engine/western/index.js';
import { chanceTier } from '../../engine/western/filters.js';
import { trophyWords } from '../../engine/western/score.js';
import { FEW_APPLICANTS } from '../../engine/western/models/common.js';
import { fixtures, FX, TODAY } from './helpers.js';

const REAL = { appRoots: [path.join(FX, 'state-data-real', '{st}', 'app')], plannerRoot: path.join(FX, '_planner_real'), drawsFallbackRoots: [] };
const real = loadStates(['CA', 'WY', 'AZ', 'MT'], REAL).bundles;
const { bundles } = fixtures(['MT', 'ID', 'WY', 'NM', 'UT', 'CA']);

function person(home, points = {}) {
  const p = createProfile();
  addHunter(p, { name: 'Joe', home_state: home, age: 44, weapons: ['archery', 'rifle', 'muzzleloader'], points });
  return p;
}

test('(1) California zone C: trophy_or_quality (an object) reads as printed values with their labels', () => {
  const h = real.CA.huntsById.get('CA:C:deer');
  const figs = trophyFigures(h.features);
  assert.ok(figs.length >= 2);
  for (const f of figs) assert.ok(!/\[object Object\]/.test(String(f.value_printed)), JSON.stringify(f));
  const cls = figs.find((f) => f.name === 'CDFW deer tag class');
  assert.equal(cls.value_printed, 'premium');
  const bucks = figs.find((f) => /antler class reported bucks/.test(f.name) && /^C1: /.test(f.value_printed));
  assert.match(bucks.value_printed, /^C1: Spike Bucks 0, 2-Point Bucks 53, 3-Point Bucks 75, 4-Point Bucks 50, 5-Point or > Bucks 10$/);
  assert.equal(bucks.year, 2025);
  const ev = evaluateHunt(real.CA, h, { hunter: person('OR').hunters[0], today: TODAY });
  const words = trophyWords(ev);
  assert.ok(!/object Object/.test(words), words);
  assert.match(words, /California Department of Fish and Wildlife, CDFW deer tag class: premium/);
  assert.match(words, /antler class reported bucks \(2025\): C1: Spike Bucks 0/);
});

test('(2) Find leaves out hunts from a season not being planned (plan_for: false), unless asked, then marks them', () => {
  const nm = { NM: bundles.NM };
  const old = bundles.NM.hunts.filter((h) => h.plan_for === false).map((h) => h.record_id);
  assert.ok(old.includes('NM:ELK-3-204:elk'), old.join(', '));
  const r = filterHunts(nm, {}, { hunter: person('OR').hunters[0], today: TODAY });
  assert.ok(!r.hunts.some((h) => old.includes(h.record_id)));
  assert.equal(r.other_seasons.left_out, old.length);
  assert.match(r.other_seasons_note, new RegExp(`^${old.length} hunts from a season not being planned were left out`));
  const all = filterHunts(nm, {}, { hunter: person('OR').hunters[0], today: TODAY, include_other_seasons: true });
  const marked = all.hunts.filter((h) => old.includes(h.record_id));
  assert.equal(marked.length, old.length);
  for (const m of marked) {
    assert.equal(m.not_planned_season, true);
    assert.match(m.not_planned_words, /not the one planned \(NM\/planner\.json hunt_features plan_for: false\)\./);
  }
  assert.equal(all.other_seasons.kept_marked, old.length);
});

test('(4) no applicants at a level: never a chance figure, "No applicants at this level" (WY 016-4 at 5 points)', () => {
  const p = person('OR', { WY: { 'WY-PREF-NR-ELK-DEER-ANTELOPE': 5 } });
  const ev = evaluateHunt(real.WY, real.WY.huntsById.get('WY:016-4:elk'), { hunter: p.hunters[0], today: TODAY });
  const zero = ev.pools.find((x) => x.status === 'no_applicants_at_level');
  assert.ok(zero, JSON.stringify(ev.pools.map((x) => [x.status, x.words])));
  assert.equal(zero.chance_pct, null);
  assert.equal(zero.odds_pct_published, null);
  assert.equal(zero.odds_pct_printed_for_no_applicants, 100, 'WGFD\'s printed 100% kept for the record only');
  assert.equal(zero.no_applicants, true);
  assert.match(zero.words, /^No applicants at this level: Wyoming Game and Fish Department's 2026 drawing, nonresident applicants at 5 points: 0 applied\.$/);
  assert.ok(!/100%/.test(zero.words));
  for (const x of ev.pools) if (x.applicants === 0) assert.equal(x.chance_pct, null, x.words);
});

test('(4) fewer than 5 applicants: the figure is shown as printed or counted, marked weak with the count (AZ 3163)', () => {
  assert.equal(FEW_APPLICANTS, 5);
  const h = real.AZ.huntsById.get('AZ:3163:elk');
  const at = (pts) => evaluateHunt(real.AZ, h, { hunter: person('OR', { AZ: { 'AZ-BONUS': pts } }).hunters[0], today: TODAY }).pools.find((x) => x.residency === 'NR');
  const four = at(4); // AZGFD's line: 1 applicant, 0 permits
  assert.equal(four.chance_pct, 0);
  assert.equal(four.few_applicants, true);
  assert.equal(four.signal, 'weak');
  assert.match(four.words, /Only 1 applicant at this level, so Arizona Game and Fish Department's 0% rests on 1 application\./);
  const one = at(1); // 1 of 1: every applicant drew (already weak)
  assert.equal(one.chance_pct, 100);
  assert.equal(one.signal, 'weak');
  assert.equal(one.all_applicants_drew, true);
  const two = at(2); // 0 of 0
  assert.equal(two.status, 'no_applicants_at_level');
  assert.equal(two.chance_pct, null);
});

test('(3) sort by chance: real draw chances first, then weak figures (every applicant drew, few applicants), then none', () => {
  const p = person('OR', { WY: { 'WY-PREF-NR-ELK-DEER-ANTELOPE': 5 }, AZ: { 'AZ-BONUS': 1 }, MT: { 'MT-NR-BONUS-PERMIT': 0 } });
  const r = filterHunts({ ...bundles, AZ: real.AZ, WY: real.WY }, {}, { hunter: p.hunters[0], today: TODAY });
  const tiers = r.hunts.map(chanceTier);
  for (let i = 1; i < tiers.length; i += 1) assert.ok(tiers[i] >= tiers[i - 1], `${r.hunts[i].record_id} (tier ${tiers[i]}) after ${r.hunts[i - 1].record_id} (tier ${tiers[i - 1]})`);
  assert.ok(tiers.includes(0) && tiers.includes(1), JSON.stringify(tiers));
  const firstWeak = r.hunts.find((h) => chanceTier(h) === 1);
  const lastReal = [...r.hunts].reverse().find((h) => chanceTier(h) === 0);
  assert.ok(r.hunts.indexOf(lastReal) < r.hunts.indexOf(firstWeak));
  // Arizona 3163's 1 of 1 at one point is a 100%, yet sits after every real draw chance.
  const az = r.hunts.find((h) => h.record_id === 'AZ:3163:elk');
  assert.equal(az.chance.chance_pct, 100);
  assert.equal(chanceTier(az), 1);
  assert.ok(r.hunts.indexOf(az) > r.hunts.indexOf(lastReal));
  assert.match(r.sort_label, /Weak figures .* come after real draw chances/);
});

test('(5) cost sums read "Added up by HuntPlan from <agency>\'s printed fees."; the counts label stays on chances', () => {
  assert.equal(costLabel('Idaho Department of Fish and Game'), "Added up by HuntPlan from Idaho Department of Fish and Game's printed fees.");
  assert.equal(costLabel(['Montana Fish, Wildlife & Parks', 'Idaho Department of Fish and Game']), "Added up by HuntPlan from Montana Fish, Wildlife & Parks' and Idaho Department of Fish and Game's printed fees.");
  const p = person('OR');
  setPreferences(p, { species: ['elk', 'deer'] });
  const plan = buildPlan({ MT: bundles.MT, ID: bundles.ID }, p, { today: TODAY });
  const st = plan.hunters[0].short_term;
  assert.match(st.cost.computed_label, /^Added up by HuntPlan from .* printed fees\.$/);
  for (const b of Object.values(st.cost.by_state)) assert.equal(b.computed_label, costLabel(b.agency));
  for (const l of [...st.apply, ...st.over_the_counter]) {
    if (l.cost && l.cost.known) assert.equal(l.cost.computed_label, costLabel(l.agency), l.record_id);
    if (l.chance && l.chance.computed_label) assert.equal(l.chance.computed_label, computedLabel(l.agency), l.record_id);
  }
  for (const y of plan.hunters[0].long_term.yearly_cost || []) assert.ok(!/counts/.test(y.computed_label), y.computed_label);
});

test('(6) Idaho\'s moose / sheep / goat same-year rule carries a stable id, the lines it is for, and the limit applying it', () => {
  const p = person('OR');
  setPreferences(p, { species: ['moose', 'elk', 'deer'] });
  const plan = buildPlan({ ID: bundles.ID }, p, { today: TODAY });
  const rules = plan.hunters[0].short_term.same_year_rules_in_words;
  const msg = rules.find((r) => /bighorn sheep, mountain goat, grizzly bear or moose/.test(r.words));
  assert.ok(msg, JSON.stringify(rules));
  assert.match(msg.rule_id, /^ID\/draws\.json:ID-CH-MSG-1-2026\.requires\[\d+\]$/);
  assert.ok(msg.for.length > 0 && msg.for.every((id) => bundles.ID.huntsById.has(id)), JSON.stringify(msg.for));
  assert.equal(msg.limit_id, 'ID-IDAPA-320-11-A');
  assert.equal(msg.applied, true);
  assert.match(msg.applied_as.record_id, /^ID\/planner\.json#same_year_limits\[\d+\]:ID-IDAPA-320-11-A$/);
  for (const r of rules) assert.ok(r.rule_id, JSON.stringify(r));
});

test('(7) rankings and measured land carry their own labels; the counts label stays on chances only', async () => {
  const { RANK_LABEL, landLabel, suggestHunts, mapSourceOf } = await import('../../engine/western/index.js');
  assert.equal(RANK_LABEL, 'Ranked by HuntPlan from the figures shown. Not an agency ranking.');
  const p = person('OR');
  setPreferences(p, { species: ['elk', 'deer'] });
  const s = suggestHunts({ MT: bundles.MT, ID: bundles.ID }, p, { today: TODAY, limit: 10 });
  assert.ok(s.suggestions.length);
  for (const x of s.suggestions) assert.equal(x.ranking.computed_label, RANK_LABEL, x.record_id);
  const plan = buildPlan({ MT: bundles.MT, ID: bundles.ID }, p, { today: TODAY });
  for (const l of plan.hunters[0].short_term.apply) if (l.ranking) assert.equal(l.ranking.computed_label, RANK_LABEL);
  // Measured land names the map source given in the data, never the counts label.
  const ca = real.CA.huntsById.get('CA:C:deer').features;
  assert.equal(ca.public_land_map_source, 'BLM California Surface Management Agency and Land Status');
  assert.equal(ca.public_land_pct_measured_computed_label, 'Measured by HuntPlan from BLM California Surface Management Agency and Land Status maps. Not published by California Department of Fish and Wildlife.');
  const ak = loadStates(['AK'], REAL).bundles.AK.huntsById.get('AK:DM160:moose').features;
  assert.equal(ak.public_land_pct_measured_computed_label, 'Measured by HuntPlan from BLM, FWS, USFS, NPS and Census maps. Not published by Alaska Department of Fish and Game.');
  const mt = real.MT.hunts.map((h) => h.features).find((f) => f && f.public_land_pct_measured !== null && f.public_land_pct_measured !== undefined);
  assert.equal(mt.public_land_map_source, 'BLM National Surface Management Agency');
  assert.equal(mapSourceOf({ public_land_measured_label: 'Measured by HuntPlan from federal map files (BLM Surface Management Agency, BLM and Forest Service wilderness layers) over NDOW\'s unit boundaries.' }),
    'BLM Surface Management Agency, BLM and Forest Service wilderness');
  assert.equal(landLabel(null, 'X'), 'Measured by HuntPlan from land-ownership maps. Not published by X.');
  for (const st of [real.CA, real.MT, real.WY, real.AZ]) for (const h of st.hunts) {
    const f = h.features;
    if (f && f.public_land_pct_measured_computed_label) assert.ok(!/counts/.test(f.public_land_pct_measured_computed_label), h.record_id);
  }
});
