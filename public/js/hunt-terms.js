// What the agency says about one hunt beyond its plain dates: more than one open window, words in place of dates, a
// cancelled hunt, a permit that isn't drawn, and the animal that is legal. Pure ES module: the build, the Pages Function
// and the browser read it. The optional fields sit on a hunt record or on its lines (`lines[]`):
//   season_windows [{ start, end, note? }], season_note, cancelled { text, source }, obtain { how, text, source }, legal_animal
const isBlank = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const linesOf = (h) => (h && Array.isArray(h.lines) ? h.lines.filter(Boolean) : []);
const own = (h, k) => (h && !isBlank(h[k]) ? h[k] : null);

/** A field of the hunt, or of its lines when every line has it. A hunt with one cancelled line of two isn't cancelled. */
export function term(h, field) {
  if (own(h, field)) return h[field];
  const lines = linesOf(h);
  return lines.length && lines.every((l) => own(l, field)) ? lines[0][field] : null;
}
const said = (v) => (v && typeof v === 'object' && !isBlank(v.text) ? v : typeof v === 'string' && v.trim() ? { text: v, source: null } : null);
export const cancelledOf = (h) => said(term(h, 'cancelled'));
const who = (o) => { const w = String((o && o.applies_to) || '').toLowerCase(); return /^non|^nr$/.test(w) ? 'NR' : /^res|^r$/.test(w) ? 'R' : null; };
/** How a permit is had when it isn't drawn. residency 'R' | 'NR': for that hunter; left out: only when it is so for everyone. */
export function obtainOf(h, residency = null) {
  const o = said(term(h, 'obtain'));
  const w = who(o);
  return o && (!w || w === residency) ? o : null;
}

/**
 * How a permit that isn't drawn is had: words (hunt page, compare), pill (lists), kind (the Hunt Explorer's hunt kind) and how
 * it counts there: 'otc' anyone can simply get it, 'special' only some can.
 */
export const OBTAIN = Object.freeze({
  landowner_permit: { words: 'From the landowner', pill: 'Landowner permit', kind: 'landowner permit', how: 'special' },
  first_come: { words: 'First come, first served', pill: 'First come, first served', kind: 'first come', how: 'otc' },
  registration: { words: 'By registration', pill: 'Registration hunt', kind: 'registration', how: 'otc' },
  cwmu: { words: 'From the CWMU operator', pill: 'CWMU permit', kind: 'cwmu permit', how: 'special' },
  offered: { words: 'Offered to hunters who drew another tag', pill: 'Offered after another draw', kind: 'offered after a draw', how: 'special' },
});
const OTHER_WAY = Object.freeze({ words: 'Not by a drawing', pill: 'Not by a drawing', kind: 'other permit', how: 'special' });
export const obtainWay = (o) => (o ? OBTAIN[o.how] || OTHER_WAY : null);
export const obtainWords = (o) => (o ? obtainWay(o).words : null);

/** The animal that is legal, in the agency's words: its own field, Washington's column, or Wyoming's license limitation. */
export function legalAnimal(h) {
  const v = own(h, 'legal_animal');
  if (v) return String(v).trim();
  const of = (l) => own(l, 'legal_animal') || own(l.extra, 'legal_animal')
    || [...new Set((l.season_dates || []).map((r) => own(r, 'limitations')).filter((x) => typeof x === 'string').map((x) => x.trim()))].join('; ') || null;
  const lines = linesOf(h);
  const all = [...new Set((lines.length ? lines : [h || {}]).map(of).filter((x) => typeof x === 'string').map((x) => x.trim()))];
  return all.length ? all.join('; ') : null;
}

/* ------------------------------------------------------------- seasons -- */

const window = (a, b, note) => (ISO.test(String(a)) && ISO.test(String(b)) && a <= b ? { start: a, end: b, note: isBlank(note) ? null : String(note) } : null);
const sortW = (list) => list.filter(Boolean).sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));

