// Universal search (/search/): plain words → the Hunt Explorer's filters (public/js/search-core.js), the saved searches
// (public/js/saved-searches.js), and the counts over the built data against a filter written only for this test.
// Run: node --test tests/search.test.mjs   (the data parts need a build in dist/ and are skipped without one)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// The browser reads the engine at /engine/ (build.mjs copies it there).
registerHooks({ resolve: (s, c, next) => next(s.startsWith('/engine/') ? pathToFileURL(`${ROOT}${s.slice(1)}`).href : s, c) });
const C = await import('../public/js/finder-core.js');
const S = await import('../public/js/search-core.js');
const D = await import('../public/js/search-data.js');
const K = await import('../public/js/saved-searches.js');
const { costForHunt } = await import('../public/js/costs.js');
const TODAY = '2026-12-25';
const src = (p) => readFileSync(`${ROOT}${p}`, 'utf8');

/* --------------------------------------------------------- the phrasings -- */

const NONE = S.parseQuery('', { today: TODAY });
const differs = (o, base) => Object.fromEntries(Object.entries(o).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(base[k])));
const read = (q, lex = null) => { const p = S.parseQuery(q, { today: TODAY, lex }); return { ...differs(p.f, NONE.f), ...differs(p.x, NONE.x) }; };
const but = (...out) => ({ states: Object.keys(S.COVERED).filter((s) => !out.includes(s)) });
const on = (m, d, m2, d2, mode = 'overlap') => ({ dates: { from: [m, d], to: [m2, d2], mode, y: null } });
const under = (max) => ({ cost: { min: null, max, under: true } });

