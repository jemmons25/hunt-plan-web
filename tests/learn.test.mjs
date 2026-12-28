// Species, Learn and FAQ pages (src/learn-pages.mjs).
//
// The paid-field test builds the pages from a copy of data/ in which every paid value (every top-level HuntYear
// field outside PUBLIC_FIELDS, every `details` field that is not public, the paid data/app files and the paid
// columns of the premium list) is replaced by a sentinel string, then checks the sentinel never reaches the HTML.
// The data directory is chosen through HUNTPLAN_DATA_DIR before the page modules are imported.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_DATA_DIR, PUBLIC_FIELDS, dataYear, isPublicDetail } from '../src/data.mjs';

const SENTINEL = 'PAIDXSENTINELX';
const tmp = mkdtempSync(join(tmpdir(), 'learn-test-'));
const dataDir = join(tmp, 'data');
cpSync(DEFAULT_DATA_DIR, dataDir, { recursive: true });

// Hunt files: poison every paid field.
for (const state of readdirSync(join(dataDir, 'states'))) {
  const dir = join(dataDir, 'states', state);
  for (const f of readdirSync(dir).filter((x) => /^\d{4}\.json$/.test(x))) {
    const file = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    for (const h of file.hunts || []) {
      for (const k of Object.keys(h)) if (!PUBLIC_FIELDS.includes(k) && k !== 'details') h[k] = `${SENTINEL}-${k}`;
      if (h.details) for (const k of Object.keys(h.details)) if (!isPublicDetail(k)) h.details[k] = `${SENTINEL}-${k}`;
    }
    writeFileSync(join(dir, f), JSON.stringify(file));
  }
}
// Paid app files and the paid columns of the premium list.
const PAID_APP_FILES = ['draw-odds', 'projected-odds', 'harvest'];
const PREMIUM_PUBLIC = new Set(['species', 'officialCode', 'unitNumber', 'unitName', 'tagCount', 'tagCount2026', 'tagCount2027']);
for (const state of readdirSync(join(dataDir, 'app')).filter((x) => !x.endsWith('.json'))) {
  for (const name of PAID_APP_FILES) {
    const p = join(dataDir, 'app', state, `${name}.json`);
    if (existsSync(p)) writeFileSync(p, JSON.stringify({ state, pack: 'x', from: [], poisoned: SENTINEL }));
  }
  const extra = join(dataDir, 'app', state, 'extra');
  if (existsSync(extra)) for (const f of readdirSync(extra)) writeFileSync(join(extra, f), JSON.stringify({ poisoned: SENTINEL }));
  const pp = join(dataDir, 'app', state, 'premium-hunts.json');
  if (existsSync(pp)) {
    const prem = JSON.parse(readFileSync(pp, 'utf8'));
    for (const file of Object.values(prem.files || {}))
      for (const row of file.premiumHunts || []) for (const k of Object.keys(row)) if (!PREMIUM_PUBLIC.has(k)) row[k] = `${SENTINEL}-${k}`;
    writeFileSync(pp, JSON.stringify(prem));
  }
}

process.env.HUNTPLAN_DATA_DIR = dataDir;
const { pages, faqItems } = await import('../src/learn-pages.mjs');
const list = pages();
process.on('exit', () => rmSync(tmp, { recursive: true, force: true }));

test('learn pages are built', () => {
  assert.ok(list.length > 3, 'expected species pages, /learn/ and /faq/');
  const paths = list.map((p) => p.path);
  for (const p of ['learn/', 'faq/', 'oregon/species/', 'oregon/elk/', 'oregon/buck-deer/', 'idaho/moose/', 'idaho/species/']) assert.ok(paths.includes(p), `missing ${p}`);
});

test('no duplicate paths', () => {
  const paths = list.map((p) => p.path);
  assert.equal(new Set(paths).size, paths.length);
  for (const p of paths) assert.match(p, /^[a-z0-9-]+(\/[a-z0-9-]+)*\/$/, `bad path ${p}`);
});

