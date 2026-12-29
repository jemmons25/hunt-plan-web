// Western states' hunt pages: the HTML of /<slug>/hunts/<code>/ (rendered on request by the Pages Function
// functions/[state]/hunts/[code].js) and the pieces the static hunt lists share (src/western-hunt-pages.mjs).
// Docs: docs/WESTERN-HUNTS.md.
//
// Runs in Node (build, tests) and in Cloudflare Workers: imports only other import-free modules, no node:*,
// no process.env. Reads PUBLIC fields only (docs/WESTERN-DATA.md PublicHunt): no odds figure, applicant or drawn
// count, history or harvest is in the public record, and nothing here reads one. The paid section is a mount
// point (<section id="hunt-paid">) filled by /js/western-hunt.js from GET /api/w/hunt for entitled users.
//
// renderHuntPage({ site, meta, hunt, draws })  → { status: 200, title, description, path, html }
// renderNotFound({ site, meta, slug, code })   → { status: 404, title, html }
//   site  build-time shell (dist/_data/w/site.json, written by src/western-hunt-pages.mjs emitWesternHuntAssets):
//         { url, page, notFound, headers, routes }; `page` / `notFound` are src/layout.mjs output with the tokens
//         below, so the header, footer and <head> are exactly the static pages'.
//   meta  the state's page facts (dist/_data/w/<slug>/pub/page.json): { slug, st, name, agency, agencyShort,
//         agencyUrl, unitTerm, commit, generated, pro: { <code>: which paid records exist, no figures (proKinds) }, sources: { <file>: { url, title, published, retrieved } } }

import {
  esc, isBlank, shown, fmtInt, fmtDate, factsList, extLink, HUNTS_CSS, proLock, plural, NOT_PUBLISHED,
  crumbsFor, pageHead, disclaimerBlock,
} from './hunt-html.mjs';
import { codeSlug } from './western-slugs.mjs';
import { PAID_TEXT_RE, lineHasPaidText } from './western-fields.mjs';
import { isoRanges } from '../public/js/finder-core.js';
import { CHART_ASSETS, chartCard, seasonStrip, tagCompare } from '../public/js/charts.js';
import { readableLine, webText } from '../public/js/readable-line.js';
import { plainText } from '../public/js/plain-text.js';
import { focusTables } from '../public/js/huntpage-charts.js';
import { TILE_LINES, agencyCard, deadlineTiles, glanceStrip, jumpLinks, tileText } from './charts-huntpage.mjs';
import { unitMapSVG } from './western/unit-map.mjs';
import { sourceTitle } from '../public/js/costs.js';
import { cancelledOf, closedTo, hasArcheryWindow, huntNotes, legalAnimal, obtainOf, obtainWords, groupWords, rowOnly, seasonEnd, seasonRows, stillOpen, youthWords } from '../public/js/hunt-terms.js';
import { clock, huntDraws } from '../public/js/hunt-deadline.js';
import { licenseTypeOf } from '../public/js/point-types.js';
import { HUNT_TOP_ASSETS, actionRow, cancelledBox, checkedLine, costSection, drawFor, huntNumber, numberLine } from './hunt-top.mjs';

export const TOKENS = Object.freeze({ title: '@@HP_TITLE@@', description: '@@HP_DESC@@', path: '@@HP_PATH@@', body: '@@HP_BODY@@' });

// ---------------------------------------------------------------------------
// Labels (shared with the static lists)

/** Species as the agency's data names it, with a capital first letter ("dall sheep" → "Dall sheep"). */
/** A species label inside a sentence: "elk", "California bighorn sheep", "Dall sheep", "Tier II". */
export const inWords = (label) => String(label ?? '').toLowerCase()
  .replace(/\b(california|dall|rocky mountain|american|rio grande|merriam|canada|sitka|shiras|gould|roosevelt|columbian|emperor|coues|barbary|nelson|abert|gambel)\b/g, (w) => w.replace(/\b[a-z]/g, (c) => c.toUpperCase()))
  .replace(/\btier i+\b/g, (w) => `T${w.slice(1, 5)}${w.slice(5).toUpperCase()}`);

export const speciesLabel = (sp) => {
  const s = String(sp ?? '').trim();
  return s ? s[0].toUpperCase() + s.slice(1) : 'Other';
};

const KIND_GROUPS = [
  // [group key, heading, test]
  ['draw', 'Drawn hunts', (k) => k === 'draw'],
  ['other', null, (k) => k !== 'draw' && k !== 'general' && k != null],
  ['general', 'General and over-the-counter seasons', (k) => k === 'general'],
  ['none', 'Hunts with no hunt type in the agency file', (k) => k == null],
];

const KIND_WORDS = {
  draw: 'Draw',
  general: 'General season',
  registration: 'Registration',
  'tier I': 'Tier I',
  'tier II': 'Tier II',
  targeted: 'Targeted hunt',
  'community harvest': 'Community harvest',
  population_management: 'Population management',
  'youth extension': 'Youth extension',
  closed: 'Closed season',
};
const SEASON_TYPE_WORDS = { controlled: 'Controlled (drawn)', general: 'General season', otc: 'Over the counter' };

/** The hunt type in the agency's own words when the data carries them, else the export's kind in plain words. */
export function kindLabel(h) {
  // A general line and a drawn line under one hunt number (New Mexico private-land pronghorn): both kinds.
  if (Array.isArray(h.kinds) && h.kinds.length > 1) return h.kinds.map((k) => kindLabel({ kind: k, season_type: null })).join(' and ');
  const f = h.features || {};
  const l = (h.lines && h.lines[0]) || {};
  const agency = f.hunt_kind_agency_label || (l.extra && l.extra.hunt_kind_agency_label) || f.hunt_type_printed || (l.extra && l.extra.hunt_type);
  if (!isBlank(agency)) return String(agency);
  if (h.kind === 'general' && h.season_type === 'otc') return SEASON_TYPE_WORDS.otc;
  if (h.kind && KIND_WORDS[h.kind]) return KIND_WORDS[h.kind];
  if (h.kind) return speciesLabel(String(h.kind).replace(/_/g, ' '));
  return NOT_PUBLISHED;
}

/** List group for a hunt: { key, heading }. Earlier hunt numbers (New Mexico's 2026-27) go in their own group. */
export function kindGroup(h) {
  if (h.current === false) return { key: 'earlier', heading: `Earlier hunt numbers (${h.year} data, kept for draw history)`, order: 9 };
  for (let i = 0; i < KIND_GROUPS.length; i++) {
    const [key, heading, test] = KIND_GROUPS[i];
    if (!test(h.kind)) continue;
    if (key === 'other') {
      const w = KIND_WORDS[h.kind] || speciesLabel(String(h.kind).replace(/_/g, ' '));
      return { key: `other:${h.kind}`, heading: /season$|hunt$/i.test(w) ? `${w}s` : `${w} hunts`, order: 1 };
    }
    return { key, heading, order: i === 0 ? 0 : i === 2 ? 2 : 3 };
  }
  return { key: 'none', heading: KIND_GROUPS[3][1], order: 3 };
}

/** Display id: the agency's hunt number. */
export const huntId = (h) => String(h.hunt_id ?? h.code);

/** Page path (no leading slash): <slug>/hunts/<code>/ */
export const huntPath = (slug, code) => `${slug}/hunts/${code}/`;

// A season whose opening the agency gives as a rule, not a date (California bear: "opens with the general deer
// hunting seasons … and extends through December 27"), shows the agency's own words, never the close date alone.
// In the seasons table the words are in the As printed cell, so the Dates cell points there.
const dateRange = (r, { table = false } = {}) => {
  if (!r) return null;
  const a = fmtDate(r.open);
  const b = fmtDate(r.close);
  if (a && b) return a === b ? a : `${a} – ${b}`;
  if ((a || b) && !isBlank(r.text) && typeof r.text === 'string') {
    if (!table) return String(r.text).trim().replace(/\.$/, '');
    return a ? `${a} – closing as printed` : `Opening as printed – ${b}`;
  }
  if (a || b) return a || b;
  return isBlank(r.text) ? null : String(r.text);
};

const unitWord = (meta) => (meta && meta.unitTerm) || 'Unit';

/** Zone / unit of a season row, when the agency gives each zone its own dates (California C1–C4). */
const rowUnit = (r) => (r && !isBlank(r.unit) && typeof r.unit !== 'object' ? String(r.unit) : null);

/** "Sep 1, 2026 – Sep 30, 2026" with the year said once. */
const sameYear = (t) => t.replace(/, (\d{4}) – ([A-Z][a-z]+ \d+), \1/g, ' – $2, $1');

const ONLY = { archery: 'archery only', muzzleloader: 'muzzleloader only', youth: 'youth' };