// [the words, every filter they should set and no other]
const PHRASES = [
  // the owner's five
  ['Show me nonresident elk hunts in October under $1,000', { species: 'elk', res: 'nonresident', months: [10], ...under(1000) }],
  ['Find archery elk opportunities where I have enough points to be competitive', { species: 'elk', weapons: ['archery'], strategy: 'now' }],
  ['Show me youth mule deer hunts across all states', { species: 'deer', kind: 'mule', youth: 'only' }],
  ['Find hunts that don’t require preference points', { noPoints: true }],
  ['Show me every available hunt within my selected date range', { needDates: true }],
  // states, and the short words that are also states
  ['elk in oregon', { states: ['oregon'], species: 'elk' }], ['elk or', { states: ['oregon'], species: 'elk' }], ['OR elk', { states: ['oregon'], species: 'elk' }], ['elk co', { states: ['colorado'], species: 'elk' }],
  ['show me elk', { species: 'elk' }], ['elk or deer in Idaho', { states: ['idaho'], groups: ['deer', 'elk'] }], ['antelope in WY', { states: ['wyoming'], species: 'pronghorn' }],
  ['utah, idaho, wyoming elk', { states: ['utah', 'idaho', 'wyoming'], species: 'elk' }], ['elk not in colorado', { ...but('colorado'), species: 'elk' }], ['deer except montana', { ...but('montana'), species: 'deer' }], ['elk not montana or wyoming', { ...but('montana', 'wyoming'), species: 'elk' }],
  // animals
  ['muley', { species: 'deer', kind: 'mule' }], ['blacktail deer', { species: 'deer', kind: 'blacktail' }], ['coues deer arizona', { states: ['arizona'], species: 'deer', kind: 'whitetail' }],
  ['cow elk', { species: 'elk', bag: 'female' }], ['bull elk new mexico', { states: ['new-mexico'], species: 'elk', bag: 'male' }], ['buck', { species: 'deer', bag: 'male' }], ['doe antelope', { species: 'pronghorn', bag: 'female' }], ['antlerless deer oregon', { states: ['oregon'], species: 'deer', bag: 'female' }],
  ['desert bighorn sheep', { species: 'bighorn sheep', kind: 'desert' }], ['mountain goat washington', { states: ['washington'], species: 'mountain goat' }], ['cougar', { species: 'mountain lion' }], ['buffalo', { species: 'bison' }],
  ['alaska caribou', { states: ['alaska'], species: 'caribou' }], ['oryx new mexico', { states: ['new-mexico'], species: 'oryx' }], ['javelina', { species: 'javelina' }], ['wolf', { species: 'wolf' }], ['bear or cougar', { groups: ['bear', 'mountain lion'] }], ['elk and deer', { groups: ['deer', 'elk'] }],
  // weapons
  ['bowhunting elk', { species: 'elk', weapons: ['archery'] }], ['muzzy elk', { species: 'elk', weapons: ['muzzleloader'] }], ['rifle elk colorado', { states: ['colorado'], species: 'elk', weapons: ['rifle'] }], ['crossbow deer', { species: 'deer', weapons: ['crossbow'] }], ['no archery elk', { species: 'elk', notWeapons: ['archery'] }],
  // dates
  ['October', { months: [10] }], ['Sept 10 to 20', on(9, 10, 9, 20)], ['9/10 - 9/20', on(9, 10, 9, 20)], ['opening in November', on(11, 1, 11, 30, 'opens')], ['first week of Oct', on(10, 1, 10, 7)], ['late october mule deer', { species: 'deer', kind: 'mule', ...on(10, 21, 10, 31) }],
  ['september through november elk', { species: 'elk', months: [9, 10, 11] }], ['season longer than 10 days', { minDays: '11' }], ['2 weeks in september', { minDays: '14', months: [9] }], ['turkey spring', { species: 'turkey', months: [3, 4, 5] }], ['elk 2027', { species: 'elk', year: 2027 }],
  // who
  ['nonresident', { res: 'nonresident' }], ['out of state elk', { species: 'elk', res: 'nonresident' }], ['I live in Idaho', { home: 'ID' }], ['resident of Montana elk', { species: 'elk', home: 'MT' }], ['my 12 year old deer', { species: 'deer', youth: 'only', age: 12 }], ['junior hunts', { youth: 'only' }],
  // points and chances
  ['with 4 points', { pts: '4' }], ['elk with 0 points', { species: 'elk', pts: '0' }], ['no points needed elk', { species: 'elk', noPoints: true }], ['over 50% draw odds elk', { species: 'elk', minChance: '50' }], ['at least 25% chance of drawing', { minChance: '25' }], ['guaranteed elk', { species: 'elk', nodraw: true, minChance: '100', guaranteed: true }],
  ['harvest success over 30%', { minHarvest: '30' }], ['at least 60% public land', { minPublic: '60' }],
  // cost
  ['elk under 800', { species: 'elk', ...under(800) }], ['between $500 and $1500 elk', { species: 'elk', cost: { min: 500, max: 1500 } }], ['cost less than $300', under(300)], ['cheap elk', { species: 'elk' }],
  // deadlines
  ['deadline before March', { dl: { from: TODAY, to: '2027-02-28' } }], ['deadline in January', { dl: { from: '2027-01-01', to: '2027-01-31' } }], ['still open', { dl: { from: TODAY, to: null } }], ['closing soon', { deadline: '30' }], ['deadline in the next 60 days', { deadline: '60' }],
  // kind of hunt
  ['OTC elk', { species: 'elk', kind: 'general', noDraw: true }], ['over the counter bear colorado', { states: ['colorado'], species: 'bear', kind: 'general', noDraw: true }], ['general season deer', { species: 'deer', kind: 'general' }], ['draw hunts moose', { species: 'moose', kind: 'draw' }], ['private land elk', { species: 'elk', land: 'private' }], ['leftover tags', {}], ['upland pheasant', { animal: 'Pheasant' }], ['unlimited elk', { species: 'elk', unlimited: true }],
  // units and hunt numbers
  ['unit 39', { unit: '39' }], ['unit 39 deer idaho', { states: ['idaho'], species: 'deer', unit: '39' }], ['units 39 and 43', { units: ['39', '43'] }], ['GMU 61', { unit: '61' }], ['hunt 100', { code: '100' }], ['hunt number 003-00', { code: '003-00' }],
  // everything at once, spelling, and words nothing knows
  ['ut elk nonresident archery sept', { states: ['utah'], species: 'elk', res: 'nonresident', weapons: ['archery'], months: [9] }], ['muzzleloder deer', { species: 'deer', weapons: ['muzzleloader'] }], ['zzgrblx elk', { species: 'elk' }],
];

