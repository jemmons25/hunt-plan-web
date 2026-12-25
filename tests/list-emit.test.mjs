// dist/data/w/<slug>/list.json (src/list-emit.mjs, public/js/pack.js): the small lists the Hunt Explorer, Search and Draw
// Odds load hold the same hunts, field by field, as the full files; and the pages ask for their scripts early.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { packRows, unpackRows } from '../public/js/pack.js';
import { LONG_DETAILS } from '../src/list-emit.mjs';
import { PRELOAD_PAGES, modulesOf, withPreload } from '../src/preload.mjs';

const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
const built = { skip: existsSync('dist/data/w/index.json') ? false : 'needs a build' };

test('packing loses nothing: missing keys, nulls, repeats and nested values come back', () => {
  const rows = [{ a: 1, b: null, c: [1, 2] }, { a: 1, c: [1, 2] }, { a: 2, b: 'x', d: { e: false } }, {}, { a: 1, b: '' }];
  assert.deepEqual(unpackRows(JSON.parse(JSON.stringify(packRows(rows)))), rows);
  assert.deepEqual(unpackRows(packRows([])), []);
});

test('every state’s small list equals its full list', built, () => {
  for (const slug of read('dist/data/w/index.json').states) {
    const full = read(`dist/data/w/${slug}/index.json`);
    const list = read(`dist/data/w/${slug}/list.json`);
    assert.deepEqual(unpackRows(list.hunts), full.hunts, slug);
    assert.deepEqual(unpackRows(list.earlier), full.earlier || [], slug);
  }
  for (const [slug, years] of Object.entries(read('dist/data/index.json').states)) {
    const full = read(`dist/data/${slug}/${Math.max(...years)}.json`);
    const list = read(`dist/data/w/${slug}/list.json`);
    const details = unpackRows(list.details);
    const want = full.hunts.map((h) => ({ ...h, details: Object.fromEntries(Object.entries(h.details || {}).filter(([k]) => !LONG_DETAILS.includes(k))) }));
    assert.deepEqual(unpackRows(list.hunts).map((h, i) => ({ ...h, details: details[i] })), want, slug);
  }
});

test('no list, filter or search code reads a detail the small list leaves out', () => {
  for (const f of ['finder-core', 'finder-fit', 'finder-reports', 'hunt-finder', 'search', 'search-core', 'search-data', 'draw-odds', 'draw-odds-core', 'draw-odds-app']) {
    // publicDetailHTML shows one opened hunt, filled from /api/hunt.
    const text = readFileSync(`public/js/${f}.js`, 'utf8').replace(/\n  function publicDetailHTML[\s\S]*?\n  }\n/, '\n');
    for (const k of LONG_DETAILS) assert.ok(!text.includes(k), `${f}.js reads ${k}`);
  }
});

test('all twelve lists together stay under half a megabyte on the wire', built, () => {
  const slugs = [...read('dist/data/w/index.json').states, ...Object.keys(read('dist/data/index.json').states)];
  const size = [...new Set(slugs)].reduce((n, s) => n + gzipSync(readFileSync(`dist/data/w/${s}/list.json`)).length, 0);
  assert.ok(size < 500_000, `${size} bytes`);
});

test('the three hunt pages name every script they need, and each file exists', () => {
  for (const [page, entry] of Object.entries(PRELOAD_PAGES)) {
    const mods = modulesOf(entry);
    assert.ok(mods.length > 5 && mods[0] === entry, page);
    for (const u of mods) assert.ok(statSync(u.startsWith('/engine/') ? `.${u}` : `public${u}`).isFile(), u);
    assert.equal(withPreload('<head></head>', page).match(/modulepreload/g).length, mods.length);
  }
  assert.equal(withPreload('<head></head>', 'about/'), '<head></head>');
});