/**
 * Every open window of a hunt, one short text each: "Sep 1 – Sep 30, 2026 (archery only)". The zone comes first when the
 * zones have their own dates, so zones with the same dates are not merged. A season only for some weapon says so when the
 * hunt has other dates too. The agency's own words when it prints no dates.
 */
export function seasonParts(h) {
  const rows = seasonRows(h);
  const zoned = new Set(rows.map(rowUnit).filter(Boolean)).size > 1;
  const mixed = new Set(rows.map(rowOnly)).size > 1;
  // Dates that overlap without being the same are for different places, animals or hunters: say which, in the agency's words.
  const dated = rows.filter((r) => r.open && r.close);
  const overlap = (a, b) => a.open < b.close && b.open < a.close && (a.open !== b.open || a.close !== b.close) && rowOnly(a) === rowOnly(b);
  const clash = !zoned && dated.some((a, i) => dated.some((b, j) => i < j && overlap(a, b)));
  const forWhom = (r) => [r.label, r.applies_to, r.limitations, /^restricted/i.test(r.weapon || '') ? 'weapons restriction area' : null, r.season].find((x) => typeof x === 'string' && x.trim()) || null;
  const one = (r) => {
    const d = dateRange(r);
    const only = mixed && (r.open || r.close) ? ONLY[rowOnly(r)] : null;
    const place = zoned ? rowUnit(r) : clash && !only ? forWhom(r) : null;
    return d && `${place ? `${place}: ` : ''}${d}${only ? ` (${only})` : ''}`;
  };
  const parts = [...new Set(rows.map(one).filter(Boolean))];
  // The agency prints them together and doesn't say which is which.
  return clash && dated.some((a, i) => dated.some((b, j) => i < j && overlap(a, b) && forWhom(a) === forWhom(b))) ? [...parts, 'Some of these dates overlap: check the agency’s own line before you go'] : parts;
}

/** Season text for lists: every window, "; "-joined. Past six ("+ n more"): the hunt page's table has them all. */
export function seasonSummary(h) {
  if (cancelledOf(h)) return 'Cancelled';
  const parts = seasonParts(h);
  if (!parts.length) return NOT_PUBLISHED;
  return parts.length > 6 ? `${parts.slice(0, 5).join('; ')}; + ${parts.length - 5} more` : parts.join('; ');
}

/** The agency's word for an unlimited hunt ("Unlimited"; Montana prints "UNL"). */
export const asPrintedTags = (p) => (/^unl\.?$/i.test(String(p).trim()) ? `${String(p).trim()} (unlimited)` : String(p));

/** The tag lines of a hunt whose lines print different tag figures (tags_basis "by_line"): area lines only. */
export const tagLines = (h) => (h.tags_basis === 'by_line' ? (h.lines || []).filter((l) => !(l.extra && l.extra.is_whole_hunt_total === true)) : []);

/** Tag count for lists: total, else "R / NR", else the agency's word ("Unlimited"), else each line's own
 *  figure when the lines differ ("3 / 28 by line"), else "Not published". Never a sum. */
export function tagsSummary(h) {
  if (!isBlank(h.tags_total)) return fmtInt(h.tags_total) ?? String(h.tags_total);
  if (!isBlank(h.tags_resident) || !isBlank(h.tags_nonresident))
    return `${shown(fmtInt(h.tags_resident) ?? h.tags_resident)} res. / ${shown(fmtInt(h.tags_nonresident) ?? h.tags_nonresident)} nonres.`;
  if (!isBlank(h.tags_as_printed)) return asPrintedTags(h.tags_as_printed);
  const by = tagLines(h);
  if (by.length) {
    const vals = [...new Set(by.map((l) => tagsSummary({ ...l, tags_basis: null })))];
    return `${vals.join(' / ')} (differs by line)`;
  }
  return NOT_PUBLISHED;
}

/** New Mexico prints its bag limit as a letter code ("A", "ES"); the animal is said in words beside it. */
const bagCode = (b) => /^[A-Z]{1,3}(?:[/ ,-][A-Z]{1,3})*$/.test(String(b ?? '').trim());

/** Units / area text for lists and the facts box. */
export function areaText(h) {
  const lines = Array.isArray(h.lines) ? h.lines : [];
  const areas = [...new Set(lines.map((l) => l.area_text).filter((x) => !isBlank(x)).map(String))];
  if (areas.length) return areas.length > 4 ? `${areas.slice(0, 4).join('; ')}; + ${areas.length - 4} more` : areas.join('; ');
  return Array.isArray(h.units) && h.units.length ? h.units.join(', ') : NOT_PUBLISHED;
}

// Agency lines that also print a paid figure (a draw report line, California's Digest row with the hunter success
// and the quota-filled mark ♦, Washington's "2025 APPS/AVG POINTS" column) are taken out of the public records at
// build time (src/western-fields.mjs withholdPaidText marks the source `paid_line_withheld`); PAID_TEXT_RE is
// checked again here, so such a line is never quoted on the free page (file and page still are).
const lineIsPaid = (meta, text) => lineHasPaidText(meta.slug, text);
const plainWords = (meta, text) =>
  PAID_TEXT_RE[meta.slug] ? String(text).split(/(?<=\.)\s+/).filter((x) => !PAID_TEXT_RE[meta.slug].test(x)).join(' ') : String(text);
const PAID_LINE_NOTE = 'This line also prints the agency’s draw or harvest figures (applicants, tags drawn or hunter success), which are part of HuntPlan Pro, so it is not quoted here.';
const PAID_TEXT_NOTE = 'A sentence that gives a draw or harvest figure (such as a hunter success rate) is part of HuntPlan Pro, so it is left out here.';

const scalar = (v) => (v === null || v === undefined || typeof v === 'object' ? null : v);
const yesNo = (v) => (v === true ? 'Yes' : v === false ? 'No' : null);

// ---------------------------------------------------------------------------
// Sections