test('at least 80 ways of asking set exactly the filters they mean', () => {
  assert.ok(PHRASES.length >= 80, `${PHRASES.length} phrasings`);
  const wrong = [];
  for (const [q, want] of PHRASES) {
    const got = read(q);
    if (got.animal) got.animal = got.animal.label;
    try { assert.deepEqual(got, want); } catch { wrong.push(`${q}\n   want ${JSON.stringify(want)}\n   got  ${JSON.stringify(got)}`); }
  }
  assert.deepEqual(wrong, [], wrong.join('\n'));
});

test('the words also set the order, and say what was not understood', () => {
  const p = (q) => S.parseQuery(q, { today: TODAY, lex: S.buildLex([]) });
  assert.equal(p('cheapest elk').sort, 'cost');
  assert.equal(p('elk by deadline').sort, 'deadline');
  assert.deepEqual(p('zzgrblx elk').unknown, ['zzgrblx']);
  assert.match(p('leftover tags').notes.join(' '), /does not have a list of leftover/);
  assert.match(p('guaranteed elk').notes.join(' '), /No drawn tag is ever guaranteed/);
  assert.match(p('muzzleloder deer').fixed, /muzzleloader deer/);
});

test('taking a chip out leaves the other words', () => {
  const p = S.parseQuery('Show me nonresident elk hunts in October under $1,000', { today: TODAY });
  assert.deepEqual(p.chips.map((c) => c.id).sort().length, 4);
  for (const c of p.chips) {
    const less = S.parseQuery(S.withoutChip(p, c.id), { today: TODAY });
    assert.deepEqual(less.chips.map((x) => x.label).sort(), p.chips.filter((x) => x.id !== c.id).map((x) => x.label).sort(), c.label);
  }
});

test('junk, nothing, very long text and HTML are read as words', () => {
  for (const q of ['', '   ', '?!.,;', null, undefined, '((((', '\\', '[a-z]+$', '\u0000\u0001', '🦌🦌', 'constructor __proto__ toString', '$', '%', '#', '-', '0', '999999999999999999999', '13/45', '2027-99-99', 'Feb 31']) {
    const p = S.parseQuery(q, { today: TODAY, lex: S.buildLex([]) });
    assert.ok(Array.isArray(p.chips), String(q));
  }
  const long = `${'elk in october under $500 with 3 points '.repeat(500)}`;
  const t = performance.now();
  const p = S.parseQuery(long, { today: TODAY, lex: S.buildLex([]) });
  assert.ok(performance.now() - t < 1000);
  assert.equal(p.q.length, S.MAX_QUERY);
  assert.match(p.notes.join(' '), /Only the first 300 characters/);
  const h = S.parseQuery('<img src=x onerror=alert(1)> elk', { today: TODAY, lex: S.buildLex([]) });
  assert.equal(h.f.species, 'elk');
});

test('the Pro parts are set aside without Pro, and the free parts still run', () => {
  const { p, locked } = S.setAsidePro(S.parseQuery('elk over 50% draw odds in utah', { today: TODAY }), false);
  assert.equal(p.f.minChance, '');
  assert.equal(p.f.species, 'elk');
  assert.deepEqual(locked, ['Draw chance 50% or better']);
});

