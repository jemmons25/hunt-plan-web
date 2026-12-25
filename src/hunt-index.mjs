// The hunt index: one short public line for every hunt, kept in git (data/registry/hunts/<slug>.json), so that two
// versions of the data can be compared and last year's list is never lost. Built from the synced data by
// scripts/data-diff.mjs --write. Free facts only: no odds, applicants, points or harvest.
//
//   indexState(slug)      → { slug, commit, years: ["2026", …], count, fees: {…}, draws: {…}, hunts: Row[] } or null
//   diffState(base, head) → what was added, removed and changed, and what looks wrong
//
// Row: { c: code, id: agency number, sp: species, u: units, n: name, y: year, k: kind, w: weapon, b: bag limit,
//   s: [[open, close]], t: [total, resident, nonresident] | "Unlimited" | null, cur: false for an earlier list }
// fees:  { <cost id>: { n: name, r: residency, a: amount, y: license year } }
// draws: { <draw id>: { n: name, y: season year, o: opens, c: closes, r: results } }

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CROSS_STATE_SLUGS, WESTERN_SLUGS, codeSlug } from './western-slugs.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
export const INDEX_SLUGS = Object.freeze([...CROSS_STATE_SLUGS, 'oregon'].sort());
const readJson = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null);
const list = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);
const cut = (s, n) => (s == null ? null : String(s).replace(/\s+/g, ' ').trim().slice(0, n) || null);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const day = (v) => (v && typeof v === 'object' ? v.date || null : typeof v === 'string' ? v : null);

/** A western hunt (.cache/western hunts.pub.json) as a row. */
export function westernRow(h) {
  const t = [num(h.tags_total), num(h.tags_resident), num(h.tags_nonresident)];
  const row = {
    c: h.code, id: h.hunt_id ?? null, sp: h.species ?? null, u: list(h.units).map(String), n: cut(h.name, 90), y: h.year ?? null, k: h.kind ?? null,
    w: cut(h.weapon, 80), b: cut(h.bag_limit, 90), s: list(h.season_dates).map((d) => [d.open || null, d.close || null]),
    t: t.some((x) => x !== null) ? t : h.tags_basis === 'by_line' ? 'by line' : h.tags_as_printed || null,
  };
  if (h.current === false) row.cur = false;
  return row;
}

/** An Oregon or Idaho hunt (data/states) as a row. */
export function appRow(h) {
  const d = h.details || {};
  const text = d.seasonDatesText && d.seasonDatesText !== 'N/A' ? cut(d.seasonDatesText, 90) : null;
  return {
    c: codeSlug(h.huntCode), id: String(h.huntCode), sp: h.species ?? null, u: list(h.units).map(String), n: cut(h.name, 90), y: h.year, k: d.isGeneral === true ? 'general' : 'draw',
    w: cut(h.weapon, 80), b: cut(h.bagLimit, 90), s: h.seasonStart || h.seasonEnd ? [[h.seasonStart, h.seasonEnd]] : text ? [[text, null]] : [],
    t: num(h.tags) === null ? null : [h.tags, null, null],
  };
}

export function feeRows(costs) {
  const out = {};
  list(costs).forEach((c) => {
    const base = c.cost_id || codeSlug([c.residency, c.item, c.species, c.agency_name || c.name, c.price_option].filter(Boolean).join(' '));
    let id = base;
    for (let i = 2; out[id]; i += 1) id = `${base}-${i}`;
    out[id] = { n: cut(c.name || c.agency_name || c.item, 80), r: c.residency ?? null, a: num(c.amount), y: c.license_year ?? c.season_year ?? null };
  });
  return out;
}

export function drawRows(records) {
  const out = {};
  for (const d of list(records)) out[d.draw_id] = { n: cut(d.name, 90), y: d.season_year ?? null, o: day(d.apply_open), c: day(d.apply_close), r: day(d.results) };
  return out;
}

const cacheDir = () => resolve(process.env.HUNTPLAN_WESTERN_CACHE || join(ROOT, '.cache', 'western'));