function sourceItem(meta, src, { quote = true } = {}) {
  if (!src || typeof src !== 'object' || isBlank(src.file)) return '';
  const rec = meta.sources && meta.sources[src.file];
  const label = sourceTitle(rec && rec.title, src.file);
  const where = [src.page != null ? `page ${esc(src.page)}` : null, rec && /^\d{4}-\d{2}-\d{2}/.test(String(rec.published || '')) ? `published ${esc(fmtDate(rec.published))}` : null].filter(Boolean).join(' · ');
  const text = src.line ?? src.quote ?? null;
  const paid = src.paid_line_withheld === true || (!isBlank(text) && lineIsPaid(meta, text));
  const url = (rec && rec.url) || (/^https?:\/\//.test(String(src.url || '')) ? src.url : null);
  return `<li>${url ? extLink(url, label) : esc(label)}${where ? ` · ${where}` : ''}${quote && !paid && readableLine(text).text ? `<br><code class="agency-line">${esc(readableLine(text).text).replace(/\n/g, '<br>')}</code>` : ''}${quote && paid ? `<br><span class="small">${PAID_LINE_NOTE}</span>` : ''}</li>`;
}

/** The record's first source: the line the "agency's own line" card quotes. */
const shownSource = (h) => (h.lines || []).map((l) => l.source).find((x) => x && !isBlank(x.file)) || null;
const sameLine = (a, b) => !!a && !!b && a.file === b.file && a.page === b.page && a.line === b.line;

/** What the agency's list adds about this hunt (public/js/hunt-terms.js huntNotes), each with where it is printed. */
function notesBlock(meta, h) {
  return huntNotes(h).map((n) => {
    const src = n.source && typeof n.source === 'object' ? n.source : null;
    const rec = src && meta.sources && meta.sources[src.file];
    const url = src && ((rec && rec.url) || (/^https?:/.test(String(src.url || '')) ? src.url : null));
    return `<p class="small hunt-note"><strong>${esc(n.about)}:</strong> ${esc(n.text)}${url ? ` ${extLink(url, `${sourceTitle(rec && rec.title, src.file)}${src.page != null ? `, page ${src.page}` : ''}`)}` : ''}</p>`;
  }).join('\n');
}

/**
 * The line at the top of a page for an earlier year's hunt. It says "new hunt numbers" only where the agency made new
 * ones; a cancelled hunt says so in its own box, and a number used again points at the newer page.
 */
export function earlierNote(meta, h, today) {
  const what = `This is ${meta.name}’s ${h.year} hunt.`;
  const list = `<a href="/${meta.slug}/hunts/">${esc(meta.name)} hunt list</a>`;
  const end = seasonEnd(h);
  const season = !end ? '' : end < today ? ` Its season ended ${fmtDate(end)}.` : ` Its season runs to ${fmtDate(end)}.`;
  if (h.nextYear) return `${esc(what + season)} ${esc(meta.agencyShort)} uses the same hunt number again. <a href="/${meta.slug}/hunts/${esc(h.nextYear.code)}/">See the ${esc(h.nextYear.year)} hunt</a>.`;
  if (cancelledOf(h)) return `${esc(what)} Find another hunt in the ${list}.`;
  const note = String((h.features && h.features.plan_for_note) || '');
  if (/old hunt code/i.test(note)) return `${esc(what + season)} ${esc(meta.agencyShort)} uses new hunt numbers for the next season${end && end >= today ? '' : ', so this page is kept for its draw history'}. Find the new hunt in the ${list}.`;
  if (/its own record/i.test(note)) return `${esc(what + season)} The next season has its own page. Find it in the ${list}.`;
  return `${esc(what + season)}${h.over && end ? ` ${esc(meta.agencyShort)} has not printed a newer season under this hunt number.` : ''} See this year’s hunts in the ${list}.`;
}

/** On the newer year's page, when the season before it isn't over: where to find that one. */
function olderSeasonNote(meta, h, today) {
  const o = h.current === false ? null : stillOpen(h, today);
  if (!o) return '';
  const href = o.code ? `/${meta.slug}/hunts/${o.code}/` : '#other-years';
  return `<p class="callout">This page shows the ${esc(h.year)} hunt. The ${esc(o.year)} season under the same number isn’t over yet: it runs to ${esc(fmtDate(o.end))}. <a href="${esc(href)}">See the ${esc(o.year)} season</a>.</p>`;
}

function sourceCard(meta, h) {
  const src = shownSource(h);
  if (!src) return '';
  const rec = meta.sources && meta.sources[src.file];
  const text = src.line ?? src.quote ?? null;
  const paid = src.paid_line_withheld === true || (!isBlank(text) && lineIsPaid(meta, text));
  const n = new Set((h.lines || []).filter((l) => l.source).map((l) => `${l.source.file}|${l.source.page}|${l.source.line}`)).size;
  return agencyCard({
    agency: meta.agencyShort,
    line: paid ? null : text,
    note: paid ? PAID_LINE_NOTE : '',
    url: rec && rec.url,
    title: sourceTitle(rec && rec.title, src.file),
    where: [src.page != null ? `page ${src.page}` : null, rec && /^\d{4}-\d{2}-\d{2}/.test(String(rec.published || '')) ? `published ${fmtDate(rec.published)}` : null],
    more: n > 1 ? `This hunt has ${n} printed lines; this is the first.` : '',
  });
}

/** A row's weapon: its own words, "archery" for an archery season, and the hunt's weapon for its other dates. */
function rowWeapon(h, r) {
  if (!isBlank(scalar(r.weapon))) return r.weapon;
  if (rowOnly(r) === 'archery') return 'archery only';
  return rowOnly(r) !== 'muzzleloader' && hasArcheryWindow(h) ? scalar(h.weapon) : null;
}

function seasonsTable(meta, h) {
  const all = seasonRows(h).filter((r) => r && typeof r === 'object' && !r.note);
  // The zone is part of a row: two zones with the same dates are two rows (California C2 and C3).
  const key = (r) => JSON.stringify([r.season, r.label, r.kind, r.season_part, r.open, r.close, r.text, r.weapon, r.limitations, r.who, r.applies_to, rowUnit(r)]);
  const rows = all.filter((r, i) => all.findIndex((x) => key(x) === key(r)) === i);
  const zoned = rows.some(rowUnit);
  const labelled = zoned || rows.some((r) => r && (r.season || r.kind || r.season_part || r.weapon || r.limitations || r.label));
  if (rows.length < 2 && !labelled) return '';
  const unitHead = unitWord(meta);
  return `<div class="table-scroll"><table class="table table-compact"><thead><tr>${zoned ? `<th>${esc(unitHead)}</th>` : ''}<th>Season</th><th>Dates</th><th>Weapon</th><th>As printed</th></tr></thead><tbody>${rows
    .map((r) => {
      const name = [r.season || r.label || r.kind, r.season_part].filter((x) => !isBlank(x) && typeof x !== 'object').join(' · ');
      const notes = [r.limitations, r.who, r.applies_to].filter((x) => !isBlank(x) && typeof x !== 'object');
      return `<tr>${zoned ? `<td>${esc(shown(rowUnit(r), '—'))}</td>` : ''}<td>${esc(shown(name, '—'))}</td><td>${esc(shown(dateRange(r, { table: true })))}</td><td>${esc(shown(rowWeapon(h, r), '—'))}</td><td>${esc(shown(scalar(r.text), '—'))}${notes.length ? `<br><span class="small">${esc(notes.join(' · '))}</span>` : ''}</td></tr>`;
    })
    .join('')}</tbody></table></div>`;
}

function whoCanApply(meta, h, draws) {
  if (h.kind === 'closed') return 'No one: the agency lists this season as closed';
  const f = h.features || {};
  const youth = youthWords(h);
  const closed = closedTo(h);
  const group = groupWords(h);
  const say = (who) => ([youth || group, who].filter(Boolean).join('. ') || who);
  if (!isBlank(f.who_may_apply_words) && typeof f.who_may_apply_words === 'string') {
    // Two printed lines run together (Alaska's hunt pages): the plain meaning.
    const both = /available to nonresidents\s+hunt available to alaska residents/i.test(f.who_may_apply_words);
    const words = both ? 'Residents and nonresidents' : f.who_may_apply_words;
    return youth && /youth|\bages?\b/i.test(words) ? words : say(words);
  }
  if (closed.R || f.residency === 'nonresident') return say('Nonresidents only. Not open to residents');
  if (closed.NR && obtainOf(h, 'NR')) return say(`${meta.name} residents in the drawing. Nonresidents: ${obtainWords(obtainOf(h, 'NR')).replace(/^./, (c) => c.toLowerCase())}`);
  if (closed.NR) return say(`${meta.name} residents only. Not open to nonresidents`);
  if (h.closed_to_nonresidents === false) return say('Residents and nonresidents');
  // The hunt's own field is blank (not stated, which is not "closed"). When every draw it is applied for in is a
  // residents-only draw in the agency's draws file (Alaska's Community Subsistence Harvest), say so, and why.
  const byId = new Map((draws || []).map((d) => [d.draw_id, d]));
  const res = (Array.isArray(h.draws) ? h.draws : []).map((a) => String(a.residency || (byId.get(a.draw_id) || {}).residency || '').toLowerCase());
  if (res.length && res.every((r) => r === 'r' || r === 'resident')) return say(`${meta.name} residents only (the agency lists this hunt's draw for residents)`);
  return say(null) || null;
}

function nullReasons(meta, h) {
  const l = (h.lines && h.lines[0]) || {};
  const nr = (l.extra && typeof l.extra.null_reason === 'object' && l.extra.null_reason) || {};
  const f = h.features || {};
  const fr = (f.null_reasons && typeof f.null_reasons === 'object' && f.null_reasons) || {};
  const out = [];
  const add = (label, field, ...cands) => {
    if (!isBlank(h[field])) return;
    const r = cands.find((x) => typeof x === 'string' && !isBlank(x));
    if (r && !out.some((o) => o[1] === r)) out.push([label, r]);
  };
  if (h.tags_basis !== 'by_line' && isBlank(h.tags_as_printed)) add('Tags', 'tags_total', nr.tags_total, fr.tags, fr.tags_total, f.tags_null_reason);
  add('Resident tags', 'tags_resident', nr.tags_resident, fr.tags_resident);
  add('Nonresident tags', 'tags_nonresident', nr.tags_nonresident, fr.tags_nonresident, f.tags_nonresident_note);
  add('Weapon', 'weapon', nr.weapon, f.weapon_null_reason, f.weapon_reason);
  add('Bag limit', 'bag_limit', nr.bag_limit, f.bag_null_reason, f.bag_reason);
  if (!out.length) return '';
  return `<p class="small"><strong>Why some numbers are missing:</strong> ${out.map(([k, v]) => `${esc(k)}: ${esc(plainText(v))}`).join(' ')}</p>`;
}

/** A short name for one line of a hunt made of several lines: its hunt type (when the lines differ), area, season. */
function lineLabel(h, l) {
  const kinds = Array.isArray(h.kinds) && h.kinds.length > 1;
  const licence = l.extra && typeof l.extra.licence_type === 'string' && !isBlank(l.extra.licence_type) ? l.extra.licence_type : null;
  const kind = kinds
    ? `${l.season_type === 'controlled' ? 'Drawn' : l.season_type === 'general' || l.season_type === 'otc' ? (SEASON_TYPE_WORDS[l.season_type] || 'General season') : kindLabel({ kind: l.season_type })}${licence ? `: ${licence}` : ''}`
    : null;
  const area = !isBlank(l.area_text) ? String(l.area_text) : Array.isArray(l.units) && l.units.length ? l.units.join(', ') : null;
  const season = seasonSummary(l);
  return [kind, area, season !== NOT_PUBLISHED ? season : null].filter(Boolean).join(' · ');
}

function quotaBlock(meta, h) {
  const lines = (h.lines || []).filter((l) => l.quota && typeof l.quota === 'object' && !(l.extra && l.extra.is_whole_hunt_total === true && h.wholeHunt && !h.wholeHunt.printed));
  const qkey = (q) => JSON.stringify({ ...q, source: undefined });
  if (lines.length > 1 && new Set(lines.map((l) => qkey(l.quota))).size > 1) {
    // The lines print different quotas (a general line and a drawn line; one hunt code's areas): each quota with
    // the lines it belongs to. Lines with the same quota are listed together.
    const groups = new Map();
    for (const l of lines) {
      const k = qkey(l.quota);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(l);
    }
    const label = (ls) => {
      if (ls.length === 1) return lineLabel(h, ls[0]);
      const names = [...new Set(ls.map((l) => lineLabel(h, { ...l, season_dates: [] })))];
      return names.join('; ');
    };
    const list = [...groups.values()];
    return `<h2 class="h-sub">Quota</h2>
<p>${esc(meta.agencyShort)} prints a different quota for different lines of this hunt.</p>
${list.map((ls) => `<details class="small"${list.length <= 3 ? ' open' : ''}><summary>${esc(label(ls))}</summary>${quotaBody(meta, h, ls[0].quota)}</details>`).join('\n')}`;
  }
  const q = lines[0] ? lines[0].quota : h.lines && h.lines[0] && h.lines[0].quota;
  if (!q || typeof q !== 'object') return '';
  const body = quotaBody(meta, h, q);
  return body ? `<h2 class="h-sub">Quota</h2>\n${body}` : '';
}

function quotaBody(meta, h, q) {
  const rows = [
    ['Quota', scalar(q.number) != null ? fmtInt(q.number) ?? q.number : scalar(q.total_printed) ?? scalar(q.number_as_printed) ?? scalar(q.printed)],
    ['Residents', scalar(q.resident_printed) ?? scalar(q.resident)],
    ['Nonresidents', scalar(q.nonresident_printed) ?? scalar(q.nonresident)],
    ['Female limit', scalar(q.female_limit)],
    ['Closes when', scalar(q.closes_when)],
    ['How to check', scalar(q.how_to_check)],
  ].filter((r) => !isBlank(r[1]));
  const plain = !isBlank(q.plain_words) && typeof q.plain_words === 'string' && !isBlank(plainWords(meta, q.plain_words)) ? plainWords(meta, q.plain_words) : null;
  if (!rows.length && !plain) return '';
  return `${rows.length ? factsList(rows.map(([k, v]) => [k, typeof v === 'number' ? fmtInt(v) : v])) : ''}
${plain ? `<p class="callout">${esc(plain)}${!isBlank(q.plain_words_label) ? `<br><span class="small">${esc(q.plain_words_label)}</span>` : ''}</p>` : ''}
${!isBlank(q.number_null_reason) && typeof q.number_null_reason === 'string' ? `<p class="small">${esc(plainText(q.number_null_reason))}</p>` : ''}
${q.source ? `<ul class="source-list">${sourceItem(meta, q.source, { quote: !sameLine(q.source, shownSource(h)) })}</ul>` : ''}`;
}

/** Each line's own tags, when the lines of one hunt print different figures (tags_basis "by_line"). */
function tagLinesBlock(meta, h) {
  const by = tagLines(h);
  if (!by.length) return '';
  const cell = (v) => esc(shown(fmtInt(v) ?? v));
  const rn = by.some((l) => !isBlank(l.tags_resident) || !isBlank(l.tags_nonresident));
  return `<h2 class="h-sub">Tags by line</h2>
<p>${esc(meta.agencyShort)} prints a different tag number on each line of this hunt${h.wholeHunt && !h.wholeHunt.printed ? ' and prints no total for the whole hunt' : ''}, so each line's own figure is below. HuntPlan does not add them up.</p>
<div class="table-scroll"><table class="table table-compact"><thead><tr><th>Line</th><th>${esc(h.year)} tags</th>${rn ? '<th>Resident / nonresident</th>' : ''}</tr></thead><tbody>${by
    .map((l) => `<tr><td>${esc(lineLabel(h, l))}</td><td>${isBlank(l.tags_total) && l.quota && l.quota.kind === 'unlimited' && !isBlank(l.quota.number_as_printed) ? esc(asPrintedTags(l.quota.number_as_printed)) : cell(l.tags_total)}</td>${rn ? `<td>${cell(l.tags_resident)} / ${cell(l.tags_nonresident)}</td>` : ''}</tr>`)
    .join('')}</tbody></table></div>`;
}

/** The agency's whole-hunt total line kept with this hunt (Nevada's TOTAL line of a hunt number). */
function wholeHuntBlock(meta, h) {
  const w = h.wholeHunt;
  if (!w || w.scope !== 'hunt number') return '';
  const t = (v) => esc(shown(fmtInt(v) ?? v));
  const rows = w.printed
    ? [
        [`Whole hunt ${w.hunt_id}, ${h.year} tags`, t(w.tags_total), true],
        ...(!isBlank(w.tags_resident) || !isBlank(w.tags_nonresident) ? [['Resident / nonresident', `${t(w.tags_resident)} / ${t(w.tags_nonresident)}`, true]] : []),
      ]
    : [];
  const why = (w.odds || []).filter((o) => !isBlank(o.no_odds_reason));
  return `<h2 class="h-sub">Whole hunt ${esc(w.hunt_id)}</h2>
<p>${esc(meta.agencyShort)} draws each unit group of hunt ${esc(w.hunt_id)} separately. The tags above are this unit group's. ${w.printed ? `The agency's TOTAL line for the whole hunt (${esc(shown(w.area_text, 'all unit groups'))}):` : `${esc(meta.agencyShort)} prints no total for the whole hunt.`}</p>
${rows.length ? factsList(rows) : ''}
${!w.printed && !isBlank(w.plain_words) ? `<p class="small">${esc(w.plain_words)}${!isBlank(w.plain_words_label) ? ` (${esc(w.plain_words_label)})` : ''}</p>` : ''}
${why.length ? `<p class="small"><strong>No odds for the whole-hunt total:</strong> ${why.map((o) => esc(o.no_odds_reason)).filter((x, i, a) => a.indexOf(x) === i).join(' ')}</p>` : ''}
${w.source ? `<ul class="source-list">${sourceItem(meta, w.source)}</ul>` : ''}`;
}

function youthBlock(meta, h) {
  const y = h.youth;
  if (!y || typeof y !== 'object') return '';
  const ages = [y.min_age != null ? `from ${y.min_age}` : null, y.max_age != null ? `through ${y.max_age}` : null].filter(Boolean).join(' ');
  return `<h2 class="h-sub">Youth</h2>
${factsList([
  ['Youth only', yesNo(y.youth_only)],
  ['Who', scalar(y.who)],
  ...(ages ? [['Ages', ages]] : []),
  ...(!isBlank(y.residency) && y.residency !== 'not stated' && typeof y.residency === 'string' ? [['Residency', y.residency]] : []),
])}
${!isBlank(y.plain_words) && typeof y.plain_words === 'string' ? `<p class="small">${esc(y.plain_words)}${!isBlank(y.plain_words_label) ? ` (${esc(y.plain_words_label)})` : ''}</p>` : ''}
${y.source ? `<ul class="source-list">${sourceItem(meta, y.source)}</ul>` : ''}`;
}

// Every agency quote behind a steps note, once each. `source` and `sources` may each be one record or a list
// (Arizona keeps a list in `source`; Alaska and California repeat `source` inside `sources`), and Washington
// keeps a list under each residency.
export function stepsSources(s) {
  if (!s || typeof s !== 'object') return [];
  const out = [];
  const seen = new Set();
  const add = (x) => {
    if (Array.isArray(x)) return x.forEach(add);
    if (!x || typeof x !== 'object') return;
    const k = JSON.stringify(x);
    if (seen.has(k)) return;
    seen.add(k);
    out.push(x);
  };
  add(s.sources);
  add(s.source);
  for (const r of [s.resident, s.nonresident]) if (r && typeof r === 'object' && !Array.isArray(r)) add(r.sources);
  return out;
}

function stepsBlock(meta, h) {
  const s = h.lines && h.lines[0] && h.lines[0].steps_note;
  if (!s || typeof s !== 'object') return '';
  // A residency note is either the plain-words string or { line, sources } (Washington).
  const noteText = (v) => (typeof v === 'string' ? v : v && typeof v === 'object' && typeof v.line === 'string' ? v.line : null);
  const rows = [
    ['Residents', noteText(s.resident)],
    ['Nonresidents', noteText(s.nonresident)],
  ].filter((r) => !isBlank(r[1]));
  const none = typeof s.none_reason === 'string' ? s.none_reason : typeof s.reason === 'string' ? s.reason : null;
  if (!rows.length && !none) return '';
  const items = stepsSources(s).map((x) => sourceItem(meta, x)).filter(Boolean);
  return `<h2 class="h-sub" id="before">Before you apply</h2>
${rows.length ? factsList(rows) : ''}
${none ? `<p class="small">${esc(none)}</p>` : ''}
${typeof s.label === 'string' && !isBlank(s.label) ? `<p class="small">${esc(s.label.replace(/`/g, ''))}</p>` : ''}
${items.length ? `<details class="small"><summary>Agency lines (${esc(items.length)})</summary><ul class="source-list">${items.join('')}</ul></details>` : ''}`;
}