test('Oregon and Idaho Pro figures are read the way the Hunt Explorer reads them', () => {
  const body = (text) => { const i = text.indexOf('function appPaidView('); const end = text.indexOf('\n}', i) >= 0 && text[text.lastIndexOf('\n', i) + 1] !== ' ' ? text.indexOf('\n}', i) : text.indexOf('\n  }', i); return text.slice(text.indexOf('{', text.indexOf(')', i)), end).replace(/\s+/g, ' ').replace(/ ?\/\/[^\n]*/g, '').trim(); };
  const [a, b] = [body(src('public/js/hunt-finder.js')), body(src('public/js/search-data.js'))];
  assert.ok(a.length > 500);
  assert.equal(b, a);
});

/* -------------------------------------------------------- saved searches -- */

test('saved searches: named, counted, 30 at most, and only this site’s pages', () => {
  const mem = new Map();
  globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  try {
    assert.deepEqual(K.readSearches(), []);
    const a = K.saveSearch({ name: ' Elk  in Idaho ', url: '/search/?q=elk+idaho', n: 12, today: TODAY });
    assert.equal(a.ok, true);
    assert.equal(K.readSearches()[0].name, 'Elk in Idaho');
    K.noteCount('/search/?q=elk+idaho', 15);
    assert.equal(K.countWords(K.readSearches()[0]), '12 hunts when saved on Dec 25, 2026, 15 hunts the last time you ran it');
    assert.equal(K.renameSearch(a.id, 'Fall elk'), true);
    assert.equal(K.renameSearch(a.id, '  '), false);
    assert.equal(K.saveSearch({ name: 'Again', url: '/search/?q=elk+idaho', n: 3, today: TODAY }).again, true);
    assert.equal(K.readSearches().length, 1);
    for (const url of ['https://example.com/', '//example.com/search/', 'javascript:alert(1)', '/account/', '/search/?q="><b>']) assert.equal(K.saveSearch({ name: 'x', url, n: 1, today: TODAY }).ok, false, url);
    for (let i = 1; i < K.SEARCHES_MAX; i++) assert.equal(K.saveSearch({ name: `s${i}`, url: `/hunts/?states=utah&unit=${i}`, n: i, today: TODAY }).ok, true);
    const full = K.saveSearch({ name: 'one too many', url: '/hunts/', n: 1, today: TODAY });
    assert.equal(full.ok, false);
    assert.match(full.error, /up to 30/);
    K.removeSearch(a.id);
    assert.equal(K.readSearches().length, K.SEARCHES_MAX - 1);
    mem.set(K.SEARCHES, JSON.stringify([{ id: 'x', name: 'bad', url: 'javascript:alert(1)' }, null, 5]));
    assert.deepEqual(K.readSearches(), []);
    mem.set(K.SEARCHES, '{not json');
    assert.deepEqual(K.readSearches(), []);
  } finally { delete globalThis.localStorage; }
});

/* ------------------------------------------------------ the built data -- */

const DATA = `${ROOT}dist/data/`;
const built = existsSync(`${DATA}index.json`) && existsSync(`${ROOT}dist/hunts/index.html`) && existsSync(`${DATA}w/oregon/costs.json`);
const skip = built ? false : 'no build in dist/';
const json = (p) => JSON.parse(readFileSync(`${DATA}${p}`, 'utf8'));

