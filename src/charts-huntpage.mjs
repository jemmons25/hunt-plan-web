// The top of every hunt page (static Oregon and Idaho pages, and the western pages the Function renders): the
// at-a-glance strip, the jump links and the card that quotes the agency's own line. Free figures only.
// Runs in Workers too: import-free modules only, no node:*, no process.env.
import { esc, isBlank, extLink, NOT_PUBLISHED } from './hunt-html.mjs';
import { readableLine } from '../public/js/readable-line.js';
import { deadlineTile } from '../public/js/hunt-deadline.js';

export { deadlineTile };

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

/** Most lines a tile lists before it points to the table below. */
export const TILE_LINES = 6;

/**
 * tiles: [{ label, value, lines?, sub?, subHtml?, date? }]. A blank value reads "Not published". `date` marks a deadline tile.
 * lines: a value of several parts (each open window of a season), one to a line, never cut to its first part.
 */
export function glanceStrip(tiles) {
  return `<section class="glance wrap" aria-labelledby="glance-h"><h2 class="visually-hidden" id="glance-h">At a glance</h2><dl>${tiles
    .filter(Boolean)
    .map((t) => {
      const list = Array.isArray(t.lines) && t.lines.length > 1 ? t.lines : null;
      const none = isBlank(t.value) && !list;
      const x = list ? { more: list.length > TILE_LINES ? `${list.length - TILE_LINES} more in the details below` : '' } : none ? { text: NOT_PUBLISHED } : tileText(t.value);
      const value = list ? list.slice(0, TILE_LINES).map((l) => `<span class="glance-line">${esc(l)}</span>`).join(' ') : esc(x.text);
      const sub = [x.more, t.sub].filter(Boolean).map(esc).join('. ') || t.subHtml || '';
      return `<div${t.res ? ` data-res-tile="${t.res}"${t.res === 'NR' ? ' hidden' : ''}` : ''}${t.date ? ` data-deadline="${esc(t.date)}"` : ''}><dt>${esc(t.label)}</dt><dd><span class="glance-v${none ? ' is-none' : ''}${list ? ' is-list' : ''}">${value}</span>${sub ? ` <span class="glance-s">${sub}</span>` : ''}</dd></div>`;
    })
    .join('')}</dl></section>`;
}

/** Links to the parts of a long page. links: [[id, label]] (falsy entries are skipped). */
export const jumpLinks = (links) =>
  `<nav class="jump hunt-jump" aria-label="On this page">${links.filter(Boolean).map(([id, label]) => `<a href="#${esc(id)}">${esc(label)}</a>`).join('')}</nav>`;

/**
 * The deadline tiles for each residency, from drawsOf('R') and drawsOf('NR'): one tile when they are the same, else two,
 * the nonresident one hidden until /js/hunt-top.js shows it with the residency switch. opts: public/js/hunt-deadline.js,
 * and instead(residency), the tile that takes the deadline's place for a permit that isn't drawn.
 */
export function deadlineTiles(drawsOf, today, blank = null, opts = {}) {
  const [r, nr] = ['R', 'NR'].map((x) => (opts.instead && opts.instead(x)) || deadlineTile(drawsOf(x), today, opts) || blank);
  if (!r || !nr || JSON.stringify(r) === JSON.stringify(nr)) return [r || nr];
  return [{ ...r, label: `${r.label}, residents`, res: 'R' }, { ...nr, label: `${nr.label}, nonresidents`, res: 'NR' }];
}

/**
 * "The agency's own line": the printed line this hunt comes from, word for word, with its file and page.
 * line null: only where it is printed. note: why the line is not quoted.
 */
export function agencyCard({ agency, line = null, url = null, title = null, where = [], note = '', more = '' }) {
  if (!title && !line) return '';
  const said = readableLine(line);
  const quoted = !!said.text;
  return `<section class="agency-card" aria-labelledby="agency-line-h"><h2 id="agency-line-h">${quoted ? (said.reworded ? `What ${esc(agency)} lists for this hunt` : 'The agency’s own line') : `Where ${esc(agency)} prints this hunt`}</h2>
${!quoted ? '' : said.reworded ? `<p>These come from ${esc(agency)}’s own online record of this hunt. Check our figures against them.</p><p class="agency-line agency-words">${esc(said.text).replace(/\n/g, '<br>')}</p>` : `<p>This is what ${esc(agency)} printed for this hunt, word for word. Check our figures against it.</p><code class="agency-line">${esc(said.text)}</code>`}
${note ? `<p class="small">${esc(note)}</p>` : ''}
<p class="agency-where">${[title ? extLink(url, title) : '', ...where.filter(Boolean).map(esc)].filter(Boolean).join(' · ')}</p>
<p class="small">${more ? `${esc(more)} ` : ''}<a href="#sources">Every source for this page</a></p></section>`;
}
