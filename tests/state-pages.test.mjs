// Western state pages, /states/ and /draw-systems/ (src/state-pages.mjs), the 10 state profiles
// (src/western/states/<slug>.mjs) wired into the registry (src/states.mjs), and the pages that loop over the
// registry (apps, sources). Run: node --test tests/state-pages.test.mjs
// Data checks need the western cache (scripts/sync-western-data.mjs) and are skipped without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { STATES, LIVE_STATES, SOON_STATES, APPS_COVERED } from '../src/states.mjs';
import { STATES as API_STATES, getState } from '../functions/_lib/states.js';
import { buildAccess } from '../functions/_lib/entitlements.js';
import { WESTERN_SLUGS, CROSS_STATE_SLUGS } from '../src/western-slugs.mjs';
import { westernManifest, westernState, WESTERN_CACHE_DIR } from '../src/western-data.mjs';
import { PAID_ODDS_FIELDS, PAID_PLANNER_KEYS } from '../src/western-fields.mjs';
import { pages as statePages, COMPARE_KEYS, TILES, drawSystemsHtml, deadlineRows, stateCounts } from '../src/state-pages.mjs';
import { pages as allPages } from '../src/pages.mjs';

const haveCache = !!westernManifest() && WESTERN_SLUGS.every((slug) => existsSync(join(WESTERN_CACHE_DIR(), slug, 'hunts.pub.json')));
const skipData = haveCache ? false : 'western cache missing (run scripts/sync-western-data.mjs --app-dir <ORHUNTPLAN checkout>)';

const PAID_WORDS = [...PAID_ODDS_FIELDS, 'computed_label', 'success_pct', ...PAID_PLANNER_KEYS.filter((k) => k.includes('_') && k !== 'hunt_features')];
const profiles = Object.fromEntries(
  await Promise.all(WESTERN_SLUGS.map(async (slug) => [slug, (await import(`../src/western/states/${slug}.mjs`)).default]))
);
const SITE_PAGES = allPages();
const byPath = new Map(SITE_PAGES.map((p) => [p.path, p]));
const bodyOf = (path) => {
  const p = byPath.get(path);
  assert.ok(p, `page /${path} exists`);
  return p.body;
};

const REGISTRY_KEYS = ['slug', 'name', 'abbr', 'status', 'dataYear', 'agency', 'agencyShort', 'agencyUrl', 'pointSystem', 'hasPoints', 'species', 'app', 'summary', 'drawFacts', 'strategyNotes'];
const PROFILE_KEYS = [...REGISTRY_KEYS, 'unitTerm', 'huntKinds', 'residencyNote', 'gaps', 'sources', 'cite'];

