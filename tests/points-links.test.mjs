// "Get Yours": every state that keeps points has one link to its own agency, and no other state does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { POINTS_LINKS, getYours, getYoursFor, pointsLink } from '../public/js/points-links.js';
import { pointCard } from '../src/dashboard-pages.mjs';
import { pointStates } from '../src/points-data.mjs';

test('every state with points has its link; states without points have none', () => {
  const states = pointStates();
  assert.deepEqual(Object.keys(POINTS_LINKS).sort(), states.filter((s) => s.hasPoints).map((s) => s.slug).sort());
  for (const s of states) {
    assert.equal(getYours(s.slug), getYours(s.st));
    assert.equal(pointCard(s).includes('>Get Yours<'), s.hasPoints, s.slug);
    if (!s.hasPoints) continue;
    const x = pointsLink(s.slug);
    assert.deepEqual([x.st, x.name], [s.st, s.name]);
    assert.match(x.url, /^https:\/\/[\w.]+\/[\w./]*$/);
  }
  for (const odd of [null, undefined, '', 'constructor', 'texas']) assert.equal(getYours(odd), '');
});

test('one box for several states: the one state picked, else My Points', () => {
  assert.match(getYoursFor(['utah']), /utahdraws\.com/);
  assert.match(getYoursFor(['utah', 'idaho']), /utahdraws\.com/, 'Idaho has no points');
  for (const list of [[], ['idaho'], ['utah', 'nevada']]) assert.match(getYoursFor(list), /href="\/points\/"/);
});
