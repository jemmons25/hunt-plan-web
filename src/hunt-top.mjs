// The parts under a hunt page's at-a-glance strip that the static pages (Oregon, Idaho) and the western pages share:
// the cost card and the action buttons. Runs in the Pages Function too: no node:*, no process.env.
import { esc, extLink } from './hunt-html.mjs';
import { APPLY_LINKS } from './agency-links.mjs';
import { costCard } from '../public/js/cost-view.js';
import { costForHunt } from '../public/js/costs.js';

export const HUNT_TOP_ASSETS = '<link rel="stylesheet" href="/hunt-top.css"><script type="module" src="/js/hunt-top.js"></script>';

const plainCode = (v) => String(v ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
const UTAH_PREFIXES = new Set('bi br cg da db dg dk ds ea eb el ex go ld lg lo lp ma mb pb pd re rs sc sg st tk ts ug wg'.split(' '));
/** Where the state's glossary says what the parts of its hunt number mean (tests/hunt-top.test.mjs checks each is there). */
export const NUMBER_TERMS = {
  alaska: () => 't-hunt-number', arizona: () => 't-hunt-number', california: () => 't-hunt-code', colorado: () => 't-hunt-code', idaho: () => 't-hunt-number', nevada: () => 't-hunt-number',
  'new-mexico': (n, year) => (Number(year) >= 2027 && /^(DER|ELK|PRG|ORX)-/.test(n) ? 't-hunt-code-2027-28' : null),
  utah: (n) => { const p = n.slice(0, 2).toLowerCase(); return UTAH_PREFIXES.has(p) ? `t-${p}-hunt-number-prefix` : null; },
  wyoming: (n) => (/^\d+-\d$/.test(n) ? `t-type-${n.slice(-1)}` : null),
};

/**
 * The agency's own number for a western hunt: { number, printed } when the agency prints one (`printed` when it writes it
 * another way: Colorado's E-F-001-O1-R), or { label, none: true } when HuntPlan made the name to tell hunts apart
 * (general seasons, harvest-ticket hunts, bear and lion areas). A made-up name is never shown as a number.
 */
export function huntNumber(h) {
  const f = { ...(h.features || {}), ...((h.lines && h.lines[0] && h.lines[0].extra) || {}) };
  const id = String(h.hunt_id ?? h.code);
  const none = { label: id, none: true };
  if ('agency_hunt_id' in f) return f.agency_hunt_id ? { number: String(f.agency_hunt_id) } : none;
  if (f.hunt_id_made_here || /huntplan id/i.test(String(f.id_basis || '')) || /^(BBMU|CHMU) /.test(id)) return none;
  const codes = (h.draws || []).map((d) => d && d.application_code).filter(Boolean).map(String);
  const own = codes.find((c) => plainCode(c) === plainCode(id));
  if (own) return own === id ? { number: id } : { number: id, printed: own };
  if (typeof f.parent_hunt_code === 'string' && id.startsWith(f.parent_hunt_code)) {
    const printed = codes.find((c) => plainCode(c) === plainCode(f.parent_hunt_code) && c !== f.parent_hunt_code);
    return { number: f.parent_hunt_code, ...(printed ? { printed } : {}) };
  }
  // Montana's turkey, crane and swan permits: the animal is ours, the number after it is FWP's.
  const tail = /^(?:turkey|crane|swan)-(.+)$/.exec(id);
  if (tail && codes.includes(tail[1])) return { number: tail[1] };
  if (/^LION-|[A-Z]{5}|[a-z]{3}|-GEN\b|-(CLOSED|NONE|YOUTH)$|^\D+$/.test(id)) return none;
  // Wyoming: a hunt area alone is where you hunt, not a hunt number.
  if (h.st === 'WY' && !/^\d+-\w$/.test(id) && !/^\d+-\d-/.test(id)) return none;
  return { number: id };
}
/** Oregon and Idaho: the agencies' own numbers (112, 253R1, AD101R1, 2001). An elk zone tag goes by its name; HuntPlan named the GEN- seasons. */
export const appHuntNumber = (code) => (/^(\d{3,5}[A-Z]?\d?|[A-Z]{2}\d{3}[A-Z]?\d?(-\d)?)$/.test(String(code)) ? { number: String(code) } : { label: String(code), ...(/^GEN-/.test(String(code)) ? { none: true } : {}) });

/** The number for a list row: undefined when it is the row's own id, the agency's number when that differs, null when there is none. */
export const listNumber = (h) => { const n = huntNumber(h); return n.none ? null : n.number === String(h.hunt_id ?? h.code) ? undefined : n.number; };

/** about: { slug, year, use } → a link to what the parts mean, and `use`, one line on what the number is for. */
export const numberLine = (n, { slug = '', year = null, use = '' } = {}) => {
  const term = n.number && NUMBER_TERMS[slug] ? NUMBER_TERMS[slug](n.number, year) : null;
  return `<span class="hunt-no">${n.number ? `Official hunt number <strong>${esc(n.number)}</strong>${n.printed ? ` (printed as ${esc(n.printed)})` : ''}` : n.none ? 'The agency prints no hunt number for this hunt' : `Listed as <strong>${esc(n.label)}</strong>`}</span>${n.number && (use || term) ? ` <span class="hunt-no-use">${use ? `${esc(use)} ` : ''}${term ? `<a href="/${esc(slug)}/glossary/#${term}">What ${slug === 'utah' ? 'the letters mean' : slug === 'wyoming' ? 'the type means' : 'the number means'}</a>` : ''}</span>` : ''}`;
};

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
