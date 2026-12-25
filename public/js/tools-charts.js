// The overlap chart of Overlapping Hunt Pressure: this hunt's season on top, each overlapping hunt's below it, with its
// tag number. Pure strings, used by the build (src/tools-pages.mjs) and by tools.js, from the tool's own rows
// (engine/tools/index.js overlapPressure). Free figures only: season dates and tag numbers.
import { chartCard } from './charts.js';
import { newestField, yearRanges } from './finder-core.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slugify = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const DAY = 86400000;
const r2 = (n) => Math.round(n * 100) / 100;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Whole months in hunting-year order (July = 0) from a day since 1970, plus the share of the month gone by. */
function monthPos(day, end) {
  const d = new Date(day * DAY);
  const m = d.getUTCMonth();
  const len = new Date(Date.UTC(d.getUTCFullYear(), m + 1, 0)).getUTCDate();
  return ((m + 6) % 12) + (d.getUTCDate() - (end ? 0 : 1)) / len;
}
/** A hunt's printed season as [from, to] pairs in months since July 1; a season over July 1 is two pairs. */
export function seasonSpans(text) {
  return yearRanges(text, 2027).filter((r) => r.end >= r.start).flatMap((r) => {
    const a = monthPos(r.start, false);
    const b = monthPos(r.end, true);
    return b > a ? [[a, b]] : [[a, 12], [0, b]];
  });
}

/** hunt = the app record; rows = overlapPressure().visibleRows. '' when the hunt's own season can't be drawn. */
export function overlapChart({ slug, hunt, rows, hidden = 0, level = 'h3' }) {
  const own = seasonSpans(hunt.seasonDatesText);
  const list = rows.map((r) => ({ h: r.hunt, spans: seasonSpans(r.hunt.seasonDatesText), tags: Number(newestField(r.hunt, 'tagsAuthorized')) })).filter((r) => r.spans.length);
  if (!own.length || !list.length) return '';
  const all = [...own, ...list.flatMap((r) => r.spans)];
  const lo = Math.floor(Math.min(...all.map((s) => s[0])));
  const hi = Math.max(lo + 1, Math.ceil(Math.max(...all.map((s) => s[1]))));
  const n = hi - lo;
  const pos = ([a, b]) => `left:${r2(((a - lo) / n) * 100)}%;width:${r2(((b - a) / n) * 100)}%`;
  const top = Math.max(1, ...list.map((r) => (Number.isFinite(r.tags) ? r.tags : 0)));
  const row = (h, spans, tags, mine) => {
    const tagText = Number.isFinite(tags) ? `${tags.toLocaleString('en-US')} ${tags === 1 ? 'tag' : 'tags'}` : 'Tags not published';
    return `<li${mine ? ' class="is-mine"' : ''} data-tip="${esc(`${h.huntNumber}: ${h.seasonDatesText}, ${tagText}`)}"><span class="ov-name"><a href="/${esc(slug)}/hunts/${esc(slugify(h.huntNumber))}/">${esc(h.huntNumber)}</a> <span>${esc(h.species || '')}</span></span><span class="ov-track" style="--m:${n}">${mine ? '' : own.map((s) => `<i class="ov-band" style="${pos(s)}"></i>`).join('')}${spans.map((s) => `<i class="ss-bar" style="${pos(s)}"></i>`).join('')}</span><span class="ov-date">${esc(h.seasonDatesText)}</span><span class="ov-tags"><span>${esc(tagText)}</span>${!mine && tags > 0 ? `<i style="width:${r2((tags / top) * 100)}%"></i>` : ''}</span></li>`;
  };
  return chartCard({
    title: `Who else is in the field during ${hunt.huntNumber}`,
    sub: 'The shaded band is this hunt’s season. Each bar below it is another hunt in the same area or unit.',
    cls: 'ov-chart',
    level,
    body: `<ul class="ov">${row(hunt, own, Number(newestField(hunt, 'tagsAuthorized') ?? NaN), true)}${list.map((r) => row(r.h, r.spans, r.tags, false)).join('')}<li class="ov-axis" aria-hidden="true"><span style="--m:${n}">${Array.from({ length: n }, (_, i) => `<span>${MON[(lo + i + 6) % 12]}</span>`).join('')}</span></li></ul>`,
    note: `Season dates and tag numbers as the agency prints them.${hidden ? ` ${hidden} more overlapping ${hidden === 1 ? 'hunt is' : 'hunts are'} not drawn.` : ''}`,
  });
}
