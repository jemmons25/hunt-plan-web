// The overview of a unit beside its map (js/unit-viewer.js): size, land, tag numbers and harvest success, for the unit
// and for each of its hunts. Free figures come with the map's files (src/unit-view.mjs). Harvest success, and the western
// states' public-land share, are Pro: they are asked for only when the visitor's plan covers the state.
//
// A hunt open in several units has one tag number and one success figure for the whole hunt, so nothing is ever added up
// for a unit: the overview gives the range from its lowest hunt to its highest.
import { esc, isNum } from './lib.js';
import { westernPaidView } from './finder-core.js';

const APP = ['oregon', 'idaho'];
const cap = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);
const whole = (n) => n.toLocaleString('en-US');
const pct = (n) => `${Math.round(n * 10) / 10}%`;
const range = (list, say) => { const [a, b] = [Math.min(...list), Math.max(...list)]; return a === b ? say(a) : `${say(a)} to ${say(b)}`; };
const count = (n, word) => `${whole(n)} ${word}${n === 1 ? '' : 's'}`;

/** This year's hunts of a unit from hunts.json: [{ code, name, no, more, tags, href, units }] by animal. */
export function huntsIn(all, layer, id) {
  const by = new Map();
  for (const [code, [name, layers, species, tags, href, no = '', more = '']] of Object.entries(all)) {
    if (!species || !layers.some(([key, ids]) => key === layer && ids.includes(id))) continue;
    if (!by.has(species)) by.set(species, []);
    by.get(species).push({ code, name, no, more, tags, href, units: layers.reduce((n, [, ids]) => n + ids.length, 0) });
  }
  return [...by].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
}

/** Pro figures: { state: 'locked' | 'failed' } or { state: 'ok', of(code) → { success, year, land, measured } }. */
export async function proFigures(slug, agency, season = null) {
  const { accessFor, loadStateList, loadWesternFinderPaid, westernAccessFor } = await import('./hunt-data.js');
  if (APP.includes(slug)) {
    if ((await accessFor(slug)) !== 'included') return { state: 'locked' };
    const got = await loadStateList(slug);
    if (!got || !got.entitled) return { state: 'failed' };
    const by = new Map(got.hunts.map((h) => [String(h.huntCode), h]));
    return { state: 'ok', of: (code) => { const h = by.get(code); return h && isNum(h.harvestSuccess) ? { success: h.harvestSuccess * 100, year: h.harvestYear || season } : {}; } };
  }
  if ((await westernAccessFor(slug)) !== 'included') return { state: 'locked' };
  const got = await loadWesternFinderPaid(slug);
  if (!got.ok) return { state: 'failed' };
  return { state: 'ok', of: (code) => {
    if (!Object.hasOwn(got.hunts, code)) return {};
    const { harvest, publicLand } = westernPaidView(got.hunts[code], { agency });
    return { ...(harvest.skip ? {} : { success: harvest.value, year: harvest.year }), ...(publicLand.skip ? {} : { land: publicLand.value, measured: publicLand.measured }) };
  } };
}

const LOCK = '<a href="/pricing/">Comes with Pro</a>';
const waiting = (pro) => (!pro ? 'Loading…' : pro.state === 'locked' ? LOCK : 'Didn’t load. Reload the page to try again.');

function tagWords(hunts) {
  const n = hunts.map((h) => h.tags).filter(isNum);
  const words = n.length ? `${range(n, whole)} ${Math.max(...n) === 1 ? 'tag' : 'tags'}${n.length > 1 ? ' a hunt' : ''}` : 'no single tag number printed';
  return n.length && n.length < hunts.length ? `${words}; ${hunts.length - n.length} without a tag number` : words;
}

function landWords(info, agency, groups, pro) {
  if (info.pub !== undefined) return `<b>${esc(info.pub)}%</b> known public land${info.land.length ? ` (${info.land.map(([who, p]) => `${esc(who)} ${esc(p)}`).join(', ')})` : ''}`;
  if (info.land && info.land.length) return `<ul>${info.land.map(([who, p]) => `<li>${esc(who)}: <b>${esc(p)}</b></li>`).join('')}</ul><span class="small">${esc(agency)} prints these shares and no public-land total.</span>`;
  if (info.land) return `${esc(agency)} prints no land figures for this unit.`;
  if (!pro || pro.state !== 'ok') return waiting(pro);
  // Only a hunt open in this unit alone says something about this unit's land.
  const own = groups.flatMap(([, list]) => list).filter((h) => h.units === 1).map((h) => pro.of(h.code)).filter((x) => isNum(x.land));
  if (!own.length) return 'No figure for this unit by itself.';
  return `<b>${range(own.map((x) => x.land), pct)}</b> across the hunts open only here${own.some((x) => x.measured) ? ', measured by HuntPlan from land maps' : ''}`;
}