/** The page's own loading, from files. */
function site() {
  if (site.made) return site.made;
  const states = JSON.parse(readFileSync(`${ROOT}dist/hunts/index.html`, 'utf8').match(/id="hunt-finder" data-states='([^']*)'/)[1].replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'));
  const loaded = new Map();
  const fees = new Map();
  const raw = []; // the same hunts as the data files print them
  for (const s of states) {
    const info = { slug: s.slug, name: s.name, agency: s.agency, hasPoints: s.hasPoints };
    let records;
    if (s.source === 'western') {
      const ix = json(`w/${s.slug}/index.json`);
      const rows = ix.hunts.filter((h) => h.current !== false);
      records = rows.map((h) => C.fromWesternRow(h, ix, info));
      for (const h of rows) raw.push(plainWestern(s, h, ix));
    } else {
      const rows = json(`${s.slug}/${json('index.json').states[s.slug].at(-1)}.json`).hunts;
      records = rows.map((h) => C.fromAppHunt(h, info));
      for (const h of rows) raw.push(plainApp(s, h));
    }
    loaded.set(s.slug, { slug: s.slug, kind: 'ok', records, info, entitled: false, paid: null });
    fees.set(s.slug, json(`w/${s.slug}/costs.json`));
  }
  const all = [...loaded.values()].flatMap((s) => s.records);
  const lex = S.buildLex(all);
  const ab = Object.fromEntries(states.map((s) => [s.slug, s.abbr]));
  const memo = new Map();
  const ctx = (p) => D.searchCtx({ f: p.f, age: p.x.age, today: TODAY, loaded, fees, units: new Set(lex.units.keys()), abbrOf: (s) => ab[s], memo });
  const run = (q) => { const { p } = S.setAsidePro(S.parseQuery(q, { today: TODAY, lex }), false); return { p, ...S.runSearch(all, p, ctx(p)) }; };
  site.made = { states, all, raw, lex, ctx, run, fees };
  return site.made;
}

/* The second reader: straight from the data files, sharing no filter code with the page. Dates are plain ISO text. */
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
function spoken(text, year) {
  const out = [];
  const t = String(text || '').trim();
  const own = (t.match(/\b20\d\d\b/) || [])[0];
  if (/^no closed season$/i.test(t)) { const y = Number(own || year); return [[iso(y, 7, 1), iso(y + 1, 6, 30)]]; }
  for (const part of t.split(/;| and | or\b|\(|,(?!\s*20\d\d)/i)) {
    const ds = [...part.matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*(\d{1,2})\b(?:,?\s*(20\d\d))?/gi)].map((m) => ({ m: MON.indexOf(m[1].toLowerCase()) + 1, d: Number(m[2]), y: Number(m[3]) || null }));
    if (!ds.length) continue;
    const a = ds[0];
    const same = part.match(/[a-z]\.?\s*\d{1,2}\s*[-–]\s*(\d{1,2})\b(?!\d)/i);
    const b = ds[1] || (same ? { m: a.m, d: Number(same[1]), y: a.y } : a);
    const y1 = a.y || (b.y ? b.y - (b.m < a.m ? 1 : 0) : Number(year));
    out.push([iso(y1, a.m, a.d), iso(b.y || (b.m < a.m ? y1 + 1 : y1), b.m, b.d)]);
  }
  return out;
}
const upper = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function plainWestern(s, h, ix) {
  const dated = (h.season || []).filter((x) => x.open && x.close).map((x) => [x.open, x.close]);
  return {
    slug: s.slug, abbr: s.abbr, page: h.code, codes: [upper(h.hunt_id), upper(h.code)], animal: String(h.species || '').toLowerCase(), weapon: String(h.weapon || '').toLowerCase(), seasons: dated.length ? dated : spoken(h.stext, h.year),
    kinds: h.kinds || [h.kind], units: (h.units || []).map(String), nr: h.open ? h.open.NR : null, r: h.open ? h.open.R : null, youth: h.youthOnly === true, bag: h.bag, tags: h.tags && typeof h.tags.total === 'number' ? h.tags.total : null, how: h.how || [null, null], ps: h.ps,
    // A later year's drawing of the same name counts too (California's 2026 hunts, 2027 deadline).
    closes: [...new Set([...(h.draws || []), ...Object.keys(ix.deadlines).filter((k) => /20\d\d/.test(k) && (h.draws || []).some((d) => d !== k && d.replace(/20\d\d/, '') === k.replace(/20\d\d/, '') && ix.deadlines[k].seasonYear > (ix.deadlines[d] || {}).seasonYear))])].map((d) => ix.deadlines[d]).filter((d) => d && d.close && ['draw', 'second draw'].includes(d.kind) && (!d.draw_order || d.draw_order <= 3) && !/landowner|leftover/i.test(d.name || '')).map((d) => d.close), year: h.year, name: String(h.name || '').toLowerCase(),
  };
}
function plainApp(s, h) {
  const d = h.details || {};
  const dated = [[h.seasonStart, h.seasonEnd], ...(d.seasonDates || []).map((x) => [x.open, x.close])].filter(([a, b]) => a && b);
  return {
    slug: s.slug, abbr: s.abbr, page: String(h.huntCode).toLowerCase().replace(/[^a-z0-9]+/g, '-'), codes: [upper(h.huntCode)], animal: String(h.species || '').toLowerCase(), weapon: String(h.weapon || '').toLowerCase(), seasons: dated.length ? dated : spoken(d.seasonDatesText, h.year),
    kinds: [d.isGeneral ? 'general' : 'draw'], units: (h.units || []).map(String), nr: !(h.residency === 'resident' || d.closedToNonresidents === true || h.nrNote), r: h.residency !== 'nonresident', youth: d.isYouth === true, bag: null, bagText: String(h.bagLimit || '').toLowerCase(), tags: typeof h.tags === 'number' ? h.tags : null, how: [null, null], ps: null, closes: [], year: h.year, name: String(h.name || '').toLowerCase(),
  };
}
const inMonth = (h, ...ms) => h.seasons.some(([a, b]) => { for (let y = Number(a.slice(0, 4)); y <= Number(b.slice(0, 4)); y++) for (const m of ms) if (a <= iso(y, m, 31) && b >= iso(y, m, 1)) return true; return false; });
const between = (h, a, b) => h.seasons.some(([x, z]) => { for (let y = Number(x.slice(0, 4)); y <= Number(z.slice(0, 4)); y++) if (x <= `${y}-${b}` && z >= `${y}-${a}`) return true; return false; });
const is = { elk: (h) => /\belk\b/.test(h.animal), deer: (h) => /deer/.test(h.animal), prong: (h) => /pronghorn|antelope/.test(h.animal) && !/deer/.test(h.animal), bear: (h) => /\bbears?\b/.test(h.animal), moose: (h) => /moose/.test(h.animal), lion: (h) => /cougar|mountain lion/.test(h.animal) };
const grown = (h) => !h.youth; // youth-only hunts are offered apart until asked for
const total = (h, nr, fees) => { const doc = fees.get(h.slug); const c = doc.hunts[h.page] === undefined ? null : costForHunt(doc, h.page, { residency: nr ? 'NR' : 'R' }); return c ? c.total : null; };