/** One printed row as the windows it really holds: a row that spans a closed gap becomes one row a window. */
function splitRow(r, windows) {
  const printed = Array.isArray(r.printed_ranges) ? sortW(r.printed_ranges.map((x) => (Array.isArray(x) ? window(x[0], x[1]) : x && window(x.start, x.end, x.note)))) : [];
  const list = printed.length > 1 ? printed : windows;
  // The row is one of the windows: it takes that window's own words ("Unit 22B").
  const same = isBlank(r.label) && list.find((w) => w.note && w.start === r.open && w.end === r.close);
  if (same) return [{ ...r, label: same.note }];
  if (!r.open || !r.close || list.some((w) => r.open >= w.start && r.close <= w.end)) return [r];
  const mine = list.filter((w) => w.start >= r.open && w.end <= r.close);
  return mine.length ? mine.map((w) => ({ ...r, printed_ranges: undefined, open: w.start, close: w.end, ...(w.note && isBlank(r.label) ? { label: w.note } : {}) })) : [r];
}

function lineRows(l, rows) {
  if (own(l, 'season_note')) return [{ text: String(l.season_note), note: true }];
  const windows = sortW((Array.isArray(l.season_windows) ? l.season_windows : []).map((w) => w && window(w.start, w.end, w.note)));
  const out = rows.filter(Boolean).flatMap((r) => splitRow(r, windows));
  for (const w of windows) if (!out.some((r) => r.open >= w.start && r.close <= w.end)) out.push({ open: w.start, close: w.end, ...(w.note ? { label: w.note } : {}) });
  return windows.length ? out.sort((a, b) => String(a.open || '9').localeCompare(String(b.open || '9'))) : out;
}

/** A hunt's season rows with every open window on its own row, and none where the agency gives words and no dates. */
export function seasonRows(h) {
  const rows = Array.isArray(h && h.season_dates) ? h.season_dates : [];
  if (own(h, 'season_note') || Array.isArray(h && h.season_windows)) return lineRows(h, rows);
  const lines = linesOf(h);
  // An earlier year's entry (otherYears) holds only its printed lines.
  if ((Array.isArray(h && h.season_dates) || !lines.length) && !lines.some((l) => own(l, 'season_note') || Array.isArray(l.season_windows))) return rows.filter(Boolean).flatMap((r) => splitRow(r, []));
  const seen = new Set();
  return lines.flatMap((l) => lineRows(l, Array.isArray(l.season_dates) ? l.season_dates : [])).filter((r) => { const k = JSON.stringify(r); return !seen.has(k) && seen.add(k); });
}

const rowWords = (r) => [r.weapon, r.kind, r.season, r.label, r.season_part].filter((x) => typeof x === 'string').join(' ');
/** 'archery' | 'muzzleloader' | 'youth' for a row the agency sets aside, else null. */
export function rowOnly(r) {
  const t = rowWords(r).toLowerCase();
  const gun = /any legal|rifle|firearm|shotgun/.test(String(r.weapon || '').toLowerCase());
  if (/arch|\bbow/.test(t) && !gun && !/muzzle/.test(t)) return 'archery';
  if (/muzzle/.test(t) && !gun && !/arch/.test(t)) return 'muzzleloader';
  return /youth/.test(t) ? 'youth' : null;
}
/** Does this hunt have some archery-only dates and some that are not? */
export function hasArcheryWindow(h) {
  const kinds = seasonRows(h).filter((r) => r.open || r.close).map(rowOnly);
  return kinds.includes('archery') && kinds.some((k) => k !== 'archery');
}
/** The last day anyone can hunt it (YYYY-MM-DD), or null when a row has no closing date. */
export function seasonEnd(h) {
  const rows = seasonRows(h);
  return rows.length && rows.every((r) => ISO.test(String(r.close || ''))) ? rows.map((r) => r.close).sort().pop() : null;
}

/** Oregon hunts ODFW limits to private land: its hunt area can still hold public land this tag is no good on. */
export const privateLandWords = (d, agency = 'The agency') => (d && d.isPrivateLandOnly === true
  ? `This hunt is on private land only${d.publicLandPercent === 0 ? ` (${agency} prints 0% public land for it)` : ''}. Public land in the hunt area isn’t open to it.` : null);

/* ------------------------------------------------------- the notes -- */

/** Where our own records' names slipped into a note: "(rules section NV-SG-p12-…)", "see … in data/x.json". */
const cleanNote = (t) => String(t).replace(/\s*\((?:rules|regulations?) section [A-Z]{2}-[^)]*\)/g, '').replace(/\s+in\s+data\/[\w.-]+\.json/g, '').trim();
const OURS = /^weapon set from\b/i;
/**
 * What the agency's list adds about one hunt, in the order a reader needs it: [{ about, text, source }]. Who it is closed to, a
 * weapon rule, a word on the dates, and why no resident and nonresident split is given.
 */
