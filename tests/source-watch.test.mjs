// The source registry (scripts/lib/registry-core.mjs) and the weekly checker's rules (scripts/lib/source-check-core.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { assemble, entryFromRecord, feedsOf, inventoryUrls, notASource, tellApart, typeOf, yearIn } from '../scripts/lib/registry-core.mjs';
import { acceptReview, applyCheck, blockedBy, classify, docLinks, mergeRecord, newestRegYear, pageText, reportMarkdown, robotsRules, sha256 } from '../scripts/lib/source-check-core.mjs';

const REG = new URL('../data/registry/', import.meta.url);
const json = (f) => JSON.parse(readFileSync(new URL(f, REG), 'utf8'));
const page = (body, title = 'Hunting') => `<html><head><title>${title}</title></head><body><nav>menu ${Math.random()}</nav><main>${body}${' Words of the page.'.repeat(20)}</main><footer>© 2026</footer></body></html>`;
const seen = (html, url = 'https://a.gov/x') => ({ ok: true, http: 200, final_url: url, sha256: sha256(html), text_sha: sha256(pageText(html)), title: 't', links: docLinks(html, url), bytes: html.length });
const known = { id: 'x', url: 'https://a.gov/x', type: 'html' };

test('registry: type, purpose and year come only from what is printed', () => {
  assert.equal(typeOf({ url: 'https://a.gov/x.pdf' }), 'pdf');
  assert.equal(typeOf({ content_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'xlsx');
  assert.equal(typeOf({ url: 'https://a.gov/arcgis/rest/services/x' }), 'gis');
  assert.deepEqual(yearIn('2026-27 Big Game Regulations'), { text: '2026-27', year: 2026 });
  assert.deepEqual(yearIn('Big Game Regulations'), { text: null, year: null });
  assert.ok(feedsOf('2025 Elk Harvest Report').includes('harvest'));
  assert.deepEqual(feedsOf('Something else'), []);
  const e = entryFromRecord('f.pdf', { title: 'x', url: 'https://a.gov/f.pdf' });
  assert.equal(e.title, 'f.pdf');
  assert.equal(e.published, null);
  assert.equal(e.release_window, null);
});

test('registry: folders, cut-off links and searches are not sources; one row naming many files is told apart', () => {
  for (const u of ['https://a.gov/uploads/2026/01/', 'https://a.gov/x?id=', 'https://a.gov/?s=bonus', 'https://a.gov/FileHandler.ashx', 'https://a.gov/media']) assert.ok(notASource(u), u);
  for (const u of ['https://a.gov/hunting/', 'https://a.gov/FileHandler.ashx?DocumentID=12', 'https://a.gov/download/elk/?wpdmdl=3']) assert.ok(!notASource(u), u);
  assert.deepEqual(tellApart([{ title: 'Maps', url: 'https://a.gov/elk-map.pdf' }, { title: 'Maps', url: 'https://a.gov/deer_map.pdf' }]).map((x) => x.title), ['Maps: elk map', 'Maps: deer map']);
  assert.equal(inventoryUrls('| Rules | https://a.gov/r.pdf. |')[0].url, 'https://a.gov/r.pdf');
});

test('registry: one entry an address, older copies kept, old years go to the archive', () => {
  const rec = (file, url, at, title) => entryFromRecord(file, { url, title, retrieved_utc: at, sha256: at });
  const out = assemble([rec('a.pdf', 'https://a.gov/a.pdf', '2025-01-01', 'Rules'), rec('b.pdf', 'http://www.a.gov/a.pdf', '2026-01-01', 'Rules'), rec('c.pdf', 'https://a.gov/c.pdf', '2026-01-01', '2024 Report')], { currentYear: 2026 });
  assert.equal(out.length, 2);
  assert.equal(out[0].sha256, '2026-01-01');
  assert.equal(out[0].prior.length, 1);
  assert.equal(out.find((x) => x.year === 2024).cadence, 'archive');
});

test('committed registry: 12 states, unique ids, https addresses, release windows quote an agency page', () => {
  const states = readdirSync(REG).filter((f) => /^[a-z-]+\.json$/.test(f) && !['hubs.json', 'runs.json', 'discrepancies.json'].includes(f));
  assert.equal(states.length, 12);
  for (const f of [...states, '_shared.json']) {
    const d = json(f);
    assert.ok(d.sources.length, f);
    assert.equal(new Set(d.sources.map((s) => s.id)).size, d.sources.length, f);
    for (const s of d.sources) {
      assert.match(s.url, /^https?:\/\//);
      assert.ok(s.title.length > 3, `${f} ${s.id}`);
      if (s.release_window) assert.ok(s.release_window.text && /^https:/.test(s.release_window.url));
    }
  }
});

test('page text ignores menus, scripts, nonces, clocks and copyright years', () => {
  const a = page('<script>var n="1"</script>Season opens Oct 1 <p>Page generated 12:01:02</p><input value="3f"> token a1b2c3d4e5f6a7b8c9d0e1f2a3b4');
  const b = page('<script>var n="2"</script>Season opens Oct 1 <p>Page generated 13:44:59</p><input value="4f"> token ffb2c3d4e5f6a7b8c9d0e1f2a3b9');
  assert.equal(pageText(a), pageText(b));
  assert.notEqual(pageText(a), pageText(page('Season opens Oct 2')));
});

test('a bot check is recorded; a full page that only carries a bot-check script is not one', () => {
  assert.equal(blockedBy({ status: 200, text: '<title>Just a moment...</title>' }), 'bot check');
  assert.equal(blockedBy({ status: 403, text: '' }), 'refused (HTTP 403)');
  assert.equal(blockedBy({ status: 200, headers: { 'cf-mitigated': 'challenge' } }), 'bot check');
  assert.equal(blockedBy({ status: 200, text: `<script src="datadome.js"></script><nav>${'menu '.repeat(5000)}</nav><main>Short page</main>` }), null);
});

test('classes: first, unchanged, changed, moved, unreachable, blocked, skipped, new year', () => {
  const html = page('Rules <a href="/2026.pdf">2026 Big Game Regulations</a>');
  const now = seen(html);
  const c = (o) => classify({ now, known, heldYear: 2026, ...o }).class;
  assert.equal(c({}), 'first');
  let r = applyCheck(null, known, now, classify({ now, known, heldYear: 2026 }), '2026-01-01');
  const prev = r.versions[0];
  assert.equal(c({ prev, prevYear: 2026 }), 'unchanged');
  assert.equal(c({ prev, prevYear: 2026, now: { ok: true, not_modified: true, final_url: known.url } }), 'unchanged');
  assert.equal(c({ prev, prevYear: 2026, now: seen(page('Other words <a href="/2026.pdf">2026 Big Game Regulations</a>')) }), 'changed');
  assert.equal(c({ prev, prevYear: 2026, now: { ...now, final_url: 'https://a.gov/new' } }), 'moved');
  assert.equal(c({ now: { ...now, final_url: 'https://a.gov/new' }, known: { ...known, members: 9 } }), 'first');
  assert.equal(c({ now: { ok: false, http: 404 } }), 'unreachable');
  assert.equal(c({ now: { ok: false, blocked: 'bot check' } }), 'blocked');
  assert.equal(c({ now: { ok: false, not_allowed_here: true } }), 'skipped');
  assert.equal(c({ now: { ok: false, robots: true } }), 'skipped');
  const n = classify({ now: seen(page('<a href="/27.pdf">2027 Big Game Regulations</a>')), prev, known, prevYear: 2026, heldYear: 2026 });
  assert.equal(n.class, 'new-year');
  assert.equal(n.year, 2027);
  // A file is compared with the checksum we read it with.
  const file = { ok: true, http: 200, final_url: known.url, sha256: 'b' };
  assert.equal(classify({ now: file, known: { ...known, type: 'pdf', sha256: 'a' } }).class, 'changed');
  assert.equal(classify({ now: file, known: { ...known, type: 'pdf', sha256: 'b' } }).class, 'unchanged');
});

test('new hunting year: link words only; a two-year title is its first year; fishing and proposals do not count', () => {
  assert.equal(newestRegYear(['2026-2027 Sage-grouse Seasons and Rules → a.gov/x']).year, 2026);
  assert.equal(newestRegYear(['2027-2028 Hunting Rulebook → a.gov/x']).year, 2027);
  assert.equal(newestRegYear(['2027 Fishing Regulations → a.gov/x']), null);
  assert.equal(newestRegYear(['2027 Proposed Big Game Regulations → a.gov/x']), null);
});

test('history: versions are only added, a flag stays until a person accepts it, a dead page keeps its versions', () => {
  const step = (r, now, at) => applyCheck(r, known, now, classify({ now, known, prev: r && r.versions.at(-1), prevYear: 0, heldYear: 2026 }), at);
  let r = step(null, seen(page('one')), '2026-01-01');
  const first = JSON.stringify(r.versions[0]);
  r = step(r, seen(page('two')), '2026-01-08');
  assert.equal(r.review.class, 'changed');
  r = step(r, seen(page('two')), '2026-01-15');
  assert.equal(r.status, 'unchanged');
  assert.equal(r.review.since, '2026-01-08');
  r = step(r, { ok: false, http: 404 }, '2026-01-22');
  assert.equal(r.versions.length, 2);
  assert.equal(JSON.stringify(r.versions[0]), first);
  const done = acceptReview(r, { at: '2026-01-23', note: 'read' });
  assert.equal(done.review, null);
  assert.equal(done.reviewed.length, 1);
  // The committed copy was accepted, the weekly run's own copy was not: the merge keeps it closed and every version.
  const m = mergeRecord(done, r);
  assert.equal(m.review, null);
  assert.equal(m.versions.length, 2);
  // A skipped address says nothing: the flag of an unreachable page stays.
  assert.ok(step(r, { ok: false, not_allowed_here: true }, '2026-01-29').review);
});

test('robots.txt rules for everyone are followed', () => {
  const r = robotsRules('User-agent: BadBot\nDisallow: /\n\nUser-agent: *\nCrawl-delay: 10\nDisallow: /private/\nAllow: /private/ok\nDisallow: /*.zip$');
  assert.equal(r.delay, 10);
  assert.ok(r.allow('/hunting'));
  assert.ok(!r.allow('/private/x'));
  assert.ok(r.allow('/private/ok'));
  assert.ok(!r.allow('/a.zip'));
});

test('the report lists what waits and cannot ping a person or break its links', () => {
  const s = { slug: 'x', name: 'X', sources: [{ id: 'a', title: 'Rules @someone [x](y)', url: 'https://a.gov/(1).pdf', feeds: ['rules'] }], snap: { sources: { a: { review: { class: 'changed', since: '2026-01-01', note: 'n' } } } } };
  const { text, waiting } = reportMarkdown({ states: [s], at: '2026-01-01T00:00:00Z', counts: { changed: 1 } });
  assert.equal(waiting, 1);
  assert.ok(!/@someone/.test(text));
  assert.ok(text.includes('%281%29.pdf'));
  assert.ok(text.includes('x:a'));
});
