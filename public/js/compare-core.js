// The logic of /compare/ with no DOM and no fetch (tests/compare.test.mjs): links, hunt numbers, the shared season axis,
// cost parts and named comparisons. Dates and prices are the agencies' own; nothing here estimates.
import { oregonRanges } from './calendar-core.js';
import { isoRanges, parseWesternSavedId, windowRanges } from './finder-core.js';
import { pointsKey } from './finder-fit.js';
import { licenseLabel, sharedBalance } from './point-types.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const cents = (n) => Math.round(n * 100) / 100;
/** The URL form of a hunt number (src/western-slugs.mjs codeSlug), also the key of a hunt in costs.json. */
export const codeKey = (v) => String(v ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/* --------------------------------------------------------------- links -- */

const APP = ['oregon', 'idaho'];
/**
 * The hunts of a link: ?h=montana/410-21,idaho/1001 or the older ?ids=w:montana:410-21,idaho-2026-1001.
 * → [{ id, state, code }], each hunt once, at most `max`. A link holds no year: `id` is null until the state's list is read.
 */
export function picksFrom(search, slugs, max = 4) {
  const q = new URLSearchParams(search);
  const out = [];
  const add = (x) => { if (x && slugs.includes(x.state) && x.code && x.code.length <= 80 && !out.some((y) => y.state === x.state && y.code === x.code)) out.push(x); };
  for (const part of (q.get('h') || '').split(',')) {
    const m = /^([a-z-]+)\/(.+)$/.exec(part.trim());
    if (!m) continue;
    const code = codeKey(m[2]);
    add({ id: APP.includes(m[1]) ? null : `w:${m[1]}:${code}`, state: m[1], code });
  }
  for (const id of (q.get('ids') || '').split(',').map((s) => s.trim()).filter(Boolean)) add(refOf(id));
  return out.slice(0, max);
}
/** { id, state, code, year } of a saved-hunt id, or null. */
export function refOf(id) {
  const w = parseWesternSavedId(id);
  if (w) return { id, state: w.state, code: w.code };
  const m = /^(oregon|idaho)-(\d{4})-([a-z0-9-]+)$/i.exec(String(id || ''));
  return m ? { id, state: m[1].toLowerCase(), code: codeKey(m[3]), year: Number(m[2]) } : null;
}

/* -------------------------------------------------------- hunt numbers -- */

const squash = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
/**
 * Hunts for what was typed. codes = { <slug>: [[code, number, name, species]] }. An exact number comes first, every state
 * that has it (the hunter picks); else numbers that start with it. Words are looked for in hunt names from 3 letters on.
 * → { exact, rows: [{ state, code, number, name, species }], more }
 */
export function findHunts(codes, text, { state = '', limit = 12 } = {}) {
  const want = squash(text);
  const words = String(text || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!want) return { exact: false, rows: [], more: 0 };
  const exact = [];
  const near = [];
  const named = [];
  for (const [slug, list] of Object.entries(codes)) {
    if (state && slug !== state) continue;
    for (const [code, number, name, species] of list) {
      const row = { state: slug, code, number, name, species };
      const n = squash(number);
      if (n === want || squash(code) === want) exact.push(row);
      else if (n.startsWith(want)) near.push(row);
      else if (String(text).trim().length > 2 && words.every((w) => `${number} ${name} ${species}`.toLowerCase().includes(w))) named.push(row);
    }
  }
  const rows = exact.length ? exact : [...near.sort((a, b) => a.number.length - b.number.length || a.number.localeCompare(b.number)), ...named];
  return { exact: exact.length > 0, rows: rows.slice(0, limit), more: Math.max(0, rows.length - limit) };
}

/* ------------------------------------------------------------- seasons -- */

const DAY = 86400000;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const at = (day) => new Date(day * DAY);
export const dayText = (day) => { const d = at(day); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
export const rangeText = (r, year = false) => `${dayText(r.start)}${year && at(r.start).getUTCFullYear() !== at(r.end).getUTCFullYear() ? `, ${at(r.start).getUTCFullYear()}` : ''}${r.end === r.start ? '' : ` – ${dayText(r.end)}`}${year ? `, ${at(r.end).getUTCFullYear()}` : ''}`;

/** A hunt's printed seasons as day ranges. Oregon prints a year only beside a date outside the list's own year. */
export function seasonRanges(F) {
  if (!F) return [];
  const listed = windowRanges(F.raw && F.raw.details);
  if (listed) return listed;
  if (F.slug === 'oregon') return oregonRanges((F.raw.details || {}).seasonDatesText, Number(F.year));
  // Dates listed one by one say more than their first and last day, which would draw a closed gap as open.
  const dated = isoRanges((F.raw && F.raw.details && F.raw.details.seasonDates) || []);
  return dated.length ? dated : F.ranges;
}
/** Overlapping or touching ranges joined, in order. */
export function joined(ranges) {
  const out = [];
  for (const r of [...ranges].filter((x) => x.end >= x.start).sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end + 1) last.end = Math.max(last.end, r.end); else out.push({ start: r.start, end: r.end });
  }
  return out;
}
/** Days when two or more of the lists are open: [{ start, end, who: [index] }]. */
export function overlaps(lists) {
  const sets = lists.map(joined);
  const cuts = [...new Set(sets.flat().flatMap((r) => [r.start, r.end + 1]))].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < cuts.length - 1; i += 1) {
    const who = sets.flatMap((s, k) => (s.some((r) => r.start <= cuts[i] && r.end >= cuts[i]) ? [k] : []));
    if (who.length < 2) continue;
    const last = out[out.length - 1];
    if (last && last.end + 1 === cuts[i] && last.who.join() === who.join()) last.end = cuts[i + 1] - 1;
    else out.push({ start: cuts[i], end: cuts[i + 1] - 1, who });
  }
  return out;
}
const r2 = (n) => Math.round(n * 100) / 100;
/**
 * One real calendar for every hunt: whole months from the first opening to the last closing. null when no hunt has dates.
 * → { months: [{ left, width, label, year }], rows: [[{ left, width, start, end }]], shared: [{ left, width, start, end, who }] }
 */
