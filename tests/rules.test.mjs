// Rules and glossary pages (src/rules-pages.mjs) for the cross-state slugs. Needs the imported western cache
// (.cache/western, scripts/sync-western-data.mjs); without it the data checks are skipped.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { esc } from '../src/layout.mjs';
import { crossStateSlugs, westernState } from '../src/western-data.mjs';
import { pages, rulesModel, rulesIndex, glossaryEntries, glossaryGroups, emit, LABELS_NOTE } from '../src/rules-pages.mjs';
import { oregonRegulations } from '../src/oregon-rules.mjs';
import { plainNote } from '../src/source-names.mjs';

const slugs = crossStateSlugs();
const haveData = slugs.every((s) => westernState(s));
const list = pages();
const byPath = new Map(list.map((p) => [p.path, p]));
const skip = haveData ? false : 'western data cache missing';

test('hubs and one rules index + glossary per state are built, paths unique', () => {
  assert.equal(byPath.size, list.length, 'duplicate paths');
  for (const p of ['rules/', 'glossary/']) assert.ok(byPath.has(p), `missing ${p}`);
  assert.equal(slugs.length, 11);
  assert.ok(slugs.includes('idaho'));
  for (const s of slugs) {
    assert.ok(byPath.has(`${s}/rules/`), `missing ${s}/rules/`);
    assert.ok(byPath.has(`${s}/glossary/`), `missing ${s}/glossary/`);
  }
  // Oregon has rules pages; its glossary is the guide's "words you will see".
  for (const p of list) assert.ok(!p.path.startsWith('oregon/') || p.path.startsWith('oregon/rules/'), `unexpected Oregon page: ${p.path}`);
  const hub = byPath.get('rules/').body;
  for (const h of ['/oregon/rules/', '/oregon/guide/words/', '/oregon/guide/regulations/']) assert.ok(hub.includes(`href="${h}"`), `hub links ${h}`);
  for (const s of slugs) assert.ok(hub.includes(`href="/${s}/rules/"`) && hub.includes(`href="/${s}/glossary/"`), `hub links ${s}`);
});

test('every regulations record is on exactly one topic page, text byte-identical, counts match manifest', { skip }, () => {
  for (const slug of slugs) {
    const st = westernState(slug);
    const m = rulesModel(slug);
    const manifestCount = st.manifest.counts.regulations;
    const fileCount = Object.entries(st.manifest.files).find(([k]) => k.endsWith('/regulations.json'))[1].records;
    assert.equal(st.regulations.length, manifestCount, `${slug} loaded vs manifest`);
    assert.equal(fileCount, manifestCount, `${slug} file vs manifest`);
    // Anchors on every topic page of this state.
    const seen = new Map();
    let onPages = 0;
    for (const p of list.filter((x) => x.path.startsWith(`${slug}/rules/`) && x.path !== `${slug}/rules/`)) {
      for (const [, id] of p.body.matchAll(/<article class="rules-rec" id="([^"]+)"/g)) {
        seen.set(id, [...(seen.get(id) || []), p.path]);
        onPages++;
      }
    }
    assert.equal(onPages, manifestCount, `${slug}: sections on topic pages vs manifest`);
    for (const r of st.regulations) {
      const at = m.byId.get(r.id);
      assert.ok(at, `${slug} ${r.id} not filed`);
      assert.deepEqual(seen.get(at.anchor), [at.page.path], `${slug} ${r.id} must be on exactly one page`);
      const body = byPath.get(at.page.path).body;
      const art = body.slice(body.indexOf(`id="${at.anchor}"`));
      const one = art.slice(0, art.indexOf('</article>'));
      if (r.text) assert.ok(one.includes(`<div class="rules-text" data-verbatim>${esc(r.text)}</div>`), `${slug} ${r.id} text not byte-identical`);
      assert.ok(one.includes(esc(r.section)), `${slug} ${r.id} section title`);
      const first = String((r.topic || [])[0] || '').trim();
      if (first) assert.equal(at.topic.label, first, `${slug} ${r.id} filed under its first topic`);
    }
    assert.equal(seen.size, manifestCount, `${slug}: unique anchors`);
    // Index page totals.
    const total = m.topics.reduce((n, t) => n + t.records.length, 0);
    assert.equal(total, manifestCount);
    const idx = byPath.get(`${slug}/rules/`).body;
    assert.equal(idx.split(esc(LABELS_NOTE)).length - 1, 1, `${slug}: labels note once on the index`);
    for (const t of m.topics) assert.ok(idx.includes(`href="/${t.pages[0].path}"`), `${slug} index links ${t.slug}`);
  }
});

