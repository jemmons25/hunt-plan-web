// profile.js: hunters, points in each state's own systems, parties, preferences, saved hunts, WHP-PROFILE code.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createProfile, addHunter, setPoints, addParty, setPreferences, saveHunt, unsaveHunt, validateProfile,
  exportProfileCode, importProfileCode, importOregonPointsCode, STRATEGY_KEYS, CERTAINTY_STYLES,
} from '../../engine/western/index.js';

function joe() {
  const p = createProfile();
  const h = addHunter(p, { name: 'Joe', home_state: 'OR', age: 44, weapons: ['archery', 'rifle', 'muzzleloader'] });
  const k = addHunter(p, { name: 'Kid', home_state: 'OR', age: 14, youth: true, weapons: ['rifle'] });
  setPoints(p, h.id, 'MT', 'MT-NR-COMBO-PREF', 2);
  setPoints(p, h.id, 'MT', 'MT-BONUS-SQUARED', 3, 'elk');
  setPoints(p, h.id, 'MT', 'MT-BONUS-SQUARED', 1, 'moose');
  setPoints(p, h.id, 'WY', 'WY-NR-ELK-PREF', 5, 'elk');
  setPoints(p, h.id, 'NV', 'NV-BONUS', 7, 'pronghorn');
  setPoints(p, h.id, 'MT', 'MT-NR-COMBO-PREF', 2.25); // Montana party averages carry decimals
  addParty(p, { name: 'Joe and Kid', hunter_ids: [h.id, k.id] });
  setPreferences(p, { species: ['elk', 'moose'], months: [9, 10], style: 'trophy', certainty: 'Moderate 75%+', budget_per_year: 3000, travel: { states: ['MT', 'WY', 'ID'], avoid_states: ['AK'] }, strategy: 'Balanced 10-Year' });
  saveHunt(p, { record_id: 'MT:410-20:elk', hunter_ids: [h.id], note: 'Missouri Breaks' });
  saveHunt(p, { record_id: 'ID:3001:moose' });
  return { p, h, k };
}

test('a hunter keeps every weapon they use, and points in each state\'s own systems', () => {
  const { p, h } = joe();
  assert.deepEqual(p.hunters[0].weapons, ['archery', 'rifle', 'muzzleloader']);
  assert.equal(p.hunters[0].points.MT['MT-NR-COMBO-PREF'], 2.25);
  assert.deepEqual(p.hunters[0].points.MT['MT-BONUS-SQUARED'], { elk: 3, moose: 1 });
  assert.deepEqual(p.hunters[0].points.WY['WY-NR-ELK-PREF'], { elk: 5 });
  assert.equal(p.hunters[1].youth, true);
  assert.throws(() => addHunter(p, { name: 'X', home_state: 'OR', weapons: ['slingshot'] }), /weapon/i);
  assert.throws(() => setPoints(p, h.id, 'ZZ', 'X', 1), /state/i);
  assert.throws(() => setPoints(p, h.id, 'MT', 'MT-BONUS-SQUARED', -1, 'elk'), /points/i);
});

test('parties need two hunters; saved hunts are across states and can be removed', () => {
  const { p, h } = joe();
  assert.throws(() => addParty(p, { name: 'Solo', hunter_ids: [h.id] }), /two/i);
  assert.equal(p.saved_hunts.length, 2);
  assert.deepEqual(p.saved_hunts.map((s) => s.state), ['MT', 'ID']);
  assert.throws(() => saveHunt(p, { record_id: 'not-a-record' }), /record/i);
  unsaveHunt(p, 'ID:3001:moose');
  assert.equal(p.saved_hunts.length, 1);
});

test('preferences use Oregon\'s certainty styles and strategy cards', () => {
  const { p } = joe();
  assert.deepEqual(CERTAINTY_STYLES, ['Conservative 90%+', 'Moderate 75%+', 'Aggressive 40%+']);
  assert.deepEqual(STRATEGY_KEYS, ['Draw ASAP', 'Annual Hunter', 'Trophy Hunt', 'Balanced 5-Year', 'Balanced 10-Year', 'Youth Priority']);
  assert.equal(p.preferences.strategy, 'Balanced 10-Year');
  assert.throws(() => setPreferences(p, { strategy: 'Win Big' }), /strategy/i);
});

test('WHP-PROFILE code: export, import, and the same profile comes back', () => {
  const { p } = joe();
  const text = exportProfileCode(p);
  const lines = text.split('\n');
  assert.equal(lines[0], 'Western HuntPlan Profile');
  assert.match(lines[2], /^WHP-PROFILE:[0-9a-z]+:/);
  const back = importProfileCode(`Hey, here are my points:\n${text}\nthanks`);
  assert.deepEqual(back.hunters, p.hunters);
  assert.deepEqual(back.parties, p.parties);
  assert.deepEqual(back.preferences, p.preferences);
  assert.deepEqual(back.saved_hunts, p.saved_hunts);
  // Stored as plain JSON.
  assert.deepEqual(JSON.parse(JSON.stringify(back)), back);
});

test('WHP-PROFILE code: a changed or cut code is refused in plain words; an Oregon code is pointed to its own reader', () => {
  const { p } = joe();
  const code = exportProfileCode(p).split('\n')[2];
  const tampered = code.replace('Joe', 'Moe');
  assert.throws(() => importProfileCode(tampered), /check does not match/);
  assert.throws(() => importProfileCode(code.slice(0, code.length - 20)), /check does not match/);
  assert.throws(() => importProfileCode('nothing here'), /No Western HuntPlan profile code/);
  assert.throws(() => importProfileCode('ORHP-POINTS:%7B%7D'), /importOregonPointsCode/);
});

test('an Oregon ORHP-POINTS code carries Oregon\'s points under Oregon\'s own keys', () => {
  const payload = { type: 'ORHP-POINTS', version: 1, hunters: [{ name: 'Joe', points: { elk: 4, buckDeer: 7, bighornSheep: 2 } }] };
  const hunters = importOregonPointsCode(`OR HuntPlan Points\nORHP-POINTS:${encodeURIComponent(JSON.stringify(payload))}`);
  assert.equal(hunters.length, 1);
  assert.deepEqual(hunters[0].points.OR['OR-PREF'], { 'buck deer': 7, elk: 4, 'bighorn sheep': 2 });
});

test('validateProfile reports problems instead of keeping bad data', () => {
  const { problems } = validateProfile({ format: 'WHP-PROFILE', hunters: [{ name: '', home_state: 'Oregon', weapons: ['laser'], points: { MT: { 'MT-BONUS-SQUARED': 'lots' } } }] });
  const all = problems.join('\n');
  assert.match(all, /home_state/); // any two-letter code is a home state (hunters live everywhere); 'Oregon' is not one
  assert.match(all, /laser/);
  assert.match(all, /MT-BONUS-SQUARED: points must be a number/);
});
