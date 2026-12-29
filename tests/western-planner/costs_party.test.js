// When fees are charged (planner.json fee_timing), fees that are not this hunter's, choices and "each further" prices,
// party size limits, an average of exactly a half, and Montana's bonus formula. Prices and quotes are the agencies' own;
// the last tests read the repository's planner-data, and are skipped where it isn't beside the engine (the website's copy).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { costFor, feeTimingFor, refundWords, costWords, partyPoints, partyLimit, modelFor, buildPlan, createProfile, addHunter, addParty, setPoints, setPreferences, loadStates, validatePlanner } from '../../engine/western/index.js';
import { FX, APP_ROOTS, TODAY } from './helpers.js';

const bundleOf = (state, agency, draws, planner) => ({ state, agency, planner, drawsById: new Map(draws.map(([draw_id, kind]) => [draw_id, { draw_id, kind }])) });
const huntOf = (hunt_id, species, cost_ids) => ({ hunt_id, join_key: hunt_id, species, features: cost_ids === undefined ? {} : { cost_ids } });
const paid = (c) => [c.to_apply.total, c.if_drawn.total];

const AZ_COSTS = [
  { cost_id: 'AZ-LIC-HUNT-R', residency: 'resident', item: 'license', name: 'General Hunting', amount: 37, required_for: ['AZ-PE-2026'], note: 'One license is needed to apply (General Hunting or Combination Hunt and Fish).' },
  { cost_id: 'AZ-LIC-COMBO-R', residency: 'resident', item: 'license', name: 'Combination Hunt and Fish', amount: 57, required_for: ['AZ-PE-2026'], note: 'Also fishing; either this or the General Hunting license.' },
  { cost_id: 'AZ-APP-R', residency: 'resident', item: 'application fee', name: 'Application fee (already inside each hunt permit-tag and bonus point price)', amount: 13, required_for: ['AZ-PE-2026'], optional: true },
  { cost_id: 'AZ-TAG-ELK-R', residency: 'resident', item: 'tag', name: 'Elk', species: 'elk', amount: 148, required_for: ['AZ-PE-2026'] },
  { cost_id: 'AZ-RNP-ELK-R', residency: 'resident', item: 'tag', name: 'Restricted nonpermit-tag, elk', species: 'elk', amount: 135, required_for: ['hunter pool'] },
];
const AZ_TIMING = [
  { cost_ids: ['AZ-APP-R'], draw_ids: ['AZ-PE-2026'], charged: 'with application', refundable_if_not_drawn: false, quote: 'The permit application fee; and', source_url: 'https://www.azgfd.com/' },
  { cost_ids: ['AZ-TAG-ELK-R'], charged: 'only if drawn', refundable_if_not_drawn: null, quote: 'If an applicant is successful in the computer draw, the Department shall charge the hunt permit-tag fee', source_url: 'https://www.azgfd.com/' },
  { cost_ids: ['AZ-LIC-HUNT-R', 'AZ-LIC-COMBO-R'], charged: 'with application', refundable_if_not_drawn: false, quote: 'A license fee submitted with a valid application', source_url: 'https://www.azgfd.com/' },
];
const az = (timing) => bundleOf('AZ', 'Arizona Game and Fish Department', [['AZ-PE-2026', 'draw'], ['AZ-POOL-2026', 'draw']], { costs: AZ_COSTS, ...(timing ? { fee_timing: timing } : {}) });
const AZ_IDS = { resident: ['AZ-LIC-HUNT-R', 'AZ-LIC-COMBO-R', 'AZ-TAG-ELK-R'] };