const BRUTE = [
  ['elk', (h) => is.elk(h) && grown(h)],
  ['elk in idaho', (h) => is.elk(h) && grown(h) && h.slug === 'idaho'],
  ['nonresident elk in October', (h) => is.elk(h) && grown(h) && h.nr === true && inMonth(h, 10)],
  ['Show me nonresident elk hunts in October under $1,000', (h, x) => { const c = total(h, true, x.fees); return is.elk(h) && grown(h) && h.nr === true && inMonth(h, 10) && c !== null && c < 1000; }],
  ['pronghorn under $100 wyoming', (h, x) => { const c = total(h, false, x.fees); return is.prong(h) && grown(h) && h.slug === 'wyoming' && c !== null && c < 100; }],
  ['nonresident moose over $2,000', (h, x) => { const c = total(h, true, x.fees); return is.moose(h) && grown(h) && h.nr === true && c !== null && c > 2000; }],
  ['deer in montana in november', (h) => is.deer(h) && grown(h) && h.slug === 'montana' && inMonth(h, 11)],
  ['bear april or may', (h) => is.bear(h) && grown(h) && inMonth(h, 4, 5)],
  ['elk Sept 10 to 20', (h) => is.elk(h) && grown(h) && between(h, '09-10', '09-20')],
  ['deer opening in November', (h) => is.deer(h) && grown(h) && h.seasons.some(([a]) => a.slice(5, 7) === '11')],
  ['elk first week of Oct', (h) => is.elk(h) && grown(h) && between(h, '10-01', '10-07')],
  ['youth elk', (h) => is.elk(h) && h.youth],
  ['youth hunts in utah', (h) => h.youth && h.slug === 'utah'],
  ['moose', (h) => is.moose(h) && grown(h)],
  ['cougar', (h) => is.lion(h) && grown(h)],
  ['javelina arizona', (h) => /javelina/.test(h.animal) && grown(h) && h.slug === 'arizona'],
  ['bison', (h) => /bison/.test(h.animal) && grown(h)],
  ['wolf idaho or montana', (h) => /wol[fv]/.test(h.animal) && grown(h) && ['idaho', 'montana'].includes(h.slug)],
  ['elk in utah, nevada or arizona', (h) => is.elk(h) && grown(h) && ['utah', 'nevada', 'arizona'].includes(h.slug)],
  ['elk and moose', (h) => (is.elk(h) || is.moose(h)) && grown(h)],
  ['deer not in colorado', (h) => is.deer(h) && grown(h) && h.slug !== 'colorado'],
  ['general season elk', (h) => is.elk(h) && grown(h) && h.kinds.includes('general')],
  ['draw deer nevada', (h) => is.deer(h) && grown(h) && h.slug === 'nevada' && h.kinds.includes('draw')],
  ['cow elk colorado', (h) => is.elk(h) && grown(h) && h.slug === 'colorado' && h.bag === 'female'],
  ['unit 10 elk', (h) => is.elk(h) && grown(h) && h.units.some((u) => /^(?:unit |gmu )?0*10$/i.test(u))],
  ['unit 61 colorado', (h) => grown(h) && h.slug === 'colorado' && h.units.includes('61')],
  ['muzzleloader elk colorado', (h) => is.elk(h) && grown(h) && h.slug === 'colorado' && /muzzle/.test(h.weapon)],
  ['quail', (h) => /quail/.test(h.animal) && grown(h)],
  ['turkey deadline before March', (h) => /turkey/.test(h.animal) && grown(h) && h.closes.some((c) => c >= TODAY && c < '2027-03-01')],
  ['deadline in January', (h) => grown(h) && h.closes.some((c) => c.startsWith('2027-01'))],
  ['elk still open', (h) => is.elk(h) && grown(h) && h.closes.some((c) => c >= TODAY)],
  ['elk longer than 30 days', (h) => { const days = new Set(); for (const [a, b] of h.seasons) for (let d = Date.parse(a); d <= Date.parse(b); d += 86400000) days.add(d); return is.elk(h) && grown(h) && days.size > 30; }],
];

