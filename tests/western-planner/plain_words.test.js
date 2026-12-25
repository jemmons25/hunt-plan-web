// No code, "undefined%" or "null%" in the words a hunter reads (web test 2026-12-25, planner "How the drawing works").
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { splitWords, SPLIT_WORDS } from '../../engine/western/models/common.js';
import preference from '../../engine/western/models/preference.js';
import { costFor, otcFor } from '../../engine/western/evaluate.js';

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'planner-data');

test('every state\'s split of tags reads as words: no undefined%, null% or raw code', { skip: fs.existsSync(DATA) ? false : 'no planner-data here (the website copy)' }, () => {
  let n = 0;
  for (const st of fs.readdirSync(DATA)) {
    const p = JSON.parse(fs.readFileSync(path.join(DATA, st, 'planner.json'), 'utf8'));
    for (const s of p.point_systems) {
      if (!Array.isArray(s.how_tags_are_split) || !s.how_tags_are_split.length) continue;
      const w = splitWords(s);
      assert.ok(w, `${st} ${s.system_id}: no words`);
      assert.doesNotMatch(w, /undefined|null|NaN|[a-z]_[a-z]/, `${st} ${s.system_id}: ${w}`);
      for (const x of s.how_tags_are_split) if (x.by && !/\s/.test(x.by)) assert.ok(SPLIT_WORDS[x.by], `${st} ${s.system_id}: no words for ${x.by}`);
      n += 1;
    }
  }
  assert.ok(n > 30, String(n));
});

test('split words: a share is said only when the agency prints one; an unknown code is left out', () => {
  assert.equal(splitWords({ how_tags_are_split: [{ share_pct: null, by: 'points_rank' }] }), 'in order of points (most points first)');
  assert.equal(splitWords({ how_tags_are_split: [{ share_pct: 20, share_qualifier: 'up to', by: 'random_min_5_points' }] }), 'up to 20% at random to applicants with 5 or more points');
  assert.equal(splitWords({ how_tags_are_split: [{ quota: 3, by_points: 2, random: 1 }] }), 'with 3 tags: 2 in order of points and 1 at random');
  assert.equal(splitWords({ how_tags_are_split: [{ share_pct: 5, by: 'some_new_code' }] }), null);
  assert.equal(preference.yearsNote ? preference.yearsNote({ how_tags_are_split: [{ share_pct: null, by: 'random_all' }] }) : null, null);
});

test('over-the-counter reason names no file', () => {
  const r = otcFor({}, { features: { otc: true } }, 'R');
  assert.equal(r.otc, true);
  assert.doesNotMatch(r.basis, /\.json|_/);
});

test('a license needed only in one case is listed apart and never added in', () => {
  const costs = [
    { cost_id: 'A', residency: 'resident', item: 'license', name: 'Elk license', species: 'elk', amount: 57 },
    { cost_id: 'B', residency: 'resident', item: 'license', name: 'Archery license', amount: 16, optional: true, conditional: 'Only if you hunt the special archery season.' },
    { cost_id: 'C', residency: 'resident', item: 'license', name: 'Other', amount: 5, optional: true },
  ];
  const c = costFor({ state: 'WY', planner: { costs }, drawsById: new Map() }, { hunt_id: '1', species: 'elk', features: { cost_ids: { resident: ['A', 'B', 'C'] } } }, 'R', [], []);
  assert.deepEqual(c.items.map((x) => x.key), ['A']);
  assert.deepEqual(c.conditional.map((x) => [x.key, x.amount, x.words]), [['B', 16, 'Only if you hunt the special archery season.']]);
});
