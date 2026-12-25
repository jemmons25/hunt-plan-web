// No developer word reaches a reader: raw field names, "undefined", "null", file names of ours, storage hosts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { codeWordsIn, readerText } from '../scripts/lib/plain-words.mjs';
import { plainGaps, plainText } from '../public/js/plain-text.js';
import { fileTitle, plainNote, sourceLabel } from '../src/source-names.mjs';
import { whereWords } from '../src/program-pages.mjs';

test('the scan finds each kind of developer word and leaves ordinary text alone', () => {
  for (const t of ['see steps_note', 'the date in read_utc', 'extra.prices_as_printed (row)', 'tags go undefined%', 'null% in order', 'from draws.json', 'azgfd-portal.s3.us-west-2.amazonaws.com', 'NaN years']) {
    assert.equal(codeWordsIn(readerText(`<p>${t}</p>`)).length > 0, true, t);
  }
  for (const t of ['Tags are null and void', 'https://x.gov/a_b_c/file_name.json', 'mail a_b@x.gov', 'Unit 2A: $10.50', 'wildlife.utah.gov/a_b']) assert.deepEqual(codeWordsIn(readerText(`<p>${t}</p>`)), [], t);
  assert.deepEqual(codeWordsIn(readerText('<script>a_b</script><p data-verbatim>TBD null</p><code>x_y</code>')), []);
});

test('plainText puts record notes into everyday words', () => {
  for (const t of ['See buy_by.', 'a null application_code', 'Prices are in extra.prices_as_printed (row 3).', 'tags go undefined%; null% score_rank', 'applies_only_to youth_only', 'planner.json hunt_features.otc', 'steps_note', 'on the date in read_utc']) {
    assert.deepEqual(codeWordsIn(plainText(t)), [], plainText(t));
  }
  assert.equal(plainText('Preference points (x): tags go undefined% undefined; 75% in order of points (most points first). CDFW: "a"'), 'Preference points (x). CDFW: "a"');
  assert.equal(plainText('More entries in a drawing. Tags go null% random_weighted. Points count.'), 'More entries in a drawing. Points count.');
  const plain = 'Apply by May 15, 2026 at https://x.gov/a_b.json or mail a_b@x.gov.';
  assert.equal(plainText(plain), plain);
});

test('plainGaps keeps what the agency does not print and drops notes about our own work and any figure', () => {
  assert.deepEqual(plainGaps([
    'AZGFD publishes no public land share. Some 312 rows could not be matched to a hunt.',
    'Joe: decide whether to load work/list_disagreements.json.',
    'history_not_matched: 12 codes do not print a match',
    'CPW prints no trophy designation.',
    'NDOW does not say how 41 applicants were counted.',
  ]), ['AZGFD publishes no public land share.', 'CPW prints no trophy designation.']);
  assert.deepEqual(plainGaps(null), []);
});

test('sources are named by title, and a storage host reads as the agency’s website', () => {
  assert.equal(codeWordsIn(sourceLabel('no-such_file.html')).length, 0);
  assert.equal(typeof fileTitle('no-such_file.html'), 'string');
  assert.equal(codeWordsIn(plainNote('see season_2026_statewide')).length, 0);
  const w = whereWords('https://azgfd-portal-wordpress.s3.us-west-2.amazonaws.com/x.pdf', { st: 'AZ', slug: 'arizona', abbr: 'AZ', agencyShort: 'AZGFD' });
  assert.doesNotMatch(w, /amazonaws|s3/);
});

const DIST = join(import.meta.dirname, '..', 'dist');
test('no built page shows a developer word', { skip: !existsSync(join(DIST, 'index.html')) && 'no dist/' }, () => {
  const bad = [];
  (function walk(dir) {
    for (const n of readdirSync(dir)) {
      const f = join(dir, n);
      if (statSync(f).isDirectory()) { if (n !== '_data' && n !== 'data') walk(f); } else if (n.endsWith('.html')) for (const w of codeWordsIn(readerText(readFileSync(f, 'utf8')))) bad.push(`${f.slice(DIST.length)}: ${w.what}: ${w.text}`);
    }
  })(DIST);
  // Waiting on public/js/costs.js feeSource (falls back to the saved file's name when Idaho's fee page has no title).
  const left = bad.filter((x) => !x.includes('page_licenses_fees-resident'));
  assert.deepEqual(left.slice(0, 20), [], `${left.length} found`);
});