test('every page has a unique title and description and breadcrumbs', () => {
  const titles = new Set();
  const descs = new Set();
  for (const p of list) {
    assert.ok(p.title && p.title.trim().length > 10, `${p.path}: title`);
    assert.ok(p.description && p.description.trim().length > 40, `${p.path}: description`);
    assert.ok(!titles.has(p.title), `${p.path}: duplicate title ${p.title}`);
    assert.ok(!descs.has(p.description), `${p.path}: duplicate description`);
    titles.add(p.title);
    descs.add(p.description);
    assert.ok(p.body.includes('class="crumbs'), `${p.path}: breadcrumbs`);
    assert.ok(p.body.includes('"BreadcrumbList"'), `${p.path}: breadcrumb JSON-LD`);
  }
});

test('no paid fields in output', () => {
  for (const p of list) {
    for (const v of [p.title, p.description, p.body]) assert.ok(!String(v).includes(SENTINEL), `${p.path}: paid value leaked: …${String(v).slice(Math.max(0, String(v).indexOf(SENTINEL) - 80), String(v).indexOf(SENTINEL) + 40)}…`);
  }
});

test('only JSON-LD scripts and script files, no inline script', () => {
  for (const p of list) {
    for (const m of p.body.matchAll(/<script\b([^>]*)>/g)) assert.match(m[1], /type="application\/ld\+json"|^ type="module" src="\/js\/[\w-]+\.js"$/, `${p.path}: inline <script${m[1]}>`);
  }
});

test('FAQ page has FAQPage JSON-LD matching the visible questions', () => {
  const faq = list.find((p) => p.path === 'faq/');
  const m = /<script type="application\/ld\+json">(\{"@context":"https:\/\/schema.org","@type":"FAQPage".*?)<\/script>/.exec(faq.body);
  assert.ok(m, 'FAQPage JSON-LD');
  const ld = JSON.parse(m[1]);
  const items = faqItems();
  assert.equal(ld.mainEntity.length, items.length);
  for (const q of ld.mainEntity) {
    assert.ok(q.name && q.acceptedAnswer && q.acceptedAnswer.text.length > 10, q.name);
    assert.ok(!/[<>]/.test(q.acceptedAnswer.text), `${q.name}: HTML in JSON-LD answer`);
  }
  const names = ld.mainEntity.map((q) => q.name);
  assert.ok(names.some((n) => /Idaho have preference points/.test(n)));
  assert.ok(names.some((n) => /Oregon Premium Hunt/.test(n)));
  assert.ok(names.some((n) => /show for free/.test(n)));
  assert.ok(names.some((n) => /app subscription on the website/.test(n)));
});

test('species pages list every hunt the app shows, with its tag count', () => {
  const file = JSON.parse(readFileSync(join(DEFAULT_DATA_DIR, 'states', 'oregon', `${dataYear('oregon')}.json`), 'utf8'));
  const elk = file.hunts.filter((h) => h.species === 'Elk');
  const page = list.find((p) => p.path === 'oregon/elk/');
  for (const h of elk) assert.ok(page.body.includes(`<strong>${h.huntCode}</strong>`), `oregon/elk/ is missing hunt ${h.huntCode}`);
  const tagsOf = (h) => h.details[`tagsAuthorized${dataYear('oregon')}`];
  const sample = elk.find((h) => typeof tagsOf(h) === 'number');
  assert.ok(page.body.includes(`<td>${tagsOf(sample).toLocaleString('en-US')}</td>`), 'tag count shown');
  // Idaho's lion and wolf seasons have species pages too, though the app leaves them out.
  assert.equal(list.filter((p) => /^idaho\/(mountain-lion|gray-wolf)\/$/.test(p.path)).length, 2);
});

test('hunt tables can be sorted by season: every dated season carries its start day', () => {
  const page = list.find((p) => p.path === 'oregon/elk/').body;
  assert.match(page, /<table class="table table-compact hunt-list" data-sort>/);
  const cells = [...page.matchAll(/<td data-v="(\d*)">([^<]*)<\/td>/g)];
  assert.ok(cells.length > 100);
  for (const [, v, text] of cells) if (/^[A-Z][a-z]+\.? \d+ - /.test(text)) assert.ok(v, text);
});
