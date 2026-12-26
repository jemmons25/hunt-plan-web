// The Pro draw charts (public/js/odds-model.js, odds-panel.js; docs/ODDS-METHODS.md): every charted figure equals its
// source record and stands in the agency line that record quotes; percents are drawn ÷ applicants or the agency's own;
// empty, one-year, zero-applicant and small-sample cases say so in words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { appModel, harvestRows, levelAt, resultOf, westernModel, yearSeries, heldPoints } from '../public/js/odds-model.js';
import { choose, headline, newState, pctWords, renderBody, renderFigure, PROMISE } from '../public/js/odds-panel.js';
import { ownYearResult } from '../public/js/hunt-detail.js';

const WEST = ['alaska', 'arizona', 'california', 'colorado', 'montana', 'nevada', 'new-mexico', 'utah', 'washington', 'wyoming'];
const paid = (s) => { const f = new URL(`../.cache/western/${s}/hunts.paid.json`, import.meta.url); if (!existsSync(f)) return null; const p = JSON.parse(readFileSync(f)); return p.hunts || p; };
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const has = (text, v) => new RegExp(`(^|[^\\d.,])${v >= 1000 ? `(?:${v}|${v.toLocaleString('en-US')})` : v}(?![\\d]|[.,]\\d)`).test(text);
const text = (o) => (o.source_lines || []).map((l) => (typeof l === 'string' ? l : [l.line, l.total_line, l.totals_line, l.quote, l.hunt_line].filter(Boolean).join(' '))).join(' \n ');

for (const s of WEST) {
  const hunts = paid(s);
  test(`${s}: charted figures are the record's, percents follow the rule, nothing is lost`, { skip: hunts ? false : 'no cached data' }, () => {
    let sampled = 0;
    let lines = 0;
    let past = 0;
    for (const [code, h] of Object.entries(hunts)) {
      const m = westernModel(h, { code });
      assert.equal(new Set(m.groups.map((g) => g.id)).size, m.groups.length, `${code}: ids`);
      const all = m.groups.flatMap((g) => g.years.map((y) => ({ g, y })));
      for (const g of m.groups) assert.equal(new Set(g.years.map((y) => y.year)).size, g.years.length, `${code}: one line a year`);
      for (const o of h.odds || []) {
        if (!isNum(o.applicants_first_choice) || !isNum(o.odds_year)) continue;
        sampled++;
        const hit = all.find(({ g, y }) => y.year === o.odds_year && y.applicants === o.applicants_first_choice && y.drawn === (o.tags_drawn_first_choice ?? null) && g.res === (o.residency === 'combined' ? 'both' : o.residency));
        assert.ok(hit, `${code} ${o.residency} ${o.pool}: not charted`);
        const rows = o.by_point_level || [];
        if (rows.length && hit.y.levels.length === rows.length) {
          const sum = (list, k) => list.reduce((n, r) => n + (r[k] || 0), 0);
          assert.equal(sum(hit.y.levels, 'applicants'), sum(rows, 'applicants'), code);
          assert.equal(sum(hit.y.levels, 'drawn'), sum(rows, 'drawn'), code);
        }
        const t = text(o);
        if (t && o.applicants_first_choice > 0 && has(t, o.applicants_first_choice)) lines++;
      }
      for (const p of h.history || []) for (const r of p.years || []) {
        if (!isNum(r.applicants) || all.every(({ g }) => g.left.some((x) => /different group/.test(x.reason)))) continue;
        const res = { resident: 'R', nonresident: 'NR' }[p.residency] || 'both';
        const hit = all.find(({ g, y }) => g.res === res && y.year === Number(r.year) && y.applicants === r.applicants && (!isNum(r.drawn) || y.drawn === r.drawn));
        if (hit) { past++; if (r.source && has(JSON.stringify(r.source), r.applicants)) lines++; } else if (!m.groups.some((g) => g.left.some((x) => /different group/.test(x.reason)))) assert.fail(`${code} ${r.year}: history not charted`);
      }
      for (const { y } of all) for (const x of [y, ...y.levels]) {
        if (x.applicants === 0) assert.equal(x.pct, null, `${code}: a percent of no one`);
        if (x.source === 'computed') assert.ok(Math.abs(x.pct - (x.drawn / x.applicants) * 100) <= 0.0501 && x.drawn <= x.applicants, `${code}: ${x.drawn} of ${x.applicants}`);
        if (isNum(x.pct)) assert.ok(x.pct >= 0 && x.pct <= 100, `${code}: ${x.pct}`);
      }
    }
    assert.ok(sampled + past >= 5 && lines >= 5, `${s}: ${sampled} records, ${lines} found in their quoted line`);
    console.log(`# ${s}: ${sampled} records and ${past} past years charted, applicants found in the quoted line of ${lines}`);
  });
}

