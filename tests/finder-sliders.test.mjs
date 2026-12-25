// The Hunt Finder's sliders (public/js/finder-sliders.js): scales, words and markup.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PERCENT_STOPS, stopsFrom, placeOf, valueAt, sliderWords, spread, sliderHTML } from '../public/js/finder-sliders.js';

test('percent stops run 0 to 100 in fives', () => {
  assert.equal(PERCENT_STOPS.length, 21);
  assert.equal(PERCENT_STOPS[0], 0);
  assert.equal(PERCENT_STOPS[20], 100);
});

test('a slider at rest filters nothing, and every other place gives its own figure', () => {
  assert.equal(valueAt(PERCENT_STOPS, 'min', 0), '');
  assert.equal(valueAt(PERCENT_STOPS, 'max', 20), '');
  assert.equal(valueAt(PERCENT_STOPS, 'min', 20), '100');
  assert.equal(valueAt(PERCENT_STOPS, 'max', 0), '0');
  for (const dir of ['min', 'max']) {
    for (let i = 0; i < 21; i++) assert.equal(placeOf(PERCENT_STOPS, dir, valueAt(PERCENT_STOPS, dir, i)), i);
  }
});

test('a typed figure between two stops lands beside it, inside the scale', () => {
  assert.equal(placeOf(PERCENT_STOPS, 'min', '33'), 7);
  assert.equal(placeOf(PERCENT_STOPS, 'max', '33'), 6);
  assert.equal(placeOf([5, 9], 'min', '400'), 1);
  assert.equal(placeOf([5, 9], 'max', '1'), 0);
});

test('stops from the hunts are real figures, in order, from the lowest to the highest', () => {
  const v = Array.from({ length: 500 }, (_, i) => (i * 37) % 911);
  const s = stopsFrom(v);
  assert.ok(s.length <= 41);
  assert.equal(s[0], Math.min(...v));
  assert.equal(s.at(-1), Math.max(...v));
  assert.deepEqual(s, [...new Set(s)].sort((a, b) => a - b));
  assert.ok(s.every((n) => v.includes(n)));
  assert.deepEqual(stopsFrom([]), []);
  assert.deepEqual(stopsFrom([4, 4, 4]), [4]);
});

test('words and spread', () => {
  assert.equal(sliderWords({ dir: 'min', unit: '%' }, ''), 'Any');
  assert.equal(sliderWords({ dir: 'min', unit: '%' }, '40'), '40% or more');
  assert.equal(sliderWords({ dir: 'max' }, '1200'), '1,200 or less');
  assert.deepEqual(spread([]), []);
  const b = spread([0, 1, 100, 100]);
  assert.equal(b.length, 20);
  assert.equal(b[0], 1);
  assert.equal(b[19], 1);
});

test('markup names the slider and escapes its words', () => {
  const html = sliderHTML({ key: 'rep:elk6', label: 'Bulls <6', sub: 'a "b"', dir: 'min', unit: '%', stops: PERCENT_STOPS, value: '20', locked: false });
  assert.match(html, /<label for="hf-s-rep-elk6">Bulls &lt;6<\/label>/);
  assert.match(html, /id="hf-s-rep-elk6"[^>]*value="4"[^>]*aria-valuetext="20% or more"/);
  assert.match(html, /is-on/);
  assert.ok(!html.includes('Bulls <6'));
});