const when = (w) => {
  if (!w || typeof w !== 'object') return null;
  const d = fmtDate(w.date);
  // An agency that prints no zone has a note in its place ("not printed (…)"): said in words, not run into the time.
  const zone = isBlank(w.time_zone) ? '' : /^not printed/i.test(w.time_zone) ? '(no time zone printed)' : w.time_zone;
  const t = [w.time && clock(w.time), w.time && zone].filter((x) => !isBlank(x)).join(' ');
  return d ? `${d}${t ? `, ${t}` : ''}` : null;
};

const codeReason = (a) => [a.code_null_reason, a.application_code_reason, a.null_reason].find((x) => typeof x === 'string' && !isBlank(x)) || null;

function drawsBlock(site, meta, h, draws) {
  if (cancelledOf(h)) return '';
  const obtain = obtainOf(h);
  const some = obtain || obtainOf(h, 'NR') || obtainOf(h, 'R');
  if (some) {
    const words = obtainBlock(meta, some, obtain ? null : obtainOf(h, 'NR') ? 'Nonresidents' : 'Residents');
    return obtain ? words : `${words}\n${drawCards(site, meta, h, draws)}`;
  }
  return drawCards(site, meta, h, draws);
}

function obtainBlock(meta, obtain, who) {
  const src = obtain.source && typeof obtain.source === 'object' ? obtain.source : null;
  return `<h2 class="h-sub" ${who ? '' : ' id="apply"'}>How to get it${who ? ` (${who.toLowerCase()})` : ''}</h2><p><strong>${esc(obtainWords(obtain))}.</strong> ${who ? `${who} have no drawing to enter for this hunt.` : 'There is no drawing to enter for this hunt.'} ${esc(meta.agencyShort)}: “${esc(obtain.text)}”</p>${src ? `<ul class="source-list">${src.file ? sourceItem(meta, src, { quote: false }) : src.url ? `<li>${extLink(src.url, src.title || 'Where it is printed')}</li>` : ''}</ul>` : ''}`;
}

