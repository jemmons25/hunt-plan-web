// The deadline of one hunt: which of the agency's drawings is the normal way into it, and that drawing's date. Pure ES
// module, used by the hunt pages (src/charts-huntpage.mjs) and /compare/. A second drawing, a landowner or other special
// drawing, a leftover sale or a points-only purchase is never called the hunt's deadline when a normal one exists.
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const isBlank = (v) => v === null || v === undefined || String(v).trim() === '';
const ISO = /^\d{4}-\d{2}-\d{2}$/;
export const dayText = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || '')); return m ? `${MON[m[2] - 1]} ${+m[3]}, ${m[1]}` : null; };
const closeOf = (d) => (d && d.apply_close && ISO.test(String(d.apply_close.date || '')) ? d.apply_close.date : null);
const kindOf = (d) => String(d.kind || 'draw').toLowerCase();
const yearOf = (d) => Number(String(d.season_year ?? '').slice(0, 4)) || 0;

// Drawings only some people can enter, or that aren't this hunt's own application.
const SPECIAL = /landowner|\bDAV\b|disabled|sponsor|come home|native\b|college|injured|veteran|military|junior|apprentice|second-deer|multi-?season|partnership in wildlife|silver state|alternate|incentive|guided|hound|population management/i;
const SIDE = /hybrid|\(special\)|combination license/i;
/**
 * 0 the normal application, 1 a side pool of it, 2 a drawing for some people only, 3 a second drawing; null: no drawing.
 * The record's own draw_kind and draw_order decide where it has them (1 main, 2 second, 3 hybrid, 4 leftover, 5 sale,
 * 6 landowner, 7 special group, 8 points, 9 raffle); the words of its name only where it doesn't.
 */
export function rank(d) {
  const k = kindOf(d);
  const order = Number(d.draw_order) || 0;
  if (order) {
    if (k !== 'draw' && k !== 'second draw' && k !== 'raffle') return null;
    if (order === 1) return SIDE.test(String(d.name || '')) ? 1 : 0;
    return { 2: 3, 3: 1, 4: 3, 6: 2, 7: 2, 9: 2 }[order] ?? null;
  }
  if (k === 'second draw' || /leftover/i.test(String(d.name || ''))) return 3;
  if (k !== 'draw' && k !== 'raffle') return null;
  if (k === 'raffle' || SPECIAL.test(String(d.name || ''))) return 2;
  return SIDE.test(String(d.name || '')) ? 1 : 0;
}
const isSale = (d) => /over the counter/.test(kindOf(d)) && Number(d.draw_order) !== 7 && !SPECIAL.test(String(d.name || ''));
/** What a drawing for some people only is called, so its date is never read as the hunt's own draw deadline. */
const sideWords = (d) => (kindOf(d) === 'raffle' || d.draw_kind === 'raffle' ? 'Raffle' : d.draw_kind === 'landowner' || /landowner/i.test(String(d.name || '')) ? 'Landowner drawing' : 'Special drawing');
const secondWords = (d) => (Number(d.draw_order) === 4 || /leftover/i.test(String(d.name || '')) ? 'The leftover drawing' : 'A second drawing');

/**
 * The draw records one hunt is applied for in, from its own `draws` entries: a date the agency prints for this hunt alone
 * (draws[].apply_close) takes the place of the record's.
 */
export function huntDraws(entries, byId) {
  const out = new Map();
  for (const a of entries || []) {
    const d = byId.get(a.draw_id);
    if (d && !out.has(a.draw_id)) out.set(a.draw_id, a.apply_close && a.apply_close.date ? { ...d, apply_close: { ...a.apply_close } } : d);
  }
  return [...out.values()];
}
/**
 * The drawing whose date a list shows as a hunt's next deadline: the main drawing's next date, else the second drawing's. Never
 * a landowner, points, raffle, leftover or sale date. draws: { close, draw_order, kind, name }.
 */
export function nextOf(draws, today) {
  const soon = (list) => list.filter((d) => d.close && d.close >= today).sort((a, b) => a.close.localeCompare(b.close))[0] || null;
  return soon(draws.filter((d) => rank(d) === 0 || rank(d) === 1)) || soon(draws.filter((d) => rank(d) === 3 && Number(d.draw_order) !== 4 && !/leftover/i.test(String(d.name || ''))));
}
/** A drawing anyone who may hunt here can enter: the main one, its side pools and the second one. */
export const isOpenDraw = (d) => rank(d) !== null && rank(d) !== 2 && Number(d.draw_order) !== 4 && !/leftover/i.test(String(d.name || ''));

const family = (id) => String(id || '').replace(/20\d\d(?:-\d\d)?/g, '#');

/** A drawing's name without the agency file's long notes in brackets. */
export function drawName(d) {
  const n = String((d && d.name) || '').trim();
  return n.length <= 58 ? n : n.replace(/\s*[(:].*$/, '').trim() || n;
}

/** "23:45" as a clock most people read: "11:45 p.m.". Any other wording stays as the agency has it. */
export const clock = (t) => String(t).replace(/^([01]?\d|2[0-3]):([0-5]\d)$/, (_, h, m) => `${h % 12 || 12}${m === '00' ? '' : `:${m}`} ${h < 12 ? 'a.m.' : 'p.m.'}`);
function timeOf(at) {
  if (isBlank(at.time)) return '';
  // A time with no zone printed says so (the agency's record keeps a note in the zone's place).
  const zone = isBlank(at.time_zone) ? '' : /^not (?:printed|stated)/i.test(at.time_zone) ? '(no time zone printed)' : String(at.time_zone).replace(/\s+as (?:the|its) [^,;)]* prints? it\b.*$/i, '');
  return `, ${[clock(String(at.time).replace(/\s+as (?:the|its) [^,;)]* prints? it$/i, '')), zone].filter(Boolean).join(' ')}`;
}
const say = (list) => list.filter(Boolean).map((s) => (/[.!?]$/.test(s) ? s : `${s}.`)).join(' ').replace(/\.$/, '');