/** The index of one state from the data in this checkout, or null when its data is not here. */
export function indexState(slug, { cache = cacheDir(), root = ROOT } = {}) {
  let hunts = null;
  let commit = null;
  if (WESTERN_SLUGS.includes(slug)) {
    const doc = readJson(join(cache, slug, 'hunts.pub.json'));
    if (!doc) return null;
    hunts = doc.hunts.map(westernRow);
  } else {
    const idx = [2030, 2029, 2028, 2027, 2026, 2025].map((y) => readJson(join(root, 'data', 'states', slug, `${y}.json`))).find(Boolean);
    if (!idx) return null;
    hunts = idx.hunts.map(appRow);
    commit = (idx.origin && idx.origin.commit) || null;
  }
  const meta = readJson(join(cache, slug, 'meta.json'));
  const planner = readJson(join(cache, slug, 'planner.pub.json'));
  const draws = readJson(join(cache, slug, 'draws.json'));
  hunts.sort((a, b) => (a.c < b.c ? -1 : a.c > b.c ? 1 : 0));
  return {
    slug, commit: commit || (meta && meta.app && meta.app.commit) || null, years: [...new Set(hunts.map((h) => String(h.y)))].sort(), count: hunts.length,
    fees: feeRows(planner && planner.costs), draws: drawRows(draws && (draws.records || draws)), hunts,
  };
}

/** One hunt a line, so a git diff of the file reads like a list of changed hunts. */
export function indexText(x) {
  const { hunts, fees, draws, ...head } = x;
  const block = (o) => (Object.keys(o).length ? `{\n${Object.entries(o).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n}` : '{}');
  return `${JSON.stringify(head).slice(0, -1)},\n"fees": ${block(fees)},\n"draws": ${block(draws)},\n"hunts": [\n${hunts.map((h) => JSON.stringify(h)).join(',\n')}\n]}\n`;
}

/* -------------------------------------------------------------------- compare -- */

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const FIELDS = { s: 'season', t: 'tags', w: 'weapon', b: 'bag limit', u: 'units', sp: 'species', n: 'name', k: 'type', y: 'year', cur: 'on the current list' };
export const seasonText = (s) => (s && s.length ? s.map(([o, c]) => [o, c].filter(Boolean).join(' to ')).join('; ') : 'none');
export const tagsText = (t) => (t == null ? 'not published' : Array.isArray(t) ? [t[0] ?? '', t[1] != null || t[2] != null ? `(R ${t[1] ?? '–'}, NR ${t[2] ?? '–'})` : ''].filter((x) => x !== '').join(' ') : String(t));
const show = (k, v) => (k === 's' ? seasonText(v) : k === 't' ? tagsText(v) : k === 'cur' ? (v === false ? 'no' : 'yes') : Array.isArray(v) ? v.join(', ') : v == null ? 'none' : String(v));
const total = (t) => (Array.isArray(t) ? t[0] ?? (t[1] != null || t[2] != null ? (t[1] || 0) + (t[2] || 0) : null) : null);
const DAY = 86400000;
const open1 = (h) => Date.parse(h.s && h.s[0] && /^\d{4}-/.test(h.s[0][0] || '') ? h.s[0][0] : '') || null;

export const MAX_LOSS = 0.3;

/**
 * { slug, before, after, added, removed, changed: [{ row, was, fields }], reused, duplicates, jumps, fees, draws, corrupt }.
 * reused: an agency number that now belongs to another species or other units ("same number, different hunt").
 * jumps:  a change that is more often a reading mistake than a decision. corrupt: reasons to stop the sync.
 */