test('public search index matches the records and holds no paid field', { skip }, () => {
  const out = mkdtempSync(join(tmpdir(), 'rules-emit-'));
  try {
    assert.equal(emit(out), slugs.length + 1); // and Oregon
    for (const slug of slugs) {
      const st = westernState(slug);
      const file = join(out, 'data', 'w', slug, 'rules-index.json');
      assert.ok(existsSync(file));
      const idx = JSON.parse(readFileSync(file, 'utf8'));
      assert.deepEqual(idx, JSON.parse(JSON.stringify(rulesIndex(slug))));
      assert.equal(idx.records.length, st.manifest.counts.regulations);
      idx.records.forEach((r, i) => {
        assert.equal(r[6], st.regulations[i].text ?? '', `${slug} #${i} text`);
        assert.equal(r[2], st.regulations[i].section ?? '');
        assert.ok(idx.pages[r[0]], `${slug} #${i} page`);
        assert.ok(byPath.get(idx.pages[r[0]].slice(1)).body.includes(`id="${r[1]}"`), `${slug} #${i} anchor on its page`);
      });
      const text = readFileSync(file, 'utf8');
      for (const k of ['"odds"', '"history"', '"applicants"', '"drawn"', '"harvest_success"']) assert.ok(!text.includes(k + ':'), `${slug} index has ${k}`);
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('glossary: every term once per state, agency definition first, plain words labelled', { skip }, () => {
  for (const slug of slugs) {
    const st = westernState(slug);
    assert.equal(st.glossary.length, st.manifest.counts.glossary, `${slug} glossary vs manifest`);
    const body = byPath.get(`${slug}/glossary/`).body;
    const entries = glossaryEntries(slug);
    assert.equal(new Set(entries.map((e) => e.anchor)).size, entries.length, `${slug} unique anchors`);
    for (const { g, anchor } of entries) {
      const parts = body.split(`<article class="gl-term" id="${anchor}">`);
      assert.equal(parts.length, 2, `${slug} ${g.term} once`);
      const one = parts[1].slice(0, parts[1].indexOf('</article>'));
      if (g.agency_definition) assert.ok(one.includes(`<div class="rules-text" data-verbatim>${esc(g.agency_definition)}</div>`), `${slug} ${g.term} definition`);
      else assert.ok(one.includes(esc(plainNote(g.not_defined_reason))), `${slug} ${g.term} not_defined_reason`);
      if (g.plain_words) {
        assert.ok(one.includes(esc(g.plain_words)), `${slug} ${g.term} plain words`);
        assert.ok(one.indexOf(esc(g.plain_words_label || 'In plain words, by HuntPlan')) > one.indexOf('The agency’s definition'), `${slug} ${g.term} agency first`);
      }
      for (const a of g.also_called || []) assert.ok(one.includes(esc(a)), `${slug} ${g.term} also_called ${a}`);
    }
  }
  // Cross-state lookup: each state's entry kept separately, never merged.
  const groups = [...glossaryGroups().values()];
  const total = groups.reduce((n, g) => n + g.terms.length, 0);
  assert.equal(total, slugs.reduce((n, s) => n + westernState(s).glossary.length, 0));
  for (const g of groups) {
    const page = byPath.get(`glossary/${g.letter}/`).body;
    for (const { slug, entry } of g.terms) {
      assert.ok(page.includes(`href="/${slug}/glossary/#${entry.anchor}"`), `${g.key} ${slug} link`);
      if (entry.g.agency_definition) assert.ok(page.includes(esc(entry.g.agency_definition)), `${g.key} ${slug} definition`);
    }
  }
});

// Oregon's rules come from data/regulations/oregon.json (scripts/oregon-rules/), so these run without the cache.
test('Oregon: every section of the booklet file has its source and is on exactly one topic page, word for word', () => {
  const d = oregonRegulations();
  const m = rulesModel('oregon');
  assert.equal(d.record_count, d.records.length);
  assert.equal(new Set(d.records.map((r) => r.id)).size, d.records.length, 'unique ids');
  assert.equal(d.sources.length, 3, 'big game, game bird and furbearer booklets');
  for (const s of d.sources) {
    assert.equal(d.records.filter((r) => r.source.file === s.file).length, s.sections, s.booklet);
    assert.ok(byPath.get('oregon/rules/').body.includes(`href="${esc(s.url)}"`), `${s.booklet} is linked`);
  }
  for (const r of d.records) {
    const src = d.sources.find((s) => s.file === r.source.file);
    assert.equal(r.source.booklet, src.booklet, r.id);
    assert.ok(r.section && r.text && r.topic.length && ['all', 'R', 'NR'].includes(r.residency), r.id);
    assert.ok(r.source.page >= 1 && r.source.page <= r.source.page_end && r.source.page_end <= src.pages, `${r.id} page`);
    assert.ok(!(r.source.page in src.pages_without_rules), `${r.id} is on a page without rules`);
    assert.equal(r.source.url, `${src.url}#page=${r.source.page}`);
    assert.ok(r.text.startsWith(r.source.line), `${r.id} original line`);
    assert.doesNotMatch(r.text + r.section, /[\u0000-\u0009\u000b-\u001f\u00ad\ufffd]/, `${r.id} stray characters`);
    const at = m.byId.get(r.id);
    const holding = list.filter((p) => p.path.startsWith('oregon/rules/') && p.body.includes(`<article class="rules-rec" id="${at.anchor}"`));
    assert.deepEqual(holding.map((p) => p.path), [at.page.path], r.id);
    assert.ok(holding[0].body.includes(`<div class="rules-text" data-verbatim>${esc(r.text)}</div>`), `${r.id} text`);
  }
  for (const p of list.filter((x) => x.path.startsWith('oregon/rules/'))) assert.ok(!p.body.includes('/oregon/glossary/'), `${p.path} links a page Oregon doesn’t have`);
});

test('Oregon: lines a hunter relies on read as ODFW prints them', () => {
  const from = (booklet) => (page, section) => oregonRegulations().records.find((r) => booklet.test(r.source.booklet) && r.source.page === page && r.section === section).text;
  const text = from(/Big Game/);
  assert.equal(text(18, 'Shooting Hours'), 'Game mammals may only be hunted from 1/2 hour before sunrise to 1/2 hour after sunset.');
  assert.match(text(26, 'LOP TAGS ALLOWED PER SERIES'), /^2 \| 160² \| All Hunts$/m, 'a footnote mark is not a digit');
  assert.match(text(11, 'ACTIVE DUTY UNIFORMED SERVICE MEMBERS AND DISABLED VETERAN'), /^Uniformed Service Elk \| Controlled Season \| \$56\.00 \| \$660\.00$/m);
  assert.match(text(10, 'BIG GAME LICENSES AND TAGS'), /^Black Bear \| \$16\.50 \| \$16\.50$/m, 'one price printed under both columns is for both');
  assert.match(text(35, 'ARCHERY SEASONS'), /^Aug\. 28 - Sept\. 26 & Nov\. 13 - Dec\. 5 \| General Archery Season Western Oregon Deer Tag \| One deer \| Unit 23$/m);
  assert.match(text(67, 'COUGAR ZONES AND QUOTAS'), /STATEWIDE TOTAL QUOTA: \| 970$/m);
  const fur = from(/Furbearer/);
  assert.match(fur(8, 'HARVEST SEASONS'), /^Bobcat \| Dec\. 1 - Feb\. 28 \| EASTERN OREGON: Bag Limit: Five \(5\) bobcats\./m, 'the two bobcat areas are separate rows');
  assert.match(fur(4, 'LICENSE AND TAG FEES'), /^Nonresident Furtaker’s License \| \$456\.00$/m);
  const card = fur(10, 'Bobcat-River Otter Record Card').split('\n').map((l) => Number(l.match(/^(\d+)\. /)?.[1]));
  assert.deepEqual(card, Array.from({ length: 17 }, (_, i) => i + 1), 'no numbered rule is missing');
});
