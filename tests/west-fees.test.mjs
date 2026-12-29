// Fee lines corrected from the agencies' own lists on 2026-12-25: youth prices, Montana Deer B, Colorado turkey.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { costsDoc } from '../src/costs-data.mjs';
import { costForHunt } from '../public/js/costs.js';

const skip = existsSync(new URL('../.cache/western-planner/montana/meta.json', import.meta.url)) ? false : 'no planner cache (scripts/sync-western-planner.mjs)';
const REAL = [
  ['montana', '315-01', 33, 140], // resident $8 + $10 + $10 + $5: no $16 General Deer License
  ['montana', '370-01', 33, 140],
  ['montana', '291-51', 27, 445], // youth only
  ['montana', '340-30', 32, 260],
  ['idaho', '1100', 29, 290.5], // youth only
  ['idaho', '2146', 35.25, 413.5],
  ['colorado', 'df043k1m', 31.76, 144.09],
  ['colorado', 'te091k1r', 30.5, 146.9],
  ['wyoming', '077-youth', 67, 327],
  ['wyoming', '008-c', 53, 77],
  ['wyoming', '001-gen', 68.5, 410.5], // the $16 archery license is not in it
];
for (const [slug, code, r, nr] of REAL) {
  test(`${slug} ${code}: resident $${r}, nonresident $${nr}`, { skip }, () => {
    assert.equal(costForHunt(costsDoc(slug), code, { residency: 'R' }).total, r);
    assert.equal(costForHunt(costsDoc(slug), code, { residency: 'NR' }).total, nr);
  });
}

test('a Wyoming region deer license is not priced for a resident', { skip }, () => {
  assert.equal(costForHunt(costsDoc('wyoming'), 'a', { residency: 'R' }).closed, true);
});

test('Montana: the $5 application fee is on every nonresident combination drawing, once, and never on a sponsored youth’s', { skip }, () => {
  const doc = costsDoc('montana');
  const COMBO = 'MT-COST-008-COMBO';
  let drawn = 0;
  for (const set of doc.sets) {
    const ids = [...set.NR.ids, ...(set.NR.choice || [])];
    const adult = ids.some((id) => ['MT-COST-018', 'MT-COST-019', 'MT-COST-020'].includes(id));
    assert.equal(ids.filter((id) => id === COMBO).length, adult ? 1 : 0, JSON.stringify(set));
    assert.ok(!set.R.ids.includes(COMBO));
    if (adult) drawn += 1;
  }
  assert.ok(drawn > 0);
});
