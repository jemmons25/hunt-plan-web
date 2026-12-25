// "How the Draw Works" pages (src/draw-system-pages.mjs) and their calculator UI (public/js/draw-sim.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pages, TOPICS } from '../src/draw-system-pages.mjs';
import { DRAW_RULE_SLUGS, loadDrawRules } from '../engine/draw-rules/index.js';
import { formHtml, resultHtml, runCalc, startValues, valuesInWords } from '../public/js/draw-sim.js';

const QUOTES = JSON.parse(readFileSync(new URL('../data/draw-systems/quotes.json', import.meta.url), 'utf8'));
const all = pages();

test('one page for each of the 12 states', () => {
  assert.deepEqual(all.map((p) => p.path).sort(), DRAW_RULE_SLUGS.map((s) => `draw-systems/${s}/`).sort());
});

test('every page has every section, a flowchart for each draw, and a quote or a stated gap on every statement', async () => {
  for (const p of all) {
    const slug = p.path.split('/')[1];
    const c = (await import(`../src/draw-systems/${slug}.mjs`)).default;
    const html = p.body; // throws when a statement has no quote and no gap
    for (const id of ['short', 'try', 'steps', 'examples', 'mixups', 'rules', 'sources', ...TOPICS.map(([k]) => `t-${k}`)]) assert.ok(html.includes(`id="${id}"`), `${slug} ${id}`);
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length, `${slug}: duplicate id`);
    assert.equal(html.split('class="ds-steps"').length - 1, c.draws.length);
    assert.equal(c.short.length, 4);
    for (const [k] of TOPICS) assert.ok(c.topics[k].length, `${slug} ${k}`);
    assert.ok(c.examples.length >= 3 && c.examples.every((e) => /^Example/.test(e.title)), slug);
    assert.ok(c.myths.length >= 3, slug);
    for (const d of c.draws) for (const st of d.steps) if (st.split && !st.partial) assert.equal(st.split.reduce((a, x) => a + x.pct, 0), 100, `${slug}: ${st.t}`);
    assert.ok(!/undefined|NaN|\[object/.test(html), slug);
    assert.ok(!/\son[a-z]+="/i.test(html) && !/<script(?![^>]*\bsrc=)(?![^>]*ld\+json)/i.test(html), `${slug}: CSP`);
  }
});

test('every quote names its file and an https address, and every quote is on the page', () => {
  for (const p of all) {
    const slug = p.path.split('/')[1];
    const html = p.body;
    for (const [key, q] of Object.entries(QUOTES[slug])) {
      assert.match(q.url, /^https:\/\//, key);
      assert.ok(q.file && q.quote);
      assert.ok(html.includes(`href="${q.url.replace(/&/g, '&amp;')}"`), `${slug}: ${key}`);
    }
    for (const m of html.matchAll(/<q data-verbatim>([^]*?)<\/q>/g)) assert.ok(!m[1].includes('<'), 'a quote holds text only');
  }
});

test('the first result is on the page without JavaScript, and the form waits for it', async () => {
  for (const p of all) {
    const slug = p.path.split('/')[1];
    for (const calc of (await loadDrawRules(slug)).calculators) {
      const v = startValues(calc);
      assert.ok(p.body.includes(resultHtml(runCalc(calc, v).result)), `${slug} ${calc.id}`);
      assert.ok(p.body.includes(valuesInWords(calc, v).replace(/'/g, '&#39;').replace(/&(?!#)/g, '&amp;')), `${slug} ${calc.id} words`);
    }
    assert.equal(p.body.split('<form hidden>').length, p.body.split('data-draw-sim=').length);
  }
});

test('typed values: blanks, fractions, too many hunters and huge points get words, never a crash', async () => {
  for (const slug of DRAW_RULE_SLUGS)
    for (const calc of (await loadDrawRules(slug)).calculators)
      for (const f of calc.fields) {
        if (f.type === 'select') { for (const [o] of f.options) { const r = runCalc(calc, { ...startValues(calc), [f.key]: o }); assert.ok(r.result || r.error); } continue; }
        const bad = f.type === 'members' ? [[NaN], [1.5], [-1], [100]] : [NaN, 1.5, f.min - 1, f.max + 1];
        for (const v of bad) assert.ok(runCalc(calc, { ...startValues(calc), [f.key]: v }).error, `${slug} ${calc.id} ${f.key} ${v}`);
        if (f.type === 'members') {
          for (const v of [[0], [99], Array(f.max).fill(0)]) { const r = runCalc(calc, { ...startValues(calc), members: v }); assert.ok(r.result || r.error, slug); }
          assert.ok(formHtml(calc, startValues(calc), 'x').includes('Add a hunter'));
        }
      }
});

test('one hunter over the state’s party limit is told so', async () => {
  for (const slug of ['arizona', 'california', 'montana', 'utah', 'washington', 'wyoming']) {
    const calc = (await loadDrawRules(slug)).calculators.find((c) => c.fields.some((f) => f.type === 'members'));
    const f = calc.fields.find((x) => x.type === 'members');
    assert.ok(runCalc(calc, { ...startValues(calc), members: Array(f.max + 1).fill(3) }).error, slug);
  }
});

test('no working line has a blank in it', async () => {
  for (const slug of DRAW_RULE_SLUGS)
    for (const calc of (await loadDrawRules(slug)).calculators)
      for (const [label, value] of runCalc(calc, startValues(calc)).result.steps) assert.ok(label && value !== '' && !/, ,|undefined|NaN|null/.test(value), `${slug}: ${label} ${value}`);
});

test('typed text is escaped', async () => {
  const { calculators } = await loadDrawRules('nevada');
  assert.ok(!formHtml(calculators[0], { members: ['"><b>'] }, 'x').includes('<b>'));
});