export function diffState(base, head) {
  const slug = (head || base).slug;
  const out = { slug, before: base ? base.count : 0, after: head ? head.count : 0, added: [], removed: [], changed: [], reused: [], duplicates: [], jumps: [], fees: [], draws: [], corrupt: [] };
  if (!head || !head.hunts.length) {
    if (base && base.count) out.corrupt.push(`All ${base.count} hunts are gone`);
    return out;
  }
  const seen = new Set();
  for (const h of head.hunts) {
    if (seen.has(h.c)) out.duplicates.push(h);
    seen.add(h.c);
  }
  if (out.duplicates.length) out.corrupt.push(`${out.duplicates.length} hunt code(s) used twice: ${out.duplicates.slice(0, 5).map((h) => h.c).join(', ')}`);
  if (!base) return { ...out, added: [], first: true };
  const was = new Map(base.hunts.map((h) => [h.c, h]));
  const now = new Map(head.hunts.map((h) => [h.c, h]));
  out.added = head.hunts.filter((h) => !was.has(h.c));
  out.removed = base.hunts.filter((h) => !now.has(h.c));
  const lost = base.count - head.count;
  if (base.count && lost / base.count > MAX_LOSS) out.corrupt.push(`Hunts fell from ${base.count} to ${head.count} (${Math.round((lost / base.count) * 100)}% fewer)`);

  // The same agency number on another animal or in units that do not overlap at all.
  const byId = (hunts) => {
    const m = new Map();
    for (const h of hunts) if (h.id != null && h.cur !== false) m.set(String(h.id), [...(m.get(String(h.id)) || []), h]);
    return m;
  };
  const oldIds = byId(base.hunts);
  for (const [id, rows] of byId(head.hunts)) {
    const old = oldIds.get(id);
    if (!old) continue;
    const sp = (l) => new Set(l.map((h) => String(h.sp || '').toLowerCase()));
    const un = (l) => new Set(l.flatMap((h) => h.u));
    const apart = (a, b) => a.size && b.size && ![...a].some((x) => b.has(x));
    const why = apart(sp(old), sp(rows)) ? 'species' : apart(un(old), un(rows)) ? 'units' : null;
    if (why) out.reused.push({ id, why, was: old[0], row: rows[0] });
  }

  for (const [c, h] of now) {
    const o = was.get(c);
    if (!o) continue;
    const fields = Object.keys(FIELDS).filter((k) => !same(o[k], h[k])).map((k) => ({ k, field: FIELDS[k], was: show(k, o[k]), now: show(k, h[k]) }));
    if (!fields.length) continue;
    out.changed.push({ row: h, was: o, fields });
    const a = total(o.t);
    const b = total(h.t);
    if (a !== null && h.t === null) out.jumps.push({ row: h, why: `Tag number disappeared (was ${tagsText(o.t)})` });
    else if (a !== null && b !== null && a !== b && (b === 0 || (Math.abs(a - b) >= 50 && (Math.max(a, b) / Math.max(1, Math.min(a, b))) >= 3))) out.jumps.push({ row: h, why: `Tags went from ${a} to ${b}` });
    if (o.s.length && !h.s.length) out.jumps.push({ row: h, why: 'Season dates disappeared' });
    const d1 = open1(o);
    const d2 = open1(h);
    if (d1 && d2) {
      const shift = Math.abs((d2 - d1) / DAY - Math.round((d2 - d1) / DAY / 365.25) * 365.25);
      if (shift > 60) out.jumps.push({ row: h, why: `Season start moved about ${Math.round(shift)} days (${seasonText(o.s)} to ${seasonText(h.s)})` });
    }
  }
  const emptied = (k) => base.hunts.filter((o) => { const h = now.get(o.c); const full = (x) => x != null && x.length !== 0; return h && full(o[k]) && !full(h[k]); }).length;
  for (const [k, w] of [['s', 'season dates'], ['t', 'tag numbers']]) {
    const had = base.hunts.filter((o) => now.has(o.c) && o[k] != null && o[k].length !== 0).length;
    const gone = emptied(k);
    if (had >= 20 && gone / had > MAX_LOSS) out.corrupt.push(`${gone} of ${had} hunts lost their ${w}`);
  }

  for (const id of new Set([...Object.keys(base.fees), ...Object.keys(head.fees)])) {
    const o = base.fees[id];
    const h = head.fees[id];
    if (o && h && o.a === h.a && o.y === h.y) continue;
    out.fees.push({ id, name: (h || o).n, residency: (h || o).r, was: o ? o.a : undefined, now: h ? h.a : undefined });
    if (o && h && o.a > 0 && h.a !== null && (h.a / o.a >= 2 || h.a / o.a <= 0.5)) out.jumps.push({ row: null, why: `Fee ${(h.n || id)} (${h.r}) went from $${o.a} to $${h.a}` });
    if (o && h && o.a !== null && h.a === null) out.jumps.push({ row: null, why: `Fee ${(h.n || id)} (${h.r}) lost its amount (was $${o.a})` });
  }
  for (const id of new Set([...Object.keys(base.draws), ...Object.keys(head.draws)])) {
    const o = base.draws[id];
    const h = head.draws[id];
    if (same(o, h)) continue;
    out.draws.push({ id, name: (h || o).n, was: o ? [o.o, o.c, o.r] : undefined, now: h ? [h.o, h.c, h.r] : undefined });
    if (o && h && o.c && !h.c) out.jumps.push({ row: null, why: `Deadline of ${h.n || id} disappeared (was ${o.c})` });
  }
  return out;
}

export const diffEmpty = (d) => !['added', 'removed', 'changed', 'reused', 'duplicates', 'fees', 'draws', 'corrupt'].some((k) => d[k].length);