test('counts agree with a second filter that reads the data files itself', { skip }, () => {
  const x = site();
  assert.equal(x.raw.length, x.all.length);
  assert.ok(BRUTE.length >= 25);
  const off = [];
  for (const [q, want] of BRUTE) {
    const mine = x.raw.filter((h) => want(h, x)).map((h) => `${h.slug}/${h.page}`).sort();
    const got = x.run(q);
    const theirs = got.rows.map((r) => `${r.F.slug}/${D.pageCode(r.F)}`).sort();
    const [a, b] = [new Set(mine), new Set(theirs)];
    assert.ok(mine.length > 0, `${q}: the check itself finds nothing`);
    if (mine.join() !== theirs.join()) off.push(`${q}: ${theirs.length} shown, ${mine.length} by the second filter; only shown ${theirs.filter((k) => !a.has(k)).slice(0, 4)}; missing ${mine.filter((k) => !b.has(k)).slice(0, 4)}`);
  }
  assert.deepEqual(off, [], off.join('\n'));
});

test('a hunt number finds its hunt in all 12 states, however it is typed', { skip }, () => {
  const x = site();
  assert.equal(x.states.length, 12);
  for (const s of x.states) {
    const list = x.raw.filter((h) => h.slug === s.slug);
    const recs = x.all.filter((F) => F.slug === s.slug);
    for (let i = 0; i < 25; i++) {
      const F = recs[Math.floor((i * recs.length) / 25)];
      for (const q of [F.code, F.code.toLowerCase(), F.code.toUpperCase(), ` ${F.code} `, `hunt number ${F.code}`]) {
        if (q.startsWith('hunt number') && /[^a-z0-9-]/i.test(F.code)) continue; // a number with spaces or signs is typed on its own
        const got = x.run(q).rows.map((r) => `${r.F.slug}/${D.pageCode(r.F)}`);
        const want = x.raw.filter((h) => h.codes.includes(upper(F.code))).map((h) => `${h.slug}/${h.page}`);
        assert.deepEqual([...got].sort(), want.sort(), `${s.slug} “${q}”`);
      }
    }
    assert.ok(list.length > 0);
  }
  // One number, several states: every one is listed.
  const many = new Map();
  for (const h of x.raw) for (const c of new Set(h.codes)) many.set(c, (many.get(c) || new Set()).add(h.slug));
  const [code, where] = [...many].filter(([c]) => /^\d{3,}$/.test(c)).sort((a, b) => b[1].size - a[1].size)[0];
  assert.ok(where.size > 1);
  assert.deepEqual(new Set(x.run(code).rows.map((r) => r.F.slug)), where);
});

