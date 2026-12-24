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
import { huntRefs, paidTextIndex, withholdPaidText } from '../src/western-fields.mjs';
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
  // Other states: no California rule, so the Digest text stays (nothing in it is a working note).
  assert.deepEqual(withholdPaidText('utah', hunt), hunt);
});

test('withholdPaidText: paid lines, paid tuples, report formats, success rates and working notes', () => {
  // Paid side: a Wyoming-style odds record whose source line prints applicants / drawn / odds, a hunt listing
  // line cited by an odds record (no figures: stays public), and a Washington-style APPS/AVG extra.
  const paid = {
    a: {
      odds: [
        { applicants_first_choice: 144, tags_available: 13, tags_drawn_first_choice: 13, by_point_level: [{ point_level: 14, applicants: 2, drawn: 2, odds_pct_published: 100 }],
          source_lines: [{ file: 'r.pdf', line: '068    1      ANY ANTELOPE                 13        2       14              2        100.00%' }] },
        { applicants_first_choice: null, source_lines: [{ file: 'h.html', line: 'Hunt Number: AC999 | Regulatory Year: 2026 | One (1) bull' }] },
      ],
      linesExtra: [{ _ref: 'hunts.json#7', extra: { '2025 APPS/AVG POINTS': '70/12', apps_avg_points: { as_printed: '70/12', applications: 70, average_points: 12 } } }],
    },
  };
  const index = paidTextIndex(paid, {});
  assert.equal(index.size, 1, 'only the line that prints the record’s own figures is paid');
  const tuplesFor = (h) => huntRefs(h).flatMap((r) => index.tuplesByRef.get(r) || []);
  const hunt = {
    code: 'a',
    lines: [{
      _ref: 'hunts.json#7',
      source: { file: 'b.pdf', page: 28, line: '1000 | Kelly Hill | Modern | Nov. 20-24 | GMU 105 | 5 | 70/12' },
      description: 'Elk hunting is hard here, and usually averages around 20% success. The south slope is timbered.',
      steps_note: { nonresident: 'Not open to nonresidents (closed_to_nonresidents; extra.null_reason or the basis on the record says why).' },
    }],
    draws: [{ source: { file: 'r.pdf', page: 13, quote: '068    1      ANY ANTELOPE                 13        2       14              2        100.00%' } }],
    other: { line: 'Hunt Number: AC999 | Regulatory Year: 2026 | One (1) bull' },
    odds: [{ residency: 'R', no_odds_reason: 'WDFW draw results not yet saved; Joe to download by hand' }],
    gaps: ['WDFW pages Joe would have to save by hand: the results page.', 'The booklet prints $160; Joe to decide which one the app shows.'],
  };
  const stats = {};
  const out = withholdPaidText('utah', hunt, { index, tuplesFor, success: true, stats });
  assert.equal(out.lines[0].source.paid_line_withheld, true, 'the APPS/AVG tuple withholds the row');
  assert.equal(out.lines[0].source.file, 'b.pdf');
  assert.equal(out.lines[0].source.line, undefined);
  assert.equal(out.draws[0].source.paid_line_withheld, true, 'the report line is a paid line');
  assert.equal(out.other.line, hunt.other.line, 'a listing line with no figures stays');
  assert.equal(out.lines[0].description, 'The south slope is timbered.');
  assert.equal(out.lines[0].paid_text_withheld, true);
  assert.equal(out.lines[0].steps_note.nonresident, 'Not open to nonresidents.');
  assert.equal(out.odds[0].no_odds_reason, 'WDFW draw results not yet saved.');
  assert.deepEqual(out.gaps, ['The booklet prints $160.']);
  assert.ok(stats.lines === 2 && stats.texts === 1 && stats.notes >= 3, JSON.stringify(stats));
  // Wyoming's report format (no paid record needed) and a regulation table row inside a longer text.
  const wy = withholdPaidText('wyoming', { source: { file: 'lo.pdf', quote: '111    1      ANY ELK                      63                  6               0               0' }, plain: { line: '68 | 1 | Aug. 15 | Sep. 18 | 250 | Any antelope' } });
  assert.equal(wy.source.paid_line_withheld, true);
  assert.equal(wy.plain.line, '68 | 1 | Aug. 15 | Sep. 18 | 250 | Any antelope');
  const akIndex = paidTextIndex({ t: { odds: [{ applicants_first_choice: 282, tags_available: 600, odds_pct_published: 100, source_lines: [{ line: 'TC505 282 600 100' }] }] } });
  const reg = withholdPaidText('alaska', { section: 'Tier II Permit Statistics', text: 'The tables below show last year. Hunt Number Apps Received % Awarded TC505 282 600 100 TX117 15 1 7' }, { index: akIndex });
  assert.equal(reg.text, 'The tables below show last year.');
  assert.equal(reg.paid_text_withheld, true);
  // Agency text that merely names a person or a place called Joe stays.
  const place = withholdPaidText('washington', { text: 'E on Manson Boulevard to Lower Joe Creek Road; NE on Lower Joe Creek Road.' });
  assert.equal(place.text, 'E on Manson Boulevard to Lower Joe Creek Road; NE on Lower Joe Creek Road.');
});