function drawCards(site, meta, h, draws) {
  const list = Array.isArray(h.draws) ? h.draws : [];
  if (!list.length) return h.kind === 'draw' ? `<h2 class="h-sub" id="apply">How to apply</h2><p>${esc(meta.agencyShort)} lists no application code for this hunt in the HuntPlan data. Check the agency's draw booklet.</p>` : '';
  const byId = new Map((draws || []).map((d) => [d.draw_id, d]));
  const drawsPage = hasRoute(site, `/${meta.slug}/draws/`) ? `/${meta.slug}/draws/` : hasRoute(site, '/deadlines/') ? '/deadlines/' : null;
  const sorted = [...list].sort((a, b) => {
    const ya = (byId.get(a.draw_id) || {}).season_year ?? 0;
    const yb = (byId.get(b.draw_id) || {}).season_year ?? 0;
    return yb - ya;
  });
  const cards = sorted
    .map((a) => {
      const drawn = byId.get(a.draw_id) || {};
      // A closing date the agency prints for this hunt alone stands in place of the drawing's (California's special hunts).
      const d = a.apply_close && (a.apply_close.date || a.apply_close.as_printed) ? { ...drawn, apply_close: a.apply_close } : drawn;
      const name = d.name || a.draw_id;
      const results = d.results && typeof d.results === 'object' ? d.results : null;
      return `<div class="info-card"><p class="info-kicker">${esc(shown(d.season_year != null ? `${d.season_year} season` : null, 'Draw'))}${d.status ? ` · ${esc(d.status)}` : ''}</p>
<h3>${drawsPage ? `<a href="${drawsPage}#d-${esc(codeSlug(a.draw_id))}">${esc(name)}</a>` : esc(name)}</h3>
${factsList([
  isBlank(a.application_code)
    ? ['Application code', /isn.t in HuntPlan yet/i.test(codeReason(a) || '') ? esc(codeReason(a)) : `None printed${codeReason(a) ? `: ${esc(codeReason(a))}` : ''}`, true]
    : [a.hunter_choice_number_note ? `${meta.agencyShort} hunt number` : 'Application code', `<strong>${esc(a.application_code)}</strong>`, true],
  ...(a.hunter_choice_number_note ? [['What to pick', [a.unit_group_as_printed && `unit group ${a.unit_group_as_printed}`, a.season_as_printed].filter(Boolean).join(', ') || 'this unit group and season', false]] : []),
  ...(!isBlank(a.license_name) && typeof a.license_name === 'string' ? [['License', a.license_name]] : []),
  ...(!isBlank(a.license_type_on_application) ? [['License type on the application', a.license_type_on_application]] : []),
  ['Apply from', when(d.apply_open)],
  ['Apply by', when(d.apply_close)],
  ...(results ? [['Results', when(results)]] : []),
], 'facts-tight')}
${!isBlank(a.choice_note) ? `<p class="small">${esc(a.choice_note)}</p>` : ''}
${d.apply_close && d.apply_close.date && !isBlank(d.apply_close.as_printed) ? `<p class="small">${esc(meta.agencyShort)}: “${esc(d.apply_close.as_printed)}”</p>` : ''}
${results && !isBlank(results.note) ? `<p class="small">Results date: ${esc(results.note)}</p>` : ''}
${a.code_source ? `<ul class="source-list small">${sourceItem(meta, a.code_source, { quote: false })}</ul>` : ''}</div>`;
    })
    .join('');
  return `<h2 class="h-sub" id="apply">How to apply</h2>
<p>${sorted.some((a) => a.hunter_choice_number_note) ? `${esc(meta.agencyShort)} gives each choice its own number inside its application site and doesn’t publish it. Pick the choice with this unit group and season.` : `The code to put on each application, as ${esc(meta.agencyShort)} prints it.`} ${drawsPage ? `See <a href="${drawsPage}">${esc(meta.name)} draws and deadlines</a>.` : ''}</p>
<div class="info-cards">${cards}</div>`;
}

/**
 * Which paid records a hunt has, as short words for page.json (never a figure): "R:p" residents' percent by point
 * level, "o" a percent without levels, "a" counts only; "h6" six years of history; "v" harvest; "w" agency lines
 * kept off the free page. Build only: it is given the paid record (src/western-hunt-pages.mjs).
 */
export function proKinds(paid) {
  if (!paid) return '';
  const isNum = (v) => typeof v === 'number';
  const hasPct = (r) => isNum(r.odds_pct_published) || isNum(r.drawn_pct_computed);
  const out = new Set();
  const odds = Array.isArray(paid.odds) ? paid.odds : [];
  const latest = odds.reduce((y, o) => Math.max(y, Number(o.year) || 0), 0);
  for (const o of odds.filter((x) => (Number(x.year) || 0) === latest)) {
    const lv = Array.isArray(o.by_point_level) ? o.by_point_level : [];
    if (lv.some(hasPct)) out.add(`${o.residency}:p`);
    else if (hasPct(o) && isBlank(o.no_odds_reason)) out.add(`${o.residency}:o`);
    else if (lv.length > 1) out.add(`${o.residency}:l`);
    else if (isNum(o.applicants_first_choice)) out.add(`${o.residency}:a`);
  }
  const years = new Set((paid.history || []).flatMap((x) => (x.years || []).map((y) => y.year))).size;
  if (years) out.add(`h${years}`);
  if (paid.features && Object.keys(paid.features).some((k) => /^harvest(_success_published)?$/.test(k) && !isBlank(paid.features[k]))) out.add('v');
  if (Array.isArray(paid.withheld) && paid.withheld.length) out.add('w');
  return [...out].join(' ');
}

const LOCK_WHO = [['R', 'residents'], ['NR', 'nonresidents'], ['combined', 'residents and nonresidents together, as the agency publishes them']];