test('Wyoming: where WGFD’s 2026 percent is not issued ÷ applicants, it is shown as WGFD’s with a note', { skip: paid('wyoming') ? false : 'no cached data' }, () => {
  let n = 0;
  for (const h of Object.values(paid('wyoming'))) for (const g of westernModel(h).groups) for (const y of g.years.slice(0, 1)) {
    const off = y.levels.filter((l) => l.source === 'agency' && isNum(l.drawn) && l.applicants > 0 && Math.abs(l.pct - (l.drawn / l.applicants) * 100) > 0.51);
    if (!off.length) continue;
    n++;
    assert.ok(off.every((l) => l.pct < (l.drawn / l.applicants) * 100));
    assert.ok(y.notes.some((t) => t.includes('more licenses than it had left')));
  }
  assert.ok(n > 0);
});

for (const [slug, st, year] of [['oregon', 'OR', 2027], ['idaho', 'ID', 2026]]) {
  const f = new URL(`../data/states/${slug}/${year}.json`, import.meta.url);
  const pack = existsSync(f) ? JSON.parse(readFileSync(f)) : null;
  test(`${slug}: totals, history and point rows equal the app record`, { skip: pack && pack.hunts.some((h) => h.details && Object.keys(h.details).some((k) => /irstChoiceDrawn/.test(k))) ? false : 'no paid data' }, () => {
    let n = 0;
    for (const h of pack.hunts) {
      const d = ownYearResult(h);
      const m = appModel(d, { st, year: h.year });
      for (const r of d.historicDrawTrend || []) {
        const R = m.groups.find((g) => g.res === 'R');
        if (isNum(r.residentApps)) { const y = R.years.find((x) => x.year === r.year); assert.equal(y.applicants, d[`residentFirstChoiceApplicants${r.year}`] ?? r.residentApps, h.huntCode); n++; }
      }
      const p = (d.projected2027ByResidency || {}).Resident;
      if (p && p.pointBased && (p.oddsByPoint2026 || []).length) {
        const y = m.groups.find((g) => g.res === 'R').years.find((x) => x.year === 2026);
        for (const row of p.oddsByPoint2026) { const l = y.levels[levelAt(y.levels, row.points)]; assert.deepEqual([l.applicants, l.drawn], [row.applicants, row.drawn], h.huntCode); n++; }
      }
      if (d.drawOddsPrintedPct2026 && d.residentFirstChoiceApplicants2026 > 0) { assert.equal(m.groups[0].years[0].pct, d.drawOddsPrintedPct2026.Resident); n++; }
    }
    assert.ok(n >= 5, `${n} compared`);
  });
}

/* ---- made-up figures from here on: the cases, not the data ---- */
const lv = (point_level, applicants, drawn, extra = {}) => ({ point_level, applicants, drawn, odds_pct_published: null, extra });
const odds = (o) => ({ state: 'NV', species: 'elk', residency: 'R', pool: null, odds_year: 2026, applicants_first_choice: 21, tags_drawn_first_choice: 3, tags_available: 3, by_point_level: [lv(0, 10, 0), lv(1, 10, 2), lv(2, 1, 1), lv(3, 0, 0)], ...o });

test('no applicants, more drawn than applied and missing counts give no percent', () => {
  assert.deepEqual(resultOf(0, 0, 100), { pct: null, source: null });
  assert.deepEqual(resultOf(1, 2, null), { pct: null, source: null });
  assert.deepEqual(resultOf(5, null, null), { pct: null, source: null });
  assert.deepEqual(resultOf(3, 1, null), { pct: 33.3, source: 'computed' });
  assert.equal(pctWords({ applicants: 0, pct: null }), 'No one applied');
  assert.equal(pctWords({ applicants: 1, drawn: 2, pct: null }), 'Not worked out');
});