test('“Refine in Hunt Explorer” opens the same hunts, or says which part it can’t carry', { skip }, () => {
  const x = site();
  let same = 0;
  for (const [q] of [...BRUTE, ...PHRASES]) {
    const { p, rows } = x.run(q);
    const link = S.explorerLink(p);
    const f = C.parseFilters(new URLSearchParams(link.href.split('?')[1] || ''), x.states.map((s) => s.slug));
    const ctx = x.ctx({ f, x: {} });
    // The Explorer keeps youth-only hunts apart in the same way (its own filter word for that is "quiet").
    const there = C.searchRows(C.applyFilters(f.states.length ? x.all.filter((F) => f.states.includes(F.slug)) : x.all, { ...f, youth: f.youth || (f.code.trim() ? '' : 'quiet') }, ctx).rows, f.code);
    if (link.missing.length || p.x.exact || p.x.needDates) { assert.ok(there.length >= rows.length, q); continue; }
    assert.equal(there.length, rows.length, q);
    same++;
  }
  assert.ok(same > 40, `${same} compared`);
});

test('an empty answer names what to take out, with the true count', { skip }, () => {
  const x = site();
  const parse = (q) => S.setAsidePro(S.parseQuery(q, { today: TODAY, lex: x.lex }), false).p;
  for (const [q, parts] of [['oryx in idaho', 1], ['archery ibex in Idaho in March', 2]]) {
    const { p, rows } = x.run(q);
    assert.equal(rows.length, 0);
    const ways = S.relaxations(x.all, p, x.ctx(p), parse);
    assert.ok(ways.length > 0, q);
    for (const w of ways) {
      assert.equal(w.chips.length, parts);
      let t = p;
      for (const c of w.chips) t = parse(S.withoutChip(t, c.id));
      assert.equal(x.run(t.q).rows.length, w.count, `${q} without ${w.chips.map((c) => c.label)}`);
    }
  }
});

test('hunts whose cost isn’t published are counted apart, never dropped', { skip }, () => {
  const x = site();
  const r = x.run('nonresident elk under $1,000');
  const every = x.run('nonresident elk').rows;
  const priced = every.map(({ F }) => total({ slug: F.slug, page: D.pageCode(F) }, true, x.fees));
  const unknown = r.left.filter((l) => l.key === 'cost').reduce((a, l) => a + l.count, 0);
  assert.ok(unknown > 0);
  assert.ok(unknown <= priced.filter((c) => c === null).length);
  assert.equal(r.rows.length, priced.filter((c) => c !== null && c < 1000).length);
});

test('a search over every hunt takes well under a second', { skip }, () => {
  const x = site();
  const t = performance.now();
  x.run('Show me nonresident elk hunts in October');
  assert.ok(performance.now() - t < 1000);
});
