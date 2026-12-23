// /<state>/videos/ — every narrated unit / deer-area video tour the app holds (data/app/<state>/videos.json).
// The players themselves sit on each unit page (and on each hunt page that has a tour, as in the app, where the
// tour is on the full hunt page). Videos stream from the app's R2 URLs; nothing is copied into the site.
// The app does not put the tours behind Pro (free users see them on the full hunt page), so they are free here too.

import { LIVE_STATES } from './states.mjs';
import { esc, pageHead, crumbs, disclaimerBlock } from './layout.mjs';
import { stateCtx, HUNTS_CSS, mmss, num, plural, fmtDate } from './hunt-common.mjs';

const SPECIES_LABEL = { elk: 'Elk units', deer: '2026 deer hunt areas' };

function videoIndex(ctx) {
  const { s, state } = ctx;
  const vids = [...ctx.videos.values()];
  const groups = new Map();
  for (const v of vids) {
    const k = v.species || 'other';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(v);
  }
  for (const list of groups.values()) list.sort((a, b) => String(a.unit).localeCompare(String(b.unit), 'en', { numeric: true }));
  const card = (v) => {
    const home = ctx.videoHome.get(v.key);
    const total = v.parts.reduce((t, p) => t + (num(p.seconds) || 0), 0);
    const href = home ? `/${home.path}#video` : null;
    const huntsWith = ctx.huntEntries.filter((e) => e.hunt.details && e.hunt.details.recapVideoKey === v.key);
    const first = !home && huntsWith[0] ? `/${huntsWith[0].path}#video` : null;
    const link = href || first;
    return `<li class="video-card">${v.posterUrl ? `<img src="${esc(v.posterUrl)}" alt="" loading="lazy" decoding="async" width="320" height="180">` : ''}
<div><strong>${link ? `<a href="${esc(link)}">${esc(v.title)}</a>` : esc(v.title)}</strong>
<span class="small">${esc(plural(v.parts.length, 'part'))}${total ? ` · ${esc(mmss(total))}` : ''}${huntsWith.length ? ` · ${esc(plural(huntsWith.length, 'hunt'))}` : ''}</span>
<span class="small">${v.parts.map((p) => esc(p.title)).join(' · ')}</span></div></li>`;
  };
  const body = vids.length
    ? `<nav class="jump">${[...groups.keys()].map((k) => `<a href="#${esc(k)}">${esc(SPECIES_LABEL[k] || k)} <span>${groups.get(k).length}</span></a>`).join('')}</nav>
${[...groups.entries()].map(([k, list]) => `<h2 class="h-sub" id="${esc(k)}">${esc(SPECIES_LABEL[k] || k)}</h2><ul class="video-grid">${list.map(card).join('')}</ul>`).join('\n')}
<p class="small">Each tour plays on its unit page and on the hunt pages for that unit. Plays online, so you need a signal. Turn the sound on for the narration.${ctx.videosFile && ctx.videosFile.updated ? ` Video list updated ${esc(fmtDate(ctx.videosFile.updated))}.` : ''}</p>`
    : `<div class="empty-state"><h2>No video tours yet</h2><p>The ${esc(s.name)} app has no narrated unit tours published yet. When they are added to the app they appear here.</p><p><a href="/${state}/units/">Browse ${esc(s.name)} units</a></p></div>`;
  return {
    path: `${state}/videos/`,
    title: `${s.name} unit video tours`,
    description: vids.length
      ? `${vids.length} narrated ${s.name} map tours: the hunts and draw odds, what the country is like, and how to get in and where to camp.`
      : `Narrated ${s.name} unit video tours from the HuntPlan app — none published yet.`,
    noindex: !vids.length,
    bodyClass: 'video-index',
    body: `${crumbs([['/', 'Home'], ['/states/', 'States'], [`/${state}/`, s.name], [`/${state}/videos/`, 'Video tours']])}
${pageHead(`${esc(s.name)} · Video tours`, `${esc(s.name)} unit video tours`, 'A narrated map tour to watch before you apply: the hunts and draw odds, what the country is like, and how to get in and where to camp.')}
${HUNTS_CSS}
<section class="section section-tight"><div class="wrap">${body}${disclaimerBlock()}</div></section>`,
  };
}

/** One video index per live state that has app data. */
export function videoPages() {
  return LIVE_STATES.map((s) => stateCtx(s.slug)).filter((ctx) => ctx.huntEntries.length).map(videoIndex);
}
