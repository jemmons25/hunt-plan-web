// Western states' hunt pages: the static lists (src/western-hunt-pages.mjs), the HTML renderer shared by Node and
// Workers (src/western-hunt-render.mjs) and the Pages Function that serves /<slug>/hunts/<code>/
// (functions/[state]/hunts/[code].js). Run: node --test tests/western-hunts.test.mjs
// Data tests need the western cache (scripts/sync-western-data.mjs) and are skipped without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { layout } from '../src/layout.mjs';
import { westernManifest, westernPaid, westernSlugs, westernState, WESTERN_CACHE_DIR } from '../src/western-data.mjs';
import { PAID_ODDS_FIELDS, PAID_PLANNER_KEYS } from '../src/western-fields.mjs';
import { WESTERN_SLUGS, shardName } from '../src/western-slugs.mjs';
import { pages as huntListPages, staticHeaders, westernPageMeta, LIST_INLINE_MAX } from '../src/western-hunt-pages.mjs';
import { TOKENS, renderHuntPage, renderNotFound, huntPath, kindGroup } from '../src/western-hunt-render.mjs';
import { onRequest as huntFunction } from '../functions/[state]/hunts/[code].js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = westernManifest();
const haveCache = !!manifest && WESTERN_SLUGS.every((slug) => existsSync(join(WESTERN_CACHE_DIR(), slug, 'hunts.pub.json')));
const skipData = haveCache ? false : 'western cache missing (run scripts/sync-western-data.mjs --app-dir <ORHUNTPLAN checkout>)';

const shell = (noindex) => layout({ path: TOKENS.path, title: TOKENS.title, description: TOKENS.description, body: TOKENS.body, bodyClass: noindex ? '' : 'hunt', noindex });
const SITE = { url: 'https://hunt-plan.pages.dev', page: shell(false), notFound: shell(true), headers: staticHeaders(), routes: ['/', '/states/', '/hunts/'], speciesPages: {} };

// Paid key names that must never appear in a free page (odds figures, history, planner paid keys).
const PAID_WORDS = [...PAID_ODDS_FIELDS, 'computed_label', 'drawn_pct_computed', 'success_pct', 'history_summary', ...PAID_PLANNER_KEYS.filter((k) => k.includes('_') && k !== 'hunt_features')];

/** A few real hunts per state: the first drawn hunt, the first general season, one other type, one multi-line. */
function sampleHunts(state) {
  const pick = [];
  const add = (h) => h && !pick.includes(h) && pick.push(h);
  add(state.hunts.find((h) => h.kind === 'draw'));
  add(state.hunts.find((h) => h.kind === 'general'));
  add(state.hunts.find((h) => h.kind !== 'draw' && h.kind !== 'general'));
  add(state.hunts.find((h) => h.lines.length > 1));
  add(state.hunts.find((h) => (h.otherYears || []).length));
  return pick;
}

const visibleText = (html) => html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '');

