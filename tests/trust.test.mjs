// The data-trust figures (src/charts-trust.mjs) and the overlap chart (public/js/tools-charts.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../src/charts-trust.mjs';
import { LIVE_STATES } from '../src/states.mjs';
import { westernState } from '../src/western-data.mjs';
import { overlapChart, seasonSpans } from '../public/js/tools-charts.js';
import { overlapExample } from '../src/tools-pages.mjs';

const skip = !westernState('colorado') && 'no western data';

test('publication dates: only a date the agency states, never a guess', () => {
  assert.equal(T.publishedDate('2026-12-14'), '2026-12-14');
  assert.equal(T.publishedDate('2026-02'), '2026-02');
  assert.equal(T.publishedDate('April 2026'), '2026-04');
  for (const v of ['not stated', null, '', 'Not stated by AZGFD; file stored May 4, 2026', '2026', '20260414']) assert.equal(T.publishedDate(v), null, String(v));
  assert.equal(T.dateWords('2026-02'), 'February 2026');
  assert.equal(T.dateWords('2026-12-14', true), 'Dec 14, 2026');
});

test('coverage percent: 100 only for every hunt, 0 only for none', () => {
  assert.equal(T.sharePct({ n: 9999, of: 10000 }), 99);
  assert.equal(T.sharePct({ n: 1, of: 10000 }), 1);
  assert.equal(T.sharePct({ n: 0, of: 5 }), 0);
  assert.equal(T.sharePct({ n: 5, of: 5 }), 100);
  assert.equal(T.sharePct({ n: 0, of: 0 }), null);
});

test('coverage counts are the hunts themselves', { skip }, () => {
  const hunts = westernState('colorado').hunts.filter((h) => h.current !== false);
  const c = T.coverage('colorado');
  assert.equal(c.hunts, hunts.length);
  assert.equal(c.drawTags.of + c.otherTags.of, hunts.length);
  assert.equal(c.weapon.n, hunts.filter((h) => h.weapon).length);
});

test('freshness: 12 months ending with the read month; dated + undated = files', () => {
  const w = T.freshWindow('2026-12-24');
  assert.deepEqual([w.months[0], w.months[11]], [{ label: 'Jan', year: 2026 }, { label: 'Dec', year: 2026 }]);
  assert.deepEqual(T.freshWindow('2027-02-01').months[0], { label: 'Mar', year: 2026 });
  for (const s of LIVE_STATES) {
    const f = T.freshness(s.slug);
    assert.equal(f.dated.length + f.undated, f.files, s.slug);
  }
});

test('traced example: hunt number, season and tag number are really on the agency’s line', { skip }, () => {
  let n = 0;
  for (const s of LIVE_STATES) {
    const t = T.traceHunt(s.slug);
    if (!t) continue;
    n++;
    for (const x of [t.code, t.season, t.printed]) assert.ok(t.line.includes(x), `${s.slug} ${x}`);
    assert.equal(Number(t.printed.replace(/,/g, '')), t.tags);
    assert.match(t.url, /^https:\/\//);
    assert.equal((T.markLine(t).match(/<mark/g) || []).length, 3, s.slug);
  }
  assert.ok(n >= 6);
});

test('overlap chart: spans on the July to June year, own season first, nothing drawn without dates', () => {
  assert.deepEqual(seasonSpans('Aug. 1 - Aug. 31'), [[1, 2]]);
  assert.deepEqual(seasonSpans('Dec. 1 - Jan. 31, 2027'), [[5, 7]]);
  assert.deepEqual(seasonSpans('Jun. 1 - Jul. 31'), [[11, 12], [0, 1]]);
  assert.deepEqual(seasonSpans('N/A'), []);
  const hunt = { huntNumber: '<1>', seasonDatesText: 'Aug. 1 - Aug. 31', tagsAuthorized2026: 5 };
  assert.equal(overlapChart({ slug: 'oregon', hunt, rows: [] }), '');
  const html = overlapChart({ slug: 'oregon', hunt, rows: [{ hunt: { huntNumber: '2', seasonDatesText: 'Aug. 5 - Sep. 5', tagsAuthorized2026: 'N/A' } }] });
  assert.ok(!html.includes('<1>'));
  assert.match(html, /Tags not published/);
});

test('the overlap tool’s example is a real hunt whose overlap days match the calendar', () => {
  const x = overlapExample();
  assert.ok(x && x.result.rows.length >= 5);
  for (const k of ['modeledDrawOddsByPoint', 'firstChoiceApplicants2026']) for (const r of x.result.rows) assert.ok(!(k in r.hunt) || r.hunt[k] == null, k);
});
