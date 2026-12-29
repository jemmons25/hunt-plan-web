// The party plan as HTML strings: the page (party-plan.js) and the shared link (party-plan-shared.js) draw the same years.
// `notes` are what the page works out each time it opens (points, last draw): never saved, never on a shared link.
import { esc } from './lib.js';
import { dollars } from './costs.js';

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const namesText = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);
const WAY = { open: 'No drawing', random: 'Random draw', points: 'Drawn with points' };
export const buyWords = (b, nameOf) => `${nameOf(b.slug)} ${b.group}${b.label ? ` (${b.label})` : ''}`;
const priceOf = (n) => (n === null || n === undefined ? 'Not known' : dollars(n));
export const huntOf = (row, id) => { const m = row.each[id]; return !m || !m.on ? null : m.together ? row.hunt : m.hunt; };

/** Years, hunts and dollars for each person: { id: { hunts, states, cost, missing } }. */
export function totalsOf(plan) {
  return Object.fromEntries(plan.people.map((p) => {
    const mine = plan.rows.map((r) => [huntOf(r, p.id), r.each[p.id]]);
    const costs = mine.map(([, m]) => (m ? m.cost : 0));
    return [p.id, { hunts: mine.filter(([h]) => h).length, states: new Set(mine.filter(([h]) => h).map(([h]) => h.slug)).size, cost: Math.round(costs.reduce((n, c) => n + (c || 0), 0) * 100) / 100, missing: costs.filter((c) => c === null).length }];
  }));
}

/** The whole plan on one screen: years down, people across. */
export function gridHTML(plan, nameOf) {
  const cell = (r, p) => {
    const m = r.each[p.id];
    if (!m || !m.on) return '<td class="pp-off"><span>Not hunting yet</span></td>';
    const buy = m.buy.length ? `<small>Buy ${plural(m.buy.length, 'point')}</small>` : '';
    if (m.together) return `<td class="pp-with"><span>With the party</span>${buy}</td>`;
    return m.hunt ? `<td class="pp-own"><span>${esc(nameOf(m.hunt.slug))} ${esc(m.hunt.group)}</span>${buy}</td>` : `<td class="pp-rest"><span>${m.buy.length ? 'Points only' : 'No hunt'}</span>${buy}</td>`;
  };
  const alone = plan.people.length === 1;
  return `<div class="pp-scroll" tabindex="0" role="region" aria-label="The whole plan, year by year"><table class="pp-grid"><thead><tr><th scope="col">Year</th>${alone ? '' : '<th scope="col">Together</th>'}${plan.people.map((p) => `<th scope="col">${esc(p.name)}</th>`).join('')}</tr></thead><tbody>${plan.rows.map((r) => `<tr><th scope="row"><a href="#y-${r.year}">${r.year}</a></th>${alone ? '' : r.hunt ? `<td class="pp-all pp-${r.hunt.way}"><b>${esc(nameOf(r.hunt.slug))}</b> ${esc(r.hunt.group)}</td>` : '<td class="pp-apart">Apart</td>'}${plan.people.map((p) => cell(r, p)).join('')}</tr>`).join('')}</tbody></table></div>`;
}

export function moneyHTML(plan) {
  const T = totalsOf(plan);
  const n = plan.rows.length;
  return `<div class="pp-scroll"><table class="cost-table pp-money"><caption class="visually-hidden">Cost for each person</caption><thead><tr><th scope="col">Person</th><th scope="col">Hunts</th><th scope="col">States</th><th scope="col">${plan.rows[0] ? plan.rows[0].year : 'First year'}</th><th scope="col">All ${n} years</th><th scope="col">A year, on average</th></tr></thead><tbody>${plan.people.map((p) => { const t = T[p.id]; return `<tr><th scope="row">${esc(p.name)}</th><td>${t.hunts}</td><td>${t.states}</td><td>${esc(priceOf(plan.rows[0] && plan.rows[0].each[p.id].cost))}</td><td>${esc(dollars(t.cost))}${t.missing ? ' and more' : ''}</td><td>${esc(dollars(Math.round(t.cost / n)))}</td></tr>`; }).join('')}</tbody></table></div>`;
}

