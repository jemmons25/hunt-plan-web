// Paid data at rest (functions/_lib/sealed.js, scripts/seal-data.mjs, scripts/check-sealed.mjs) and California's
// Digest figures kept off the public side (src/western-fields.mjs withholdPaidText).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  decodeKey, hasSealHeader, isSealedDataPath, openBytes, paidDataKey, readDataJson, sealBytes,
} from '../functions/_lib/sealed.js';
import { resolveBuildKey, sealBuffer, sealDataDir } from '../scripts/seal-data.mjs';
import { checkSealed, paidInPublic } from '../scripts/check-sealed.mjs';
import { withholdPaidText } from '../src/western-fields.mjs';
import { TEST_PAID_KEY, sealedAssets } from './helpers/sealed-assets.mjs';

const enc = (o) => new TextEncoder().encode(JSON.stringify(o));
const ctx = (files, env = {}) => ({ request: new Request('https://hunt-plan.pages.dev/api/x'), env: { PAID_DATA_KEY: TEST_PAID_KEY, ASSETS: sealedAssets(files), ...env } });
const quiet = async (fn) => {
  const e = console.error;
  const logged = [];
  console.error = (...a) => logged.push(a.join(' '));
  try { return [await fn(), logged]; } finally { console.error = e; }
};

test('isSealedDataPath: only the public _data files stay plain', () => {
  for (const p of ['/_data/index.json', '/_data/w/index.json', '/_data/w/site.json', '/_data/w/nevada/pub/000.json', '/_data/w/nevada/pub/index.json',
    '/_data/w/new-mexico/pub/draws.json', '/_data/w/utah/pub/page.json', '/data/w/nevada/index.json', '/index.html']) {
    assert.equal(isSealedDataPath(p), false, p);
  }
  for (const p of ['/_data/w/nevada/paid/000.json', '/_data/w/nevada/paid/state.json', '/_data/w/nevada/paid/finder.json', '/_data/w/nevada/planner/index.json',
    '/_data/w/nevada/planner/paid-elk-0.json', '/_data/oregon/2026/index.json', '/_data/oregon/2026/hunts/100.json', '/_data/oregon/2026/tools.json',
    '/_data/oregon/2026/meta.json', '/_data/oregon/sources.json', '/_data/oregon/app/draw-odds.json', '/_data/idaho/app/extra/x.json',
    '/_data/w/nevada/pub/../paid/000.json', '/_data/w/nevada/pub/sub/000.json', '/_data/w/x.json']) {
    assert.equal(isSealedDataPath(p), true, p);
  }
});

test('decodeKey: exactly 32 bytes of base64', () => {
  assert.equal(decodeKey(TEST_PAID_KEY).length, 32);
  assert.equal(decodeKey(Buffer.alloc(16).toString('base64')), null);
  assert.equal(decodeKey(Buffer.alloc(33).toString('base64')), null);
  assert.equal(decodeKey('not base64!'), null);
  assert.equal(decodeKey(undefined), null);
});

test('envelope: Node build seal ↔ WebCrypto open; fresh IV per file; path and key bound', async () => {
  const raw = Buffer.from(decodeKey(TEST_PAID_KEY));
  const key = await paidDataKey({ PAID_DATA_KEY: TEST_PAID_KEY });
  const path = '/_data/w/nevada/paid/000.json';
  const plain = enc({ hunts: { a: { odds: [1, 2] } } });
  const a = sealBuffer(raw, path, plain);
  const b = sealBuffer(raw, path, plain);
  assert.ok(hasSealHeader(a));
  assert.equal(a[3], 1, 'version byte');
  assert.equal(a.length, plain.length + 32, 'header 4 + IV 12 + tag 16');
  assert.notDeepEqual(a.subarray(4, 16), b.subarray(4, 16), 'random IV');
  assert.deepEqual(await openBytes(key, path, a), plain);
  // WebCrypto seal opens too.
  assert.deepEqual(await openBytes(key, path, await sealBytes(key, path, plain)), plain);
  // Another path (a swapped file), another key, a flipped bit, an unknown version: all refused.
  await assert.rejects(openBytes(key, '/_data/w/utah/paid/000.json', a));
  const other = await paidDataKey({ PAID_DATA_KEY: Buffer.alloc(32, 9).toString('base64') });
  await assert.rejects(openBytes(other, path, a));
  const flipped = Buffer.from(a); flipped[40] ^= 1;
  await assert.rejects(openBytes(key, path, flipped));
  const v2 = Buffer.from(a); v2[3] = 2;
  await assert.rejects(openBytes(key, path, v2));
  // The ciphertext does not contain the plaintext.
  assert.ok(!Buffer.from(a).includes(Buffer.from('odds')));
});

