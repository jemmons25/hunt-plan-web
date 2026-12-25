// The hunt pages' at-a-glance strip, deadline tile, agency-line card, lock wording and Pro point-level charts
// (src/charts-huntpage.mjs, public/js/huntpage-charts.js). Figures here are made up for the test only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TILE_MAX, agencyCard, deadlineTile, glanceStrip, tileText } from '../src/charts-huntpage.mjs';
import { huntPages, idahoDrawIds, paidItems } from '../src/hunt-pages.mjs';
import { LIVE_STATES } from '../src/states.mjs';
import { lockItems, proKinds } from '../src/western-hunt-render.mjs';
import { levelChart, levelLabel, levelOrder, levelPools, pctText } from '../public/js/huntpage-charts.js';
import { ownYearResult, renderHunt, renderPremium } from '../public/js/hunt-detail.js';
import { render } from '../public/js/western-hunt.js';

const draw = (year, date) => ({ name: `Draw ${year}`, season_year: year, apply_close: { date } });

test('deadline tile: next date, else the last one marked as passed, else nothing', () => {
  const list = [draw(2026, '2026-04-07'), draw(2027, '2027-04-06')];
  assert.deepEqual(deadlineTile(list, '2026-12-24'), { label: 'Next deadline', value: 'Apr 6, 2027', sub: 'Draw 2027', date: '2027-04-06' });
  assert.equal(deadlineTile(list, '2027-04-06').date, '2027-04-06', 'the day itself still counts');
  assert.deepEqual(deadlineTile([draw(2026, '2026-04-07')], '2026-12-24'), { label: 'Last printed deadline', value: 'Apr 7, 2026', sub: 'Passed. Draw 2026. The next date isn’t published yet', date: null });
  assert.equal(deadlineTile([draw(2026, '2026-04-07'), draw(2027, null)], '2026-12-24').sub, 'Passed. Draw 2026. The 2027 date isn’t published yet');
  assert.equal(deadlineTile([draw(2026, '2026-04-07'), { ...draw(2026, '2026-06-26'), name: 'Leftover drawing' }], '2026-12-24').value, 'Apr 7, 2026');
  const none = deadlineTile([draw(2027, null), undefined], '2026-12-24');
  assert.equal(none.value, null);
  assert.match(none.sub, /No date is published yet/);
});

test('strip: blank reads Not published, long values are cut and say so, text is escaped', () => {
  const html = glanceStrip([{ label: 'Tags', value: null }, null, { label: 'Season', value: `Sep 1; ${'Oct 1 to Oct 9, '.repeat(8)}` }, { label: 'Who', value: '<b>' }]);
  assert.match(html, /Not published/);
  assert.match(html, /Sep 1<\/span> <span class="glance-s">More in the details below/);
  assert.ok(html.includes('&lt;b&gt;'));
  assert.equal(tileText('x'.repeat(TILE_MAX)).cut, false);
  assert.ok(tileText('word '.repeat(40)).text.length <= TILE_MAX);
});

test('agency card quotes the line only when there is one', () => {
  assert.match(agencyCard({ agency: 'CPW', line: 'A | <2', url: 'https://x.y/', title: 'Regs' }), /own line[\s\S]*A \| &lt;2/);
  assert.match(agencyCard({ agency: 'ODFW', url: 'https://x.y/', title: 'Regs', where: ['regulation page 4', null] }), /Where ODFW prints this hunt[\s\S]*regulation page 4/);
  assert.equal(agencyCard({ agency: 'X' }), '');
});

test('Idaho drawings named in the application-codes line map to their draw records', () => {
  assert.deepEqual(idahoDrawIds('2026 controlled hunt drawing, first period: 1001 | 2027 controlled hunt drawing, first period: not out yet | 2026 second drawing: 1001 | 2026 leftover tags: 1001'), ['ID-CH-1-2026', 'ID-CH-1-2027', 'ID-CH-2-2026']);
  assert.deepEqual(idahoDrawIds('2026 and 2027 Nonresident Draw, first period: 9'), ['ID-NR-GENERAL-2026-1', 'ID-NR-GENERAL-2027-1']);
  assert.deepEqual(idahoDrawIds('2026 outfitter-allocated hunt: 3'), []);
});

test('Oregon sheep and goat hunts say the draw is random', () => {
  const p = huntPages().find((x) => x.path === 'oregon/hunts/543a1/');
  assert.ok(p.body.includes('Random draw (points are not used)'));
});

