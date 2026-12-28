// Figures on the reading pages (src/charts-rules.mjs): draw mechanics from the agencies' rules, rule subjects.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/charts-rules.mjs';
import { westernState, crossStateSlugs } from '../src/western-data.mjs';
import { rulesModel, pages as rulesPages } from '../src/rules-pages.mjs';
import { appData } from '../src/guide-pages.mjs';

const skip = crossStateSlugs().every((s) => westernState(s)) ? false : 'western data cache missing';
const sys = (slug, id) => westernState(slug).plannerPublic.point_systems.find((p) => p.system_id === id);

test('entries follow the agency’s printed formula, and none is made up where it prints none', { skip }, () => {
  assert.equal(R.entriesFor(sys('nevada', 'NV-BG-BONUS'), 3), 10);
  assert.equal(R.entriesFor(sys('arizona', 'AZ-BONUS'), 3), 4);
  assert.equal(R.entriesFor(sys('utah', 'UT-BONUS-LE-DEER'), 0), 1);
  assert.equal(R.entriesFor(sys('montana', 'MT-BONUS-SQUARED'), 10), 101); // FWP, page 41: "if you have 10 bonus points, you get 101 'raffle tickets'"
  assert.equal(R.entriesFor({ kind: 'bonus_squared', entries_formula: null }, 3), null, 'no formula printed, none made up');
  assert.deepEqual(R.formulaStates().map((x) => x.slug).sort(), ['arizona', 'montana', 'nevada', 'utah'], 'Colorado’s 2028 formula is not in effect');
  const html = R.entriesChart(3);
  assert.match(html, /This is not your chance of drawing/);
  assert.equal((html.match(/<blockquote>/g) || []).length, 4, 'every formula has its quote');
});

test('tag shares come from the rule and add to 100', { skip }, () => {
  const step = appData('oregon').guide.DRAW_STEPS.find((x) => x.icon === 'ic_trend').text;
  const rows = R.splitRows(step);
  for (const r of rows) assert.equal(r.parts.reduce((n, x) => n + x.pct, 0), 100, `${r.slug} ${r.what}`);
  const say = (id) => R.sharesText(rows.find((r) => r.id === id).parts);
  assert.equal(R.sharesText(rows.find((r) => r.slug === 'oregon').parts), '75% to the most points, 25% at random');
  assert.equal(say('AZ-BONUS'), 'Up to 20% to the most points, the rest at random, with points helping');
  assert.equal(say('CO-HYBRID-DRAW'), 'Up to 20% at random, the rest to the most points');
  assert.equal(say('CA-PREF-ELK'), '75% to the most points, 25% at random');
  assert.equal(say('UT-BONUS-LE-DEER'), '50% to the most points, 50% at random, with points helping');
  assert.equal(say('WY-PREF-MOOSE-SHEEP'), '75% to the most points, 25% at random');
  assert.ok(!rows.some((r) => r.slug === 'washington'), 'Washington prints no split');
  assert.equal(R.oregonShares('no figures here'), null);
  // The rows that stand for more than one drawing really do share one rule.
  const same = (slug, ids) => assert.equal(new Set(ids.map((i) => R.sharesText(R.sharesOf(sys(slug, i))))).size, 1, ids.join());
  same('utah', ['UT-BONUS-LE-DEER', 'UT-BONUS-LE-ELK', 'UT-BONUS-LE-PRONGHORN', 'UT-BONUS-OIAL']);
  same('california', ['CA-PREF-ELK', 'CA-PREF-PRONGHORN', 'CA-PREF-BIGHORN-SHEEP']);
  same('wyoming', ['WY-PREF-MOOSE-SHEEP', 'WY-PREF-NR-ELK-DEER-ANTELOPE']);
  same('colorado', ['CO-WEIGHTED-MOOSE', 'CO-WEIGHTED-MOUNTAIN-GOAT', 'CO-WEIGHTED-ROCKY-MOUNTAIN-BIGHORN-SHEEP']);
  for (const id of ['AZ-BONUS', 'CA-PREF-DEER-PREMIUM', 'CA-PREF-DEER-APPRENTICE', 'CO-PREF-DEER-ELK-PRONGHORN-BEAR', 'CO-DESERT-BIGHORN-RANDOM', 'ID-CONTROLLED-RANDOM', 'MT-NR-COMBO-PREF', 'MT-BONUS-SQUARED', 'NV-BG-BONUS', 'NM-BIG-GAME-RANDOM', 'UT-PREF-ANTLERLESS', 'WY-RANDOM']) assert.ok(rows.some((r) => r.id === id), `${id} is drawn`);
});

test('five kinds of drawing, each with the states that use it', { skip }, () => {
  const m = Object.fromEntries(R.mechanics().map((x) => [x.key, x.states]));
  assert.deepEqual(Object.keys(m), ['preference', 'bonus', 'squared', 'weighted', 'random']);
  assert.deepEqual(m.bonus, ['arizona', 'utah']);
  assert.deepEqual(m.squared, ['montana', 'nevada']);
  assert.deepEqual(m.weighted, ['colorado', 'washington']);
});

test('every topic is in one subject, and every subject link on /rules/ lands on the state’s page', { skip }, () => {
  const byPath = new Map(rulesPages().map((p) => [p.path, p.body]));
  for (const slug of ['oregon', ...crossStateSlugs()]) {
    const m = rulesModel(slug);
    const subj = R.subjectsOf(m);
    assert.equal(subj.reduce((n, g) => n + g.n, 0), m.records.length, slug);
    assert.equal(new Set(subj.flatMap((g) => g.topics)).size, m.topics.length, slug);
    for (const g of subj) {
      assert.ok(byPath.get('rules/').includes(`href="/${slug}/rules/#${g.id}"`), `${slug} ${g.id}`);
      assert.equal(byPath.get(`${slug}/rules/`).split(`id="${g.id}"`).length, 2, `${slug} ${g.id}`);
    }
  }
});

test('a fee with no dollar figure gets no bar', () => {
  const html = R.feeBars([['Tag', '$500'], ['Point fee', 'None (no points in Idaho)'], ['License', '$1,000.00']]);
  assert.equal((html.match(/rc-fee"/g) || []).length, 2);
  assert.match(html, /\$500<span class="rc-fee" aria-hidden="true" style="width:50%"/);
});