/**
 * Last year's rows, kept for good: rows that left the list or were replaced by a newer year, added to what is already
 * kept. `kept` = { slug, year, hunts: [{ ...Row, until }] }. Nothing in it is ever changed or removed.
 */
export function archiveRows(base, head, archives, today) {
  const out = new Map();
  if (!base) return out;
  const now = new Map(((head && head.hunts) || []).map((h) => [h.c, h]));
  for (const h of base.hunts) {
    const n = now.get(h.c);
    if (n && String(n.y) === String(h.y)) continue;
    const y = String(h.y);
    if (!out.has(y)) out.set(y, { slug: base.slug, year: y, hunts: [...((archives.get(y) || {}).hunts || [])] });
    const a = out.get(y).hunts;
    const bare = ({ until, ...r }) => JSON.stringify(r);
    if (!a.some((x) => bare(x) === JSON.stringify(h))) a.push({ ...h, until: today });
  }
  return out;
}

const md = (s) => String(s ?? '').replace(/([\\`*_[\]<>|])/g, '\\$1').replace(/\s+/g, ' ').slice(0, 160);

export function diffMarkdown(diffs, { baseName = 'before', headName = 'now', max = 25 } = {}) {
  const L = ['## What changed in the hunt data', '', `${md(baseName)} → ${md(headName)}`, ''];
  const bad = diffs.filter((d) => d.corrupt.length);
  if (bad.length) L.push('### ⛔ Stop: this looks like a broken import', '', ...bad.flatMap((d) => d.corrupt.map((c) => `- **${d.slug}**: ${md(c)}`)), '');
  const live = diffs.filter((d) => !d.first && !diffEmpty(d));
  if (!live.length) L.push('No hunt, fee or deadline changed.', '');
  else {
    L.push('| State | Hunts before | Hunts now | Added | Removed | Changed | Same number, different hunt | Look twice | Fees | Deadlines |', '|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|');
    for (const d of live) L.push(`| ${d.slug} | ${d.before} | ${d.after} | ${d.added.length} | ${d.removed.length} | ${d.changed.length} | ${d.reused.length} | ${d.jumps.length} | ${d.fees.length} | ${d.draws.length} |`);
    L.push('');
  }
  const some = (title, rows) => {
    if (!rows.length) return;
    L.push(`<details><summary>${title} (${rows.length})</summary>`, '', ...rows.slice(0, max).map((r) => `- ${r}`));
    if (rows.length > max) L.push(`- … and ${rows.length - max} more in the JSON report`);
    L.push('', '</details>', '');
  };
  const name = (d, h) => `**${d.slug} ${md(h.id ?? h.c)}** ${md(h.sp)} ${md(h.n)}`;
  const all = (f) => live.flatMap(f);
  some('Same number, different hunt', all((d) => d.reused.map((x) => `**${d.slug} ${md(x.id)}**: was ${md(x.was.sp)}, units ${md(x.was.u.join(', '))}; now ${md(x.row.sp)}, units ${md(x.row.u.join(', '))}`)));
  some('Look twice: more often a reading mistake than a decision', all((d) => d.jumps.map((x) => `${x.row ? name(d, x.row) : `**${d.slug}**`}: ${md(x.why)}`)));
  some('Fees', all((d) => d.fees.map((x) => `**${d.slug}** ${md(x.name)} (${md(x.residency)}): ${x.was === undefined ? 'new' : x.was === null ? 'not published' : `$${x.was}`} → ${x.now === undefined ? 'removed' : x.now === null ? 'not published' : `$${x.now}`}`)));
  some('Deadlines', all((d) => d.draws.map((x) => `**${d.slug}** ${md(x.name)}: ${x.was ? x.was.map((v) => v || '–').join(' / ') : 'new'} → ${x.now ? x.now.map((v) => v || '–').join(' / ') : 'removed'} (opens / closes / results)`)));
  some('Removed hunts', all((d) => d.removed.map((h) => name(d, h))));
  some('Added hunts', all((d) => d.added.map((h) => `${name(d, h)}: ${md(seasonText(h.s))}, tags ${md(tagsText(h.t))}`)));
  some('Changed hunts', all((d) => d.changed.map((x) => `${name(d, x.row)}: ${x.fields.map((f) => `${f.field} ${md(f.was)} → ${md(f.now)}`).join('; ')}`)));
  return `${L.join('\n').trim()}\n`;
}