function successWords(groups, pro) {
  if (!pro || pro.state !== 'ok') return waiting(pro);
  const lines = groups.map(([species, list]) => {
    const got = list.map((h) => pro.of(h.code)).filter((x) => isNum(x.success));
    if (!got.length) return '';
    const years = [...new Set(got.map((x) => x.year).filter(Boolean))].sort();
    return `<li>${esc(cap(species))}: <b>${range(got.map((x) => x.success), pct)}</b>${years.length ? ` in ${years.join(' and ')}` : ''}${got.length < list.length ? ` (${got.length} of ${list.length} hunts have a figure)` : ''}</li>`;
  }).filter(Boolean);
  return lines.length ? `<ul>${lines.join('')}</ul>` : 'No harvest figure is published for these hunts.';
}

function huntTable(list, pro, picked) {
  const rows = [...list].sort((a, b) => (b.code === picked) - (a.code === picked));
  return `<table class="uv-hunts"><thead><tr><th scope="col">Hunt</th><th scope="col">Tags</th>${pro && pro.state === 'ok' ? '<th scope="col">Success</th>' : ''}</tr></thead><tbody>${rows.map((h) => {
    const x = pro && pro.state === 'ok' ? pro.of(h.code) : {};
    return `<tr${h.code === picked ? ' class="is-picked"' : ''}><th scope="row"><a href="${esc(h.href)}">${h.no ? `${esc(h.no)}${h.name && h.name !== h.no ? ` ${esc(h.name)}` : ''}` : esc(h.name)}</a><span class="small">${esc([h.no ? '' : 'No hunt number', h.more].filter(Boolean).join(' · '))}</span>${h.units > 1 ? `<span class="small">whole hunt, ${h.units} units</span>` : ''}</th><td>${h.tags === null ? 'Not printed' : esc(isNum(h.tags) ? whole(h.tags) : h.tags)}</td>${pro && pro.state === 'ok' ? `<td>${isNum(x.success) ? pct(x.success) : '–'}</td>` : ''}</tr>`;
  }).join('')}</tbody></table>`;
}

/** info: the unit's { acres, measured, pub, land } from the layer file. pro: null while it loads. */
export function overviewHTML({ info, agency, groups: all, pro = null, picked = '' }) {
  const has = ([, list]) => list.some((h) => h.code === picked);
  const groups = [...all].sort((a, b) => has(b) - has(a)); // the animal of the hunt the map was opened from comes first
  const n = groups.reduce((a, [, list]) => a + list.length, 0);
  const shared = groups.some(([, list]) => list.some((h) => h.units > 1));
  return `<dl class="uv-facts">
${isNum(info.acres) ? `<div><dt>Size</dt><dd><b>${whole(Math.round(info.acres))}</b> acres${info.measured ? ', worked out from the agency’s map' : ''}</dd></div>` : ''}
<div><dt>${info.land && info.pub === undefined ? 'Who manages the land' : 'Public land'}</dt><dd>${landWords(info, agency, groups, pro)}</dd></div>
<div><dt>Tags</dt><dd>${n ? `<ul>${groups.map(([sp, list]) => `<li>${esc(cap(sp))}: ${count(list.length, 'hunt')}, ${tagWords(list)}</li>`).join('')}</ul>` : 'No hunts are listed for this unit.'}</dd></div>
${n ? `<div><dt>Harvest success</dt><dd>${successWords(groups, pro)}</dd></div>` : ''}
</dl>
${groups.map(([sp, list]) => `<details${list.some((h) => h.code === picked) ? ' open' : ''}><summary>${esc(cap(sp))}, ${count(list.length, 'hunt')}</summary>${huntTable(list, pro, picked)}</details>`).join('')}
${shared ? '<p class="small">A hunt open in several units has one tag number and one success figure for the whole hunt, so they are not added up here.</p>' : ''}`;
}
