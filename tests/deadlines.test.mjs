// Draw deadlines: /deadlines/, /<slug>/draws/ and the ICS files (src/deadlines-pages.mjs).
// Run: node --test tests/deadlines.test.mjs
//
// The data tests need the western cache (node scripts/sync-western-data.mjs --app-dir <ORHUNTPLAN checkout>) and are
// skipped without it. The ICS format tests always run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { WESTERN_CACHE_DIR } from '../src/western-data.mjs';
import { CROSS_STATE } from '../src/western-slugs.mjs';
import { PAID_ODDS_FIELDS } from '../src/western-fields.mjs';
import { citedFiles } from '../scripts/sync-draw-sources.mjs';
import { drawAnchors, drawDates, drawStates, oregonEvents, files, icsCalendar, icsFold, icsText, oregonRows, pages, sourceFiles, stateEvents, windows } from '../src/deadlines-pages.mjs';
import * as D from '../public/js/deadlines-core.js';

const haveCache = CROSS_STATE.every((s) => existsSync(join(WESTERN_CACHE_DIR(), s.slug, 'draws.json')));
const skipData = haveCache ? false : 'western cache missing (run scripts/sync-western-data.mjs --app-dir <ORHUNTPLAN checkout>)';
const ISO = /^\d{4}-\d{2}-\d{2}$/;

// ---------------------------------------------------------------------------
// ICS format (RFC 5545)

/** Parse an ICS text strictly: CRLF only, every physical line ≤ 75 octets, unfolded content lines. */
function parseIcs(text) {
  assert.ok(text.endsWith('\r\n'), 'ends with CRLF');
  assert.ok(!/[^\r]\n/.test(text) && !/\r(?!\n)/.test(text), 'every line break is CRLF');
  const physical = text.slice(0, -2).split('\r\n');
  for (const l of physical) assert.ok(Buffer.byteLength(l, 'utf8') <= 75, `line over 75 octets: ${l}`);
  const lines = [];
  for (const l of physical) {
    if (l.startsWith(' ') || l.startsWith('\t')) {
      assert.ok(lines.length, 'continuation line first');
      lines[lines.length - 1] += l.slice(1);
    } else lines.push(l);
  }
  for (const l of lines) assert.match(l, /^[A-Z][A-Z0-9-]*(;[^:]+)?:/, `content line has a name: ${l}`);
  return lines;
}

function events(lines) {
  const out = [];
  let cur = null;
  const stack = [];
  for (const l of lines) {
    if (l.startsWith('BEGIN:')) {
      stack.push(l.slice(6));
      if (l === 'BEGIN:VEVENT') cur = {};
      continue;
    }
    if (l.startsWith('END:')) {
      assert.equal(stack.pop(), l.slice(4), 'BEGIN/END balanced');
      if (l === 'END:VEVENT') out.push(cur), (cur = null);
      continue;
    }
    if (cur) {
      const i = l.indexOf(':');
      const name = l.slice(0, i).split(';')[0];
      cur[name] = l.slice(i + 1);
      if (name === 'DTSTART') cur.DTSTART_PARAMS = l.slice(0, i);
    }
  }
  assert.equal(stack.length, 0, 'all components closed');
  return out;
}
const unescape = (s) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');

test('icsFold folds at 75 octets without splitting a UTF-8 character, and unfolds to the original', () => {
  const long = `DESCRIPTION:${'é'.repeat(50)}${'—'.repeat(40)}${'x'.repeat(100)}`;
  const folded = icsFold(long);
  const parts = folded.split('\r\n');
  assert.ok(parts.length > 2);
  for (const p of parts) assert.ok(Buffer.byteLength(p, 'utf8') <= 75);
  for (const p of parts) assert.ok(!p.includes('\uFFFD'));
  assert.equal(parts.map((p, i) => (i ? p.slice(1) : p)).join(''), long);
  assert.equal(icsFold('SHORT:1'), 'SHORT:1');
  assert.equal(icsText('a,b;c\\d\ne'), 'a\\,b\\;c\\\\d\\ne');
});