test('every static hunt page opens with the strip; sections linked from the top exist; ids are unique', () => {
  for (const p of huntPages().filter((x) => x.bodyClass === 'hunt')) {
    assert.ok(p.body.includes('class="glance wrap"'), p.path);
    const ids = [...p.body.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length, `${p.path}: repeated id`);
    for (const m of p.body.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(m[1]), `${p.path}: #${m[1]}`);
    assert.doesNotMatch(p.body, /\bundefined\b|\bNaN\b|\[object Object\]/, p.path);
  }
});

const rec = (level, applicants, drawn, extra = {}, pub = null) => ({ point_level: level, applicants, drawn, odds_pct_published: pub, drawn_pct_computed: applicants ? (drawn / applicants) * 100 : null, extra });

test('lock wording: names only the kinds of record a hunt has, never a figure', () => {
  const paid = { odds: [{ year: 2026, residency: 'R', by_point_level: [rec(0, 7777, 11), rec(1, 8, 4)] }, { year: 2026, residency: 'NR', no_odds_reason: 'none', by_point_level: [] }], history: [{ years: [{ year: 2025 }, { year: 2026 }] }], features: {} };
  assert.equal(proKinds(paid), 'R:p h2');
  const h = { code: 'a', odds: [{ year: 2026, odds_year: 2026, residency: 'R' }, { year: 2026, residency: 'NR', no_odds_reason: 'none' }] };
  const items = lockItems({ pro: { a: proKinds(paid) } }, h);
  assert.deepEqual(items, ['Draw odds at each point level for residents (2026 draw)', 'Applicants and tags drawn, next to the agency’s own lines', 'Draw history: 2 years']);
  assert.deepEqual(lockItems({ pro: {} }, { code: 'b', odds: [] }), []);
  const closed = { ...h, closed_to_nonresidents: true, odds: [{ year: 2026, residency: 'NR' }] };
  assert.deepEqual(lockItems({ pro: { a: 'NR:o' } }, closed), [], 'no nonresident odds offered on a residents-only hunt');
  const or = LIVE_STATES.find((s) => s.slug === 'oregon');
  assert.deepEqual(paidItems(or, { details: {} }), []);
  assert.deepEqual(paidItems(or, { details: { historicDrawTrend: [{ year: 2026 }] } }), ['Draw history: 1 year so far']);
});

test('point levels: ranges keep the printed label and order, pools are split, empty levels are left out', () => {
  const wy = [rec(16, 2, 2, {}, 100), rec(null, 5, 1, { point_level_printed: '< 16' }, 20), rec(15, 0, 0, {}, 100), rec(14, 4, 0, {}, 0)];
  assert.equal(levelLabel(wy[1]), '< 16');
  assert.ok(levelOrder(wy[1]) < 16 && levelOrder(wy[1]) > 15);
  assert.equal(levelOrder({ point_level: null, extra: { point_group_printed: '.2 - .75 PP' } }), 0.2);
  const html = levelChart(wy);
  assert.match(html, /The agency’s own percent/);
  assert.match(html, /nobody applied are left out/);
  assert.ok(html.indexOf('>14<') < html.indexOf('&lt; 16<') && !html.includes('>15<'));
  assert.equal(levelPools([rec(0, 1, 1, { pool: 'adult' }), rec(0, 1, 1, { pool: 'youth' })]).length, 2);
  assert.match(levelChart([rec(3, 4, 1, { weighted_points: 2 }), rec(3, 5, 1, { weighted_points: 7 })]), />3\+7</);
  assert.match(levelChart([rec(0, 9, 0), rec(1, 3, 0)]), /^<p>Nobody drew at any of the 2 point levels/);
  assert.match(levelChart([{ point_level: 0, applicants: 9 }, { point_level: 1, applicants: 3 }]), /Applicants at each point level/);
  assert.equal(levelChart([rec(0, 9, 1)]), '', 'one level is not a chart');
});

test('a tiny chance is never shown as 0%', () => {
  assert.equal(pctText(0, 1), 'Under 0.1%');
  assert.equal(pctText(0.02, 1), 'Under 0.1%');
  assert.equal(pctText(0, 0), '0%');
  assert.equal(pctText(5.25, 3), '5.3%');
});

