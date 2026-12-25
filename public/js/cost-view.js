// The "What it costs" card of a hunt page, as HTML text. Pure: the Pages Function and the build draw it, and
// /js/hunt-top.js draws it again when a hunter changes a choice. Figures come from costs.js only.
import { costForHunt, dollars } from './costs.js';

const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => MAP[c]);
const WHO = { R: 'Resident', NR: 'Nonresident' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ''); return m ? `${MONTHS[m[2] - 1]} ${+m[3]}, ${m[1]}` : ''; };

/** What the Resident / Nonresident button says under its name. */
export function shortTotal(c) {
  if (!c) return 'Not listed';
  if (c.closed) return 'Not open';
  if (c.by_age) { const t = c.by_age.map((x) => x.total); return `${dollars(Math.min(...t))} to ${dollars(Math.max(...t))}`; }
  if (c.total !== null) return c.total === 0 && !c.lines.length ? 'No fee' : dollars(c.total);
  return c.listed ? `${dollars(c.listed)} + more` : 'Not listed';
}

const link = (url, label, page) => (/^https?:\/\//.test(url || '') ? `<a href="${esc(url)}${/\.pdf$/i.test(url) && /^\d+$/.test(String(page ?? '')) ? `#page=${page}` : ''}" rel="noopener">${esc(label)}</a>` : esc(label));

const TIMING = { 'with application': 'Charged when you apply', 'only if drawn': 'Charged only if you draw', 'at purchase': 'Paid when you buy it' };
function timing(l) {
  const t = TIMING[l.when];
  if (!t) return '';
  const back = l.when === 'only if drawn' ? '' : l.refundable === true ? ' · refunded if you don’t draw' : l.refundable === false ? ' · not refunded' : '';
  return `${t}${back}`;
}

const feeRow = (l) => {
  const sub = [l.owned ? 'You have it' : '', timing(l), l.note, l.only_if, l.amount === null ? l.why : '', l.year ? `${l.year} price` : ''].filter(Boolean).join('. ');
  return `<tr${l.owned ? ' class="is-owned"' : ''}><th scope="row">${esc(l.name)}${sub ? `<span class="cost-sub">${esc(sub)}</span>` : ''}</th><td>${l.amount === null ? 'Not known' : l.owned ? '$0' : esc(dollars(l.amount))}</td></tr>`;
};
const sumRow = (label, n, cls = '') => `<tr class="cost-sum ${cls}"><th scope="row">${label}</th><td>${esc(dollars(n))}</td></tr>`;

function sources(c, fees) {
  const seen = new Map();
  const add = (s) => {
    if (!s || !(s.title || s.url)) return;
    const k = `${s.url || s.title}|${s.page ?? ''}`;
    if (!seen.has(k)) seen.set(k, { ...s, quotes: [] });
    if (s.quote && !seen.get(k).quotes.includes(s.quote)) seen.get(k).quotes.push(s.quote);
  };
  [...c.lines, ...c.possible, ...(c.extras || [])].forEach((l) => add(l.source));
  c.lines.forEach((l) => l.timing && add({ title: 'The agency on when fees are charged', ...l.timing }));
  if (!seen.size) return '';
  return `<details class="cost-src"><summary>Where these prices are printed</summary><ul class="source-list">${[...seen.values()].map((s) => `<li>${link(s.url, s.title || s.url, s.page)}${s.page != null ? ` · page ${esc(s.page)}` : ''}${s.date ? ` · ${esc(day(s.date))}` : ''}${s.quotes.length ? `<br><span class="small">${s.quotes.slice(0, 8).map((q) => `“${esc(q)}”`).join(' ')}</span>` : ''}</li>`).join('')}</ul>${fees && fees.checked ? `<p class="small">When each fee is charged was last checked ${esc(day(fees.checked))}.</p>` : ''}</details>`;
}

/** One residency's panel. c: huntCost() result, or null when the hunt has no fee record. */
export function costPanel(c, { agency = 'the agency', fees = null, open = false } = {}) {
  if (!c) return `<p class="cost-line">HuntPlan has no fee list from ${esc(agency)} for this hunt yet. Check the price with ${esc(agency)}.</p>`;
  const who = `${WHO[c.residency].toLowerCase()}${c.age === 'youth' ? ' youth' : ''}`;
  if (c.closed) return `<p class="cost-line">${esc(c.unknown[0].reason)}</p>`;
  const why = c.total === null ? c.unknown[0] : null;
  const known = c.total !== null;
  const lead = known && c.by_age
    ? `<p class="cost-line"><strong class="cost-big">${esc(shortTotal(c))}</strong> <span>in all for a ${esc(who)}${c.drawn ? ' who draws this hunt' : ''}, by age: ${c.by_age.map((x) => `${esc(dollars(x.total))} at ${esc(x.label)}`).join(', ')}</span></p>`
    : known
    ? `<p class="cost-line"><strong class="cost-big">${c.total === 0 && !c.lines.length ? 'No license or tag fee' : esc(dollars(c.total))}</strong> <span>in all for a ${esc(who)}${c.drawn && c.lines.length ? ' who draws this hunt' : ''}</span></p>`
    : `<p class="cost-line"><strong class="cost-big is-none">${c.listed ? `${esc(dollars(c.listed))} so far` : 'Full price not known'}</strong> <span>${esc(why.reason)}</span></p>`;
  const early = (l) => l.item !== 'tag' || (c.drawn && l.when === 'with application'); // costs.js beforeTag
  const before = c.lines.filter(early);
  const tags = c.lines.filter((l) => !early(l));
  const rows = [
    ...before.map(feeRow),
    c.applyCost !== null && before.length > 1 ? sumRow(c.drawn ? 'Licenses and fees to apply' : 'Licenses and fees', c.applyCost) : '',
    ...tags.map(feeRow),
    known && c.lines.length ? sumRow('Total', c.total, 'cost-total') : c.listed && c.lines.length > 1 ? sumRow('Listed so far', c.listed, 'cost-total') : '',
  ].join('');
  const pay = [['Charged up front', c.upfront], ['Not refunded if you don’t draw', c.lostIfNotDrawn], ['More if you draw', c.ifDrawn]].filter(([, n]) => n !== null);
  const silent = c.lines.length && !pay.length && c.lines.some((l) => l.when === 'not stated');
  return `${lead}
${pay.length ? `<dl class="cost-pay">${pay.map(([k, n]) => `<div><dt>${k}</dt><dd>${esc(dollars(n))}</dd></div>`).join('')}</dl>` : ''}
${(c.extras || []).map((x) => `<p class="small cost-extra"><strong>${esc(x.name)}, ${esc(dollars(x.amount))}:</strong> an extra, not in the total. ${x.words ? esc(x.words) : `You need it only if you hunt ${esc(x.for_what || 'the archery season')}.`}</p>`).join('')}
<details class="cost-more"${open ? ' open' : ''}><summary>See every fee</summary>
${c.age_shown ? `<p class="small">The fees below are for a hunter ${esc(c.age_shown)}.</p>` : ''}
${rows ? `<table class="cost-table"><tbody>${rows}</tbody></table>` : ''}
${c.skipped.map((x) => `<p class="small"><strong>${esc(x.name)}:</strong> not needed. ${esc(x.why)}</p>`).join('')}
${c.instead.length ? `<p class="small">${c.instead.map((x) => `Or with the ${esc(x.name)} (${esc(dollars(x.amount))}) instead: ${esc(dollars(x.total))} in all.`).join(' ')}</p>` : ''}
${c.possible.length ? `<p class="small"><strong>Prices ${esc(agency)} lists for this animal.</strong> We can’t tell which one this hunt uses:</p><ul class="cost-maybe">${c.possible.map((x) => `<li>${esc(x.name)}: ${esc(dollars(x.amount))}${x.year ? ` <span class="small">(${esc(x.year)})</span>` : ''}</li>`).join('')}</ul>` : ''}
${silent ? `<p class="small">When each fee is charged, and what comes back if you don’t draw, isn’t recorded here yet. Check with ${esc(agency)} before you apply.</p>` : ''}
<p class="small">Prices are ${esc(agency)}’s. HuntPlan adds them up.${c.age === 'adult' ? ' These are regular adult prices.' : ''} Travel, gear and card fees aren’t included.</p>
${sources(c, fees)}</details>`;
}

/**
 * The whole card. doc: the state's costs.json (or null). opts: { agency, slug, residency, age, owned }. Both residencies are drawn,
 * the one not chosen hidden, so the switch needs no download.
 */
export function costCard(doc, code, { agency = (doc && doc.agency) || 'the agency', slug = '', residency = 'R', age = 'adult', owned = false, open = false } = {}) {
  const at = doc && doc.hunts[code];
  const youthOnly = !!(at && doc.sets[at[0]].youth);
  const one = (r) => costForHunt(doc, code, { residency: r, age, owned: owned ? true : [] });
  const both = { R: at ? one('R') : null, NR: at ? one('NR') : null };
  const yearly = at && Object.values(both).some((c) => c.lines.some((l) => l.once_per_year && !(l.item === 'license' && l.species)));
  const btn = (r) => `<button type="button" class="cost-who" data-res="${r}" aria-pressed="${r === residency}"><span>${WHO[r]}</span> <strong>${esc(shortTotal(both[r]))}</strong></button>`;
  return `<section class="cost-card" id="cost" aria-labelledby="cost-h" data-cost-state="${esc(slug)}" data-cost-code="${esc(code)}" data-agency="${esc(agency)}">
<div class="cost-top"><h2 id="cost-h">What it costs</h2>${at ? `<div class="cost-seg" role="group" aria-label="Your residency">${btn('R')}${btn('NR')}</div>` : ''}</div>
${at ? ['R', 'NR'].map((r) => `<div class="cost-panel" data-panel="${r}"${r === residency ? '' : ' hidden'}>${costPanel(both[r], { agency, fees: doc.fees, open })}</div>`).join('\n') : costPanel(null, { agency })}
${at ? `<div class="cost-set" hidden>${youthOnly ? '' : `<label class="cost-check"><input type="checkbox" data-cost-youth${age === 'youth' ? ' checked' : ''}> The hunter is a youth</label>`}${yearly ? `<label class="cost-check"><input type="checkbox" data-cost-owned${owned ? ' checked' : ''}> I already have this year’s license</label>` : ''}</div><p class="cost-msg small" role="status"></p>` : ''}
</section>`;
}
