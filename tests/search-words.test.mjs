// What Search says when the words ask about a term, mean nothing, name a state HuntPlan does not cover, or ask about a
// season (not an application) that is open: public/js/search-core.js and search-answers.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as S from '../public/js/search-core.js';
import { answerFor, maybeQuestion } from '../public/js/search-answers.js';
import { notListed } from '../public/js/finder-core.js';

const TODAY = '2026-12-25';
const p = (q) => S.parseQuery(q, { today: TODAY, lex: S.buildLex([]) });
const states = new Map([['colorado', { slug: 'colorado', name: 'Colorado' }]]);
const notes = (x) => x.notes.map((n) => (typeof n === 'string' ? n : n.text)).join(' ');
const labels = (x) => x.chips.map((c) => c.label).join(' | ');

test('a question about a word is answered with the page that explains it', () => {
  for (const q of ['what is a preference point', 'What’s a preference point?', 'preference points', 'how do preference points work']) {
    const a = answerFor(q, { states });
    assert.ok(a && a.only && a.links[0][0].startsWith('/learn/'), q);
    assert.ok(maybeQuestion(q), q);
  }
  assert.equal(answerFor('how do bonus points work in colorado', { states }).links[0][0], '/draw-systems/colorado/');
  assert.equal(answerFor('otc', { states }).only, false, 'over the counter is also a search');
  for (const q of ['elk in colorado', 'point unit 12', 'elk with 3 points', '']) assert.equal(answerFor(q, { states }), null, q);
});

test('the pages those answers link to exist', { skip: existsSync('dist/data/glossary-terms.json') ? false : 'needs a build' }, () => {
  const terms = JSON.parse(readFileSync('dist/data/glossary-terms.json'));
  for (const q of ['preference points', 'bonus points', 'what are points', 'how do drawings work', 'draw odds', 'otc', 'what is a party application', 'how do points work in colorado'])
    for (const [href] of answerFor(q, { states, terms }).links) {
      const [path, id] = href.split('#');
      assert.ok(existsSync(`dist${path}index.html`), `${q}: ${href}`);
      if (id) assert.match(readFileSync(`dist${path}index.html`, 'utf8'), new RegExp(`id="${id}"`), `${q}: ${href}`);
    }
});

test('open means the season; applications have words of their own', () => {
  assert.match(labels(p('elk open October 15 2027')), /Open Oct 15, 2027/);
  assert.match(labels(p('elk open now')), /Open Dec 25, 2026/);
  assert.ok(!p('elk open now').x.dl, 'open now is not a deadline');
  assert.ok(p('elk applications open now').x.dl, 'applications open now is');
});

test('nonsense, an uncovered state and a page’s markup never become a hunt search', () => {
  assert.equal(!!p('asdfgh qwerty').nothing, true);
  assert.deepEqual(p('asdfgh qwerty').unknown.length > 0, true);
  assert.deepEqual(p('elk in texas').outside, ['Texas']);
  assert.match(notes(p('texas')), /doesn’t cover Texas/);
  assert.ok(!p('elk').nothing && !p('elk').outside.length);
  const x = p('<script>alert(1)</script>');
  assert.ok(!x.f.unit && !x.x.units.length && !x.f.code);
});

test('a padded number is said, not turned into a unit silently', () => {
  const x = p('0100');
  assert.match(labels(x), /0100/);
  assert.match(notes(x), /No hunt number 0100/);
  assert.equal(x.f.unit, '');
});

test('points outside 0 to 99 get a message', () => {
  assert.equal(p('elk with 99 points').f.pts, '99');
  for (const q of ['elk with 120 points', 'elk with -5 points']) { const x = p(q); assert.equal(x.f.pts, '', q); assert.match(notes(x), /0 to 99/, q); }
});

test('Oregon’s cougar season is said to be missing, with the agency’s dates; Idaho’s seasons are in the list', () => {
  assert.equal(notListed(['mountain lion'], ['oregon']).length, 1);
  assert.equal(notListed(['mountain lion'], []).length, 1);
  assert.match(notListed(['mountain lion'], [])[0].href, /^https:\/\/myodfw\.com\//);
  assert.equal(notListed(['wolf', 'mountain lion'], ['idaho']).length, 0);
  assert.equal(notListed(['elk'], ['oregon']).length, 0);
});
