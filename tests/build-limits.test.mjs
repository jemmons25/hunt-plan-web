// Deploy limits (scripts/check-dist-limits.mjs), the sitemap index (src/sitemap.mjs) and the western loader's
// lazy fields (src/western-data.mjs). Run: node --test tests/build-limits.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { checkDistLimits } from '../scripts/check-dist-limits.mjs';
import { functionHuntPaths, hasHuntFunction, writeSitemaps } from '../src/sitemap.mjs';
import { fmtDate, fmtInt } from '../src/hunt-common.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'hp-limits-'));

test('checkDistLimits: file count, file size and rule counts', () => {
  const dir = tmp();
  try {
    for (let i = 0; i < 5; i++) writeFileSync(join(dir, `f${i}.txt`), 'x');
    writeFileSync(join(dir, 'big.bin'), Buffer.alloc(2048));
    writeFileSync(join(dir, '_routes.json'), JSON.stringify({ version: 1, include: ['/api/*'], exclude: [] }));
    writeFileSync(join(dir, '_headers'), '/*\n  X-A: 1\n/js/*\n  Cache-Control: no-store\n');
    assert.deepEqual(checkDistLimits(dir).problems, []);
    const r = checkDistLimits(dir, { files: 5, fileBytes: 1024, headersRules: 1, redirectsStatic: 2000, redirectsDynamic: 100, routesRules: 100, routeChars: 100 });
    assert.equal(r.files, 8);
    assert.equal(r.problems.length, 3, r.problems.join('\n'));
    assert.match(r.problems[0], /8 files, over the 5 budget/);
    assert.match(r.problems[1], /big\.bin/);
    assert.match(r.problems[2], /_headers has 2 rules/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('writeSitemaps: index of parts, split at maxUrls, Function hunt pages per state, no duplicates', () => {
  const dir = tmp();
  try {
    mkdirSync(join(dir, '_data', 'w', 'utah', 'pub'), { recursive: true });
    writeFileSync(join(dir, '_data', 'w', 'utah', 'pub', 'index.json'), JSON.stringify({ codes: { db1000: '000', 'a b': '000', db1001: '001' } }));
    const huntPaths = functionHuntPaths(dir);
    assert.deepEqual(huntPaths, { utah: ['utah/hunts/db1000/', 'utah/hunts/a%20b/', 'utah/hunts/db1001/'] });
    const r = writeSitemaps(dir, { siteUrl: 'https://x.test', today: '2026-12-24', pagePaths: ['', 'oregon/', 'utah/', 'utah/hunts/db1000/'], huntPaths, maxUrls: 2 });
    assert.deepEqual(r.files, ['sitemap-pages.xml', 'sitemap-pages-2.xml', 'sitemap-hunts-utah.xml']);
    assert.equal(r.urls, 6); // utah/hunts/db1000/ is a static page here, so it is listed once (in pages)
    const index = readFileSync(join(dir, 'sitemap.xml'), 'utf8');
    assert.match(index, /<sitemapindex /);
    assert.deepEqual([...index.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]), r.files.map((f) => `https://x.test/${f}`));
    const hunts = readFileSync(join(dir, 'sitemap-hunts-utah.xml'), 'utf8');
    assert.deepEqual([...hunts.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]), ['https://x.test/utah/hunts/a%20b/', 'https://x.test/utah/hunts/db1001/']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('hasHuntFunction: finds functions/<state>/hunts/[code].js', () => {
  const dir = tmp();
  try {
    assert.equal(hasHuntFunction(dir), false);
    mkdirSync(join(dir, 'api'), { recursive: true });
    writeFileSync(join(dir, 'api', 'hunt.js'), '');
    assert.equal(hasHuntFunction(dir), false);
    mkdirSync(join(dir, '[state]', 'hunts'), { recursive: true });
    writeFileSync(join(dir, '[state]', 'hunts', '[code].js'), '');
    assert.equal(hasHuntFunction(dir), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('shared formatters give the same text as toLocale*String', () => {
  for (const d of ['2026-09-01', '2027-02-28T00:00:00Z', '1999-12-31']) {
    const [y, m, day] = d.slice(0, 10).split('-').map(Number);
    const want = new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    assert.equal(fmtDate(d), want);
    assert.equal(fmtDate(d), want); // memoised
  }
  assert.equal(fmtDate('Sept. 1'), 'Sept. 1');
  assert.equal(fmtDate(null), null);
  for (const n of [0, 7, 1234.4, 1234567.5, -9876]) assert.equal(fmtInt(n), Math.round(n).toLocaleString('en-US'));
  assert.equal(fmtInt(''), null);
});

test('westernState: hunts.pub.json is parsed only when hunts are read', async () => {
  const dir = tmp();
  const prev = process.env.HUNTPLAN_WESTERN_CACHE;
  try {
    const s = join(dir, 'utah');
    mkdirSync(s, { recursive: true });
    writeFileSync(join(s, 'meta.json'), JSON.stringify({ agency: 'UDWR' }));
    writeFileSync(join(s, 'hunts.pub.json'), '{ not json'); // would throw if parsed
    writeFileSync(join(s, 'draws.json'), JSON.stringify({ records: [{ draw_id: 'd1' }] }));
    process.env.HUNTPLAN_WESTERN_CACHE = dir;
    const lib = await import('../src/western-data.mjs');
    lib._resetWesternCache();
    const st = lib.westernState('utah');
    assert.equal(st.st, 'UT');
    assert.deepEqual(st.draws, [{ draw_id: 'd1' }]);
    assert.deepEqual(st.glossary, []);
    assert.equal(st.drawSystemsText, null);
    assert.throws(() => st.hunts, SyntaxError);
    writeFileSync(join(s, 'hunts.pub.json'), JSON.stringify({ hunts: [{ code: 'x' }] }));
    lib._resetWesternCache();
    const again = lib.westernState('utah');
    assert.deepEqual(again.hunts, [{ code: 'x' }]);
    assert.deepEqual(again.unattachedLines, []);
    assert.equal(lib.westernState('utah'), again); // one parsed copy per build
    assert.deepEqual({ ...again }.hunts, [{ code: 'x' }]); // spreads like a plain object
    lib._resetWesternCache();
  } finally {
    if (prev === undefined) delete process.env.HUNTPLAN_WESTERN_CACHE;
    else process.env.HUNTPLAN_WESTERN_CACHE = prev;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('isDataPath: every spelling of /_data is blocked, other paths are not', async () => {
  const { isDataPath } = await import('../functions/_middleware.js');
  for (const p of ['/_data', '/_data/', '/_data/w/index.json', '/_DATA/x', '/%5Fdata/w/index.json', '/%5fdata/x', '//_data/x',
    '/%2F_data/x', '/%5C_data/x', '/\\_data/x', '/_%64ata/x', '/_data%2Fw%2Findex.json', '/%2e/_data/x', '/./_data/x',
    '/oregon/../_data/x', '/oregon/..%2F_data/w/index.json', '/oregon/%2E%2E/_data/x', '/a/b/../../_data/x']) {
    assert.equal(isDataPath(p), true, p);
  }
  for (const p of ['/', '/data/w/colorado/index.json', '/oregon/', '/_database/', '/x/_data/', '/oregon/hunts/119a/', '/api/w/hunt']) {
    assert.equal(isDataPath(p), false, p);
  }
});
