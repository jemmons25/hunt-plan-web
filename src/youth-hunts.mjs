// /youth/hunts/: every youth hunt in every state, in the Hunt Finder itself (public/js/hunt-finder.js, `data-youth`), so
// a youth hunt is filtered exactly like any other. This file adds each state's count and the few hunts the finder has no
// record of: Idaho's bird hunts, which come from the agency's rules and not from the Idaho app's list.
import { crumbs, disclaimerBlock, esc, pageHead } from './layout.mjs';
import { finderYouth, finderYouthDays } from './finder-emit.mjs';
import { fromAppHunt } from '../public/js/finder-core.js';
import { seasonRows, youthWords } from '../public/js/hunt-terms.js';
import { fmtDate } from './hunt-common.mjs';
import { westernState } from './western-data.mjs';

/** How many of a state's hunts the page lists: { only, days }, from the newest lists. `appHunts(slug)`: an app pack's hunts. */
export function youthCounts(s, appHunts) {
  const kinds = s.source === 'western'
    ? westernState(s.slug).hunts.filter((h) => h.current !== false).map((h) => (finderYouth(h) === true ? 'only' : finderYouthDays(h) ? 'days' : null))
    : appHunts(s.slug).map((h) => fromAppHunt(h, s).youthKind);
  return { only: kinds.filter((k) => k === 'only').length, days: kinds.filter((k) => k === 'days').length };
}

const BIG_GAME = /deer|elk|pronghorn|bear/i;
/** Idaho's youth bird hunts, which the finder's Idaho list (big game) leaves out. */
export function idahoBirdHunts() {
  const st = westernState('idaho', { includeIdahoHunts: true });
  return st ? st.hunts.filter((h) => h.current !== false && !BIG_GAME.test(h.species || '') && (finderYouth(h) === true || finderYouthDays(h))) : [];
}

function idahoSection() {
  const list = idahoBirdHunts();
  if (!list.length) return '';
  const dates = (h) => [...new Set(seasonRows(h).map((r) => (r.open && r.close ? `${fmtDate(r.open)} to ${fmtDate(r.close)}` : r.text)).filter(Boolean))].join('; ');
  const controlled = (h) => /^\d+$/.test(String(h.hunt_id));
  return `<section aria-labelledby="idaho-birds"><h2 class="h-sub" id="idaho-birds">Idaho’s youth bird hunts</h2>
<p>The search above has Idaho’s big game hunts only. These are Idaho Fish and Game’s youth hunts for birds.</p>
<div class="table-wrap" tabindex="0" role="region" aria-label="Idaho youth bird hunts, table"><table class="table table-stack"><thead><tr><th scope="col">Hunt</th><th scope="col">Bird</th><th scope="col">Dates</th><th scope="col">Who</th><th scope="col">Tags</th></tr></thead>
<tbody>${list.map((h) => `<tr><th scope="row">${esc(controlled(h) ? `Controlled hunt ${h.hunt_id}` : String(h.name || h.hunt_id).replace(/,? \(?(?:general season\)?, )?line \d+$/i, '').replace(/ \(general season\)?$/i, ''))}${(h.units || []).length ? `<br><span class="small">Units ${esc(h.units.join(', '))}</span>` : ''}</th><td data-label="Bird">${esc(h.species)}</td><td data-label="Dates">${esc(dates(h) || 'Not listed')}</td><td data-label="Who">${esc(youthWords(h) || 'Youth 17 and younger, veterans and active military')}</td><td data-label="Tags">${h.tags_total ?? (controlled(h) ? 'Not listed' : 'No limit listed')}</td></tr>`).join('\n')}</tbody></table></div></section>`;
}

/** The page's title, description and body. `states`: the Hunt Finder's states, each with `youth` from youthCounts. */
export function youthHuntsPage(states) {
  const listed = states.filter((s) => s.youth.only + s.youth.days);
  const only = listed.reduce((n, s) => n + s.youth.only, 0);
  const n = (v) => v.toLocaleString('en-US');
  const forFinder = states.map(({ youth, ...s }) => ({ ...s, count: youth.only + youth.days }));
  const lead = `Hunts only young hunters can hunt, and wider hunts with youth days, in ${listed.length} states. Use the same filters as the Hunt Explorer: animal, weapon, state, dates, tags, points and draw chance.`;
  return {
    title: 'Youth Hunts: every youth hunt in the West',
    description: `Search more than ${n(Math.floor(only / 50) * 50)} youth-only hunts in ${listed.length} western states by age, animal, weapon, season, tags and draw chance, from each wildlife agency’s own records.`,
    body: `${crumbs([['/', 'Home'], ['/youth/', 'Youth hunting'], ['/youth/hunts/', 'Youth hunts']])}
${pageHead('Youth hunts', 'Every youth hunt, in every state', lead)}
<section class="section hf-page"><div class="wrap">
  <p><a href="/youth/hunts/?states=oregon&amp;youth=first">Oregon First Time Youth tag hunts →</a> · <a href="/youth/">Youth programs and prices by state →</a></p>
  <div id="hunt-finder" data-youth data-states='${esc(JSON.stringify(forFinder))}'>
    <h2 class="h-sub">Youth hunts by state</h2><ul class="checks">${listed.map((s) => `<li><a href="/${s.slug}/hunts/">${esc(s.name)} hunts</a> · ${n(s.youth.only)} youth-only${s.youth.days ? ` · ${n(s.youth.days)} with youth days` : ''}</li>`).join('')}</ul>
    <p class="small">Search and filters need JavaScript turned on.</p>
  </div>
  ${idahoSection()}
  <p class="small">Oregon’s youth turkey, waterfowl and pheasant days are on the <a href="/oregon/youth/">Oregon youth page</a>. Ages are the ones each agency prints. Where it prints none, the hunt says only that it is for youth.</p>
  ${disclaimerBlock()}
</div></section>`,
  };
}