const huntHTML = (h, nameOf) => `<a class="pp-hunt" href="${esc(h.href || '/hunts/')}">${esc(nameOf(h.slug))} ${esc(h.group)}${h.animal ? `, ${esc(h.animal.toLowerCase())}` : ''}</a><span class="pp-sub">${esc([h.name && h.name !== h.code ? h.name : '', h.units && !(h.name || '').includes(h.units) ? h.units : '', h.weapon ? cap(h.weapon) : '', WAY[h.way]].filter(Boolean).join('. '))}</span>`;

/**
 * One year. notes: { shared, each: { id }, warn: [text] } as escaped HTML, or null.
 * tools(row, id or null) → buttons for the shared hunt or one person's own; results(row, id) → the draw result control.
 */
export function yearHTML(plan, r, { nameOf, notes = null, tools = () => '', results = () => '' }) {
  const alone = plan.people.length === 1;
  const on = plan.people.filter((p) => r.each[p.id] && r.each[p.id].on);
  const withParty = on.filter((p) => r.each[p.id].together);
  const N = notes || { shared: '', each: {}, warn: [] };
  const shared = r.hunt ? `<div class="pp-shared"><span class="pp-tag">${alone ? '' : `Together: ${esc(withParty.length === plan.people.length ? 'everyone' : namesText(withParty.map((p) => p.name)))}`}</span>${huntHTML(r.hunt, nameOf)}${N.shared ? `<span class="pp-note">${N.shared}</span>` : ''}${tools(r, null)}</div>` : '';
  const person = (p) => {
    const m = r.each[p.id];
    const buy = m.buy.length ? `<span class="pp-buy">Buy points: ${esc(m.buy.map((b) => buyWords(b, nameOf)).join(', '))}</span>` : '';
    const main = m.together ? '' : m.hunt ? `${huntHTML(m.hunt, nameOf)}${N.each[p.id] ? `<span class="pp-note">${N.each[p.id]}</span>` : ''}${tools(r, p.id)}` : `<span class="pp-none">${m.buy.length ? 'No hunt. Build points this year.' : 'No hunt this year.'}</span>${tools(r, p.id)}`;
    return `<li><div class="pp-person"><b>${esc(p.name)}</b>${main}${buy}${results(r, p.id)}</div><div class="pp-cost"><b>${esc(priceOf(m.cost))}</b></div></li>`;
  };
  const out = plan.people.filter((p) => !on.includes(p));
  return `<li class="pp-year" id="y-${r.year}" tabindex="-1"><h4>${r.year}${r.locked ? ' <span class="pp-kept">Kept</span>' : ''}</h4><div class="pp-body">${N.warn.map((w) => `<p class="pp-warn">${w}</p>`).join('')}${shared}${!r.hunt && !alone ? `<p class="pp-split">${N.apart || 'Each on their own this year.'}</p>${tools(r, null)}` : ''}<ul class="pp-people">${on.map(person).join('')}</ul>${out.length ? `<p class="small">Not hunting yet: ${esc(namesText(out.map((p) => p.name)))}.</p>` : ''}</div></li>`;
}

/** "Your party hunts together in 14 of the next 20 years, in 11 states." */
export function summaryText(plan) {
  const joint = plan.rows.filter((r) => r.hunt);
  const states = new Set(joint.map((r) => r.hunt.slug));
  if (plan.people.length === 1) { const t = totalsOf(plan)[plan.people[0].id]; return `${plural(t.hunts, 'hunt')} in ${plural(t.states, 'state')} over ${plural(plan.rows.length, 'year')}.`; }
  return joint.length ? `Your party hunts together in ${joint.length} of ${plural(plan.rows.length, 'year')}, in ${plural(states.size, 'state')}.` : 'No year has a hunt for the whole party yet.';
}

/** A year pressed in the table: go to it below, and leave the address alone. */
export function goToYear(e) {
  const a = e.target.closest('.pp-grid a[href^="#y-"]');
  if (!a) return;
  e.preventDefault();
  const li = document.getElementById(a.getAttribute('href').slice(1));
  if (!li) return;
  li.scrollIntoView({ block: 'start' });
  li.focus({ preventScroll: true });
}
