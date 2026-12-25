// Header menus, the phone's quick links and /menu/ (src/nav.mjs, src/layout.mjs): nothing links to a missing page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { currentHref, headerNav, menuBody, navFor, NAV, QUICK } from '../src/nav.mjs';
import { layout, setRoutes } from '../src/layout.mjs';

const hrefs = (html) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
const every = () => true;

test('the owner’s nine choices are all in the header', () => {
  const labels = navFor(every).flatMap((g) => (g.items ? g.items.map((x) => x.label) : [g.label]));
  for (const want of ['Dashboard', 'Hunt Explorer', 'Draw Odds', 'Maps', 'Compare', 'Application Planner', 'My Points', 'Deadlines', 'Regulations by state']) assert.ok(labels.includes(want), want);
  assert.ok(NAV.length <= 6, 'few top-level choices');
});

test('a page that is not in the build is left out, or its older page is used', () => {
  const routes = new Set(['/hunts/', '/compare/', '/tools/draw-odds/', '/deadlines/', '/menu/']);
  const has = (h) => routes.has(h);
  const g = navFor(has);
  const hunts = g.find((x) => x.id === 'hunts').items.map((x) => x.href);
  assert.deepEqual(hunts, ['/hunts/', '/tools/draw-odds/', '/compare/']);
  assert.ok(!g.some((x) => x.id === 'more'), 'a group with no page goes');
  const n = headerNav('/hunts/', has);
  for (const h of hrefs(n.main + n.quick + n.menuButton + n.search + menuBody(has))) assert.ok(has(h.replace(/#.*/, '')), h);
  assert.equal(n.search, '');
  routes.add('/search/');
  assert.ok(headerNav('/', has).main.includes('href="/compare/"'));
  assert.ok(headerNav('/', has).search.includes('aria-label="Search"'));
});

test('one current link: the longest match', () => {
  const g = navFor((h) => h !== '/maps/');
  assert.equal(currentHref(g, '/compare/'), '/compare/');
  assert.equal(currentHref(g, '/oregon/map/'), '/oregon/map/');
  assert.equal(currentHref(g, '/hunts/'), '/hunts/');
  assert.equal(currentHref(g, '/privacy/'), null);
  const n = headerNav('/deadlines/', every);
  assert.equal((n.main.match(/aria-current/g) || []).length, 1);
  assert.equal((n.quick.match(/aria-current/g) || []).length, 1);
});

test('without JavaScript each menu is a link to its group on /menu/', () => {
  const n = headerNav('/', every);
  const body = menuBody(every);
  for (const g of NAV.filter((x) => x.items)) {
    assert.ok(n.main.includes(`href="/menu/#${g.id}"`), g.id);
    assert.ok(body.includes(`id="${g.id}"`), g.id);
  }
  assert.ok(n.menuButton.includes('href="/menu/"'));
  assert.ok(QUICK.length <= 5);
});

test('the footer keeps every legal and compliance link; theme script runs before the stylesheets', () => {
  setRoutes(['hunts/', 'deadlines/']);
  const html = layout({ path: 'hunts/', title: 'T', body: '' });
  for (const h of ['/privacy/', '/privacy-choices/', '/terms/', '/delete-account/', '/compliance/', '/support/', '/disclaimer/', '/report-data/', '/sources/', '/methodology/']) assert.ok(html.slice(html.indexOf('<footer')).includes(`href="${h}"`), h);
  assert.ok(!html.includes('href="/dashboard/"'), 'no link to a page this build lacks');
  const head = html.slice(0, html.indexOf('</head>'));
  assert.ok(head.indexOf('<script src="/js/theme.js"></script>') > 0);
  assert.ok(head.indexOf('/js/theme.js') < head.indexOf('/styles.css'));
  assert.ok(head.indexOf('/styles.css') < head.indexOf('/theme.css'));
});