export function huntNotes(h) {
  const out = [];
  const add = (about, v) => {
    const n = said(v);
    const text = n && cleanNote(n.text);
    if (text && !OURS.test(text) && !out.some((x) => x.text === text)) out.push({ about, text, source: n.source || null });
  };
  for (const l of linesOf(h).length ? linesOf(h) : [h || {}]) {
    const x = l.extra || {};
    add('Residents', l.closed_to_residents_note || x.closed_to_residents_note);
    add('Weapon', l.weapon_note || x.weapon_note);
    add('Season', x.season_note);
    add('Tags', l.quota && l.quota.split_note);
  }
  return out;
}

/** The last day of an earlier season printed under the same number that isn't over yet: { year, end, code } or null. */
export function stillOpen(h, today) {
  const ys = (Array.isArray(h.otherYears) ? h.otherYears : []).filter((y) => Number(y.year) < Number(h.year) && !cancelledOf(y)).map((y) => ({ year: y.year, end: seasonEnd(y), code: null }));
  const all = [...ys, ...(h.lastYear ? [h.lastYear] : [])].filter((y) => y.end && y.end >= today);
  return all.sort((a, b) => b.year - a.year)[0] || null;
}

/* ---------------------------------------------------- who may hunt it -- */

/** Is it closed to residents (R) or to nonresidents (NR), as the agency lists it? Every line of the hunt must say so. */
export function closedTo(h) {
  const lines = linesOf(h);
  const noRes = (x) => !!x && (/^(?:nr|nonresident)$/i.test(String(x.residency ?? '')) || x.nonresidents_only === true || x.residents_may_apply === false || x.closed_to_residents === true);
  return {
    R: (!!h && h.closed_to_residents === true) || noRes(h && h.features) || (lines.length > 0 && lines.every((l) => l.closed_to_residents === true || noRes(l.extra))),
    NR: !!h && h.closed_to_nonresidents === true,
  };
}
export const youthOnly = (h) => !!(h && h.youth && h.youth.youth_only === true);
/** "Youth only, ages 12 to 17", with only the ages the agency prints. */
export function youthWords(h) {
  if (!youthOnly(h)) return null;
  const { min_age: a, max_age: b } = h.youth;
  const n = (v) => v !== null && v !== undefined && v !== '';
  return `Youth only${n(a) && n(b) ? `, ages ${a} to ${b}` : n(b) ? `, age ${b} or younger` : ''}`;
}

const GROUPS = Object.freeze([
  [/disabled hunters/i, 'Only hunters with a disability designation from the agency'],
  [/\b65 and over\b/i, 'Only hunters 65 or older'],
  [/master hunters?(?: only)?\b/i, 'Only certified Master Hunters'],
  [/youth, veterans? (?:&|and) active military/i, 'Only youth, veterans and active military'],
  [/qualified disabled veterans/i, 'Only qualified disabled veterans and disabled active duty military'],
  [/mobility.impaired/i, 'Only mobility-impaired hunters'],
  [/\bresident veterans only\b/i, 'Only resident veterans'],
  [/\bmilitary only\b/i, 'Only military'],
]);
/**
 * The group a hunt is kept for beyond youth and residency ("Only hunters 65 or older"), from the application type, the hunt's
 * name, the start of its area line, or Montana's "Only youth … and hunters with a PTHFV". Null when the agency names none.
 */
export function groupWords(h) {
  if (!h) return null;
  const lines = linesOf(h);
  const first = lines[0] || {};
  const only = String(first.description || h.description || '').match(/\bonly youth\b[^.]*\bPTHFV\b/i);
  if (only) return only[0].replace(/\bPTHFV\b/, 'Permit to Hunt From a Vehicle (PTHFV)');
  const area = String(h.area_text || first.area_text || '');
  const texts = [
    ...(Array.isArray(h.draws) ? h.draws : []).map((d) => d && d.application_type),
    h.name,
    ...(/^(?:master hunters only|youth, veterans)|qualified disabled/i.test(area) ? [area] : []),
  ].filter((t) => typeof t === 'string');
  const hit = GROUPS.find(([re]) => texts.some((t) => re.test(t)));
  return hit ? hit[1] : null;
}
