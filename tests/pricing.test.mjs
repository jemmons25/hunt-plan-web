// Figures behind /pricing/, /apps/ and /oregon/premium-hunts/ (src/charts-pricing.mjs, src/premium-pages.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appHuntCoverage, coverage, coverageChart, premiumSquares, westernHuntCoverage } from '../src/charts-pricing.mjs';
import { stateCtx } from '../src/hunt-common.mjs';
import { premiumList, premiumPages } from '../src/premium-pages.mjs';

test('western coverage: a percent or both counts is full, one count is part, a blank is nothing', () => {
  const draw = (o) => westernHuntCoverage({ odds: [{ odds_year: 2026, ...o }] }).draw;
  assert.equal(draw({ applicants_first_choice: 5, tags_drawn_first_choice: 0 }), 'full');
  assert.equal(draw({ odds_pct_published: 0 }), 'full');
  assert.equal(draw({ applicants_first_choice: 5, extra: { odds_pct_published_text: '<1' } }), 'full');
  assert.equal(draw({ by_point_level: [{ applicants: 3, drawn: 1 }] }), 'full');
  assert.equal(draw({ applicants_first_choice: 5, tags_drawn_first_choice: null }), 'part');
  assert.equal(draw({ applicants_first_choice: null, no_odds_reason: 'x' }), null);
  assert.deepEqual(westernHuntCoverage({}), { draw: null, years: false, harvest: false });
});

test('two or more years means two different years with a figure', () => {
  const h = (...years) => westernHuntCoverage({ odds: [{ odds_year: 2026, applicants_first_choice: 1, tags_drawn_first_choice: 1 }], history: [{ years }] }).years;
  assert.equal(h({ year: 2026, applicants: 1 }), false);
  assert.equal(h({ year: 2025, applicants: null, tags: 4 }), false);
  assert.equal(h({ year: 2025, applicants: 12 }), false, 'applicants alone are not a draw result');
  assert.equal(h({ year: 2025, applicants: 12, drawn: 0 }), true);
  assert.equal(appHuntCoverage({ year: 2026, applicants: { total: 2 }, successful: { total: 1 }, details: { firstChoiceApplicants2025: 'N/A' } }).years, false);
});

test('Oregon and Idaho coverage: the hunts the app shows, never more than the state has', () => {
  for (const slug of ['oregon', 'idaho']) {
    const c = coverage(slug);
    assert.equal(c.hunts, stateCtx(slug).hunts.length);
    for (const n of [c.full + c.part, c.years, c.harvest]) assert.ok(n >= 0 && n <= c.hunts);
  }
});

test('coverage chart: counts as text, the state on sale first, zero printed as 0', () => {
  const r = (slug, name, full, part) => ({ slug, name, hunts: 1200, earlier: 0, full, part, years: 0, harvest: 3 });
  const html = coverageChart([r('b', 'B', 1100, 0), r('a', 'A', 10, 5)], { soldIn: ['a'] });
  assert.ok(html.indexOf('>A</a>') < html.indexOf('>B</a>'));
  assert.ok(html.includes('<strong>15</strong>') && html.includes('<strong>1,200</strong>') && html.includes('<strong>0</strong>'));
  assert.equal((html.match(/Pro in the app now/g) || []).length, 1);
  assert.equal(coverageChart([]), '');
});

const file = Object.values(JSON.parse(readFileSync(new URL('../data/app/oregon/premium-hunts.json', import.meta.url), 'utf8')).files)[0];

test('premium hunts: only hunts with the newest year’s tag count are current; deer areas are not units', () => {
  const v = premiumList(stateCtx('oregon'), file.premiumHunts);
  assert.equal(v.current.length, file.premiumHunts.filter((p) => typeof p[`tagCount${v.year}`] === 'number').length);
  assert.equal(v.current.length + v.earlier.length, file.premiumHunts.length);
  for (const r of v.current.filter((x) => x.area)) assert.ok(r.href && !/^Unit/.test(r.place), r.code);
});

test('premium page: every current code once in the tables, no applicant or odds figure', () => {
  const page = premiumPages().find((p) => p.path === 'oregon/premium-hunts/');
  const v = premiumList(stateCtx('oregon'), file.premiumHunts);
  for (const r of v.current) assert.equal(page.body.split(`<code>${r.code}</code>`).length, 2, r.code);
  const text = page.body.replace(/<[^>]+>/g, ' ');
  for (const p of file.premiumHunts) if (p.firstChoice2026 > 200) assert.ok(!new RegExp(`\\b${p.firstChoice2026}\\b`).test(text), p.officialCode);
});

test('premium squares: "every hunt has 1 tag" only when it is so', () => {
  const p = (code, tags) => ({ species: 'Premium Elk', code, place: 'Unit 1', tags });
  assert.match(premiumSquares([p('A', 1), p('B', 1)], 2026), /Every 2026 premium hunt has 1 tag/);
  assert.ok(!/Every/.test(premiumSquares([p('A', 1), p('B', 2)], 2026)));
});
