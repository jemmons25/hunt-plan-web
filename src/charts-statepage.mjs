// Figures for the 12 state pages (/<slug>/): the key-figure band with the next deadline, the weapon counts, the
// "points or random" bar on each point system and Oregon's featured unit tours. Free data only (docs/CHARTS.md).
// Styles: public/statepage.css. Browser side: public/js/state-page.js.
import { esc } from './layout.mjs';
import { WESTERN_SLUGS } from './western-slugs.mjs';
import { westernState } from './western-data.mjs';
import { stateCtx, mmss } from './hunt-common.mjs';
import { WEAPONS, WEAPON_WORDS, weaponClasses } from '../public/js/finder-core.js';

const fmt = (n) => n.toLocaleString('en-US');
const plural = (n, one, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** Stylesheets of a state page, linked in <head> so nothing moves while it loads. */
export const STATE_PAGE_STYLES = ['/hunts.css', '/deadlines.css', '/states.css', '/charts.css', '/statepage.css'];

/** The Hunt Finder with this state and the given filters picked. The charts count youth hunts, so the link shows them. */
export const finderHref = (slug, filters) => `/hunts/?${new URLSearchParams({ states: slug, ...filters, youth: 'all' })}`;

/**
 * The dark band under the page title. figures: [{ label, value (text), href?, link? }]; next: { title, date, text?,
 * href, link, live? }. With `live`, state-page.js swaps in the next date from the page's own deadline table, because
 * the page may be older than today.
 */
export function keyFigures({ figures, next, actions = '', note = '' }) {
  const list = figures.filter((f) => f.value);
  if (!list.length && !next) return '';
  return `<section class="sp-top topo"><div class="wrap">
<div class="sp-band">
${next ? `<div class="sp-next"${next.live ? ' id="sp-next"' : ''}><p class="sp-next-k">${esc(next.title)}</p><p class="sp-next-date">${esc(next.date)}</p>${next.text ? `<p class="sp-next-text">${esc(next.text)}</p>` : ''}<p class="sp-next-go"><a href="${esc(next.href)}">${esc(next.link)}</a></p></div>` : ''}
<dl class="sp-figs" id="counts">${list.map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}${f.href ? ` <a href="${esc(f.href)}">${esc(f.link)}</a>` : ''}</dd></div>`).join('')}</dl>
</div>
${actions ? `<p class="cta-row sp-links">${actions}</p>` : ''}
${note ? `<p class="small sp-note">${note}</p>` : ''}
</div></section>`;
}

/** Rule text folded under its own heading. `html` must hold the whole text: nothing is shortened. */
export const fold = (title, html, { count = '', level = 'h3', open = false } = {}) =>
  `<details class="sp-fold"${open ? ' open' : ''}><summary><${level}>${esc(title)}</${level}>${count ? `<span>${esc(count)}</span>` : ''}</summary><div class="sp-fold-body">${html}</div></details>`;

/**
 * Hunts by weapon class, read from the agency's own weapon words the way the Hunt Finder reads them:
 * { rows: [{ weapon, label, count }], unread }. A hunt open to two weapons counts in both.
 */
export function huntsByWeapon(slug) {
  const hunts = WESTERN_SLUGS.includes(slug)
    ? ((westernState(slug) || {}).hunts || []).filter((h) => h.current !== false).map((h) => h.weapon)
    : stateCtx(slug).hunts.map((h) => h.weapon || (h.details && h.details.weaponType));
  const n = Object.fromEntries(WEAPONS.map((w) => [w, 0]));
  let unread = 0;
  for (const text of hunts) {
    const { classes } = weaponClasses(text);
    if (!classes.length) unread++;
    for (const c of classes) n[c]++;
  }
  const rows = WEAPONS.filter((w) => n[w]).map((w) => ({ weapon: w, label: cap(WEAPON_WORDS[w]), count: n[w] }));
  return { rows: rows.sort((a, b) => b.count - a.count), unread };
}

/** The value at least half the list is at or under (a real value from the list), or null. */
export function halfAtOrUnder(list) {
  const v = list.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  return v.length ? v[Math.ceil(v.length / 2) - 1] : null;
}

/* ------------------------------------------------------ points or random -- */

const POOLS = {
  points_rank: ['Most points first', 'sp-points'],
  weighted_random: ['Random, points help', 'sp-weighted'],
  random_weighted_by_points: ['Random, points help', 'sp-weighted'],
  random_weighted_by_squared_points: ['Random, points help', 'sp-weighted'],
  random: ['Random', 'sp-random'],
  random_no_points: ['Random', 'sp-random'],
  random_all_unsuccessful: ['Random', 'sp-random'],
};

/**
 * How one point system shares out its tags: [{ label, cls, pct }], or null unless the agency's lines give a plain
 * percent for every share, with no "up to" or other condition, and the shares make 100.
 */
export function drawPools(split) {
  const lines = Array.isArray(split) ? split : [];
  if (!lines.length || lines.some((t) => !t || typeof t.share_pct !== 'number' || t.share_qualifier || t.when || !POOLS[t.by])) return null;
  if (Math.round(lines.reduce((n, t) => n + t.share_pct, 0) * 100) !== 10000) return null;
  const out = [];
  for (const t of lines) {
    const [label, cls] = POOLS[t.by];
    const seen = out.find((x) => x.cls === cls);
    if (seen) seen.pct += t.share_pct;
    else out.push({ label, cls, pct: t.share_pct });
  }
  return out;
}

export function poolsBar(split) {
  const pools = drawPools(split);
  if (!pools) return '';
  return `<div class="sp-pools"><div class="sp-pool-bar" aria-hidden="true">${pools.map((p) => `<span class="${p.cls}" style="width:${p.pct}%"></span>`).join('')}</div><ul>${pools.map((p) => `<li><span class="sp-key ${p.cls}" aria-hidden="true"></span><strong>${p.pct}%</strong> ${esc(p.label.toLowerCase())}</li>`).join('')}</ul></div>`;
}

/* --------------------------------------------------------- unit tours -- */

/** The tours to feature: the unit tours that cover the most of this year's hunts, elk units and deer areas both. */
export function featuredTours(ctx, { elk = 3, other = 2 } = {}) {
  const hunts = new Map();
  for (const e of ctx.huntEntries) {
    const k = e.hunt.details && e.hunt.details.recapVideoKey;
    if (k) hunts.set(k, (hunts.get(k) || 0) + 1);
  }
  const list = [...ctx.videos.values()]
    .filter((v) => v.posterUrl && ctx.videoHome.get(v.key) && hunts.get(v.key))
    .map((v) => ({ v, hunts: hunts.get(v.key), href: `/${ctx.videoHome.get(v.key).path}#video` }))
    .sort((a, b) => b.hunts - a.hunts || a.v.key.localeCompare(b.v.key, 'en', { numeric: true }));
  return [...list.filter((x) => x.v.species === 'elk').slice(0, elk), ...list.filter((x) => x.v.species !== 'elk').slice(0, other)];
}