test('withholdPaidText: working-note pointers go, brackets stay balanced, agency words stay', () => {
  const w = (s) => withholdPaidText('washington', { n: s }).n;
  // California M6: the sheep clause that only pointed at point_systems goes with its pointer.
  assert.equal(w('Statewide: one nonresident may be drawn a year for elk and one for pronghorn; bighorn sheep, see point_systems. Deer: no nonresident cap is printed.'),
    'Statewide: one nonresident may be drawn a year for elk and one for pronghorn. Deer: no nonresident cap is printed.');
  // California M7: a nested parenthesis is never cut open.
  assert.equal(w('Opens with the deer zone the hunter is in (the Digest’s words above; Title 14 section 365(b) in extra.regulation_season_text). The open date differs.'),
    'Opens with the deer zone the hunter is in (the Digest’s words above). The open date differs.');
  // Washington / Alaska draw notes: field pointers, `backticked` fields and data/*.json files.
  assert.equal(w('Each hunt group has its own deadline; see `periods`.'), 'Each hunt group has its own deadline.');
  assert.equal(w('Hunts in this drawing: the 851 special permit hunts in data/WA_2026_hunts.json (deer 450, elk 353), each with this draw_id in `draws`.'),
    'Hunts in this drawing: the 851 special permit hunts (deer 450, elk 353), each with this draw_id.');
  assert.equal(w('Every general season line in data/WA_2026_hunts.json has the fee rows in extra.otc.prices; they are not repeated here.'), undefined);
  assert.equal(w('See extra.otc on each general season hunt (booklet pages 9 and 10, quoted line by line).'), undefined);
  assert.equal(w('FWP prints a nonresident price, nonresident season dates or nonresident eligibility for this license: see extra.sale.quotes'),
    'FWP prints a nonresident price, nonresident season dates or nonresident eligibility for this license.');
  for (const s of ['Hunters 12 and older (see page 4).', 'Title 14 section 365(b) applies (the Digest, page 9).']) assert.equal(w(s), s);
});

test('withholdPaidText: onWithhold gives each withheld item its path, record and source', () => {
  const got = [];
  withholdPaidText('california', { _ref: 'hunts.json#9', quota: { agency_texts_disagree: { note: 'The D9 row prints 9/9/2025; page 9 prints 9/19/2025.', source: { file: 'd.pdf', page: 9, line: 'D9 zone- tag quota filled on 9/19/2025' } } } },
    { onWithhold: (kind, v, at) => got.push({ kind, v, at }) });
  assert.equal(got.length, 1);
  assert.equal(got[0].kind, 'fields');
  assert.equal(got[0].at.path, 'quota.agency_texts_disagree');
  assert.equal(got[0].at.ref, 'hunts.json#9');
  assert.deepEqual(got[0].at.source, { file: 'd.pdf', page: 9 });
});