test('fee_timing: an application fee inside a tag price is paid to apply, the rest only if drawn; the total is the same', () => {
  const h = huntOf('3175', 'elk', AZ_IDS);
  const before = costFor(az(null), h, 'R', ['AZ-PE-2026'], []);
  assert.deepEqual(paid(before), [37, 148], 'without the list nothing changes');
  assert.equal(before.to_apply.refunded_if_not_drawn, undefined);
  const c = costFor(az(AZ_TIMING), h, 'R', ['AZ-PE-2026'], []);
  assert.deepEqual(paid(c), [50, 135]);
  assert.equal(c.to_apply.kept_if_not_drawn.total, 50);
  assert.equal(c.to_apply.refunded_if_not_drawn.total, 0);
  assert.equal(refundWords(c), null);
  assert.deepEqual(c.items.map((x) => [x.key, x.amount]), [['AZ-LIC-HUNT-R', 37], ['AZ-TAG-ELK-R', 148]], 'items stay the printed lines');
  assert.deepEqual(c.to_apply.items.map((x) => x.key), ['AZ-LIC-HUNT-R', 'AZ-TAG-ELK-R#application-fee']);
  assert.match(c.to_apply.items[1].note, /prints \$148 with the \$13 application fee in it/);
  assert.equal(c.or_instead[0].key, 'AZ-LIC-COMBO-R');
});

test('fee_timing: a tag from another drawing (Arizona\'s hunter pool) has no application fee taken out of it', () => {
  const c = costFor(az([...AZ_TIMING, { cost_ids: ['AZ-RNP-ELK-R'], charged: 'only if drawn', refundable_if_not_drawn: null, quote: 'q', source_url: 'https://www.azgfd.com/' }]), huntOf('P1', 'elk', { resident: ['AZ-RNP-ELK-R'] }), 'R', ['AZ-POOL-2026'], []);
  assert.deepEqual(paid(c), [0, 135]);
});

test('Arizona hunts that name no licenses: General or Combination is a choice, not both', () => {
  const c = costFor(az(null), huntOf('PM1', 'elk', null), 'R', ['AZ-PE-2026'], []);
  assert.deepEqual(paid(c), [37, 148]);
  assert.deepEqual(c.or_instead.map((x) => x.amount), [57]);
});