test('every western profile has every key, in the right shape', () => {
  for (const slug of WESTERN_SLUGS) {
    const p = profiles[slug];
    for (const k of PROFILE_KEYS) assert.ok(k in p, `${slug}: ${k}`);
    assert.equal(p.slug, slug);
    assert.equal(p.status, 'available');
    for (const k of ['name', 'abbr', 'agency', 'agencyShort', 'pointSystem', 'summary', 'residencyNote']) assert.ok(typeof p[k] === 'string' && p[k].trim(), `${slug}: ${k} text`);
    assert.match(p.agencyUrl, /^https:\/\//, `${slug}: agencyUrl`);
    assert.equal(typeof p.hasPoints, 'boolean');
    assert.ok(Array.isArray(p.species) && p.species.length && p.species.every((x) => typeof x === 'string' && x));
    assert.ok(Array.isArray(p.drawFacts) && p.drawFacts.length);
    for (const f of p.drawFacts) assert.ok(Array.isArray(f) && f.length === 2 && f.every((x) => typeof x === 'string' && x.trim()), `${slug}: drawFacts pair`);
    assert.equal(drawFactsKey(p, 'Draw type'), true, `${slug}: a Draw type fact`);
    assert.ok(Array.isArray(p.strategyNotes) && p.strategyNotes.length && p.strategyNotes.every((x) => typeof x === 'string' && x.trim()));
    assert.ok(p.unitTerm && typeof p.unitTerm.singular === 'string' && typeof p.unitTerm.plural === 'string', `${slug}: unitTerm`);
    assert.ok(p.huntKinds && typeof p.huntKinds === 'object');
    assert.ok(Array.isArray(p.gaps) && p.gaps.length && p.gaps.every((x) => typeof x === 'string' && x.trim()), `${slug}: gaps`);
    assert.ok(Array.isArray(p.sources) && p.sources.length, `${slug}: sources`);
    for (const s of p.sources) {
      assert.ok(typeof s.label === 'string' && s.label.trim(), `${slug}: source label`);
      assert.match(s.url, /^https:\/\//, `${slug}: source url ${s.url}`);
      // The date as the agency (or the file) gives it, "not stated", or null when the profile has none.
      assert.ok(s.published === null || (typeof s.published === 'string' && s.published.trim()), `${slug}: source published ${s.published}`);
    }
    assert.ok(p.cite && typeof p.cite === 'object' && Object.keys(p.cite).length, `${slug}: cite for reviewers`);
    assert.equal(p.app && p.app.name, null, `${slug}: no app`);
  }
});
function drawFactsKey(p, key) {
  return p.drawFacts.some(([k]) => k === key);
}

test('registry: Oregon, Idaho, then the western states alphabetically; profiles wired in without cite or a fake app', () => {
  assert.deepEqual(STATES.slice(0, 2).map((s) => s.slug), ['oregon', 'idaho']);
  const rest = STATES.slice(2);
  assert.deepEqual(rest.map((s) => s.slug).sort(), [...WESTERN_SLUGS].sort());
  assert.deepEqual(rest.map((s) => s.name), [...rest.map((s) => s.name)].sort((a, b) => a.localeCompare(b)));
  assert.equal(LIVE_STATES.length, 12);
  assert.equal(SOON_STATES.length, 0);
  for (const s of rest) {
    assert.ok(!('cite' in s), `${s.slug}: cite is for reviewers only`);
    assert.equal(s.app, null, `${s.slug}: app null until one exists`);
    for (const k of REGISTRY_KEYS) assert.ok(k in s, `${s.slug}: ${k}`);
    assert.equal(s.summary, profiles[s.slug].summary);
  }
  assert.deepEqual(APPS_COVERED.filter((a) => a.state).map((a) => a.state), ['oregon', 'idaho'], 'privacy policy names only real apps');
});

test('API registry: western states stay out of the app-pack API and Access.states', () => {
  for (const slug of WESTERN_SLUGS) {
    assert.equal(getState(slug).status, 'coming-soon', `${slug}: served by /api/w`);
    assert.equal(getState(slug).dataYear, null);
  }
  assert.equal(getState('oregon').status, 'available');
  assert.equal(getState('idaho').status, 'available');
  assert.equal(API_STATES.length, STATES.length);
  const a = buildAccess(['state_wyoming']);
  assert.equal(a.states.wyoming, 'coming-soon');
  // A western state's own plan opens it in Access.western only (Joe 2026-12-25: any state can be sold on its own
  // or picked in a 3-state plan); Access.states still says coming-soon.
  assert.equal(a.western.wyoming, 'included');
  assert.equal(a.western.utah, 'locked');
  const all = buildAccess(['all_states']);
  for (const slug of WESTERN_SLUGS) assert.equal(all.western[slug], 'included');
});

test('module pages: /states/, /draw-systems/ and one page per western state', () => {
  const paths = statePages().map((p) => p.path);
  assert.deepEqual(paths.slice(0, 2), ['states/', 'draw-systems/']);
  assert.deepEqual(paths.slice(2).sort(), WESTERN_SLUGS.map((s) => `${s}/`).sort());
  // The site uses these pages (pages.mjs would win on a duplicate path).
  for (const p of statePages()) assert.ok(byPath.get(p.path).body.includes(p.path === 'states/' ? 'tile-map' : p.path === 'draw-systems/' ? 'ds-compare' : 'sp-gaps'), `/${p.path} from src/state-pages.mjs`);
});

test('every western state page: summary, facts, notes, species, gaps, sources, app wording; no paid field', () => {
  for (const slug of WESTERN_SLUGS) {
    const p = profiles[slug];
    const html = bodyOf(`${slug}/`);
    const has = (t, what) => assert.ok(html.includes(t), `${slug}: ${what}`);
    has(escHtml(p.summary), 'summary');
    for (const [k, v] of p.drawFacts) has(`<dt>${escHtml(k)}</dt><dd>${escHtml(v)}</dd>`, `draw fact ${k}`);
    for (const n of p.strategyNotes) has(escHtml(n), 'strategy note');
    for (const g of p.gaps) has(escHtml(g), 'gap');
    for (const s of p.sources) has(`href="${escHtml(s.url)}"`, `source ${s.url}`);
    has(`What ${escHtml(p.agencyShort)} doesn’t publish`, 'gaps heading');
    has('No app yet — the website has the data', 'no-app wording');
    assert.ok(!/apps\.apple\.com|play\.google\.com/.test(html), `${slug}: no store link`);
    has(`href="/sources/${slug}/"`, 'sources page link');
    has('href="/plan/"', 'planner link');
    if (!skipData) has(`href="/deadlines/?state=${slug}"`, 'deadlines link'); // /deadlines/ exists only with the western data
    for (const w of PAID_WORDS) assert.ok(!html.includes(w), `${slug}: no paid field "${w}"`);
    assert.ok(!/class="[^"]*\bodds-/.test(html) && !/data-odds/.test(html), `${slug}: no odds widgets on the free state page`);
  }
});

test('every western state page links to its hunts, draws, rules and glossary, with the manifest counts', { skip: skipData }, () => {
  for (const slug of WESTERN_SLUGS) {
    const html = bodyOf(`${slug}/`);
    const st = westernState(slug);
    for (const sec of ['hunts', 'draws', 'rules', 'glossary']) {
      assert.ok(html.includes(`href="/${slug}/${sec}/"`), `${slug}: links to /${slug}/${sec}/`);
      assert.ok(byPath.has(`${slug}/${sec}/`), `${slug}: /${slug}/${sec}/ is built`);
    }
    const c = stateCounts(STATES.find((s) => s.slug === slug));
    assert.equal(c.hunts, st.hunts.filter((h) => h.current !== false).length);
    assert.equal(c.hunts + c.earlier, st.hunts.length);
    assert.equal(c.draws, st.draws.length);
    assert.equal(c.rules, st.manifest.counts.regulations);
    assert.equal(c.glossary, st.manifest.counts.glossary);
    for (const n of [c.hunts, c.draws, c.rules, c.glossary]) assert.ok(html.includes(`<dd>${n.toLocaleString('en-US')}`), `${slug}: count ${n}`);
    // Point systems from the planner's public fields.
    for (const ps of st.plannerPublic.point_systems) assert.ok(html.includes('ps-card'), `${slug}: point system ${ps.system_id}`);
    assert.equal((html.match(/class="ps-card"/g) || []).length, st.plannerPublic.point_systems.length, `${slug}: one card per point system`);
  }
});

test('next published deadlines: only dates the draw records publish, sorted, never a last-season date', { skip: skipData }, () => {
  for (const slug of WESTERN_SLUGS) {
    const st = westernState(slug);
    const rows = deadlineRows(st.draws);
    const html = bodyOf(`${slug}/`);
    const shown = [...html.matchAll(/<tr class="dl-row" data-date="(\d{4}-\d{2}-\d{2})"/g)].map((m) => m[1]);
    assert.deepEqual(shown, rows.map((r) => r.date), `${slug}: table rows`);
    assert.deepEqual(shown, [...shown].sort(), `${slug}: sorted`);
    const published = new Set(JSON.stringify(st.draws).match(/\d{4}-\d{2}-\d{2}/g) || []);
    for (const d of shown) assert.ok(published.has(d), `${slug}: ${d} is in draws.json`);
    for (const r of rows) {
      const rec = JSON.stringify(r.rec);
      assert.ok(rec.includes(`"${r.date}"`), `${slug}: ${r.date} from its own record`);
    }
  }
});

test('/states/: 12 cards, tile map of real slugs, the comparison table from drawFacts', () => {
  const html = bodyOf('states/');
  for (const s of LIVE_STATES) {
    assert.ok(html.includes(`id="card-${s.slug}"`), `card ${s.slug}`);
    assert.ok(html.includes(`<a href="/${s.slug}/" class="tile`), `tile ${s.slug}`);
    assert.ok(html.includes(`<tr data-state="${s.slug}">`), `comparison row ${s.slug}`);
  }
  assert.equal(TILES.length, 12);
  assert.deepEqual(TILES.map((t) => t[0]).sort(), LIVE_STATES.map((s) => s.slug).sort());
  assert.equal(new Set(TILES.map((t) => `${t[1]},${t[2]}`)).size, 12, 'one square per spot');
  assert.ok(!/<path\b/.test(html.slice(html.indexOf('tile-map'), html.indexOf('</figure>'))), 'no drawn geography');
  for (const k of COMPARE_KEYS) assert.ok(html.includes(`<th scope="col">${k}</th>`), `column ${k}`);
  for (const s of LIVE_STATES)
    for (const k of COMPARE_KEYS) {
      const v = (s.drawFacts.find(([x]) => x === k) || [])[1];
      if (v) assert.ok(html.includes(`<td data-label="${escHtml(k)}">${escHtml(v)}</td>`), `${s.slug} ${k}`); // data-label: the column name on a phone
    }
});

test('/draw-systems/: every state, its facts, and the agency’s words (verbatim) for the 11 cross-state slugs', { skip: skipData }, () => {
  const html = bodyOf('draw-systems/');
  for (const s of LIVE_STATES) {
    assert.ok(html.includes(`id="${s.slug}"`), `section ${s.slug}`);
    for (const [k, v] of s.drawFacts) assert.ok(html.includes(`<dt>${escHtml(k)}</dt><dd>${escHtml(v)}</dd>`), `${s.slug} ${k}`);
  }
  assert.equal((html.match(/class="ds-text" data-verbatim/g) || []).length, CROSS_STATE_SLUGS.length);
  // The app's notes about its own files are left out; the agency quotes are all there.
  assert.ok(!/`?data\/[A-Z]{2}_/.test(html) && !/\bchecker\b/.test(html));
  for (const slug of CROSS_STATE_SLUGS) {
    const md = westernState(slug).drawSystemsText;
    const quotes = md.split('\n').filter((l) => l.startsWith('>')).length;
    assert.ok(quotes > 0, `${slug}: has quotes`);
    assert.equal((drawSystemsHtml(md).match(/<blockquote/g) || []).length, quotes, `${slug}: every quote rendered`);
  }
});

test('drawSystemsHtml: escapes, bold, cites linked, internal sentences dropped', () => {
  const md = '## XX — Agency\n\n**Points:** none <b>.\n> "Quote & more." — `a.pdf` p.2\n\nXX has no `data/XX_draws.json` yet, so nothing was compared. From 2028 it changes.\n\n---\n';
  const html = drawSystemsHtml(md, { 'a.pdf': { url: 'https://example.gov/a.pdf', title: 'A' } });
  assert.ok(!html.includes('Agency'), 'own heading dropped');
  assert.ok(html.includes('<strong>Points:</strong> none &lt;b&gt;.'));
  assert.ok(html.includes('<blockquote class="ds-quote"><p>&quot;Quote &amp; more.&quot; — <a href="https://example.gov/a.pdf" rel="noopener" title="A"><code>a.pdf</code></a> p.2</p></blockquote>'));
  assert.ok(!html.includes('nothing was compared') && html.includes('From 2028 it changes.'));
  assert.ok(!html.includes('---'));
});

test('apps and sources pages for states without an app: no store link, the website has the data', () => {
  const apps = bodyOf('apps/');
  for (const slug of WESTERN_SLUGS) {
    const p = profiles[slug];
    const app = bodyOf(`apps/${slug}/`);
    assert.ok(app.includes('No app yet — the website has the data'), `${slug}: app page wording`);
    assert.ok(!/apps\.apple\.com|play\.google\.com|btn-store/.test(app), `${slug}: no store link`);
    assert.ok(!/Data Coming Soon/.test(app) || !haveCache, `${slug}: not "coming soon" when the data is here`);
    assert.ok(apps.includes(`href="/${slug}/">${escHtml(p.name)} on the website</a>`), `${slug}: /apps/ row`);
    const src = bodyOf(`sources/${slug}/`);
    for (const s of p.sources) assert.ok(src.includes(`href="${escHtml(s.url)}"`), `${slug}: source ${s.label}`);
    assert.ok(!src.includes('are listed with the verified data'), `${slug}: no coming-soon text`);
  }
  // Oregon and Idaho keep their own pages.
  assert.ok(bodyOf('apps/oregon/').includes('OR HuntPlan'));
  assert.ok(bodyOf('oregon/').includes('Oregon hunt planning'));
  assert.ok(bodyOf('idaho/').includes('Idaho hunt planning'));
});

function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

test('profile wording kept to the agency: AZ sheep and bison nonresident rule, WA random share, CO "up to 20%"', () => {
  const az = Object.fromEntries(profiles.arizona.drawFacts);
  assert.match(az.Nonresidents, /one tag or 10%[^.]*whichever is greater/);
  assert.match(az.Nonresidents, /more than half or more than two tags in any one hunt/);
  assert.match(profiles.arizona.cite['drawFacts[4]'], /whichever is greater/);
  const wa = Object.fromEntries(profiles.washington.drawFacts);
  assert.doesNotMatch(wa['How tags are split'], /no separate random pool/);
  assert.match(wa['How tags are split'], /does not say/);
});

test('point-system cards: share qualifier, line notes and fee notes shown; internal ids dropped', { skip: skipData }, () => {
  const html = bodyOf('colorado/');
  assert.match(html, /up to 20% by random drawing among applicants with at least 5 points/);
  assert.ok(html.includes('the rest of the hunt code&#39;s licenses go by the preference-point draw'), 'hybrid line note');
  assert.ok(html.includes('the application fee and a qualifying license are still needed'), 'fee note');
  assert.ok(!html.includes('(CO-PREF-DEER-ELK-PRONGHORN-BEAR)') && !html.includes('(CO-HYBRID-DRAW)') && !html.includes('(see costs)'), 'no internal ids');
  assert.ok(html.includes('returned license that took five or more points'), 'reissue "when" kept');
  assert.ok(!html.includes('then as the agency does not state'), 'secondary draw wording');
});

test('state pages open with the figures and charts; the next deadline is left to the visitor’s browser', { skip: skipData }, () => {
  for (const s of LIVE_STATES) {
    const html = bodyOf(`${s.slug}/`);
    const at = (x) => { const i = html.indexOf(x); assert.ok(i > 0, `${s.slug}: ${x}`); return i; };
    assert.ok(at('id="counts"') < at('id="charts"') && at('id="charts"') < at('id="deadlines"') && at('id="deadlines"') < at('id="draw"'), `${s.slug}: order`);
    assert.ok(html.includes(`href="/hunts/?states=${s.slug}&amp;species=`), `${s.slug}: species bars open the Hunt Finder`);
    if (s.slug === 'oregon') continue; // ODFW's date is printed with no year, so it is shown as printed
    const tile = html.slice(at('id="sp-next"'), at('id="counts"'));
    assert.ok(!/\b20\d\d\b/.test(tile), `${s.slug}: no date is baked into the tile`);
  }
  assert.ok(bodyOf('oregon/').includes('id="sp-tour"') && !bodyOf('oregon/').includes('<video'));
  assert.ok(!bodyOf('idaho/').includes('sp-tour'));
  assert.ok(bodyOf('alaska/').includes('>Dall sheep</a>') && !bodyOf('alaska/').includes('>Bighorn sheep</a>'));
});

test('next deadline tile: draws and points only, never a sale, raffle or auction', { skip: skipData }, () => {
  const rows = WESTERN_SLUGS.flatMap((slug) => deadlineRows(westernState(slug).draws));
  assert.ok(rows.some((r) => r.apply));
  for (const r of rows.filter((x) => x.apply)) {
    assert.match(r.rec.kind, /draw|points/i);
    assert.equal(r.label, 'Application deadline');
  }
});