test('one year: the point chart is drawn, no line is, and the page says why', () => {
  const m = westernModel({ odds: [odds({})], history: [] });
  const s = newState(m, { res: 'R', points: 1 });
  const html = renderBody(m, s);
  assert.match(html, /id="ox-pts".*>Get Yours</s, 'the points box links to the agency’s own lookup');
  assert.match(html, /1 point in 2026: 10 applicants, 2 drew, 20%/);
  assert.match(html, /<b class="ox-me">You<\/b>/);
  assert.match(html, /one year of figures for this group \(2026\)/);
  assert.match(html, /few applicants/);
  assert.match(html, /No bar = no one applied/);
  assert.ok(html.includes(PROMISE) && !html.includes('<svg'));
  assert.doesNotMatch(html, /undefined|NaN|\[object/);
  assert.match(headline(m.groups[0], m.groups[0].years[0], 9), /no line for 9 points/);
});

test('two years draw a line; a year whose counts differ from the record joins nothing; missing years break it', () => {
  const y = (year, applicants, drawn) => ({ year, applicants, tags: 3, drawn, lowest_point_level_drawn: 1, by_point_level: [] });
  const h = (years) => ({ odds: [odds({})], history: [{ residency: 'resident', drawing: null, years, not_matched_years: [{ year: 2022, reason: 'Hunt <b>renumbered</b>.' }] }] });
  const m = westernModel(h([y(2026, 21, 3), y(2024, 40, null), y(2023, 30, 3)]));
  assert.deepEqual(yearSeries(m.groups[0]).drawn.map((p) => p.value), [3, null, 3]);
  let s = newState(m, { res: 'R' });
  const html = renderBody(m, s);
  assert.match(html, /<svg/);
  assert.match(html, /Hunt &lt;b&gt;renumbered/);
  assert.match(html, /M16\.67 [\d.]+L50 [\d.]+M83\.33 /, 'no line across the missing 2025');
  s = choose(m, s, { year: 2023 });
  assert.match(renderBody(m, s), /2023: 30 first-choice resident applicants\. 3 drew/);
  assert.ok(renderFigure(m, s, 'counts').includes('Applicants'));
  assert.equal(westernModel(h([y(2026, 99, 3), y(2025, 98, 3)])).groups[0].years.length, 1);
});

test('nothing published: no chart, no figure', () => {
  const m = westernModel({ odds: [odds({ applicants_first_choice: null, tags_drawn_first_choice: null, tags_available: null, by_point_level: [], no_odds_reason: 'Not drawn.' })], history: [] });
  assert.equal(m.groups[0].years.length, 0);
  assert.equal(renderBody(m, newState(m)), '');
  assert.equal(harvestRows({}), null);
  assert.equal(westernModel({}).groups.length, 0);
});

test('drawings are never added together and a youth-only Colorado result is not called the resident result', () => {
  const m = westernModel({ odds: [odds({ state: 'WY', pool: 'Nonresident Random', residency: 'NR' }), odds({ state: 'WY', pool: 'Nonresident Preference Point', residency: 'NR', applicants_first_choice: 7 })], history: [] });
  assert.deepEqual(m.groups.map((g) => [g.pool, g.years[0].applicants]), [['Random', 21], ['Preference point', 7]]);
  assert.equal(westernModel({ odds: [odds({ state: 'CO', extra: { applicant_group: 'youth_res' } })] }).groups[0].pool, 'Youth');
});

test('points: ranges, weighted columns and one clear saved number', () => {
  const m = westernModel({ odds: [odds({ by_point_level: [lv(null, 5, 1, { point_level_printed: '< 5' }), lv(5, 5, 5), lv(3, 2, 1, { weighted_points: 4 })] })] });
  const list = m.groups[0].years[0].levels;
  assert.equal(list[levelAt(list, 2)].label, '< 5');
  assert.equal(list[levelAt(list, 5)].label, '5');
  assert.equal(levelAt(list, 7), -1);
  const prof = { hunters: [{ points: { NV: { bonus: { elk: 4, deer: 2 } } } }] };
  assert.equal(heldPoints(prof, 'NV', (s) => s === 'elk'), 4);
  assert.equal(heldPoints(prof, 'NV', () => true), null, 'two different numbers: ask, never guess');
});