test('readDataJson: decrypts sealed paths, parses plain ones, fails closed', async () => {
  const files = { '/_data/w/nevada/paid/000.json': { hunts: { x: 1 } }, '/_data/w/nevada/pub/index.json': { codes: { x: '000' } } };
  assert.deepEqual(await readDataJson(ctx(files), '/_data/w/nevada/paid/000.json'), { hunts: { x: 1 } });
  assert.deepEqual(await readDataJson(ctx(files), '/_data/w/nevada/pub/index.json'), { codes: { x: '000' } });
  assert.equal(await readDataJson(ctx(files), '/_data/w/nevada/paid/001.json'), null, 'missing file');
  // No key, wrong key: null and a log line without the data.
  let [v, logs] = await quiet(() => readDataJson(ctx(files, { PAID_DATA_KEY: undefined }), '/_data/w/nevada/paid/000.json'));
  assert.equal(v, null);
  [v, logs] = await quiet(() => readDataJson(ctx(files, { PAID_DATA_KEY: Buffer.alloc(32, 1).toString('base64') }), '/_data/w/nevada/paid/000.json'));
  assert.equal(v, null);
  assert.match(logs.join('\n'), /could not decrypt/);
  // A plain JSON file on a sealed path (a build that skipped the encryption) is refused, not served.
  const plainAssets = { fetch: async () => new Response(JSON.stringify({ hunts: { x: 1 } }), { headers: { 'content-type': 'application/json' } }) };
  [v, logs] = await quiet(() => readDataJson({ request: new Request('https://x.test/'), env: { PAID_DATA_KEY: TEST_PAID_KEY, ASSETS: plainAssets } }, '/_data/w/nevada/paid/000.json'));
  assert.equal(v, null);
  assert.match(logs.join('\n'), /not encrypted/);
});