export function timeline(lists) {
  const all = lists.flat().filter((r) => r.end >= r.start);
  if (!all.length) return null;
  const a = at(Math.min(...all.map((r) => r.start)));
  const b = at(Math.max(...all.map((r) => r.end)));
  const from = Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), 1) / DAY;
  const to = Date.UTC(b.getUTCFullYear(), b.getUTCMonth() + 1, 1) / DAY;
  const place = (r) => ({ left: r2(((r.start - from) / (to - from)) * 100), width: r2(((r.end - r.start + 1) / (to - from)) * 100), start: r.start, end: r.end });
  const months = [];
  for (let y = a.getUTCFullYear(), m = a.getUTCMonth(); Date.UTC(y, m, 1) / DAY < to; m += 1) {
    const d = new Date(Date.UTC(y, m, 1));
    months.push({ ...place({ start: d / DAY, end: Date.UTC(y, m + 1, 1) / DAY - 1 }), label: MON[d.getUTCMonth()], year: d.getUTCFullYear() });
  }
  return { months, rows: lists.map((l) => joined(l).map(place)), shared: overlaps(lists).map((o) => ({ ...place(o), who: o.who })) };
}

/* --------------------------------------------------------------- costs -- */

/** The parts of a cost bar, in the order drawn: what happens to that money. They add up to the prices listed. */
export const COST_PARTS = [
  ['lost', 'Paid up front, not refunded'],
  ['back', 'Paid up front, refunded if not drawn'],
  ['ask', 'Paid up front, refund not stated'],
  ['kept', 'Bought outright (no drawing)'],
  ['drawn', 'Paid only if you draw'],
  ['late', 'When it is charged isn’t recorded'],
];
/** Which part one fee line belongs to. `drawn`: does its hunt have a drawing. */
export function costPart(line, drawn = true) {
  if (line.when === 'only if drawn') return drawn ? 'drawn' : 'kept';
  if (line.when !== 'with application' && line.when !== 'at purchase') return 'late';
  if (!drawn) return 'kept';
  return line.refundable === false ? 'lost' : line.refundable === true ? 'back' : 'ask';
}
/** [{ key, label, amount, names }] for fee lines not already held and with a price. */
export function costParts(lines, drawnOf = (l) => l.drawn) {
  const pay = lines.filter((l) => !l.owned && isNum(l.amount) && l.amount > 0);
  return COST_PARTS.map(([key, label]) => {
    const mine = pay.filter((l) => costPart(l, drawnOf(l)) === key);
    return { key, label, amount: cents(mine.reduce((n, l) => n + l.amount, 0)), names: [...new Set(mine.map((l) => l.name))] };
  }).filter((p) => p.amount > 0);
}