test('fee_timing: New Mexico\'s license is paid in full to apply and refunded less the $13 fee; bear is bought once drawn', () => {
  const nm = bundleOf('NM', 'New Mexico Department of Wildlife', [['NM-DRAW2-BIG-GAME-2027', 'draw'], ['NM-DRAW1-BEAR-TURKEY-2027', 'draw']], {
    costs: [
      { cost_id: 'LIC', residency: 'nonresident', item: 'license', name: 'Game-Hunting License', amount: 90, required_for: ['hunting'] },
      { cost_id: 'IN', residency: 'nonresident', item: 'application fee', agency_name: 'nonrefundable application fee (included in every draw license fee)', species: 'deer; elk', amount: 13, required_for: ['every big-game draw application'] },
      { cost_id: 'ELK', residency: 'nonresident', item: 'tag', name: 'Elk, mature bull', species: 'elk', amount: 773, required_for: ['draw'], includes: 'the nonrefundable application fee ($7 resident, $13 nonresident)' },
      { cost_id: 'WSMR', residency: 'nonresident', item: 'tag', name: 'WSMR access fee', species: 'elk', amount: 60, required_for: ['WSMR'] },
      { cost_id: 'BEAR', residency: 'nonresident', item: 'tag', name: 'Bear license', species: 'bear', amount: 360, required_for: ['bear'] },
    ],
    fee_timing: [
      { cost_ids: ['ELK'], charged: 'with application', refundable_if_not_drawn: true, quote: 'Application and full license fees for each species are charged at the time the application is submitted.', source_url: 'https://wildlife.dgf.nm.gov/' },
      { cost_ids: ['IN'], charged: 'with application', refundable_if_not_drawn: false, quote: 'All draw license fees include a nonrefundable application fee (residents: $7; non-residents: $13).', source_url: 'https://wildlife.dgf.nm.gov/' },
      { cost_ids: ['LIC'], draw_ids: ['NM-DRAW2-BIG-GAME-2027'], charged: 'with application', refundable_if_not_drawn: false, quote: 'must purchase a nonrefundable 2027–2028 Game-Hunting License', source_url: 'https://wildlife.dgf.nm.gov/' },
      { cost_ids: ['WSMR'], charged: 'only if drawn', refundable_if_not_drawn: null, quote: 'Successful WSMR applicants', source_url: 'https://wildlife.dgf.nm.gov/' },
      { cost_ids: ['BEAR'], charged: 'at purchase', refundable_if_not_drawn: false, quote: 'purchases will not be refunded.', source_url: 'https://wildlife.dgf.nm.gov/' },
    ],
  });
  const c = costFor(nm, huntOf('E1', 'elk', { nonresident: ['LIC', 'ELK', 'WSMR'] }), 'NR', ['NM-DRAW2-BIG-GAME-2027'], []);
  assert.deepEqual(paid(c), [863, 60]); // 90 + 773, and the range's own fee once drawn
  assert.equal(c.to_apply.refunded_if_not_drawn.total, 760);
  assert.equal(c.to_apply.kept_if_not_drawn.total, 103); // 90 + 13
  assert.match(costWords({ cost: c }), /\$863 to apply \(\$760 of that can be refunded if you don't draw\), \$60 tag if drawn/);
  const bear = costFor(nm, huntOf('B1', 'bear', { nonresident: ['LIC', 'BEAR'] }), 'NR', ['NM-DRAW1-BEAR-TURKEY-2027'], []);
  assert.deepEqual(paid(bear), [90, 360], '"at purchase" doesn\'t move a tag to the application');
  assert.deepEqual(bear.timing_not_stated, ['Game-Hunting License']);
});

test('fee_timing: Idaho moose tag up front and refunded; a hunt without a drawing keeps the plain split', () => {
  const costs = [
    { cost_id: 'MOOSE', residency: 'nonresident', item: 'tag', name: 'Moose', species: 'moose', amount: 2626.75, required_for: [] },
    { cost_id: 'APP', residency: 'nonresident', item: 'application fee', name: 'Application', species: 'moose', amount: 45.75, required_for: [] },
  ];
  const id = bundleOf('ID', 'Idaho Department of Fish and Game', [['ID-CH-MSG-1-2027', 'draw'], ['OTC', 'over the counter']], { costs, fee_timing: [
    { cost_ids: ['MOOSE'], draw_ids: ['ID-CH-MSG-1-2027'], charged: 'with application', refundable_if_not_drawn: true, quote: 'Entire tag amount plus nonrefundable application fee must be submitted at time of application.', source_url: 'https://idfg.idaho.gov/' },
    { cost_ids: ['APP'], charged: 'with application', refundable_if_not_drawn: false, quote: 'Applicants must pay a nonrefundable application fee', source_url: 'https://idfg.idaho.gov/' }] });
  const h = huntOf('3001', 'moose', { nonresident: ['MOOSE', 'APP'] });
  const c = costFor(id, h, 'NR', ['ID-CH-MSG-1-2027'], []);
  assert.deepEqual(paid(c), [2672.5, 0]);
  assert.equal(c.to_apply.refunded_if_not_drawn.total, 2626.75);
  assert.match(costWords({ cost: c }), /tag included$/);
  const otc = costFor(id, h, 'NR', ['OTC'], []);
  assert.deepEqual(paid(otc), [45.75, 2626.75]);
  assert.equal(otc.fee_timing_used, undefined);
});

test('feeTimingFor: an entry naming the cost wins; a draw-only entry never speaks of a yearly license', () => {
  const list = [{ draw_ids: ['D'], charged: 'only if drawn', refundable_if_not_drawn: null, quote: 'q' }, { cost_ids: ['A'], charged: 'with application', refundable_if_not_drawn: false, quote: 'q' }];
  assert.equal(feeTimingFor(list, { key: 'A' }, ['D']).charged, 'with application');
  assert.equal(feeTimingFor(list, { key: 'T', species: 'elk' }, ['D']).charged, 'only if drawn');
  assert.equal(feeTimingFor(list, { key: 'L', species: null, once_per_year: true }, ['D']).charged, 'not stated');
  assert.equal(feeTimingFor(list, { key: 'T', species: 'elk' }, ['X']).charged, 'not stated');
});

test('fees named for one residency only are not applicable to the other, never a sum of two years\' fees (Alaska)', () => {
  const app = (y) => ({ cost_id: `AK-${y}-APP`, residency: 'both', item: 'application fee', name: `${y} Drawing application, moose`, species: 'moose', amount: 5, required_for: [`AK-${y}-DRAWING`] });
  const ak = bundleOf('AK', 'Alaska Department of Fish and Game', [['AK-2027-DRAWING', 'draw']], { costs: [app(2026), app(2027), { cost_id: 'LIC', residency: 'resident', item: 'license', name: 'Hunting', amount: 45, required_for: [] }] });
  const c = costFor(ak, huntOf('DM1', 'moose', { resident: ['LIC', 'AK-2027-APP'], nonresident: [], nonresident_alien: [] }), 'NR', ['AK-2027-DRAWING'], []);
  assert.equal(c.known, false);
  assert.equal(c.not_applicable, true);
  assert.match(c.reason, /residents only/);
  assert.equal(costFor(ak, huntOf('DM1', 'moose', { resident: ['LIC'], nonresident: [], nonresident_alien: [] }), 'NR', ['AK-2027-DRAWING'], [], { alien: true }).known, false);
  // A residency left out of cost_ids, and a hunt with neither.
  assert.equal(costFor(ak, huntOf('DM2', 'moose', { nonresident: ['AK-2027-APP'] }), 'R', ['AK-2027-DRAWING'], []).not_applicable, true);
  const none = costFor(ak, huntOf('DM3', 'moose', { resident: [], nonresident: [] }), 'R', ['AK-2027-DRAWING'], []);
  assert.deepEqual([none.known, none.not_applicable], [false, false]);
  // Where a hunt names nothing, the fee for the drawing's own year is counted once.
  assert.equal(costFor(ak, huntOf('DM4', 'moose'), 'R', ['AK-2027-DRAWING'], []).to_apply.total, 5);
});

test('Montana Antelope B: the $50 for each further license is not added to the first', () => {
  const mt = bundleOf('MT', 'Montana Fish, Wildlife & Parks', [['MT-ANTELOPE-B-2026', 'draw']], { costs: [
    { cost_id: 'MT-COST-028', residency: 'nonresident', item: 'tag', species: 'pronghorn', amount: 200, required_for: ['Antelope B License (first)'] },
    { cost_id: 'MT-COST-029', residency: 'nonresident', item: 'tag', species: 'pronghorn', amount: 50, required_for: ['Antelope B License (each further one)'] }] });
  const c = costFor(mt, huntOf('576-30', 'pronghorn', { nonresident: ['MT-COST-028', 'MT-COST-029'] }), 'NR', ['MT-ANTELOPE-B-2026'], []);
  assert.deepEqual(paid(c), [0, 200]);
  assert.deepEqual(c.each_further.map((x) => x.amount), [50]);
});

test('validatePlanner checks fee_timing', () => {
  const v = validatePlanner({ state: 'XX', point_systems: [], history: [], costs: [], hunt_features: [], gaps: [], fee_timing: [{ cost_ids: ['A'], charged: 'later', refundable_if_not_drawn: 'no' }] }, new Set());
  assert.equal(v.problems.filter((p) => /fee_timing\[0\]/.test(p)).length, 2);
});

/* ---------------------------------------------------------------- parties -- */

const sys = (kind, party_rule) => ({ system_id: 'S', kind, party_rule });

test('party size limits in every spelling the state files use, by species and by permits', () => {
  for (const [key, max] of [['max_group_size', 5], ['max_hunters', 2], ['max_party_size', 4], ['group_size_max', 8]]) {
    const s = sys('preference', { method: 'average', [key]: max });
    assert.notEqual(partyPoints(s, Array(max).fill(1)).points, null, key);
    const over = partyPoints(s, Array(max + 1).fill(1));
    assert.deepEqual([over.points, over.refused, over.max_party_size], [null, true, max], key);
    assert.match(over.reason, new RegExp(`at most ${max} hunters in a party.*yours has ${max + 1}`));
  }
  const wa = { method: 'average', group_size_max: 8, never_more_than_permits: true };
  assert.deepEqual(partyLimit(wa, { tags: 1 }), { max: 1, by_permits: true });
  assert.equal(partyPoints(sys('weighted', wa), [1, 2, 3], { species: 'elk', tags: 2 }).refused, true);
  assert.equal(partyPoints(sys('weighted', wa), [1, 2, 3], { species: 'elk', tags: 5 }).points, 2);
  // No points (New Mexico, Alaska): the size limit still holds, by species.
  const nm = sys('none', { kind: 'all_or_none', max_hunters: null, max_hunters_by_species: { elk: 4, 'bighorn sheep': 1 } });
  assert.equal(partyPoints(nm, [0, 0], { species: 'elk' }).points, 0);
  assert.equal(partyPoints(nm, [0, 0, 0, 0, 0], { species: 'elk' }).refused, true);
  assert.match(partyPoints(nm, [0, 0], { species: 'bighorn sheep' }).reason, /no party applications/);
});

test('who may share an application: residents only (California elk), one residency (Wyoming)', () => {
  const ca = sys('preference', { method: 'average', max_group_size: 2, residents_only: true });
  assert.equal(partyPoints(ca, [4, 6], { residencies: ['R', 'R'] }).points, 5);
  assert.equal(partyPoints(ca, [4, 6], { residencies: ['NR', 'NR'] }).refused, true);
  const wy = sys('preference', { method: 'average_rounded', decimals: 4, max_group_size: 6, same_residency_only: true });
  assert.equal(partyPoints(wy, [4, 7], { residencies: ['NR', 'NR'] }).points, 5.5);
  assert.equal(partyPoints(wy, [4, 7], { residencies: ['R', 'NR'] }).refused, true);
});

test('an average of exactly a half: kept as it is and said, with the lower for figures, unless the agency prints the direction', () => {
  const r = partyPoints(sys('bonus_squared', { method: 'average_rounded', decimals: 0, half_rule: null }), [5, 2]);
  assert.deepEqual([r.points, r.points_for_figures, r.half_not_stated, r.either], [3.5, 3, true, [3, 4]]);
  assert.match(r.note, /doesn't print how a half is rounded/);
  const at = (rule, pts) => partyPoints(sys('bonus', { method: 'average_rounded', decimals: 0, ...rule }), pts).points;
  assert.equal(at({ half_rule: 'up' }, [5, 2]), 4); // Arizona prints it
  assert.equal(at({ half_rule: 'down' }, [5, 2]), 3);
  assert.equal(at({}, [5, 3, 3]), 4); // 3.67
  assert.equal(at({}, [4, 3, 3]), 3); // 3.33
});

test('buildPlan: a party the agency won\'t take is never told to apply together, and the reason is given; a half is explained', () => {
  const load = () => loadStates(['UT'], { appRoots: APP_ROOTS, plannerRoot: path.join(FX, '_planner_real'), drawsFallbackRoots: [] }).bundles;
  const run = (points, tweak) => {
    const p = createProfile();
    setPreferences(p, { species: ['deer', 'elk'] });
    const ids = points.map((n, i) => { const h = addHunter(p, { name: `H${i}`, home_state: 'UT', age: 40, weapons: ['archery', 'rifle', 'muzzleloader'] }); for (const s of ['UT-BONUS-LE-DEER', 'UT-BONUS-LE-ELK', 'UT-PREF-GENERAL-DEER']) setPoints(p, h.id, 'UT', s, n); return h.id; });
    addParty(p, { name: 'Camp', hunter_ids: ids });
    const b = load();
    if (tweak) b.UT.planner.point_systems.forEach(tweak);
    return buildPlan(b, p, { today: TODAY }).parties[0];
  };
  const two = run([30, 30]);
  assert.ok(two.short_term.some((l) => l.action === 'apply as a party'));
  assert.ok(!two.not_as_party.some((x) => x.system_ids.includes('UT-PREF-GENERAL-DEER')));
  const five = run([30, 30, 30, 30, 30]);
  assert.ok(!five.short_term.some((l) => l.action === 'apply as a party' && l.point_system.system_id === 'UT-PREF-GENERAL-DEER'));
  const why = five.not_as_party.find((x) => x.system_ids.includes('UT-PREF-GENERAL-DEER'));
  assert.equal(why.max_party_size, 4);
  assert.match(why.words, /at most 4 hunters.*yours has 5/);
  const half = run([31, 30], (s) => { if (s.party_rule && s.party_rule.method === 'average_truncated') Object.assign(s.party_rule, { method: 'average_rounded', half_rule: null }); });
  const line = half.short_term.find((l) => l.party_points.half_not_stated);
  assert.ok(line, 'a line with the half');
  assert.equal(line.party_points.points, 30.5);
  assert.equal(line.points, 30);
  assert.match(line.reason[0], /doesn't print how a half/);
});

test('buildPlan: residents and nonresidents in one party: within reach of each, and the figure shown is the lowest one, and says whose', () => {
  const run = (homes) => {
    const p = createProfile();
    setPreferences(p, { species: ['deer', 'elk'] });
    const ids = homes.map((home, i) => { const h = addHunter(p, { name: `H${i}`, home_state: home, age: 40, weapons: ['archery', 'rifle', 'muzzleloader'] }); for (const s of ['UT-BONUS-LE-DEER', 'UT-BONUS-LE-ELK']) setPoints(p, h.id, 'UT', s, 20); setPoints(p, h.id, 'UT', 'UT-PREF-GENERAL-DEER', 8); return h.id; });
    addParty(p, { name: 'Camp', hunter_ids: ids });
    return buildPlan(loadStates(['UT'], { appRoots: APP_ROOTS, plannerRoot: path.join(FX, '_planner_real'), drawsFallbackRoots: [] }).bundles, p, { today: TODAY }).parties[0].short_term.filter((l) => l.action === 'apply as a party');
  };
  const pick = (lines) => lines.map((l) => [l.record_id, l.residency]);
  const mixed = run(['UT', 'CO']);
  assert.ok(mixed.length, 'a mixed party still gets hunts');
  for (const l of mixed) {
    assert.match(l.reason[0], /H[01] as a (non)?resident.*no one figure for this party/);
    assert.equal(l.party_points.points, null);
  }
  assert.deepEqual(pick(run(['CO', 'UT'])), pick(mixed), 'the order of the names changes nothing');
  assert.ok(run(['UT', 'UT']).every((l) => !/no one figure for this party/.test(l.reason[0])));
});

/* ------------------------------------------ the repository's planner-data -- */

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'planner-data');
const real = (st) => JSON.parse(fs.readFileSync(path.join(DATA, st, 'planner.json'), 'utf8'));
const here = { skip: fs.existsSync(path.join(DATA, 'mt', 'planner.json')) ? false : 'planner-data is not beside the engine' };

test('planner-data: every state has a fee_timing list whose costs exist', here, () => {
  for (const st of fs.readdirSync(DATA).filter((d) => fs.existsSync(path.join(DATA, d, 'planner.json')))) {
    const p = real(st);
    assert.ok(Array.isArray(p.fee_timing) && p.fee_timing.length, st);
    const v = validatePlanner({ ...p, history: [], hunt_features: [] }, new Set());
    assert.deepEqual([...v.problems, ...v.warnings].filter((x) => /fee_timing/.test(x) && !/no quote/.test(x)), [], st);
  }
});

test('planner-data: Montana\'s bonus formula is points used, squared, plus one, as FWP prints (10 points, 101 chances)', here, () => {
  const s = real('mt').point_systems.find((x) => x.system_id === 'MT-BONUS-SQUARED');
  const m = modelFor(s);
  assert.equal(m.entries(s, 10).entries, 101);
  assert.equal(m.entries(s, 3).entries, 10);
  assert.equal(m.entries(s, 4).entries, 17);
  assert.equal(m.entries(s, 0).entries, 1);
  assert.match(JSON.stringify(s.entries_formula.source), /\(10 x 10\) \+ 1/);
});

test('planner-data: the printed party limits', here, () => {
  const over = (st, id, n, o) => partyPoints(real(st).point_systems.find((s) => s.system_id === id), Array(n).fill(2), o);
  for (const [st, id, max, o] of [['az', 'AZ-BONUS', 4], ['mt', 'MT-BONUS-SQUARED', 5], ['mt', 'MT-NR-COMBO-PREF', 5], ['wy', 'WY-PREF-NR-ELK-DEER-ANTELOPE', 6], ['wy', 'WY-RANDOM', 6, { species: 'elk' }],
    ['wa', 'WA-SPECIAL-PERMIT-MOOSE', 2], ['wa', 'WA-SPECIAL-PERMIT-ELK', 8], ['ca', 'CA-PREF-DEER-PREMIUM', 6], ['ca', 'CA-PREF-ELK', 2]]) {
    assert.notEqual(over(st, id, max, o).points, null, `${id} takes ${max}`);
    assert.equal(over(st, id, max + 1, o).refused, true, `${id} refuses ${max + 1}`);
  }
});