/** The drawing a hunter of this residency normally applies in, from the hunt's own draws; null when it isn't drawn. */
export function mainDraw(draws, { kind = null } = {}) {
  const list = (draws || []).filter(Boolean);
  if (kind === 'general' && list.some(isSale)) return null;
  const ranked = list.map((d) => ({ d, r: rank(d) })).filter((x) => x.r !== null);
  if (!ranked.length) return null;
  const best = Math.min(...ranked.map((x) => x.r));
  return ranked.filter((x) => x.r === best).map((x) => x.d).sort((a, b) => yearOf(b) - yearOf(a) || String(closeOf(a) || '9').localeCompare(String(closeOf(b) || '9')))[0];
}

/**
 * The deadline tile: { label, value, sub, date }. draws: the hunt's own draw records for one residency. opts: today; all, every
 * draw record of the state (next year's are found by their id); kind, the hunt's kind; year, the hunt's year; seasonEnd.
 * null when the agency's files say nothing about a drawing or a sale.
 */
export function deadlineTile(draws, today, { all = [], kind = null, year = null, seasonEnd = null } = {}) {
  const list = (draws || []).filter(Boolean);
  const over = !!seasonEnd && seasonEnd < today;
  const d = mainDraw(list, { kind });
  if (!d) {
    const first = list.find((x) => kindOf(x) === 'first-come');
    const sale = list.find(isSale) || list.find((x) => /over the counter/.test(kindOf(x)));
    const by = first && closeOf(first);
    if (over && (first || sale)) return { label: 'Deadline', value: 'Season is over', sub: `It ended ${dayText(seasonEnd)}`, date: null };
    if (kind !== 'general' && first) return by && by >= today ? { label: 'Next deadline', value: `${dayText(by)}${timeOf(first.apply_close)}`, sub: drawName(first), date: by } : { label: 'Deadline', value: /registration/i.test(String(first.name || '')) ? 'By registration' : 'First come, first served', sub: say(['No drawing', drawName(first)]), date: null };
    return sale || first ? { label: 'Deadline', value: 'No drawing', sub: sale ? 'Sold over the counter' : drawName(first), date: null } : null;
  }
  const kin = [...new Set([...list.filter((x) => d.draw_id ? family(x.draw_id) === family(d.draw_id) : x === d || (!x.draw_id && rank(x) === rank(d))), ...(d.draw_id ? all.filter((x) => x && family(x.draw_id) === family(d.draw_id) && !list.some((y) => y.draw_id === x.draw_id)) : [])])];
  const side = rank(d) === 2 ? sideWords(d) : '';
  const dated = kin.filter(closeOf).sort((a, b) => closeOf(a).localeCompare(closeOf(b)));
  const next = dated.find((x) => closeOf(x) >= today);
  if (next) {
    const later = year && yearOf(next) > Number(year);
    return {
      label: side ? `${side} deadline` : !later && over ? 'Deadline' : 'Next deadline', value: `${dayText(closeOf(next))}${timeOf(next.apply_close)}`,
      sub: say([drawName(next), later ? `For ${yearOf(next)} hunts. This page shows the ${year} hunt` : '']), date: closeOf(next),
    };
  }
  const last = dated.at(-1);
  if (!last) {
    const w = d.apply_close && String(d.apply_close.as_printed || '').trim();
    const words = w && !/^not\b|closed by emergency/i.test(w) ? w : null;
    return { label: side ? `${side} deadline` : 'Deadline', value: words, sub: say([words ? '' : 'No date is published yet', drawName(d)]), date: null };
  }
  const coming = kin.filter((x) => yearOf(x) > yearOf(last) && !closeOf(x)).sort((a, b) => yearOf(a) - yearOf(b))[0];
  const printed = coming && coming.apply_close && String(coming.apply_close.as_printed || '').trim();
  const monthDay = printed && printed.length <= 20 && MON.some((m) => printed.startsWith(m)) ? printed.replace(/\.$/, '') : null;
  const second = list.filter((x) => rank(x) === 3 && closeOf(x) >= today).sort((a, b) => closeOf(a).localeCompare(closeOf(b)))[0];
  return {
    label: side ? `Last printed ${side.toLowerCase()} deadline` : 'Last printed deadline', value: `${dayText(closeOf(last))}${timeOf(last.apply_close)}`,
    sub: say(['Passed', drawName(last), monthDay ? `For ${yearOf(coming)} the agency prints “${monthDay}”` : `The ${coming ? yearOf(coming) : 'next'} date isn’t published yet`, second ? `${secondWords(second)} closes ${dayText(closeOf(second))}${yearOf(second) > yearOf(last) ? ` for ${yearOf(second)} hunts` : ''}` : '']),
    date: null,
  };
}

const MONTHS = 'Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec';
const WEEKENDS = new RegExp(`\\b((?:${MONTHS})[a-z]*\\.?)\\s*(\\d{1,2})\\s*[-–]\\s*(\\d{1,2})((?:\\s*,\\s*\\d{1,2}\\s*[-–]\\s*\\d{1,2}(?!\\d))+)`, 'g');
/** "Nov. 6-7, 13-14, 20-21" with the month beside every day, so each weekend reads as a season of its own. */
export const spellMonths = (text) => String(text || '').replace(WEEKENDS, (_, m, a, b, more) => [`${a}-${b}`, ...more.split(',').slice(1)].map((x) => { const [p, q] = x.split(/[-–]/); return `${m} ${p.trim()} - ${m} ${q.trim()}`; }).join(', '));