test('hunt pages render for real hunts in every western state', { skip: skipData }, () => {
  const footer = layout({ path: 'x/', title: 'x', body: '' }).split('</main>')[1];
  const head = layout({ path: 'x/', title: 'x', body: '' }).split('<title>')[0];
  const times = [];
  for (const slug of westernSlugs()) {
    const state = westernState(slug);
    const meta = westernPageMeta(slug);
    assert.ok(meta && meta.agency && /^https:\/\//.test(meta.agencyUrl), `${slug}: page meta with agency and link`);
    for (const h of sampleHunts(state)) {
      const t0 = performance.now();
      const page = renderHuntPage({ site: SITE, meta, hunt: h, draws: state.draws });
      times.push(performance.now() - t0);
      const html = page.html;
      assert.equal(page.status, 200);
      assert.equal(page.path, huntPath(slug, h.code));
      assert.ok(html.startsWith(head), `${slug} ${h.code}: same <head> start as the static pages`);
      assert.ok(html.endsWith(footer), `${slug} ${h.code}: same footer as the static pages`);
      assert.ok(!html.includes('@@HP_'), 'every token filled');
      assert.match(html, new RegExp(`<title>${meta.name} (?:hunt |\\w)`), `${slug} ${h.code}: title`);
      assert.ok(html.includes(`<link rel="canonical" href="https://hunt-plan.pages.dev/${slug}/hunts/${h.code}/">`), 'canonical URL');
      assert.ok(html.includes(`id="hunt-paid"`) && html.includes(`data-state="${slug}"`) && html.includes(`data-hunt-code="${h.code}"`), 'paid mount point');
      assert.ok(html.includes('class="pro-lock"'), 'Pro lock');
      assert.ok(html.includes('/js/western-hunt.js'), 'paid panel script');
      assert.ok(html.includes('Official sources') && html.includes('class="disclaimer"'), 'sources and disclaimer');
      const sp = h.species ? h.species[0].toUpperCase() + h.species.slice(1) : '';
      assert.ok(html.includes(sp.replace(/&/g, '&amp;').replace(/'/g, '&#39;')), `${slug} ${h.code}: species`);
      for (const w of PAID_WORDS) assert.ok(!html.includes(w), `${slug} ${h.code}: no paid field "${w}" in the HTML`);
      assert.doesNotMatch(visibleText(html), /\bundefined\b|\bNaN\b|\[object Object\]/, `${slug} ${h.code}: no broken values`);
      if (h.otherYears && h.otherYears.length) assert.ok(html.includes('Other years'), 'other years note');
      for (const d of (h.draws || []).filter((x) => x.application_code)) assert.ok(html.includes(`<strong>${d.application_code.replace(/&/g, '&amp;')}</strong>`), `${slug} ${h.code}: application code ${d.application_code}`);
    }
  }
  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  console.log(`# rendered ${times.length} hunt pages, ${avg.toFixed(2)} ms average, ${Math.max(...times).toFixed(1)} ms slowest`);
});

test('"Before you apply" lists every agency quote behind the steps note (Arizona 2001)', { skip: skipData }, () => {
  const az = westernState('arizona');
  const meta = westernPageMeta('arizona');
  const h = az.hunts.find((x) => String(x.hunt_id ?? x.code) === '2001');
  assert.ok(h, 'Arizona hunt 2001');
  const src = h.lines[0].steps_note.source;
  assert.ok(Array.isArray(src) && src.length > 1, 'AZ keeps its quotes in steps_note.source');
  const html = renderHuntPage({ site: SITE, meta, hunt: h, draws: az.draws }).html;
  const block = html.split('Before you apply')[1].split('</details>')[0];
  assert.ok(block.includes(`Agency lines (${src.length})`));
  assert.equal((block.match(/<li>/g) || []).length, src.length);
  for (const q of src) assert.ok(block.includes(q.quote.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').slice(0, 60)), `quote on page: ${q.quote.slice(0, 40)}`);
  // Every state: the count in the summary is the number of quotes listed, and no list is empty.
  for (const slug of westernSlugs()) {
    const state = westernState(slug);
    const m = westernPageMeta(slug);
    for (const x of sampleHunts(state)) {
      const page = renderHuntPage({ site: SITE, meta: m, hunt: x, draws: state.draws }).html;
      const mm = page.match(/Agency lines \((\d+)\)<\/summary><ul class="source-list">([\s\S]*?)<\/ul>/);
      if (!mm) continue;
      assert.equal((mm[2].match(/<li>/g) || []).length, Number(mm[1]), `${slug} ${x.code}: count matches list`);
      assert.ok(Number(mm[1]) > 0, `${slug} ${x.code}: list not empty`);
    }
  }
});

test('no paid figure from the paid record reaches the free page', { skip: skipData }, () => {
  // Odds and history values are numbers that could be anywhere, so check exact odds sentences instead: the paid
  // record's computed labels and its odds notes never appear in the free HTML.
  for (const slug of ['colorado', 'alaska', 'utah']) {
    const state = westernState(slug);
    const paid = westernPaid(slug);
    const meta = westernPageMeta(slug);
    let checked = 0;
    for (const h of state.hunts.slice(0, 200)) {
      const p = paid.hunts[h.code];
      const labels = [...new Set(p.odds.map((o) => o.computed_label).filter(Boolean))];
      const notes = p.odds.flatMap((o) => (o.extra && Array.isArray(o.extra.notes) ? o.extra.notes : []));
      if (!labels.length && !notes.length) continue;
      const html = renderHuntPage({ site: SITE, meta, hunt: h, draws: state.draws }).html;
      for (const t of [...labels, ...notes]) assert.ok(!html.includes(t.replace(/&/g, '&amp;').replace(/'/g, '&#39;')), `${slug} ${h.code}: paid text leaked`);
      checked++;
    }
    assert.ok(checked > 0, `${slug}: some hunts with paid odds checked`);
  }
});

test('California Digest lines with hunter success are not quoted on the free page', { skip: skipData }, () => {
  const state = westernState('california');
  const meta = westernPageMeta('california');
  let seen = 0;
  for (const h of state.hunts) {
    const html = renderHuntPage({ site: SITE, meta, hunt: h, draws: state.draws }).html;
    const quoted = [...html.matchAll(/<code class="agency-line">([\s\S]*?)<\/code>/g)].map((m) => m[1]);
    for (const q of quoted) assert.doesNotMatch(q, /\d\s?%|♦/, `${h.code}: quoted line carries a paid column`);
    assert.ok(!html.includes('♦'), `${h.code}: no quota-filled mark`);
    if (/part of HuntPlan Pro, so it is not quoted here/.test(html)) seen++;
  }
  assert.ok(seen > 0, 'some California lines are held back');
});

test('unknown hunt code: a real 404 page, noindex, same layout', () => {
  const nf = renderNotFound({ site: SITE, meta: { name: 'Alaska' }, slug: 'alaska', code: '<script>x' });
  assert.equal(nf.status, 404);
  assert.ok(nf.html.includes('<meta name="robots" content="noindex">'));
  assert.ok(nf.html.includes('Hunt not found'));
  assert.ok(!nf.html.includes('<script>x'), 'the code is escaped');
  assert.ok(nf.html.includes('href="/alaska/hunts/"'));
});

// ---------------------------------------------------------------------------
// The Function, with env.ASSETS serving shards built in memory from the cache.

function fakeContext(url, files, { method = 'GET' } = {}) {
  const parsed = new URL(url);
  const m = /^\/([^/]+)\/hunts\/([^/]+)\/?$/.exec(parsed.pathname);
  let nexted = false;
  const ctx = {
    request: new Request(url, { method }),
    params: { state: m[1], code: m[2] },
    env: {
      ASSETS: {
        async fetch(req) {
          const p = new URL(req.url).pathname;
          if (!(p in files)) return new Response('not found', { status: 404, headers: { 'content-type': 'text/html' } });
          return new Response(JSON.stringify(files[p]), { headers: { 'content-type': 'application/json' } });
        },
      },
    },
    next: async () => {
      nexted = true;
      return new Response('static', { status: 200 });
    },
  };
  return { ctx, wasNext: () => nexted };
}

function filesFor(slug, hunts) {
  const state = westernState(slug);
  const codes = {};
  const shard = {};
  for (const h of hunts) {
    codes[h.code] = shardName(0);
    shard[h.code] = h;
  }
  return {
    '/_data/w/site.json': SITE,
    [`/_data/w/${slug}/pub/page.json`]: westernPageMeta(slug),
    [`/_data/w/${slug}/pub/index.json`]: { slug, count: hunts.length, shards: 1, codes },
    [`/_data/w/${slug}/pub/000.json`]: { slug, shard: '000', hunts: shard },
    [`/_data/w/${slug}/pub/draws.json`]: { slug, records: state.draws },
  };
}

test('Function: 200 page, headers, redirects, 404, other states pass through', { skip: skipData }, async () => {
  const state = westernState('alaska');
  const h = state.hunts.find((x) => x.kind === 'draw' && /[a-z]/.test(x.code));
  const files = filesFor('alaska', [h]);
  const base = 'https://hunt-plan.pages.dev';

  let { ctx } = fakeContext(`${base}/alaska/hunts/${h.code}/`, files);
  let res = await huntFunction(ctx);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(res.headers.get('content-security-policy') || '', /default-src 'self'/, 'static CSP copied onto the page');
  assert.match(res.headers.get('cache-control'), /max-age=300/);
  const html = await res.text();
  assert.ok(/<title>Alaska hunt \S+/.test(html) && html.includes(h.features?.agency_hunt_id || h.hunt_id));

  ({ ctx } = fakeContext(`${base}/alaska/hunts/${h.code.toUpperCase()}/`, files));
  res = await huntFunction(ctx);
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), `${base}/alaska/hunts/${h.code}/`);

  ({ ctx } = fakeContext(`${base}/alaska/hunts/${h.code}`, files));
  res = await huntFunction(ctx);
  assert.equal(res.status, 301, 'trailing slash added');

  ({ ctx } = fakeContext(`${base}/alaska/hunts/no-such-hunt/`, files));
  res = await huntFunction(ctx);
  assert.equal(res.status, 404);
  assert.equal(res.headers.get('x-robots-tag'), 'noindex');
  assert.ok((await res.text()).includes('Hunt not found'));

  ({ ctx } = fakeContext(`${base}/alaska/hunts/${h.code}/`, files, { method: 'POST' }));
  res = await huntFunction(ctx);
  assert.equal(res.status, 405);

  for (const url of [`${base}/oregon/hunts/abc/`, `${base}/idaho/hunts/abc/`, `${base}/alaska/hunts/species/`]) {
    const f = fakeContext(url, files);
    res = await huntFunction(f.ctx);
    assert.ok(f.wasNext(), `${url} goes on to the static assets`);
  }
});

// ---------------------------------------------------------------------------

test('Workers safety: the Function imports no node: module and reads no process.env', () => {
  const seen = new Set();
  const walk = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const src = readFileSync(file, 'utf8');
    assert.doesNotMatch(src, /from\s+['"]node:|require\(|import\(['"]node:/, `${file}: node import`);
    assert.doesNotMatch(src.replace(/\/\/.*$/gm, ''), /\bprocess\.(env|argv|cwd)/, `${file}: process`);
    for (const m of src.matchAll(/(?:import|export)[^'"]*?from\s+['"](\.[^'"]+)['"]/g)) walk(resolve(dirname(file), m[1]));
  };
  walk(join(ROOT, 'functions', '[state]', 'hunts', '[code].js'));
  const names = [...seen].map((f) => f.slice(ROOT.length + 1)).sort();
  assert.ok(names.includes('src/western-hunt-render.mjs') && names.includes('src/hunt-html.mjs'), names.join(', '));
  assert.ok(!names.some((n) => /layout\.mjs|site\.config|western-data\.mjs|states\.mjs/.test(n)), `no build-only module: ${names.join(', ')}`);
});

test('_routes.json sends only the 10 western hunt prefixes to Functions', () => {
  const routes = JSON.parse(readFileSync(join(ROOT, 'public', '_routes.json'), 'utf8'));
  for (const slug of WESTERN_SLUGS) {
    assert.ok(routes.include.includes(`/${slug}/hunts/*`), `${slug} included`);
    assert.ok(routes.exclude.includes(`/${slug}/hunts/`), `${slug} list stays static`);
    assert.ok(routes.exclude.includes(`/${slug}/hunts/species/*`), `${slug} species lists stay static`);
  }
  assert.ok(!routes.include.some((r) => /oregon|idaho/.test(r)), 'Oregon and Idaho hunt pages stay static');
  assert.ok(routes.include.includes('/api/*') && (routes.include.includes('/_data/*') || routes.include.includes('/_*')));
  assert.ok(routes.include.length + routes.exclude.length <= 100, 'Cloudflare limit of 100 rules');
});

test('static hunt lists: every hunt linked once, grouped, no paid field', { skip: skipData }, () => {
  const list = huntListPages();
  for (const slug of westernSlugs()) {
    const state = westernState(slug);
    const mine = list.filter((p) => p.path.startsWith(`${slug}/hunts/`));
    assert.ok(mine.some((p) => p.path === `${slug}/hunts/`), `${slug}: list page`);
    if (state.hunts.length > LIST_INLINE_MAX) assert.ok(mine.some((p) => p.path.includes('/species/')), `${slug}: species pages`);
    const links = new Map();
    for (const p of mine) {
      const body = p.body;
      for (const w of PAID_WORDS) assert.ok(!body.includes(w), `${p.path}: paid field ${w}`);
      assert.doesNotMatch(visibleText(body), /\bundefined\b|\bNaN\b|\[object Object\]/, `${p.path}: broken values`);
      for (const m of body.matchAll(new RegExp(`href="/${slug}/hunts/([a-z0-9-]+)/"`, 'g'))) links.set(m[1], (links.get(m[1]) || 0) + 1);
    }
    for (const h of state.hunts) assert.equal(links.get(h.code), 1, `${slug} ${h.code} linked once from the lists`);
    // Drawn hunts and general seasons are separate groups.
    const general = state.hunts.find((h) => h.kind === 'general' && h.current !== false);
    if (general) assert.equal(kindGroup(general).key, 'general');
  }
});

test('paid panel (public/js/western-hunt.js): agency odds first, computed only with its label, reasons, combined', { skip: skipData }, async () => {
  const { render } = await import('../public/js/western-hunt.js');
  const cases = [];
  for (const slug of ['colorado', 'alaska', 'california', 'utah']) {
    const paid = westernPaid(slug);
    const all = Object.values(paid.hunts);
    const pick = [
      all.find((h) => h.odds.some((o) => typeof o.drawn_pct_computed === 'number')),
      all.find((h) => h.odds.some((o) => typeof o.odds_pct_published === 'number')),
      all.find((h) => h.odds.some((o) => o.no_odds_reason)),
      all.find((h) => h.odds.some((o) => o.residency === 'combined')),
      all.find((h) => h.history.length),
      all.find((h) => h.features && h.features.harvest),
    ].filter(Boolean);
    for (const h of pick) cases.push([slug, h]);
  }
  assert.ok(cases.length >= 10);
  for (const [slug, h] of cases) {
    const el = { dataset: { state: slug, huntCode: h.code, agency: 'Agency' }, innerHTML: '' };
    render(el, { hunt: h });
    const html = el.innerHTML;
    assert.doesNotMatch(html, /\bundefined\b|\bNaN\b|\[object Object\]/, `${slug} ${h.code}`);
    for (const o of h.odds) {
      if (o.no_odds_reason) assert.ok(html.includes(o.no_odds_reason.replace(/&/g, '&amp;').replace(/'/g, '&#39;').replace(/"/g, '&quot;')), `${slug} ${h.code}: no_odds_reason shown`);
      if (typeof o.drawn_pct_computed === 'number' && !o.no_odds_reason) {
        assert.ok(o.computed_label, 'data: computed figure has a label');
        assert.ok(html.includes(o.computed_label.replace(/&/g, '&amp;').replace(/'/g, '&#39;')), `${slug} ${h.code}: computed_label next to the computed figure`);
        assert.ok(html.indexOf('Odds (agency)') < html.indexOf('Worked out by HuntPlan'), 'agency odds column first');
      }
      if (o.residency === 'combined' && !o.no_odds_reason) assert.ok(html.includes('Residents and nonresidents (published together)'), 'combined stays combined');
    }
  }
});