/** What Pro shows for this hunt, in words; from page.json's `pro` when the build wrote it, else from the free record. */
export function lockItems(meta, h) {
  const kinds = meta.pro ? String(meta.pro[h.code] || '').split(' ').filter(Boolean) : null;
  const items = [];
  const odds = Array.isArray(h.odds) ? h.odds : [];
  const latest = odds.reduce((y, o) => Math.max(y, Number(o.year) || 0), 0);
  for (const [r, who] of LOCK_WHO) {
    // The agency's report can print an empty row for a group the hunt is closed to: nothing there to sell.
    if (r === 'NR' && h.closed_to_nonresidents === true) continue;
    const recs = odds.filter((o) => (Number(o.year) || 0) === latest && o.residency === r);
    const open = recs.filter((o) => isBlank(o.no_odds_reason));
    const drawYear = (recs.find((o) => o.odds_year) || {}).odds_year;
    const when = drawYear ? ` (${drawYear} draw)` : '';
    if (!kinds) {
      if (open.length) items.push(`Draw odds for ${who}${when}`);
      continue;
    }
    const has = (k) => kinds.includes(`${r}:${k}`);
    if (has('p')) items.push(`Draw odds at each point level for ${who}${when}`);
    else if (has('o')) items.push(`Draw odds for ${who}${when}`);
    else if (has('l')) items.push(`Applicants at each point level for ${who}${when}`);
    else if (has('a')) items.push(`Applicant numbers for ${who}${when}`);
  }
  if (!kinds) return [...items, 'Draw history by year and harvest results, where the agency publishes them'];
  if (kinds.some((k) => /:[po]$/.test(k)) && items.length) items.push('Applicants and tags drawn, next to the agency’s own lines');
  const years = Number((kinds.find((k) => /^h\d+$/.test(k)) || 'h0').slice(1));
  if (years) items.push(years > 1 ? `Draw history: ${years} years` : 'Draw history: 1 year so far');
  if (kinds.includes('v')) items.push('Harvest results for this hunt');
  if (!items.length && kinds.includes('w')) items.push('The agency lines with draw or harvest figures that this page leaves out');
  return items;
}

function paidLock(meta, h) {
  const odds = Array.isArray(h.odds) ? h.odds : [];
  const latest = odds.reduce((y, o) => Math.max(y, Number(o.year) || 0), 0);
  const reasons = odds
    .filter((o) => (Number(o.year) || 0) === latest && !isBlank(o.no_odds_reason))
    .map((o) => [o.residency === 'R' ? 'Residents' : o.residency === 'NR' ? 'Nonresidents' : 'Residents and nonresidents', o.no_odds_reason]);
  const uniq = reasons.filter((x, i) => reasons.findIndex((y) => y[0] === x[0] && y[1] === x[1]) === i);
  const items = lockItems(meta, h);
  return {
    lock: items.length
      ? proLock('What Pro shows for this hunt', items, { name: meta.name }, 'hunt-lock', '', `Included with the HuntPlan all-states plan. No HuntPlan app sells ${meta.name} on its own yet.`)
      : `<section class="pro-lock pro-none" id="hunt-lock" aria-labelledby="hunt-lock-h"><h2 id="hunt-lock-h">No draw odds for this hunt</h2><p>HuntPlan has no draw, history or harvest record from ${esc(meta.agencyShort)} for this hunt, so Pro adds nothing to this page. Everything we have is free here.</p></section>`,
    // The older hunt whose result stands in until this year's draw (src/older-results.mjs).
    older: h.older_hunt ? `<p class="callout" id="older-hunt"><strong>Last season’s match:</strong> this looks like the same hunt as <a href="/${esc(meta.slug)}/hunts/${esc(h.older_hunt.code)}/">${esc(h.older_hunt.hunt_id)}</a> in ${esc(h.older_hunt.year)}: same unit, weapon, bag limit and days of the season. ${esc(meta.agencyShort)} has not published a full list of old and new numbers, so HuntPlan matched them. Its ${esc(h.older_hunt.year)} draw result is on that page until the new one is out.</p>` : '',
    reasons: uniq.length ? `<p class="small"><strong>${items.length ? 'No odds for some groups' : 'Why there are no odds'}:</strong> ${uniq.map(([k, v]) => `${esc(k)}: ${esc(plainText(v))}`).join(' ')}</p>` : '',
  };
}

function otherYearsBlock(meta, h) {
  const ys = Array.isArray(h.otherYears) ? h.otherYears : [];
  if (!ys.length) return '';
  const rows = ys.flatMap((y) => (y.lines || []).map((l) => ({ year: y.year, l })));
  return `<h2 class="h-sub" id="other-years">Other years</h2>
<p>${esc(meta.agencyShort)} also printed this hunt number for ${esc(ys.map((y) => y.year).join(', '))}. This page shows the ${esc(h.year)} hunt; the other year's season and tags are below, as printed.</p>
<div class="table-scroll"><table class="table table-compact"><thead><tr><th>Year</th><th>Season</th><th>Tags</th><th>Bag limit</th></tr></thead><tbody>${rows
    .map(({ year, l }) => `<tr><td>${esc(year)}</td><td>${esc(seasonSummary(l))}</td><td>${esc(tagsSummary(l))}</td><td>${esc(shown(l.bag_limit))}</td></tr>`)
    .join('')}</tbody></table></div>`;
}

function sourcesBlock(meta, h) {
  const seen = new Set();
  const items = [];
  for (const l of h.lines || []) {
    const s = l.source;
    if (!s) continue;
    const k = `${s.file}|${s.page}|${s.line}`;
    if (seen.has(k)) continue;
    seen.add(k);
    items.push(sourceItem(meta, s, { quote: !sameLine(s, shownSource(h)) }));
  }
  return items.length
    ? `<ul class="source-list">${items.join('')}</ul>`
    : `<p>Source unavailable for this record. See the ${extLink(meta.agencyUrl, meta.agency)}.</p>`;
}

/** What the hunt-level figures above mean when the hunt has several areas (never claims one figure it lacks). */
function areaNote(h) {
  if (h.tags_basis === 'by_line') return 'Each line prints its own tags (see Tags by line); the seasons table lists every season.';
  if (h.tags_basis === 'whole') return "The tags above are the agency's figure for the whole hunt; the seasons table lists every season.";
  if (h.tags_basis === 'same') return 'Every area prints the same tag number; the seasons table lists every season.';
  return 'The seasons table lists every season.';
}

function hasRoute(site, href) {
  const r = site && site.routes;
  if (!r) return false;
  return Array.isArray(r) ? r.includes(href) : r.has ? r.has(href) : false;
}

// ---------------------------------------------------------------------------
// Pages

/** Title, description, body for one hunt (no layout). */
function topBlock(meta, h, { costs, draw, apply }) {
  const src = shownSource(h);
  const rec = (src && meta.sources && meta.sources[src.file]) || null;
  const at = costs && costs.hunts && costs.hunts[h.code];
  return `${cancelledOf(h) ? '' : costSection(costs, h.code, { slug: meta.slug, agency: meta.agencyShort })}
${actionRow({
    slug: meta.slug, st: meta.st, huntId: `w:${meta.slug}:${h.code}`, record: at ? at[1] : null, draw, apply, agency: meta.agencyShort, license: licenseTypeOf(meta.st, h),
    regs: rec && rec.url ? { url: rec.url, page: src.page } : null,
  })}
${checkedLine(rec && rec.retrieved ? fmtDate(rec.retrieved) : null, rec && rec.url ? [{ url: rec.url, title: sourceTitle(rec.title, src.file), page: src.page ?? null, year: h.year }] : [], { url: meta.agencyUrl, name: meta.agency })}`;
}

/** "either sex", "antlerless": the agency's short bag limit words, for a hunt with no fuller ones (Colorado). */
export const sexOf = (h) => (typeof h.bag_limit === 'string' && !bagCode(h.bag_limit) && h.bag_limit.trim().length <= 24 ? h.bag_limit.trim().toLowerCase().replace(/^antlered or buck$/, /sheep/.test(h.species || '') ? 'ram' : /goat/.test(h.species || '') ? 'male' : /deer|pronghorn/.test(h.species || '') ? 'buck' : 'antlered').replace(/^antlerless or doe$/, /sheep/.test(h.species || '') ? 'ewe' : /goat/.test(h.species || '') ? 'female' : /pronghorn/.test(h.species || '') ? 'doe' : 'antlerless').replace(/^either$|^either-sex$/, 'either sex') : '');
/** What the number is for, where the agency's record says it goes on the application. */
const numberUse = (meta, h, num) => {
  const own = (h.draws || []).filter((d) => d.application_code);
  if (!num.number || !own.length) return '';
  return own.some((d) => d.hunter_choice_number_note) ? 'On the application you pick this hunt by its unit group and dates.' : `Enter it on your ${meta.agencyShort} application.`;
};

