// The parts under a hunt page's at-a-glance strip that the static pages (Oregon, Idaho) and the western pages share:
// the cost card and the action buttons. Runs in the Pages Function too: no node:*, no process.env.
import { esc, extLink } from './hunt-html.mjs';
import { APPLY_LINKS } from './agency-links.mjs';
import { costCard } from '../public/js/cost-view.js';
import { costForHunt } from '../public/js/costs.js';

export const HUNT_TOP_ASSETS = '<link rel="stylesheet" href="/hunt-top.css"><script type="module" src="/js/hunt-top.js"></script>';

/**
 * The agency's own number for a western hunt: { number } when the agency prints one, { label, none: true } when the record
 * says HuntPlan made the name (Montana's general seasons, Alaska's harvest-ticket hunts), { label } when it doesn't say.
 */
export function huntNumber(h) {
  const f = { ...(h.features || {}), ...((h.lines && h.lines[0] && h.lines[0].extra) || {}) };
  const id = String(h.hunt_id ?? h.code);
  if ('agency_hunt_id' in f) return f.agency_hunt_id ? { number: String(f.agency_hunt_id) } : { label: id, none: true };
  if (f.hunt_id_made_here || /huntplan id/i.test(String(f.id_basis || ''))) return { label: id, none: true };
  if (typeof f.parent_hunt_code === 'string' && id.startsWith(f.parent_hunt_code)) return { number: f.parent_hunt_code };
  return /[A-Z]{5}|[a-z]{3}|-GEN$|^\D+$/.test(id) ? { label: id } : { number: id };
}
/** Oregon and Idaho: the agencies' numbers start with a digit; an elk zone or a general season is listed by name. */
export const appHuntNumber = (code) => (/^\d{3,5}[A-Z]?\d?$/.test(String(code)) ? { number: String(code) } : { label: String(code) });

export const numberLine = (n) => `<span class="hunt-no">${n.number ? `Official hunt number <strong>${esc(n.number)}</strong>` : n.none ? 'The agency prints no hunt number for this hunt' : `Listed as <strong>${esc(n.label)}</strong>`}</span>`;

/** Can someone of this residency use a draw record ('R', 'NR', 'both' or blank)? */
export const drawFor = (d, residency) => { const r = String((d && d.residency) || 'both').toUpperCase(); return !['R', 'NR'].includes(r) || r === residency; };

const pdfPage = (url, page) => (/\.pdf$/i.test(String(url || '')) && /^\d+$/.test(String(page ?? '')) ? `${url}#page=${page}` : url);

/**
 * slug, st ("MT"), huntId (saved-hunt id), record (planner record id, western states only), planHref (Oregon and Idaho: the
 * Five-Year Plan link), regs { url, page }, draw (does it have a drawing), agency (short name).
 * license: the license type whose points the drawing uses, where the agency keeps them per license or category (point-types.js).
 * apply: 'apply' (the default), 'visit' for a permit had some other way, or null for no button (a cancelled or closed hunt).
 */
export function actionRow({ slug, st, huntId, record = null, planHref = null, regs = null, draw = true, agency, apply = 'apply', license = null }) {
  const btn = (what, label) => `<button type="button" class="btn btn-sm btn-ghost btn-ghost-dark" data-do="${what}" aria-pressed="false" hidden><span>${label}</span></button>`;
  const a = (href, label) => `<a class="btn btn-sm btn-ghost btn-ghost-dark" href="${esc(href)}"${/^https?:/.test(href) ? ' rel="noopener"' : ''}>${label}</a>`;
  return `<div class="hunt-actions" role="group" aria-label="What you can do with this hunt" data-hunt-id="${esc(huntId)}" data-state="${esc(slug)}" data-st="${esc(st)}"${record ? ` data-record="${esc(record)}"` : ''}${license ? ` data-license="${esc(license)}"` : ''}>
${apply && APPLY_LINKS[slug] ? `<a class="btn btn-sm btn-accent" href="${esc(APPLY_LINKS[slug])}" rel="noopener">${apply === 'visit' ? 'Open' : draw ? 'Apply on' : 'Buy on'} ${esc(agency)}’s site</a>` : ''}
${btn('save', 'Save')}${btn('compare', 'Compare')}${planHref ? a(planHref, 'Add to plan') : record ? btn('plan', 'Add to plan') : ''}${regs && regs.url ? a(pdfPage(regs.url, regs.page), 'Regulations') : ''}
<p class="hunt-go small"><a data-go="compare" href="/compare/" hidden>See the hunts you’re comparing</a> <a data-go="plan" href="/plan/" hidden>Open the planner</a></p>
</div>`;
}

/** The cost card in the page's column width. doc null: the state has no fee list yet, and the card says so. */
export const costSection = (doc, code, { slug, agency }) => {
  // Open on the residency that can have the hunt when the other can't.
  const shut = (r) => { const c = doc && doc.hunts[code] && costForHunt(doc, code, { residency: r }); return !!(c && c.closed); };
  return costCard(doc, code, { slug, agency, residency: shut('R') && !shut('NR') ? 'NR' : 'R' });
};

/** The first thing on a cancelled hunt's page: the agency's own words, and where they are printed. */
export const cancelledBox = (c, agency) => (c ? `<p class="callout hunt-cancelled"><strong>This hunt is cancelled.</strong> ${esc(agency)}: “${esc(c.text)}”${c.source && c.source.url ? ` ${extLink(pdfPage(c.source.url, c.source.page), 'Where it is printed')}` : ''}</p>` : '');

/** "Last checked" line: when HuntPlan last read this record, with each source's address. confirm: { url, name }. */
export const checkedLine = (date, sources, confirm) => (date || sources.length || confirm ? `<p class="small hunt-checked">${confirm ? `Always confirm with the ${extLink(confirm.url, confirm.name)} before applying. ` : ''}${date ? `Last checked ${esc(date)}. ` : ''}${sources.length ? `Source: ${sources.map((s) => `${extLink(s.url, s.title)}${s.page != null ? `, page ${esc(s.page)}` : ''}${s.year ? `, ${esc(s.year)}` : ''}`).join('; ')}.` : ''}</p>` : '');