test('icsCalendar writes a valid VCALENDAR with all-day events', () => {
  const text = icsCalendar('Test, calendar', [{ uid: 'a@huntplan', date: '2026-12-31', summary: 'X: deadline, 2026', description: 'Line one\nSource: https://example.org/a', url: 'https://example.org/a' }], '20261224T000000Z');
  const ev = events(parseIcs(text));
  assert.equal(ev.length, 1);
  assert.equal(ev[0].DTSTART, '20261231');
  assert.equal(ev[0].DTSTART_PARAMS, 'DTSTART;VALUE=DATE');
  assert.equal(ev[0].DTEND, '20270101', 'DTEND is the next day (year rollover)');
  assert.equal(unescape(ev[0].DESCRIPTION), 'Line one\nSource: https://example.org/a');
});

// ---------------------------------------------------------------------------
// Data

test('every draws.json record appears on its state page and on the calendar', { skip: skipData }, () => {
  const states = drawStates();
  assert.equal(states.length, CROSS_STATE.length, 'all 11 cross-state slugs have draws');
  const all = pages();
  const cal = all.find((p) => p.path === 'deadlines/');
  assert.ok(cal, '/deadlines/ exists');
  let total = 0;
  for (const st of states) {
    const raw = JSON.parse(readFileSync(join(WESTERN_CACHE_DIR(), st.slug, 'draws.json'), 'utf8')).records;
    assert.equal(st.draws.length, raw.length, `${st.slug}: every record loaded`);
    const page = all.find((p) => p.path === `${st.slug}/draws/`);
    assert.ok(page, `/${st.slug}/draws/ exists`);
    const anchors = drawAnchors(st.draws);
    assert.equal(new Set(anchors).size, anchors.length, `${st.slug}: anchors unique`);
    st.draws.forEach((d, i) => {
      assert.ok(page.body.includes(`id="${anchors[i]}"`), `${st.slug} ${d.draw_id}: card on the state page`);
      assert.ok(cal.body.includes(`href="/${st.slug}/draws/#${anchors[i]}"`), `${st.slug} ${d.draw_id}: row on the calendar`);
      if (d.draw_id) assert.ok(page.body.includes(d.draw_id), `${st.slug} ${d.draw_id}: draw id shown`);
      // Every requires step is listed, in order.
      assert.equal((page.body.split(`id="${anchors[i]}"`)[1].split('</article>')[0].match(/<ol class="dl-steps">/g) || []).length, d.requires && d.requires.length ? 1 : 0);
    });
    total += st.draws.length;
  }
  const rows = (cal.body.match(/<tr class="dl-row"/g) || []).length;
  assert.equal(rows, total + oregonRows().length, 'one calendar row per draw record (plus Oregon’s app lines)');
});

test('static HTML is date-neutral and holds no paid fields', { skip: skipData }, () => {
  for (const p of pages()) {
    assert.ok(!p.body.includes('dl-today'), `${p.path}: no today marker in static HTML`);
    for (const k of PAID_ODDS_FIELDS) assert.ok(!p.body.includes(`"${k}"`) && !p.body.includes(`>${k}<`), `${p.path}: paid field ${k}`);
    assert.ok(!/\[object Object\]|>undefined<|>null</.test(p.body), `${p.path}: no rendering leaks`);
  }
});

test('every draw cite has an agency web address (data/western/draw-sources.json, or printed in the cite itself)', { skip: skipData }, () => {
  for (const st of drawStates()) {
    const filesOf = sourceFiles(st.slug);
    for (const f of citedFiles(st.draws)) assert.match(String(filesOf[f] && filesOf[f].url), /^https?:\/\/\S+$/, `${st.slug}: ${f}`);
  }
});

