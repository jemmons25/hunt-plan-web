// Faults found by the third site check (2026-12): numbers that agree, names of buttons, redirects, the quality list check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FIELDS, hiddenLine, stateQuality } from '../src/data-quality-pages.mjs';
import { publicHunts, qualityProblems } from '../scripts/lib/quality-rows.mjs';

const read = (f) => readFileSync(join(import.meta.dirname, '..', f), 'utf8');
const DIST = join(import.meta.dirname, '..', 'dist');
const built = { skip: !existsSync(join(DIST, 'data-quality', 'index.html')) && 'no dist/' };

test('Idaho seasons kept but not shown are not counted, and the page says so', () => {
  const q = stateQuality('idaho');
  assert.ok(q.hidden.length > 0);
  assert.ok(q.hidden.every((h) => h.details.shownInApp === false));
  assert.match(hiddenLine([q]), new RegExp(`${q.hidden.length} `));
});

test('data quality and the home page give the same number of hunts', built, () => {
  const n = /The ([\d,]+) hunts are the same hunts the home page counts/.exec(readFileSync(join(DIST, 'data-quality', 'index.html'), 'utf8'));
  assert.ok(n, 'the line is on the page');
  assert.ok(readFileSync(join(DIST, 'index.html'), 'utf8').includes(n[1]));
});

test('the quality list check: public values pass; a figure anywhere in a row or the file fails', () => {
  const F = FIELDS.map(([k, w]) => [k, w]);
  const hunts = publicHunts([{ code: 'a1', hunt_id: 'A1', species: 'elk', name: 'North', units: ['1'] }, { huntCode: 'B2', species: 'Deer', name: null, units: ['4', '5'] }]);
  const doc = (rows, more = {}) => ({ slug: 'x', state: 'X', fields: Object.fromEntries(F), hunts: rows, ...more });
  assert.deepEqual(qualityProblems(doc([['panhandle-a', 'Panhandle A', 'Elk', 'Zone A', '8']]), publicHunts([{ huntCode: 'Panhandle A', species: 'Elk', name: 'Zone A' }]), F), []);
  assert.deepEqual(qualityProblems(doc([['a1', 'A1', 'elk', 'North', '08'], ['b2', 'B2', 'Deer', '4, 5', '7']]), hunts, F), []);
  for (const row of [['a1', 'A1', 'elk', '12% drew', '08'], ['a1', 'A1', '340', 'North', '08'], ['a1', 'A1', 'elk', 'North', '99'], ['a1', 'A1', 'elk', 'North', '80'], ['a1', 'A1', 'elk', 'North', 8], ['a1', 'A1', 'elk', 'North', '08', '340'], ['zz', 'ZZ', 'elk', 'North', '08'], { applicants: 3 }]) {
    assert.equal(qualityProblems(doc([row]), hunts, F).length > 0, true, JSON.stringify(row));
  }
  assert.ok(qualityProblems(doc([], { odds: 1 }), hunts, F).length);
});

test('a calendar day button is named by its own text, so what is seen is what is said', () => {
  const line = read('public/js/calendar.js').split('\n').find((l) => l.includes('data-day="${d}"'));
  assert.doesNotMatch(line, /aria-label=/);
  assert.match(line, /visually-hidden"> \$\{esc\(longDay\(d\)\)/);
});

test('/finder/ goes to the Hunt Explorer', () => {
  assert.match(read('public/_redirects'), /^\/finder\/\s+\/hunts\/\s+301$/m);
});

test('the Five-Year Plan says it is Pro, and shows an example, before the form', built, () => {
  const html = readFileSync(join(DIST, 'five-year-plan', 'index.html'), 'utf8');
  const form = html.indexOf('id="planner"');
  for (const s of ['The finished plan needs a paid plan', 'See what a plan looks like', 'made-up hunter']) assert.ok(html.indexOf(s) > 0 && html.indexOf(s) < form, s);
});

test('pricing and draw odds each say why their hunt counts differ', built, () => {
  assert.match(readFileSync(join(DIST, 'pricing', 'index.html'), 'utf8'), /counts only this season’s hunts/);
  assert.match(readFileSync(join(DIST, 'draw-odds', 'index.html'), 'utf8'), /Plans and prices<\/a> take in every hunt/);
});

test('the account page asks for points under the same animals the Five-Year Plan reads', built, () => {
  const list = (page, attr) => new RegExp(`${attr}='([^']*)'`).exec(readFileSync(join(DIST, page, 'index.html'), 'utf8'))[1];
  assert.equal(list('account', 'data-hunter-states'), list('five-year-plan', 'data-states'));
});