export function huntPageParts({ site, meta, hunt: h, draws, costs = null, today = new Date().toISOString().slice(0, 10) }) {
  const id = huntId(h);
  const sp = speciesLabel(h.species);
  const path = huntPath(meta.slug, h.code);
  const kind = kindLabel(h);
  const num = huntNumber(h);
  const shownId = num.number || shown(h.name, id); // what the page calls the hunt: the agency's number, else its name
  const unitSuffix = num.number !== id || h.code !== codeSlug(id) && h.code !== `${codeSlug(id)}-${codeSlug(h.species)}` && Array.isArray(h.units) && h.units.length ? ` (units ${h.units.join(', ')})` : '';
  const nameHasId = num.number && String(h.name || '').toUpperCase().startsWith(num.number.toUpperCase());
  const plainName = shown(h.name, [sp, sexOf(h)].filter(Boolean).join(', '));
  const h1 = nameHasId || num.none ? plainName : `${num.number || id} — ${plainName}`;
  const who = whoCanApply(meta, h, draws);
  const youthOnly = h.youth && h.youth.youth_only === true;
  const weapons = Array.isArray(h.weapons) ? h.weapons : [];
  const tagsCell = (v) => shown(fmtInt(v) ?? v);
  const tagsFact = () => {
    if (!isBlank(h.tags_total)) return h.tags_basis === 'whole' ? `${tagsCell(h.tags_total)} (whole hunt)` : tagsCell(h.tags_total);
    if (!isBlank(h.tags_as_printed)) return asPrintedTags(h.tags_as_printed);
    if (tagLines(h).length) return `Differs by line: ${tagsSummary(h).replace(/ \(differs by line\)$/, '')} (see Tags by line)`;
    return tagsCell(h.tags_total);
  };

  const descriptions = [...new Set((h.lines || []).map((l) => l.description).filter((x) => !isBlank(x)).map(String))];
  const areas = (h.lines || []).map((l) => ({ units: Array.isArray(l.units) ? l.units.join(', ') : '', area: l.area_text })).filter((a) => !isBlank(a.area) || a.units);
  const uniqAreas = areas.filter((a, i) => areas.findIndex((b) => b.units === a.units && b.area === a.area) === i);
  const areaLong = areaText(h).length > 240;
  const areaRows = uniqAreas.filter((a) => !descriptions.includes(String(a.area)) || uniqAreas.length > 1);
  const closedNote = h.lines && h.lines[0] && h.lines[0].extra && h.lines[0].extra.closed_to_nonresidents_note;
  const { lock, reasons, older } = paidLock(meta, h);
  const stateHref = hasRoute(site, `/${meta.slug}/`) ? `/${meta.slug}/` : null;
  const crumbItems = [['/', 'Home'], ['/states/', 'States'], ...(stateHref ? [[stateHref, meta.name]] : []), [`/${meta.slug}/hunts/`, `${meta.name} hunts`], [`/${path}`, num.number ? `Hunt ${num.number}` : shownId]];
  const speciesHref = site && site.speciesPages && site.speciesPages[meta.slug] && site.speciesPages[meta.slug][codeSlug(h.species)];
  const agencySrc = (h.lines || []).map((l) => l.source && meta.sources && meta.sources[l.source.file]).find(Boolean);

  const cancelled = cancelledOf(h);
  const obtain = obtainOf(h);
  const closed = closedTo(h);
  const legal = isBlank(legalAnimal(h)) ? sexOf(h).replace(/^./, (c) => c.toUpperCase()) : legalAnimal(h);
  const season = seasonSummary(h);
  const parts = cancelled ? [] : seasonParts(h);
  const weapon = weapons.length > 1 ? weapons.join('; ') : h.weapon;
  const split = !isBlank(h.tags_resident) || !isBlank(h.tags_nonresident);
  const cut = (v) => !isBlank(v) && tileText(v).cut;
  const code = (Array.isArray(h.draws) ? h.draws : []).length;
  const byId = new Map((draws || []).map((d) => [d.draw_id, d]));
  const noDate = h.kind === 'draw' || code ? { label: 'Next deadline', value: null, sub: h.current === false ? '' : 'See how to apply below' } : null;
  const set = costs && costs.hunts && costs.hunts[h.code] ? costs.sets[costs.hunts[h.code][0]] : null;
  // Each residency's own drawings, with a drawing that comes first (Montana's nonresident combination license).
  const drawsOf = (r) => huntDraws([...(h.draws || []), ...(set ? set[r].draws.map((x) => ({ draw_id: x })) : [])], byId).filter((d) => drawFor(d, r));
  const agencyWords = 'No drawing. The agency’s words are below';
  const shut = { R: (closed.R && !obtainOf(h, 'R')) || !!(set && set.R.closed), NR: (closed.NR && !obtainOf(h, 'NR')) || !!(set && set.NR.closed) };
  // The hunt's own drawings come first; one that comes before them counts only when the hunt has none of its own.
  const ownDraws = (r) => { const all = drawsOf(r); const own = all.filter((d) => (h.draws || []).some((x) => x.draw_id === d.draw_id)); return own.length ? own : all; };
  const instead = (r) => { const o = obtainOf(h, r); return o && { label: 'How to get it', value: obtainWords(o), sub: agencyWords }; };
  const due = cancelled ? [] : deadlineTiles((r) => ownDraws(shut[r] && !shut[r === 'R' ? 'NR' : 'R'] ? (r === 'R' ? 'NR' : 'R') : r), today, noDate, { all: draws, kind: h.kind, year: h.year, seasonEnd: seasonEnd(h), instead });
  const splitCell = (v, r) => (shut[r] ? `not open to ${r === 'R' ? 'residents' : 'nonresidents'}` : `${r === 'R' ? 'resident' : 'nonresident'} ${tagsCell(v)}`);
  const splitText = split ? [splitCell(h.tags_resident, 'R'), splitCell(h.tags_nonresident, 'NR')].join(', ').replace(/^./, (c) => c.toUpperCase()) : '';
  const archery = parts.length && hasArcheryWindow(h) && !/arch|\bbow/i.test(String(weapon || ''));
  const glance = glanceStrip([
    { label: 'Season', value: season, lines: parts.map(sameYear) },
    { label: `${h.year} tags`, value: tagsFact(), sub: splitText },
    { label: weapons.length > 1 ? 'Weapons' : 'Weapon', value: weapon, sub: archery && !isBlank(weapon) ? 'Archery only in the archery season' : '' },
    ...(isBlank(legal) ? [] : [{ label: 'Legal animal', value: legal }]),
    { label: 'Who can apply', value: who },
    ...(h.current === false ? [] : due),
  ]);
  const unitsText = Array.isArray(h.units) && h.units.length ? h.units.join(', ') : null;
  const area = areaLong ? (unitsText ? `${unitsText} (boundary below)` : 'See the hunt area below') : areaText(h);
  // What the strip shows in full is not repeated here.
  const facts = [
    ['Hunt type', kind],
    ...(parts.length > TILE_LINES || (parts.length < 2 && cut(season)) ? [['Season', parts.join('; ')]] : []),
    ['What you can take', [legal, bagCode(h.bag_limit) ? (isBlank(legal) ? h.bag_limit : null) : h.bag_limit].filter((x, i, l) => !isBlank(x) && l.indexOf(x) === i).map((x, i, l) => (i < l.length - 1 ? String(x).replace(/\.$/, '') : x)).join('. ') || null],
    ...(cut(weapon) ? [[weapons.length > 1 ? 'Weapons' : 'Weapon', weapon]] : []),
    ...(cut(tagsFact()) ? [[`${h.year} tags`, tagsFact()]] : []),
    ...(cut(who) ? [['Who can apply', who]] : []),
    ...(isBlank(who) || (!isBlank(h.features && h.features.who_may_apply_words) && h.closed_to_nonresidents != null) ? [['Closed to nonresidents', yesNo(h.closed_to_nonresidents)]] : []),
    [meta.unitTerm || 'Unit / area', area],
    ...(unitsText && !area.includes(unitsText) ? [['Unit numbers', unitsText]] : []),
  ];
  const steps = stepsBlock(meta, h);
  const apply = drawsBlock(site, meta, h, draws);
  const flags = [cancelled ? 'Cancelled' : null, youthOnly ? 'Youth only' : null, h.closed_to_nonresidents === true && !/residents? only/i.test(String(who || '')) ? 'Residents only' : null, h.current === false ? `${h.year} hunt` : null].filter(Boolean);

  // Under the strip: what to do with this hunt, and what it costs. An earlier year's hunt number has neither.
  const top = h.current === false ? '' : topBlock(meta, h, { costs, draw: set ? ['R', 'NR'].some((r) => !set[r].closed && set[r].kind === 'draw') : h.kind === 'draw', apply: cancelled || h.kind === 'closed' || (shut.R && shut.NR) ? null : obtain || h.kind === 'registration' || (h.kind === 'general' && seasonEnd(h) && seasonEnd(h) < today) ? 'visit' : 'apply' });
  const unitWords = unitsText && unitsText.length <= 32 ? `${/^\d/.test(unitsText) ? `${unitWord(meta).replace(/ \/ .*/, '')}${h.units.length > 1 ? 's' : ''} ` : ''}${unitsText}` : null;
  const drawn = unitMapSVG(meta.slug, h.units, { code: h.code, species: h.species, term: unitWord(meta) });
  const unitMap = drawn || `<p class="wm-nomap"><strong>No map for this hunt.</strong> ${(h.units || []).filter(Boolean).length ? 'Our unit map doesn’t draw this area.' : 'It isn’t tied to one unit we can draw.'} See the area under Hunt details, or open the <a href="/${esc(meta.slug)}/map/">${esc(meta.name)} unit map</a>.</p>`;
  const body = `${crumbsFor(crumbItems, site.url)}
${pageHead([meta.name, sp, unitWords, `${h.year} data`].filter(Boolean).map(esc).join(' · '), esc(h1), `${numberLine(num, { slug: meta.slug, year: h.year, use: h.current === false ? '' : numberUse(meta, h, num) })}${h.current === false ? `<br>Always confirm with the ${extLink(meta.agencyUrl, meta.agency)} before applying.` : ''}`)}
${HUNTS_CSS}
${CHART_ASSETS}
${HUNT_TOP_ASSETS}${unitMap ? '\n<link rel="stylesheet" href="/western-map.css">' : ''}
${glance}
<section class="section section-tight hunt-body"><div class="wrap state-layout">
  <div class="hunt-main">
    ${cancelledBox(cancelled, meta.agencyShort)}
    ${olderSeasonNote(meta, h, today)}
    ${top}
    ${jumpLinks([['details', 'Details'], ['hunt-paid', 'Draw odds'], apply && ['apply', 'How to apply'], steps && ['before', 'What you need first'], ['sources', 'Sources']])}
    ${flags.length ? `<div class="hunt-chips">${flags.map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</div>` : ''}
    ${h.current === false ? `<p class="callout">${earlierNote(meta, h, today)}</p>` : ''}
    ${chartCard({ title: 'Season', body: cancelled ? '' : seasonStrip(isoRanges(seasonRows(h))) })}
    ${h.current === false ? '' : tagCompare({ bins: meta.tagBins && meta.tagBins[h.species], tags: h.tags_total, species: h.species, state: meta.name })}
    ${sourceCard(meta, h)}
    ${unitMap}
    <h2 class="h-sub" id="details">Hunt details</h2>
    ${factsList(facts)}
    ${nullReasons(meta, h)}
    ${closedNote && typeof closedNote.text === 'string' ? `<p class="small">${esc(closedNote.text)}</p>` : ''}
    ${notesBlock(meta, h)}
    ${seasonsTable(meta, h)}
    ${tagLinesBlock(meta, h)}
    ${wholeHuntBlock(meta, h)}
    ${quotaBlock(meta, h)}

    <section id="hunt-paid" class="hunt-paid" data-state="${esc(meta.slug)}" data-hunt-code="${esc(h.code)}" data-year="${esc(h.year)}" data-agency="${esc(meta.agencyShort)}">
      ${older}
      ${lock}
    </section>
    ${reasons}

    ${apply}
    ${steps}
    ${youthBlock(meta, h)}

    <h2 class="h-sub">Official hunt description</h2>
    ${descriptions.length ? `<blockquote class="official-desc">${descriptions.map((d) => `<p>${esc(webText(d)).replace(/\n+/g, '</p><p>')}</p>`).join('')}<footer>Official source: ${esc(meta.agency)}</footer></blockquote>` : `<p>Not published by ${esc(meta.agencyShort)} for this hunt. See the official source below.</p>`}${(h.lines || []).some((l) => l && l.paid_text_withheld) ? `<p class="small">${PAID_TEXT_NOTE}</p>` : ''}
    ${uniqAreas.length > 1 || (areaLong && areaRows.length) ? `<h2 class="h-sub">Hunt area</h2>${uniqAreas.length > 1 ? `<p>${esc(meta.agencyShort)} lists this hunt under ${esc(plural(uniqAreas.length, 'area'))}. ${areaNote(h)}</p>` : ''}<ul class="link-list">${areaRows.map((a) => `<li>${esc(webText(shown(a.area, ''))).replace(/\n+/g, '<br>')}${a.units ? ` <span class="small">(${esc(a.units)})</span>` : ''}</li>`).join('')}</ul>` : ''}

    ${otherYearsBlock(meta, h)}

    <h2 class="h-sub" id="sources">Official sources</h2>
    ${sourcesBlock(meta, h)}
    <p class="small">Data year ${esc(h.year)}${meta.generated ? ` · HuntPlan data updated ${esc(fmtDate(meta.generated))}` : ''}. Something wrong? <a href="/report-data/?state=${esc(meta.slug)}&amp;huntCode=${encodeURIComponent(id)}&amp;year=${esc(h.year)}">Report incorrect data</a> for ${num.number ? `hunt ${esc(num.number)}` : 'this hunt'}.</p>
    ${disclaimerBlock()}
  </div>
  <aside class="side">
    <div class="side-card"><h3>Actions</h3>
      ${h.current === false ? '' : `<a href="/hunts/?state=${esc(meta.slug)}&amp;code=${encodeURIComponent(h.code)}">Open in Hunt Explorer</a>
      `}<a href="/plan/">Open the Application Planner</a>
      ${agencySrc ? `<a href="${esc(agencySrc.url)}" rel="noopener">Open agency source</a>` : ''}
    </div>
    <div class="side-card"><h3>${esc(meta.name)}</h3>${speciesHref ? `<a href="${esc(speciesHref)}">${esc(meta.name)} ${esc(inWords(sp))} hunts</a>` : ''}<a href="/${esc(meta.slug)}/hunts/">All ${esc(meta.name)} hunts</a>${hasRoute(site, `/${meta.slug}/draws/`) ? `<a href="/${esc(meta.slug)}/draws/">${esc(meta.name)} draws</a>` : ''}${stateHref ? `<a href="${stateHref}">${esc(meta.name)} overview →</a>` : ''}<a href="/data-status/">Data status</a></div>
  </aside>
</div></section>
<script type="module" src="/js/western-hunt.js"></script>`;

  const nameShort = shown(h.name, sp).length > 90 ? `${shown(h.name, sp).slice(0, 88).replace(/\s+\S*$/, '')}…` : shown(h.name, sp);
  const title = num.number ? `${meta.name} hunt ${num.number}${unitSuffix} — ${nameShort}` : `${meta.name} ${nameShort}${unitSuffix}`;
  const tags = tagsSummary(h);
  const description = `${meta.name} ${num.number ? `hunt ${num.number}: ` : ''}${shown(h.name, sp)}. ${sp}${h.weapon ? `, ${h.weapon}` : ''}, season ${season}.${tags !== NOT_PUBLISHED ? ` ${h.year} tags: ${tags}.` : ''} ${h.year} data from ${meta.agency}: application code, deadlines, quota and the official source.`
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
  return { title, description, path, body: focusTables(body) };
}

/** Fill a shell (src/layout.mjs output with TOKENS) with a page. */
export function fillShell(shell, { title, description, path, body }) {
  return String(shell)
    .split(TOKENS.title).join(esc(title))
    .split(TOKENS.description).join(esc(description))
    .split(TOKENS.path).join(esc(path))
    .split(TOKENS.body).join(body);
}

/** The whole hunt page. */
export function renderHuntPage({ site, meta, hunt, draws, costs, today }) {
  const parts = huntPageParts({ site, meta, hunt, draws, costs, today });
  return { status: 200, ...parts, html: fillShell(site.page, parts) };
}

/** A real 404 page for an unknown hunt code (noindex, same layout). */
export function renderNotFound({ site, meta, slug, code }) {
  const name = (meta && meta.name) || slug;
  const body = `${pageHead('404', 'Hunt not found', `HuntPlan has no ${esc(name)} hunt “${esc(String(code || '').slice(0, 80))}” in its data.`)}
<section class="section"><div class="wrap"><p>Hunt numbers change from year to year. Find the hunt in the list, or search every state in the Hunt Explorer.</p>
<div class="cta-row"><a class="btn btn-accent" href="/${esc(slug)}/hunts/">All ${esc(name)} hunts</a><a class="btn btn-ghost btn-ghost-dark" href="/hunts/">Hunt Explorer</a><a class="btn btn-ghost btn-ghost-dark" href="/">HuntPlan home</a></div></div></section>`;
  const title = 'Hunt not found';
  return { status: 404, title, html: fillShell(site.notFound, { title, description: `No ${name} hunt by that code.`, path: '404', body }) };
}