test('ICS files validate, every event has a published date and an agency source', { skip: skipData }, () => {
  const out = files();
  const states = drawStates();
  assert.deepEqual(out.map((f) => f.path).sort(), [...states.map((s) => `deadlines/${s.slug}.ics`), 'deadlines/oregon.ics', 'deadlines/all.ics'].sort());
  const or = events(parseIcs(out.find((x) => x.path === 'deadlines/oregon.ics').content));
  assert.equal(or.length, 4, 'ODFW’s table: two deadlines and two results days');
  assert.ok(or.every((e) => /^OREGON|^Oregon: /i.test(e.SUMMARY) && /Source: https:\/\/myodfw\.com\//.test(e.DESCRIPTION)));
  let sum = or.length;
  for (const st of states) {
    const f = out.find((x) => x.path === `deadlines/${st.slug}.ics`);
    const ev = events(parseIcs(f.content));
    sum += ev.length;
    assert.equal(new Set(ev.map((e) => e.UID)).size, ev.length, `${st.slug}: UIDs unique`);
    const anchors = drawAnchors(st.draws);
    const byAnchor = new Map(anchors.map((a, i) => [a, st.draws[i]]));
    // Independent read: every ISO date written anywhere in the record (except calendar_position, which is the app's
    // placement of a month-only date, not a published date).
    const isoIn = (rec) => {
      const { calendar_position, ...rest } = rec;
      // Not dates for a hunter: the day a page was read, how a date was worked out, and season tables.
      for (const k of Object.keys(rest)) if (/^season_\d+_statewide$/.test(k)) delete rest[k];
      const kept = JSON.stringify(rest, (k, v) => (k === 'date_read' || k === 'worked_out' ? undefined : v));
      return new Set(kept.match(/(?<=")\d{4}-\d{2}-\d{2}(?=")/g) || []);
    };
    const covered = new Map();
    for (const e of ev) {
      for (const k of ['UID', 'DTSTAMP', 'DTSTART', 'DTEND', 'SUMMARY', 'DESCRIPTION']) assert.ok(e[k], `${st.slug}: event has ${k}`);
      assert.match(e.DTSTART, /^\d{8}$/);
      assert.equal(e.DTSTART_PARAMS, 'DTSTART;VALUE=DATE');
      const iso = `${e.DTSTART.slice(0, 4)}-${e.DTSTART.slice(4, 6)}-${e.DTSTART.slice(6)}`;
      assert.ok(!Number.isNaN(Date.parse(iso)), `${st.slug}: real date ${iso}`);
      const desc = unescape(e.DESCRIPTION);
      assert.match(desc, /Source: https?:\/\/\S+/, `${st.slug}: event cites the agency source: ${e.SUMMARY}`);
      const anchor = desc.match(/\/draws\/#(d-[\w-]+)/)[1];
      const rec = byAnchor.get(anchor);
      assert.ok(rec, `${st.slug}: event points at a draw record`);
      assert.ok(isoIn(rec).has(iso), `${st.slug} ${rec.draw_id}: ${iso} is a date the record publishes`);
      if (!covered.has(anchor)) covered.set(anchor, new Set());
      covered.get(anchor).add(iso);
    }
    // And the other way: every published date of every record is in the file (unless it only repeats, as "last
    // published", a date another record of the state already has as its own).
    const ownDates = new Set(stateEvents(st).filter((e) => !e.lastPublished).map((e) => e.date));
    st.draws.forEach((rec, i) => {
      for (const iso of isoIn(rec)) {
        const has = covered.get(anchors[i]) && covered.get(anchors[i]).has(iso);
        const lpOnly = drawDates(rec).filter((d) => d.date === iso).every((d) => d.lastPublished);
        assert.ok(has || (lpOnly && ownDates.has(iso)), `${st.slug} ${rec.draw_id}: published date ${iso} has an event`);
      }
    });
  }
  const allEv = events(parseIcs(out.find((x) => x.path === 'deadlines/all.ics').content));
  assert.equal(allEv.length, sum, 'all.ics holds every state event');
  assert.equal(new Set(allEv.map((e) => e.UID)).size, allEv.length, 'all.ics UIDs unique');
});

test('no event comes from calendar_position or from a record without a date', { skip: skipData }, () => {
  for (const st of drawStates())
    for (const rec of st.draws)
      for (const d of drawDates(rec)) {
        assert.match(d.date, ISO);
        assert.ok(!d.path.includes('calendar_position'), `${st.slug} ${rec.draw_id}: ${d.path}`);
      }
});

test('Oregon’s app lines never get a calendar date; its draw days come from ODFW’s booklet', () => {
  assert.deepEqual(oregonEvents().map((e) => e.date), ['2027-02-10', '2027-02-20', '2027-05-15', '2027-06-12']);
  for (const r of oregonRows()) {
    assert.ok(r.text && r.title);
    assert.ok(!/\b20\d\d\b/.test(r.text), 'the app prints no year (if it ever does, give Oregon real events)');
  }
});

test('state draws page: the calendar button counts the events its .ics file holds', { skip: skipData }, () => {
  const byPath = new Map(pages().map((p) => [p.path, p]));
  for (const st of drawStates()) {
    const p = byPath.get(`${st.slug}/draws/`);
    if (!p) continue;
    const m = p.body.match(/\(\.ics, ([\d,]+) dates\)/);
    assert.ok(m, `${st.slug}: calendar button with a count`);
    assert.equal(Number(m[1].replace(/,/g, '')), stateEvents(st).length, `${st.slug}: button count = events in ${st.slug}.ics`);
  }
});

test('/deadlines/ shows an undated date field by its agency words, as the state draws page does (CO fall turkey licenses)', { skip: skipData }, () => {
  const html = pages().find((p) => p.path === 'deadlines/').body;
  const co = drawStates().find((s) => s.slug === 'colorado');
  const rec = co && co.draws.find((d) => d.draw_id === 'CO-TURKEY-FALL-2027');
  assert.ok(rec && rec.licenses_by && !rec.licenses_by.date, 'source: licenses_by has no date, only CPW text');
  const words = rec.licenses_by.text.replace(/&/g, '&amp;').replace(/'/g, '&#39;').slice(0, 50);
  assert.ok(html.includes(words), '/deadlines/ carries the note');
  const row = html.split('<tr class="dl-row"').find((r) => r.includes(words));
  assert.match(row, /Licenses issued: /);
});

test('New Mexico: the site writes the agency by the profile’s current name', { skip: skipData }, () => {
  const nm = drawStates().find((s) => s.slug === 'new-mexico');
  assert.equal(nm.agency, 'New Mexico Department of Wildlife');
  assert.equal(nm.agencyShort, 'NMDOW');
  const p = pages().find((x) => x.path === 'new-mexico/draws/');
  assert.ok(!p.description.includes('Game and Fish'), 'meta description');
  // Outside quoted agency text (data-verbatim / <q>), the old name is not written.
  const own = p.body.replace(/<q[^>]*>[\s\S]*?<\/q>/g, '').replace(/<[^>]+data-verbatim[^>]*>[^<]*<\/[^>]+>/g, '');
  assert.ok(!own.includes('Department of Game and Fish'), 'page text');
});

test('windows for the cards and timeline: published dates of the record, none worked out by us or from a past season', { skip: skipData }, () => {
  let n = 0;
  for (const st of drawStates()) {
    const byAnchor = new Map(drawAnchors(st.draws).map((a, i) => [a, st.draws[i]]));
    for (const w of windows(st, '2026-06-01')) {
      n++;
      const own = drawDates(byAnchor.get(w.a)).filter((d) => !d.lastPublished && !d.notes.some((x) => /worked out by HuntPlan/i.test(x)));
      for (const [k, path] of [['o', 'apply_open'], ['c', 'apply_close'], ['x', 'results'], ['b', 'buy_by']])
        if (w[k]) assert.ok(own.some((d) => d.path === path && d.date === w[k]), `${st.slug} ${w.a} ${path}`);
    }
  }
  assert.ok(n > 0);
});

const W = (x) => ({ s: 'utah', n: 'Utah', t: 'Draw', k: 'draw', r: 'Residents', rc: 'R', sp: ['elk'], a: 'd-1', ...x });

test('today is the agency’s own day, not the visitor’s', () => {
  const now = new Date('2026-12-30T06:30:00Z');
  assert.equal(D.todayIn('utah', now), '2026-12-29');
  assert.equal(D.todayIn('alaska', now), '2026-12-29');
  assert.equal(D.todayIn('utah', new Date('2026-12-30T07:00:00Z')), '2026-12-30');
  assert.equal(D.todayIn('california', new Date('2026-12-30T07:30:00Z')), '2026-12-29');
});

test('views: the deadline day still counts, a closed window drops out, open needs both dates', () => {
  const on = () => '2026-12-29';
  const wins = [W({ a: 'today', o: '2026-12-15', c: '2026-12-29' }), W({ a: 'gone', o: '2026-12-01', c: '2026-12-28', x: '2027-01-07' }), W({ a: 'noopen', c: '2027-01-10' }), W({ a: 'soon', o: '2027-01-02', c: '2027-02-02' })];
  const ids = (v) => D.pick(v, wins, on).map((w) => w.a);
  assert.deepEqual(ids('closing'), ['today', 'noopen', 'soon']);
  assert.deepEqual(ids('open'), ['today']);
  assert.deepEqual(ids('opening'), ['soon']);
  assert.deepEqual(ids('results'), ['gone']);
  const html = D.cards('closing', D.pick('closing', wins, on), { todayOf: on });
  assert.match(html, /Last day/);
  assert.match(html, /12 days left/);
  assert.match(html, /No opening date printed/);
  assert.ok(!/left|Last day/.test(D.cards('closing', wins.slice(0, 1))), 'the build prints no days left');
});

test('timeline: same dates share a bar, no opening date gives a mark and no bar, sales are left out', () => {
  const wins = [W({ o: '2027-01-02', c: '2027-02-02' }), W({ o: '2027-01-02', c: '2027-02-02' }), W({ s: 'nevada', n: 'Nevada', c: '2027-01-25' }), W({ k: 'over the counter', o: '2026-12-01', c: '2027-03-01' })];
  const t = D.timeline(wins, { from: '2026-12-24' });
  assert.equal(t.rows, 2);
  assert.match(t.html, /and 1 more with the same dates/);
  assert.equal((t.html.match(/class="ss-bar/g) || []).length, 1);
  assert.equal((t.html.match(/class="dl-end/g) || []).length, 1);
  for (const [, l, w] of t.html.matchAll(/left:([\d.]+)%;width:([\d.]+)%/g)) assert.ok(+l >= 0 && +l + +w <= 100.02);
  assert.ok(!/Open now|days/.test(t.html), 'the build says nothing about today');
  assert.match(D.timeline([], { from: '2026-12-24' }).html, /No application window/);
});

test('clock text: as printed, and a missing zone is said', () => {
  assert.equal(D.clockText('8 p.m.', 'MT'), '8 p.m. MT');
  assert.equal(D.clockText('midnight', 'not printed (CDFW gives none)'), 'midnight (no time zone printed)');
  assert.equal(D.clockText(null, 'MT'), '');
});

test('month chart links only to months the list has', { skip: skipData }, () => {
  const html = pages().find((p) => p.path === 'deadlines/').body;
  const links = [...html.matchAll(/href="#(m-\d{4}-\d{2})"/g)].map((m) => m[1]);
  assert.ok(links.length);
  for (const id of links) assert.ok(html.includes(`id="${id}"`), id);
});

test('the day a price was read and the season tables are never calendar events', { skip: skipData }, () => {
  const states = drawStates();
  const mt = states.find((s) => s.slug === 'montana');
  assert.match(JSON.stringify(mt.draws), /"date_read":"\d{4}-/, 'the records still hold such days');
  for (const st of states) for (const e of stateEvents(st)) assert.ok(!/date_read|_statewide|worked_out/.test(e.path), `${st.slug} ${e.path}`);
  const rec = { draw_id: 'X', apply_close: { date: '2027-06-01' }, fees: { a: { price_source: [{ file: 'f', date_read: '2026-12-24' }] } }, season_1_statewide: [{ open: '2026-10-01', close: '2026-11-30' }] };
  assert.deepEqual(drawDates(rec).map((d) => d.path), ['apply_close']);
});

test('the deadlines page links to the calendar', { skip: skipData }, () => {
  const page = pages().find((p) => p.path === 'deadlines/');
  assert.ok(page.body.includes('<a class="btn btn-sm btn-ghost btn-ghost-dark" href="/calendar/">See these dates on a calendar</a>'));
});
