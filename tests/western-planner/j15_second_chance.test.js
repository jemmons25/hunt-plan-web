// Joe's decision J-15 (2026-12-24): WGFD's leftover drawing and CPW's secondary drawing are loaded as their own odds
// pools. The engine must show them on their own: never as the hunt's main chance while a main-drawing pool exists,
// and never added to the main pool or to the other residency's leftover pool.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MODELS } from '../../engine/western/models/index.js';
import { isSecondChance } from '../../engine/western/models/common.js';

const main = { residency: 'NR', pool: 'Nonresident Preference Point', odds_year: 2026, applicants_first_choice: 300,
  tags_available: 20, tags_drawn_first_choice: null, by_point_level: [], extra: { draw: 'primary' } };
const leftover = { residency: 'NR', pool: 'Leftover Draw', odds_year: 2026, applicants_first_choice: 87, tags_available: 10,
  tags_drawn_first_choice: 10, by_point_level: [], extra: { draw: 'leftover' } };
const secondary = { residency: 'R', pool: 'Secondary draw', odds_year: 2026, applicants_first_choice: 40, tags_available: 5,
  tags_drawn_first_choice: 5, by_point_level: [], extra: { draw: 'secondary' } };

test('J-15: leftover and secondary pools are second-chance pools; main and landowner pools are not', () => {
  assert.equal(isSecondChance(leftover), true);
  assert.equal(isSecondChance(secondary), true);
  assert.equal(isSecondChance(main), false);
  assert.equal(isSecondChance({ pool: 'Resident', extra: { draw: 'primary', landowner_drawing: { odds_shown: false } } }), false);
});

test('J-15: the main chance comes from the main drawing even when the leftover pool has more figures', () => {
  for (const kind of ['preference', 'none', 'bonus']) {
    const r = MODELS[kind].chance([leftover, main], 3, 'WGFD');
    assert.equal(r.primary.pool, 'Nonresident Preference Point', kind);
    assert.equal(r.primary.second_chance, false);
    const left = r.pools.find((p) => p.pool === 'Leftover Draw');
    assert.equal(left.second_chance, true);
    assert.match(left.second_chance_note, /does not add them/);
    // shown on its own: its figures are its own, not summed with the main pool's
    assert.equal(r.pools.length, 2);
  }
});

test('J-15: a hunt with only a leftover or secondary pool still shows it, marked as second chance', () => {
  const r = MODELS.preference.chance([leftover], 0, 'WGFD');
  assert.equal(r.primary.pool, 'Leftover Draw');
  assert.equal(r.primary.second_chance, true);
  const c = MODELS.preference.chance([secondary], 0, 'CPW');
  assert.equal(c.primary.second_chance, true);
});
