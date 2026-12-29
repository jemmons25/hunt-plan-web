// What the 25-agent check of December 2026 found, held in place: plain words for coded agency lines, Utah's lifetime
// license holders, Colorado's weighted points in past years, harvest by year as a graph.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readableLine, webText } from '../public/js/readable-line.js';
import { utahLifetime } from '../src/utah-lifetime.mjs';
import { westernModel } from '../public/js/odds-model.js';
import { harvestYearsFigs, newState, renderBody } from '../public/js/odds-panel.js';
import { levelRows } from '../public/js/compare-core.js';

test('a coded agency line becomes labelled words, and never the name of who edited it', () => {
  const r = readableLine('{"HUNT_NBR":"EB3009","QUOTA":40,"QUOTA_RES":36,"UPDATED_BY":"Someone Private","SEASON_DATE_TEXT":"Aug 15 2026 - Sept 15 2026"}');
  assert.equal(r.text, 'Hunt number: EB3009\nSeason: Aug 15 2026 - Sept 15 2026\nPermits: 40\nResident permits: 36');
  assert.equal(readableLine('{"Other":1}').text, null);
  assert.equal(readableLine('{"broken').text, null);
  assert.deepEqual(readableLine('121 Elk 12 40'), { text: '121 Elk 12 40', reworded: false });
  assert.match(readableLine('{"Point":0.0,"ParticipantCount":279,"SuccessfulCount":41,"SuccessfulByLifetimeCount":41}').text, /0 points: 279 applied, 41 drew \(41 of them on a lifetime license\)/);
});

test('web markup in a description becomes plain lines', () => {
  assert.equal(webText('A<br><u>Tips: </u>x <a href="https://a.gov/b" target="_blank">rules</a> &amp; more<BR/><BR/>end'), 'A\nTips: x rules (https://a.gov/b) & more\nend');
});

const level = (point_level, applicants, drawn, extra = {}) => ({ point_level, applicants, drawn, extra: { pool: 'adult', ...extra } });
test('Utah: a level where only lifetime license holders drew is not the lowest that drew; the counts stay', () => {
  const line = (Point, SuccessfulByLifetimeCount) => ({ line: JSON.stringify({ Point, IsYouth: false, SuccessfulByLifetimeCount }) });
  const o = { state: 'UT', residency: 'R', odds_year: 2026, lowest_point_level_drawn: 0, by_point_level: [level(0, 279, 41), level(1, 207, 0), level(3, 121, 81)], source_lines: [line(0, 41), line(3, 0)], extra: { point_type: 'preference' } };
  const history = [{ residency: 'resident', years: [{ year: 2026, lowest_point_level_drawn: 0 }, { year: 2025, lowest_point_level_drawn: 3 }] }];
  const h = utahLifetime({ odds: [o], history });
  assert.equal(h.odds[0].lowest_point_level_drawn, 3);
  assert.deepEqual(h.odds[0].by_point_level.map((l) => l.drawn), [41, 0, 81]);
  assert.deepEqual(h.history[0].years.map((y) => y.lowest_point_level_drawn), [3, 3]);
  const same = { odds: [{ ...o, source_lines: [line(0, 0)] }], history };
  assert.equal(utahLifetime(same).odds[0].lowest_point_level_drawn, 0);
});

test('Colorado: weighted points in past years keep their own names', () => {
  const rows = [0, 1, 2].map((w) => ({ point_level: 3, weighted_points: w, applicants: 5, drawn: 0 }));
  const m = westernModel({ odds: [], history: [{ hunt_id: 'X', residency: 'resident', years: [{ year: 2024, applicants: 15, drawn: 0, by_point_level: rows }] }] });
  assert.deepEqual(m.groups[0].years[0].levels.map((l) => l.label), ['3+0', '3+1', '3+2']);
});

test('harvest by year is a graph with a sentence; groups are never added; one year draws none', () => {
  const rows = [{ year: 2023, hunters: 10, taken: 2, success_pct: 20 }, { year: 2025, hunters: 10, taken: 4, success_pct: 40 }];
  const html = harvestYearsFigs({ groups: [{ label: 'Any bull', rows }, { label: 'Cow', rows: rows.slice(1) }] }, { ...newState({ groups: [] }) });
  assert.equal(html.match(/<figure/g).length, 1);
  assert.match(html, /Success went up, from 20% in 2023 to 40% in 2025/);
  assert.match(html, /No figures matched to this hunt for 2024/);
  assert.match(html, /2025: 10 hunters, 4 taken, 40% success/);
});

test('a table of zeros under a real total is said in words, not drawn', () => {
  const m = westernModel({ odds: [{ state: 'CA', residency: 'combined', odds_year: 2026, applicants_first_choice: 230, by_point_level: [level(0, 0, 0), level(1, 0, 0)] }], history: [] });
  const html = renderBody(m, newState(m));
  assert.match(html, /230 applicants are counted for 2026, but the agency prints 0 at every point level/);
  assert.doesNotMatch(html, /data-cols/);
});

test('Compare: one column is the hunter’s, and “< 20” sorts by its top', () => {
  const lv = [[0, 0, 0, '< 20', 5, 1, null], [0, 0, 0, '13', 5, 1, null], [0, 0, 0, '< 14', 5, 1, null]];
  const of = (r) => (r[3] === '13' ? { exact: 13 } : { min: -Infinity, max: Number(r[3].slice(2)), max_exclusive: true });
  const out = levelRows({ lv }, 13, of);
  assert.deepEqual(out.map((r) => r.label), ['13', '< 14', '< 20']);
  assert.deepEqual(out.filter((r) => r.mine).map((r) => r.label), ['13']);
});