test('Oregon panel: a hunt whose result is only in applicants/successful shows it under its own year', () => {
  const h = { year: 2026, applicants: { resident: 90, nonresident: 10, total: 100 }, successful: { resident: 9, nonresident: 0, total: 9 }, details: { firstChoiceApplicants2025: 100 } };
  assert.equal(ownYearResult(h).firstChoiceApplicants2025, undefined);
  const el = { dataset: { state: 'oregon' }, innerHTML: '' };
  renderHunt(el, { year: 2026, hunt: h });
  assert.match(el.innerHTML, /2026 first-choice draw/);
  assert.doesNotMatch(el.innerHTML, /2025 first-choice draw/);
  assert.match(el.innerHTML, />10%</);
});

test('Oregon panel: point levels printed only for all applicants together are shown as such', () => {
  const el = { dataset: { state: 'oregon' }, innerHTML: '' };
  const oddsByPoint2026 = [{ points: 0, applicants: 4, drawn: 1, oddsPct: 25 }, { points: 1, applicants: 2, drawn: 2, oddsPct: 100 }];
  renderHunt(el, { year: 2026, hunt: { details: { projected2027ByResidency: { All: { pointBased: true, oddsByPoint2026 }, Resident: { pointBased: false } } } } });
  assert.match(el.innerHTML, /by point level: residents and nonresidents together/);
});

test('western panel: a reason and the counts the agency does print are both shown; draws are told apart', () => {
  const el = { dataset: {}, innerHTML: '' };
  const odds = [{ year: 2026, state: 'CA', residency: 'combined', no_odds_reason: 'Drawn not printed.', applicants_first_choice: 859, tags_available: 20 }, { year: 2026, state: 'WY', residency: 'NR', applicants_first_choice: 5, extra: { drawing: 'Nonresident Special Random' } }];
  render(el, { hunt: { odds, history: [{ residency: 'nonresident', drawing: 'random', years: [{ year: 2026, applicants: 5, lowest_point_level_drawn_label: 'Worked out' }] }] } });
  assert.match(el.innerHTML, /Drawn not printed\.[\s\S]*859/);
  assert.match(el.innerHTML, /Nonresidents · Special Random/);
  assert.match(el.innerHTML, /Nonresidents · Random/);
  assert.doesNotMatch(el.innerHTML, /Worked out|As printed/);
});

test('last year’s draw on this year’s hunt is headed by its own year, and a new hunt says it has none yet', () => {
  const el = { dataset: { state: 'oregon' }, innerHTML: '' };
  renderHunt(el, { year: 2027, hunt: { year: 2027, drawYear: 2026, harvestYear: 2025, applicants: { resident: 40, nonresident: 2, total: 42 }, successful: { resident: 10, nonresident: 1, total: 11 }, details: { firstChoiceApplicants2026: 42, successRateLabel: '30%' } } });
  assert.match(el.innerHTML, /<h3>2026 first-choice draw<\/h3>/);
  assert.match(el.innerHTML, /<h3>2025 harvest<\/h3>/);
  assert.doesNotMatch(el.innerHTML, /2027 first-choice draw|No draw history yet/);
  renderHunt(el, { year: 2027, hunt: { year: 2027, details: { isNew: true, drawNotes: 'New in <2027>.' } } });
  assert.match(el.innerHTML, /No draw history yet\.<\/strong> New in &lt;2027&gt;\./);
  renderHunt(el, { year: 2027, hunt: { year: 2027, details: { isNew: false, areaChangedFor2027: true, drawNotes: 'Another area.' } } });
  assert.match(el.innerHTML, /No draw history yet\.<\/strong> Another area\./);
});

test('a premium hunt whose area changed shows N/A and the reason, never the old odds', () => {
  const el = { dataset: { state: 'oregon' }, innerHTML: '' };
  renderPremium(el, { premiumHunts: [{ officialCode: 'N32', species: 'Premium Elk', unitNumber: '1', areaChangedFor2027: true, areaChangeNote: 'A new area.', odds2026Percent: null }, { officialCode: 'N1', species: 'Premium Elk', unitNumber: '2', odds2026Percent: 0.5, fiveYearAvgOddsPercent: 0.4, firstChoice2026: 200, trend: 'Steady' }] });
  assert.match(el.innerHTML, /N32[\s\S]*N\/A[\s\S]*N\/A[\s\S]*N\/A/);
  assert.match(el.innerHTML, /<strong>N32:<\/strong> A new area\./);
  assert.doesNotMatch(el.innerHTML, /N1:<\/strong>/);
});