/** The state's unit tours: one that plays here, the rest linked to their units. '' where the state has none. */
export function tourFeature(s) {
  const ctx = stateCtx(s.slug);
  const [first, ...rest] = featuredTours(ctx);
  if (!first) return '';
  const secs = (v) => v.parts.reduce((t, p) => t + (Number(p.seconds) || 0), 0);
  const meta = (x) => [plural(x.hunts, 'hunt'), plural(x.v.parts.length, 'part'), secs(x.v) ? mmss(secs(x.v)) : ''].filter(Boolean).join(' · ');
  const img = (v) => `<img src="${esc(v.posterUrl)}" alt="" width="640" height="360" loading="lazy" decoding="async">`;
  const play = '<span class="sp-play" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span>';
  const p1 = first.v.parts[0];
  return `<section class="sp-tours topo" aria-labelledby="tours"><div class="wrap">
<div class="sp-tours-head"><h2 id="tours">See the unit before you apply</h2><p>${esc(plural(ctx.videos.size, 'narrated map tour'))} of ${esc(s.name)} units and deer hunt areas: the hunts, the land, and how to get in and camp. These cover the most hunts.</p></div>
<div class="sp-tours-grid">
<div class="sp-tour-main"><a class="sp-poster" id="sp-tour" href="${esc(first.href)}" data-src="${esc(p1.url)}" data-title="${esc(`${first.v.title}, part 1: ${p1.title || 'tour'}`)}">${img(first.v)}${play}<span class="visually-hidden">Play the ${esc(first.v.title)} tour</span></a>
<h3><a href="${esc(first.href)}">${esc(first.v.title)}</a></h3><p>${esc(meta(first))}</p>
<ol>${first.v.parts.map((p) => `<li>${esc(p.title || 'Tour')}${p.seconds ? ` <span>${esc(mmss(p.seconds))}</span>` : ''}</li>`).join('')}</ol></div>
<ul class="sp-tour-list">${rest.map((x) => `<li><a href="${esc(x.href)}"><span class="sp-poster">${img(x.v)}${play}</span><strong>${esc(x.v.title)}</strong></a><span>${esc(meta(x))}</span></li>`).join('')}</ul>
</div>
<p class="sp-tours-go"><a class="btn btn-accent" href="/${esc(s.slug)}/videos/">All ${esc(fmt(ctx.videos.size))} video tours</a> <span class="small">Tours play online, with sound.</span></p>
</div></section>`;
}
