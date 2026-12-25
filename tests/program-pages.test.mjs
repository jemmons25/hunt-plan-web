import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { KINDS, grouped, pages, programs } from '../src/program-pages.mjs';
import { LIVE_STATES } from '../src/states.mjs';

const DIR = new URL('../data/programs/', import.meta.url);
const OUTSIDE = /huntplan\.|localhost/i;

test('every state has a programs file, and nothing else is in the folder', () => {
  assert.deepEqual(readdirSync(DIR).sort(), LIVE_STATES.map((s) => `${s.slug}.json`).sort());
});

test('every program has a name, a summary, a known kind, the agency’s words and a link to its page', () => {
  for (const s of LIVE_STATES) {
    const doc = JSON.parse(readFileSync(new URL(`${s.slug}.json`, DIR), 'utf8'));
    assert.match(doc.checked, /^\d{4}-\d{2}-\d{2}$/);
    for (const topic of ['access', 'youth']) {
      const names = doc[topic].map((e) => e.name);
      assert.equal(new Set(names).size, names.length, `${s.slug} ${topic}: a program is listed twice`);
      for (const e of doc[topic]) {
        assert.ok(e.name && e.what && e.quote, `${s.slug} ${e.name}`);
        assert.ok(KINDS[topic][e.kind], `${s.slug} ${e.name}: ${e.kind}`);
        for (const u of [e.url, e.map_url].filter(Boolean)) {
          assert.equal(new URL(u).protocol, 'https:', u);
          assert.doesNotMatch(u, OUTSIDE);
        }
      }
      assert.equal(grouped(s.slug, topic).reduce((n, [, l]) => n + l.length, 0), doc[topic].length);
    }
  }
});

test('each state gets both pages, and a state with no list says why and links to the agency', () => {
  const by = new Map(pages().map((p) => [p.path, p]));
  assert.equal(by.size, 2 * (LIVE_STATES.length + 1));
  for (const s of LIVE_STATES) {
    for (const topic of ['access', 'youth']) {
      const html = by.get(`${s.slug}/${topic}/`).body;
      assert.equal((html.match(/<article/g) || []).length, programs(s.slug)[topic].length);
      if (!programs(s.slug)[topic].length) assert.ok(html.includes('Not available here') && html.includes(s.agencyUrl));
    }
  }
});

test('an area whose printed dates have passed says so', () => {
  const past = programs('oregon').access.filter((e) => e.past_dates);
  assert.ok(past.some((e) => e.name === 'Ontario Access Area'));
  const html = pages().find((p) => p.path === 'oregon/access/').body;
  assert.equal(html.split('have passed').length - 1, past.length);
});
