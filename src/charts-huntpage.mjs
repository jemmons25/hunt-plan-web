// The top of every hunt page (static Oregon and Idaho pages, and the western pages the Function renders): the
// at-a-glance strip, the jump links and the card that quotes the agency's own line. Free figures only.
// Runs in Workers too: import-free modules only, no node:*, no process.env.
import { esc, isBlank, extLink, fmtDate, NOT_PUBLISHED } from './hunt-html.mjs';

/** Longest text a strip tile shows. A longer value keeps its own row in the details table. */
export const TILE_MAX = 72;

const first = (text) => String(text).split('; ')[0];
/** { text, cut }: the value itself, or its first part with "and more below" when it is too long for a tile. */
export function tileText(v) {
  const s = String(v);
  if (s.length <= TILE_MAX) return { text: s, cut: false };
  const head = first(s);
  if (head.length <= TILE_MAX) return { text: head, more: 'More in the details below', cut: true };
  return { text: `${head.slice(0, TILE_MAX - 8).replace(/\s+\S*$/, '')}…`, more: 'In full in the details below', cut: true };
}

/** tiles: [{ label, value, sub?, subHtml?, date? }]. A blank value reads "Not published". `date` marks a deadline tile. */
export function glanceStrip(tiles) {
  return `<section class="glance wrap" aria-labelledby="glance-h"><h2 class="visually-hidden" id="glance-h">At a glance</h2><dl>${tiles
    .filter(Boolean)
    .map((t) => {
      const none = isBlank(t.value);
      const x = none ? { text: NOT_PUBLISHED } : tileText(t.value);
      const sub = [x.more, t.sub].filter(Boolean).map(esc).join('. ') || t.subHtml || '';
      return `<div${t.res ? ` data-res-tile="${t.res}"${t.res === 'NR' ? ' hidden' : ''}` : ''}${t.date ? ` data-deadline="${esc(t.date)}"` : ''}><dt>${esc(t.label)}</dt><dd><span class="glance-v${none ? ' is-none' : ''}">${esc(x.text)}</span>${sub ? ` <span class="glance-s">${sub}</span>` : ''}</dd></div>`;
    })
    .join('')}</dl></section>`;
}

/** Links to the parts of a long page. links: [[id, label]] (falsy entries are skipped). */
export const jumpLinks = (links) =>
  `<nav class="jump hunt-jump" aria-label="On this page">${links.filter(Boolean).map(([id, label]) => `<a href="#${esc(id)}">${esc(label)}</a>`).join('')}</nav>`;

/**
 * The deadline tile from the agency's draw records. draws: [{ name, season_year, apply_close: { date, time, time_zone } }].
 * The next date on or after `today` (ISO); else the latest one, marked as passed. null when no record has a date.
 */
export function deadlineTile(draws, today) {
  const dated = (draws || []).filter((d) => d && d.apply_close && /^\d{4}-\d{2}-\d{2}$/.test(String(d.apply_close.date || '')));
  if (!dated.length) return null;
  const by = [...dated].sort((a, b) => a.apply_close.date.localeCompare(b.apply_close.date));
  const next = by.find((d) => d.apply_close.date >= today);
  // All passed: the main drawing's date says more than a leftover sale's.
  const main = by.filter((d) => !/leftover/i.test(String(d.name)));
  const d = next || (main.length ? main : by).at(-1);
  const at = d.apply_close;
  // The agency has a record for a later season but no date in it yet: say that, rather than leave a past date alone.
  const coming = next ? null : (draws || []).find((x) => x && Number(x.season_year) > Number(d.season_year) && !(x.apply_close && x.apply_close.date));
  // A time with no zone printed says so (the agency's record keeps a note in the zone's place).
  const zone = isBlank(at.time_zone) ? '' : /^not (?:printed|stated)/i.test(at.time_zone) ? '(no time zone printed)' : at.time_zone;
  const time = isBlank(at.time) ? '' : [at.time, zone].filter(Boolean).join(' ');
  return {
    label: next ? 'Next deadline' : 'Last printed deadline',
    value: `${fmtDate(at.date)}${time ? `, ${time}` : ''}`,
    sub: next ? d.name || '' : `Passed. ${coming ? `The ${coming.season_year} date isn’t published yet.` : d.name || ''}`.trim(),
    date: next ? at.date : null,
  };
}

/**
 * The deadline tiles for each residency, from drawsOf('R') and drawsOf('NR'): one tile when they are the same, else two,
 * the nonresident one hidden until /js/hunt-top.js shows it with the residency switch.
 */
export function deadlineTiles(drawsOf, today, blank = null) {
  const [r, nr] = ['R', 'NR'].map((x) => deadlineTile(drawsOf(x), today) || blank);
  if (!r || !nr || JSON.stringify(r) === JSON.stringify(nr)) return [r || nr];
  return [{ ...r, label: `${r.label}, residents`, res: 'R' }, { ...nr, label: `${nr.label}, nonresidents`, res: 'NR' }];
}

/**
 * "The agency's own line": the printed line this hunt comes from, word for word, with its file and page.
 * line null: only where it is printed. note: why the line is not quoted.
 */
export function agencyCard({ agency, line = null, url = null, title = null, where = [], note = '', more = '' }) {
  if (!title && !line) return '';
  const quoted = !isBlank(line);
  return `<section class="agency-card" aria-labelledby="agency-line-h"><h2 id="agency-line-h">${quoted ? 'The agency’s own line' : `Where ${esc(agency)} prints this hunt`}</h2>
${quoted ? `<p>This is what ${esc(agency)} printed for this hunt, word for word. Check our figures against it.</p><code class="agency-line">${esc(line)}</code>` : ''}
${note ? `<p class="small">${esc(note)}</p>` : ''}
<p class="agency-where">${[title ? extLink(url, title) : '', ...where.filter(Boolean).map(esc)].filter(Boolean).join(' · ')}</p>
<p class="small">${more ? `${esc(more)} ` : ''}<a href="#sources">Every source for this page</a></p></section>`;
}