/* -------------------------------------------------------------- points -- */

/** The point boxes the picked hunts need: each state's own system once. picks: [{ slug, state, sys }] (finder-fit systemOf). */
export function pointBoxes(picks) {
  const out = new Map();
  for (const p of picks) if (p.sys && !out.has(p.sys.key)) out.set(p.sys.key, { key: p.sys.key, slug: p.slug, state: p.state, name: p.sys.name || 'points', species: licenseLabel(p.sys.id, p.sys.species) || p.sys.species || (sharedBalance(p.sys.id) || {}).label || '' });
  return [...out.values()];
}
/** What the hunter holds for a box: the box's own number, else the one kept for the whole system. */
export function heldIn(held, sys, F = {}) {
  const st = sys.key.slice(0, 2);
  const v = held[sys.key] ?? held[pointsKey(st, sys.id)] ?? (sys.of ? held[pointsKey(st, sys.of, F.species)] ?? held[pointsKey(st, sys.of, F.group)] ?? held[pointsKey(st, sys.of)] : undefined);
  return v === undefined || v === null ? '' : String(v);
}

/** The agency's table by points as [{ label, pct, mine }], from a Pro finder row's pools (finder-core.js) or the app's labels. */
export function levelRows(pool, points, levelOf) {
  return ((pool && pool.lv) || []).map((r) => {
    const l = levelOf(r);
    if (!l) return null;
    const [, , , printed, applied, drew, pub] = r;
    const pct = isNum(pub) ? pub : isNum(applied) && applied > 0 && isNum(drew) ? Math.round((drew / applied) * 1000) / 10 : null;
    // “< 20” covers everyone under 20, so it sorts by its top, and it is only the hunter's line when no line names their points.
    const under = !('exact' in l) && !(l.min > 0) && Number.isFinite(l.max);
    const lo = 'exact' in l ? l.exact : under ? l.max - (l.max_exclusive ? 0.5 : 0) : l.min;
    const mine = isNum(points) && ('exact' in l ? l.exact === points : points >= l.min && (l.max_exclusive ? points < l.max : points <= l.max));
    return { label: 'exact' in l ? String(l.exact) : String(printed || `${l.min}+`), order: Number.isFinite(lo) ? lo : -1, pct, applied: isNum(applied) ? applied : null, mine };
  }).filter((r) => r && (r.pct !== null || r.applied !== null)).sort((a, b) => a.order - b.order)
    .map((r, i, all) => { const mine = all.filter((x) => x.mine); const one = mine.find((x) => x.label === String(points)) || mine[0]; return r.mine && r !== one ? { ...r, mine: false } : r; });
}

/* -------------------------------------------------- named comparisons -- */

export const NAMED_KEY = 'hp.comparisons';
export const NAMED_MAX = 20;
export function readNamed(text) {
  let v;
  try { v = JSON.parse(text || '[]'); } catch { return []; }
  return (Array.isArray(v) ? v : []).filter((x) => x && typeof x.name === 'string' && x.name && Array.isArray(x.hunts)).slice(0, NAMED_MAX)
    .map((x) => ({ name: x.name.slice(0, 60), hunts: x.hunts.filter((h) => typeof h === 'string').slice(0, 4), saved: x.saved || null }));
}
/** The list with one comparison saved (the same name is replaced), newest first. */
export function withNamed(list, name, hunts, saved) {
  const n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!n || !hunts.length) return list;
  return [{ name: n, hunts, saved }, ...list.filter((x) => x.name.toLowerCase() !== n.toLowerCase())].slice(0, NAMED_MAX);
}