test('sealDataDir + checkSealed: seals paid files, leaves public ones, finds plaintext paid data', async () => {
  const out = mkdtempSync(join(tmpdir(), 'seal-'));
  try {
    const put = (rel, o) => { mkdirSync(join(out, rel, '..'), { recursive: true }); writeFileSync(join(out, rel), JSON.stringify(o)); };
    put('_data/w/nevada/paid/000.json', { hunts: { a: { odds: [{ applicants_first_choice: 3 }] } } });
    put('_data/w/nevada/planner/paid-elk-0.json', { hunts: {}, history: [] });
    put('_data/oregon/2026/hunts/100.json', { huntCode: '100', appOdds: {} });
    put('_data/w/nevada/pub/000.json', { hunts: { a: { code: 'a', odds: [{ residency: 'R', year: 2025 }] } } });
    put('_data/w/index.json', { states: {} });
    let c = checkSealed(out);
    assert.equal(c.problems.filter((p) => /not encrypted/.test(p)).length, 3);
    const key = Buffer.from(decodeKey(TEST_PAID_KEY));
    const r = sealDataDir(out, key);
    assert.equal(r.sealed, 3);
    assert.equal(r.plain, 2);
    assert.throws(() => sealDataDir(out, key), /already sealed/);
    c = checkSealed(out);
    assert.deepEqual(c.problems, []);
    const ck = await paidDataKey({ PAID_DATA_KEY: TEST_PAID_KEY });
    const back = JSON.parse(new TextDecoder().decode(await openBytes(ck, '/_data/w/nevada/paid/000.json', readFileSync(join(out, '_data/w/nevada/paid/000.json')))));
    assert.equal(back.hunts.a.odds[0].applicants_first_choice, 3);
    // A paid key or paid agency text in a plain public file fails.
    put('_data/w/nevada/pub/001.json', { hunts: { b: { odds: [{ residency: 'R', drawn_pct_computed: 5 }], features: { harvest_success: 1 }, lines: [{ extra: { '2025 APPS/AVG POINTS': '1' } }] } } });
    put('_data/w/california/pub/000.json', { hunts: { c: { draws: [{ source: { quote: 'C 31% 8,150 ♦' } }] } } });
    c = checkSealed(out);
    const joined = c.problems.join('\n');
    assert.match(joined, /nevada\/pub\/001\.json .*drawn_pct_computed/);
    assert.match(joined, /features\.harvest_success/);
    assert.match(joined, /APPS\/AVG POINTS/);
    assert.match(joined, /california\/pub\/000\.json .*paid agency text/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('resolveBuildKey: env key, deploy builds need one, local builds keep a dev key file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'key-'));
  try {
    const devFile = join(dir, 'paid-data-key');
    assert.equal(resolveBuildKey({ env: { PAID_DATA_KEY: TEST_PAID_KEY }, devFile }).source, 'env');
    assert.throws(() => resolveBuildKey({ env: { PAID_DATA_KEY: 'short' }, devFile }), /32 bytes/);
    assert.throws(() => resolveBuildKey({ env: { REQUIRE_PAID_DATA_KEY: '1' }, devFile }), /not set/);
    assert.throws(() => resolveBuildKey({ env: { CF_PAGES: '1' }, devFile }), /not set/);
    assert.equal(existsSync(devFile), false);
    const a = resolveBuildKey({ env: {}, devFile });
    assert.equal(a.source, 'dev-new');
    assert.match(readFileSync(devFile, 'utf8'), /^PAID_DATA_KEY=[A-Za-z0-9+/]{43}=\n$/);
    const b = resolveBuildKey({ env: {}, devFile });
    assert.equal(b.source, 'dev-file');
    assert.deepEqual(a.key, b.key);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('withholdPaidText: California Digest success % and quota-filled figures leave public records', () => {
  const hunt = {
    code: 'c',
    draws: [{ id: 'd', source: { file: 'CA_Digest.pdf', page: 32, quote: 'C 31% 8,150 ♦' } }],
    lines: [{
      source: { file: 'CA_Digest.pdf', page: 32, line: 'C1 Zone … C 31% 8,150 ♦ C3 Zone …' },
      quota: {
        number: 8150,
        plain_words: '8,150 tags for this hunt. Last year all its tags were given out in the drawing (♦). If tags are left, they go first come.',
        date_tag_quota_filled_as_printed: '♦',
        mark_source: { file: 'CA_Digest.pdf', page: 32, line: '♦ – Tag quota filled in the 2025 Big Game Drawing' },
        agency_texts_disagree: { note: 'The D9 row prints 9/9/2025.', source: { line: 'D9 zone- tag quota filled on 9/19/2025' } },
        split_rule_source: { line: 'For quotas of four (4) or more, seventy-five percent (75%) of the quota shall be awarded using a Preference Point drawing.' },
        rule_sources: [{ line: 'Are any hunt where the quota filled on or before the first business day after July 1, of the previous year.' }],
      },
      extra: { over_the_counter: { quota_or_cap: { date_quota_filled_last_year_as_printed: '7/30/2025', digest_table_row: { line: 'A31 Los Angeles Archery Either-sex 16% 1,000 7/30/2025 Sep 26 - Dec 31 N/A' } } } },
    }],
    odds: [{ residency: 'R', no_odds_reason: 'No drawing: sold over the counter. Date the 2025 quota filled, as printed in the Digest: 7/30/2025.' }],
  };
  const out = withholdPaidText('california', hunt);
  const text = JSON.stringify(out);
  assert.doesNotMatch(text, /31%|16%|♦|7\/30\/2025|9\/19\/2025|9\/9\/2025/);
  assert.equal(out.draws[0].source.paid_line_withheld, true);
  assert.equal(out.draws[0].source.file, 'CA_Digest.pdf');
  assert.equal(out.draws[0].source.page, 32);
  assert.equal(out.lines[0].quota.number, 8150);
  assert.equal(out.lines[0].quota.plain_words, '8,150 tags for this hunt. If tags are left, they go first come.');
  assert.equal(out.lines[0].quota.mark_source, undefined);
  assert.equal(out.lines[0].quota.agency_texts_disagree, undefined);
  assert.match(out.lines[0].quota.split_rule_source.line, /75%/, 'a rule line with a percent stays');
  assert.match(out.lines[0].quota.rule_sources[0].line, /quota filled on or before/, 'the rule defining the mark stays');
  assert.equal(out.odds[0].no_odds_reason, 'No drawing: sold over the counter.');
  assert.deepEqual(paidInPublic(out, 'california'), []);
  assert.ok(paidInPublic(hunt, 'california').length > 0);
  // Other states unchanged (same object back).
  assert.equal(withholdPaidText('utah', hunt), hunt);
});
