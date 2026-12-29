// What each person has to do this year, by date (public/js/party-todo.js), on the real hunts, fees and dates in dist/.
// Run: node --test tests/party-todo.test.mjs   (the data parts need a build in dist/)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
registerHooks({ resolve: (s, c, next) => next(s.startsWith('/engine/') ? pathToFileURL(`${ROOT}${s.slice(1)}`).href : s, c) });
const { fromAppHunt, statePool } = await import('../public/js/finder-core.js');
const S = await import('../public/js/start-core.js');
const P = await import('../public/js/start-picks.js');
const Y = await import('../public/js/start-years.js');
const { planParty } = await import('../public/js/party-years.js');
const T = await import('../public/js/party-todo.js');

const TODAY = '2026-12-28';
const read = (p) => JSON.parse(readFileSync(`${ROOT}dist/data/${p}`, 'utf8'));
const skip = existsSync(`${ROOT}dist/data/calendar.json`) && existsSync(`${ROOT}dist/data/w/point-costs.json`) ? false : 'no build in dist/';
const APP = { oregon: '2027', idaho: '2026' };
const SLUGS = ['alaska', 'arizona', 'california', 'colorado', 'idaho', 'montana', 'nevada', 'new-mexico', 'oregon', 'utah', 'washington', 'wyoming'];
const NONE = ['alaska', 'idaho', 'new-mexico'];
const NAMES = Object.fromEntries(SLUGS.map((s) => [s, s.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')]));
const nameOf = (s) => NAMES[s];
const loaded = new Map();
const docs = new Map();
let table = null;
let calendar = null;
const printed = new Map(); // state → every day an agency record in the build holds
if (!skip) {
  table = read('w/point-costs.json');
  calendar = read('calendar.json');
  for (const slug of SLUGS) {
    const info = { slug, name: NAMES[slug], agency: calendar.states[slug].agency, hasPoints: !NONE.includes(slug) };
    const packed = APP[slug] ? null : read(`w/${slug}/index.json`);
    loaded.set(slug, { slug, kind: 'ok', info, records: packed ? statePool(packed, info, { today: TODAY }).records : read(`${slug}/${APP[slug]}.json`).hunts.map((h) => fromAppHunt(h, info)) });
    docs.set(slug, read(`w/${slug}/costs.json`));
    printed.set(slug, new Set([...calendar.events.filter((e) => e.s === slug).map((e) => e.d), ...Object.values((packed && packed.deadlines) || {}).flatMap((d) => [d.open, d.close]), ...((packed && packed.hunts) || []).flatMap((h) => Object.values(h.due || {}))].filter(Boolean)));
  }
}
const model = (slugs, res, species = []) => S.sortHunts({ loaded: new Map(slugs.map((s) => [s, loaded.get(s)])), docs, table, species, residency: () => res, today: TODAY });
const levels = (F) => Math.floor(Y.spin(5, F.key) * 12);
const hunter = ({ slugs = SLUGS, species = [], home = '', held = 0 } = {}) => {
  const res = (s) => (home === s ? 'resident' : 'nonresident');
  const m = S.sortHunts({ loaded: new Map(slugs.map((s) => [s, loaded.get(s)])), docs, table, species, residency: res, today: TODAY });
  const fit = (F) => ({ need: levels(F), needKind: 'half', pct: 90 - levels(F), years: levels(F), group: 'x' });
  return { rows: P.candidates(m, { fit, paid: () => null, held: () => held, cost: m.costOf }), linesOf: (F, r) => (m.costOf(F, r) || {}).lines };
};
const row1 = (hunt, o = {}) => ({ t: 0, hunt: o.shared ? hunt : null, each: { a: { on: true, together: !!o.shared, hunt, build: o.build || [], cost: o.cost ?? 0 } } });
const ANN = [{ id: 'a', name: 'Ann' }];
const one = (hunt, o = {}) => T.partyTodo({ row: row1(hunt, o), people: ANN, nameOf, today: TODAY, calendar, ...o.args });

/** Rules every list keeps. */
function check(items, where) {
  let last = '0';
  for (const x of items) {
    const say = `${where}: ${JSON.stringify(x)}`;
    assert.ok(['apply', 'points', 'buy'].includes(x.kind), say);
    assert.ok(x.who.length && x.who.every((n) => typeof n === 'string'), say);
    assert.ok(x.date === null || (/^\d{4}-\d{2}-\d{2}$/.test(x.date) && x.date >= TODAY), `a day gone by ${say}`);
    if (x.date) assert.ok(printed.get(x.slug).has(x.date) || (x.kind === 'buy' && /season opens this day/.test(x.note)) || (x.slug === 'oregon' && x.kind === 'points' && x.date === '2027-11-30'), `a day no agency record holds ${say}`);
    else assert.ok(x.note, `no date and no reason ${say}`);
    assert.ok((x.date || '9999') >= last, `out of order ${say}`);
    last = x.date || '9999';
    assert.ok(!/[—→']|\b(undefined|null|NaN)\b|\[object/.test(`${x.what} ${x.note}`), `words ${say}`);
    assert.ok(/^\/(?!\/)/.test(x.href), say);
    assert.ok(x.cost === null || (Number.isFinite(x.cost) && x.cost >= 0), say);
  }
  assert.equal(new Set(items.map((x) => x.id)).size, items.length, `${where}: an id used twice`);
}

test('every state, both residencies: every hunt and points plan, with only the agencies’ own days', { skip }, () => {
  const table2 = {};
  for (const res of ['resident', 'nonresident']) {
    for (const slug of SLUGS) {
      const m = model([slug], res);
      const seen = { apply: [0, 0], buy: [0, 0], points: [0, 0] };
      const count = (list) => { check(list, `${slug} ${res}`); for (const x of list) seen[x.kind][x.date ? 0 : 1] += 1; };
      for (const g of [...m.now, ...m.plans]) {
        for (const F of g.hunts.slice(0, 60)) {
          const list = one({ F, res, way: g.way || 'points', plan: g.way ? null : g, total: 100 });
          assert.equal(list.length, 1);
          assert.equal(list[0].kind, g.way === 'open' ? 'buy' : 'apply');
          assert.equal(list[0].cost, 100);
          count(list);
        }
      }
      for (const p of m.plans) {
        const list = one(null, { build: [p] });
        assert.equal(list.length, 1);
        assert.equal(list[0].kind, 'points');
        if (list[0].late) assert.equal(list[0].cost, null);
        else assert.equal(Math.round(list[0].cost * 100), p.waiting.reduce((n, l) => n + Math.round(l.amount * 100), 0));
        count(list);
      }
      assert.ok(seen.apply[0] + seen.apply[1] + seen.buy[0] + seen.buy[1] > 0, `${slug} ${res}: nothing to do`);
      table2[`${slug} ${res}`] = Object.entries(seen).map(([k, [d, n]]) => `${k} ${d}/${d + n}`).join(', ');
    }
  }
  if (process.env.SHOW) console.log(table2);
});

const find = (slug, res, group, way, ok = () => true) => {
  const m = model([slug], res, [group]);
  for (const g of [...m.now, ...m.plans]) if ((g.way || 'points') === way) for (const F of g.hunts) if (ok(F, g)) return { F, res, way, plan: g.way ? null : g, total: 100 };
  return null;
};

test('dates the agencies print, hunt by hunt', { skip }, () => {
  const at = (...a) => one(find(...a))[0];
  assert.equal(at('wyoming', 'nonresident', 'elk', 'points').date, '2027-02-01');
  assert.equal(at('wyoming', 'resident', 'elk', 'random').date, '2027-06-01');
  assert.equal(at('new-mexico', 'nonresident', 'elk', 'random').date, '2027-03-17');
  // Oregon's and Idaho's come from the calendar; the bear hunts of spring have their own.
  const or = at('oregon', 'resident', 'elk', 'points');
  assert.equal(or.date, '2027-05-15');
  assert.match(or.note, /Same day every year/);
  assert.equal(at('oregon', 'resident', 'bear', 'points').date, '2027-02-10');
  assert.equal(at('idaho', 'nonresident', 'elk', 'random', (F) => F.kind === 'general').date, '2027-02-15');
  const id = at('idaho', 'nonresident', 'elk', 'random', (F) => F.kind === 'draw');
  assert.equal(id.date, null);
  assert.match(id.note, /^Not out yet\. Last time it was [A-Z][a-z]+ \d+, 2026\.$/);
  // Alaska closed its 2027 drawing before today: said as it is, not moved.
  const ak = at('alaska', 'resident', 'bison', 'random');
  assert.equal(ak.date, null);
  assert.match(ak.note, /^The deadline for 2027 was December 15, 2026\./);
  // Without the calendar file nothing is made up for a state whose hunts hold no dates.
  assert.equal(one(find('oregon', 'resident', 'elk', 'points'), { args: { calendar: null } })[0].date, null);
  // A later year of the plan never borrows this year's day.
  for (const slug of SLUGS) for (const res of ['resident', 'nonresident']) for (const g of [...model([slug], res).now, ...model([slug], res).plans]) assert.ok(!(one({ F: g.hunts[0], res, way: g.way || 'points', plan: null, total: 1 }, { args: { year: 2031 } })[0].date), `${slug} ${res}: a 2031 date`);
});

test('points: the point-only date where there is one, else the application, and it says which', { skip }, () => {
  const plan = (slug, res, group, id) => model([slug], res, [group]).plans.find((p) => !id || p.sys.id === id);
  const at = (...a) => one(null, { build: [plan(...a)] })[0];
  const wy = at('wyoming', 'nonresident', 'elk');
  assert.equal(wy.date, '2027-11-01');
  assert.match(wy.note, /Opens July 1, 2027\./);
  assert.equal(at('california', 'nonresident', 'elk').date, '2027-06-02');
  assert.equal(at('colorado', 'nonresident', 'turkey').date, '2027-02-02');
  const or = at('oregon', 'nonresident', 'elk');
  // ODFW's point saver: July 1 through November 30.
  assert.equal(or.date, '2027-11-30');
  assert.match(or.note, /^Opens July 1, 2027\./);
  // Montana's 2026 point sale is still open today, but it is last year's point.
  assert.equal(at('montana', 'nonresident', 'elk', 'MT-NR-COMBO-PREF').date, null);
  assert.equal(at('arizona', 'nonresident', 'elk').date, null);
});

test('no drawing: the sale date, or the season’s first day in words', { skip }, () => {
  const nm = one(find('new-mexico', 'nonresident', 'bear', 'open'))[0];
  assert.equal(nm.date, '2027-03-24');
  assert.match(nm.note, /^Tags go on sale this day\./);
  const or = one(find('oregon', 'resident', 'elk', 'open', (F) => F.ranges.length))[0];
  assert.match(or.date, /^2027-/);
  assert.match(or.note, /^The season opens this day\. Buy before then\.$/);
  // Idaho's sale of returned tags is not the day its general tags go on sale.
  assert.doesNotMatch(one(find('idaho', 'resident', 'elk', 'open'))[0].note, /go on sale this day/);
});

/* ------------------------------------------------------- the real plan -- */

const rules = skip ? null : read('w/party.json');
const E = skip ? null : await (async () => { const [a, b] = await Promise.all([import('../engine/western/plan.js'), import('../engine/western/normalize.js')]); return { partyPoints: a.partyPoints, partyLimit: a.partyLimit, speciesMatches: b.speciesMatches }; })();
const bySlug = skip ? {} : Object.fromEntries(Object.entries(rules.states).map(([st, x]) => [x.slug, st]));
const person = (id, name, home, o = {}) => ({ id, name, home, begin: 0, budget: null, member: { id, name, home: home && bySlug[home] ? rules.states[bySlug[home]].st : '', residency: {}, points: {} }, ...hunter({ home, ...o }) });

test('a party’s own plan: shared hunts are one item, and each year’s items add up to what each one pays', { skip }, () => {
  let shared = 0;
  for (const crew of [[person('p1', 'Ann', 'oregon'), person('p2', 'Bo', 'oregon', { held: 4 })], [person('p1', 'Ann', 'utah', { held: 3 }), person('p2', 'Bo', 'wyoming'), person('p3', 'Cy', 'arizona')], [person('p1', 'Ann', 'colorado')]]) {
    const plan = planParty(crew, { rules, E, bySlug, w: P.emptyWants() });
    const who = crew.map(({ id, name }) => ({ id, name }));
    for (const row of plan.rows) {
      const items = T.partyTodo({ row, people: who, nameOf, today: TODAY, calendar });
      check(items, `year ${row.t}`);
      const pays = crew.reduce((n, p) => n + row.each[p.id].cost, 0);
      if (items.every((x) => x.cost !== null)) assert.ok(Math.abs(items.reduce((n, x) => n + x.cost, 0) - pays) < 0.02, `year ${row.t}: ${items.reduce((n, x) => n + x.cost, 0)} for ${pays}`);
      for (const x of items) if (/^Apply together/.test(x.what)) { shared += 1; assert.ok(x.who.length > 1 && x.href.endsWith('#t-party')); }
    }
  }
  if (process.env.SHOW) console.log('shared applications', shared);
});

test('one application for a party, two when their deadlines differ', { skip }, () => {
  const h = find('new-mexico', 'nonresident', 'elk', 'random');
  const people = [...ANN, { id: 'b', name: 'Bo' }, { id: 'c', name: 'Cy' }];
  const each = (hunt, together = true) => ({ on: true, together, hunt, build: [], cost: 100 });
  const party = T.partyTodo({ row: { t: 0, hunt: h, each: { a: each(h), b: each(h), c: { on: false, hunt: null, build: [] } } }, people, nameOf, today: TODAY, calendar });
  assert.equal(party.length, 1);
  assert.deepEqual(party[0].who, ['Ann', 'Bo']);
  assert.match(party[0].what, /^Apply together for New Mexico elk/);
  assert.equal(party[0].href, '/draw-systems/new-mexico/#t-party');
  assert.equal(party[0].cost, 200);
  const wy = find('wyoming', 'nonresident', 'elk', 'points');
  const two = T.partyTodo({ row: { t: 0, hunt: wy, each: { a: each(wy), b: each({ ...wy, res: 'resident', way: 'random' }) } }, people: people.slice(0, 2), nameOf, today: TODAY, calendar });
  assert.ok(two.every((x) => x.who.length === 1 && !/together/.test(x.what)), JSON.stringify(two));
  // The same hunt in years of their own is not a party.
  const apart = T.partyTodo({ row: { t: 0, hunt: null, each: { a: each(h, false), b: each(h, false) } }, people: people.slice(0, 2), nameOf, today: TODAY, calendar });
  assert.deepEqual([apart.length, apart[0].who.length, /together/.test(apart[0].what)], [1, 2, false]);
});

/* ------------------------------------------------- calendar and page -- */

const ITEMS = [
  { id: 'x-1', date: '2027-02-01', who: ['Ann', 'Bo, Jr; "B"'], what: 'Apply together for Wyoming elk, bull: Área 7 with a long name that has to be folded over more than one line', slug: 'wyoming', href: '/draw-systems/wyoming/#t-party', cost: 200, kind: 'apply', note: 'One, two; three\\four' },
  { id: 'x-2', date: '2027-02-28', who: ['Cy'], what: 'Buy <b>it</b>', slug: 'utah', href: '/utah/hunts/a/', cost: 50, kind: 'buy', note: '' },
  { id: 'x-3', date: null, who: ['Cy'], what: 'Get this year’s point for Utah elk', slug: 'utah', href: '/draw-systems/utah/', cost: null, kind: 'points', note: 'Not announced yet.' },
];

test('the calendar file: dated items only, folded, escaped, a week’s warning, the same UID every time', () => {
  const ics = T.todoICS(ITEMS, { title: 'Elk, party', stamp: 0 });
  assert.ok(ics.endsWith('END:VCALENDAR\r\n') && !/[^\r]\n/.test(ics));
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);
  const flat = ics.replace(/\r\n /g, '');
  assert.equal(flat.match(/BEGIN:VEVENT/g).length, 2);
  assert.equal(flat.match(/TRIGGER:-P6DT15H/g).length, 2, '9 a.m., seven days before');
  assert.ok(flat.includes('X-WR-CALNAME:Elk\\, party'));
  assert.ok(flat.includes('DTSTART;VALUE=DATE:20270228\r\nDTEND;VALUE=DATE:20270301'));
  assert.ok(flat.includes('SUMMARY:Apply together for Wyoming elk'));
  assert.ok(flat.includes('One\\, two\\; three\\\\four\\nHuntPlan: https://'));
  const uids = (s) => s.match(/^UID:.*$/gm);
  assert.equal(new Set(uids(flat)).size, 2);
  assert.deepEqual(uids(T.todoICS([{ ...ITEMS[0], date: '2027-02-05', note: 'Moved.' }], {}).replace(/\r\n /g, '')), [uids(flat)[0]]);
});

test('the list: by month, date then who then what then cost, nothing unescaped', () => {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const html = T.todoHTML(ITEMS, { esc, dollars: (n) => `$${n}`, fmtDate: (d) => `on ${d}` });
  assert.deepEqual([...html.matchAll(/<h4[^>]*>([^<]*)</g)].map((m) => m[1]), ['February 2027', 'No date yet']);
  assert.ok(!html.includes('<b>it</b>') && html.includes('&quot;B&quot;'));
  const first = html.slice(html.indexOf('<li'), html.indexOf('</li>'));
  const at = ['<time datetime="2027-02-01">on 2027-02-01', 'pp-todo-who', 'pp-todo-what', 'pp-todo-cost'].map((x) => first.indexOf(x));
  assert.ok(at[0] > 0 && at.every((n, i) => !i || n > at[i - 1]), String(at));
  assert.ok(html.includes('Price not listed') && html.includes('for both'));
  assert.match(T.todoHTML([], { esc }), /Nothing to apply for/);
  for (const m of html.matchAll(/class="([^"]*)"/g)) assert.ok(m[1].split(' ').every((c) => c.startsWith('pp-')), m[1]);
});
