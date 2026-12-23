// Static hunt detail pages (spec §18) — PUBLIC fields only.
// Paid fields (quota, applicants, odds, points, harvest, strategy) are never
// written into static HTML; they load in the app tier for entitled users.
// With no verified data this produces zero pages.

import { LIVE_STATES } from './states.mjs';
import { esc, pageHead, crumbs, disclaimerBlock } from './layout.mjs';
import { stateData, dataYearOf, publicFields } from './site-data.mjs';

export const huntSlug = (code) =>
  String(code ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'hunt';

const RESIDENCY = { resident: 'Resident', nonresident: 'Nonresident', both: 'Resident & nonresident' };
const fmtDate = (d) => {
  if (!d) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d));
  if (!m) return String(d);
  const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
};
export const seasonLabel = (h) => {
  const a = fmtDate(h.seasonStart), b = fmtDate(h.seasonEnd);
  return a && b ? `${a} – ${b}` : a || b || 'Not listed';
};
const list = (v) => (Array.isArray(v) ? v.filter((x) => x != null && x !== '').join(', ') : v ?? '');
const orDash = (v) => (v === null || v === undefined || v === '' ? 'Not listed' : v);

// One page per hunt code per state: the most recent data year wins; other
// years that carry the same code are noted on the page.
const indexCache = new Map();
export function huntIndex(slug) {
  if (indexCache.has(slug)) return indexCache.get(slug);
  const hunts = stateData(slug).hunts.map(publicFields).filter((h) => h && h.huntCode);
  const byCode = new Map();
  for (const h of hunts) {
    const code = String(h.huntCode);
    const g = byCode.get(code) || [];
    g.push(h);
    byCode.set(code, g);
  }
  const used = new Set();
  const out = [];
  for (const [code, group] of [...byCode.entries()].sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }))) {
    group.sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0));
    let seg = huntSlug(code);
    for (let i = 2; used.has(seg); i++) seg = `${huntSlug(code)}-${i}`;
    used.add(seg);
    out.push({ code, hunt: group[0], years: [...new Set(group.map((h) => h.year))], path: `${slug}/hunts/${seg}/` });
  }
  indexCache.set(slug, out);
  return out;
}

/** Table of hunts (public fields) for a state page; '' when there is no data. */
export function huntTable(s) {
  const rows = huntIndex(s.slug);
  if (!rows.length) return '';
  return `<div class="table-scroll"><table class="table">
  <thead><tr><th>Hunt code</th><th>Hunt</th><th>Species</th><th>Weapon</th><th>Residency</th><th>Units</th><th>Season</th></tr></thead>
  <tbody>${rows
    .map(
      ({ hunt: h, path }) =>
        `<tr><td><a href="/${path}"><strong>${esc(h.huntCode)}</strong></a></td><td>${esc(h.name)}</td><td>${esc(h.species)}</td><td>${esc(h.weapon)}</td><td>${esc(RESIDENCY[h.residency] || h.residency)}</td><td>${esc(list(h.units))}</td><td>${esc(seasonLabel(h))}</td></tr>`
    )
    .join('')}</tbody>
</table></div>
<p class="small">${rows.length} hunt${rows.length === 1 ? '' : 's'} · public fields shown. Quotas, applicants, draw odds${s.hasPoints ? ', points drawn' : ''} and harvest data require a <a href="/pricing/">${esc(s.name)} subscription</a>. Search and filter in the <a href="/hunts/">Hunt Finder</a>.</p>`;
}

const sourceLink = (src) =>
  `<li><a href="${esc(src.url)}" rel="noopener">${esc(src.title || src.url)}</a>${src.publisher ? ` — ${esc(src.publisher)}` : ''}${src.year ? ` · ${esc(src.year)}` : ''}${src.retrievedAt ? ` · retrieved ${esc(fmtDate(src.retrievedAt))}` : ''}</li>`;

function huntBody(s, entry) {
  const h = entry.hunt;
  const data = stateData(s.slug);
  const srcById = new Map(data.sources.map((x) => [x.id, x]));
  const ids = Array.isArray(h.sourceIds) ? h.sourceIds : [];
  const sources = ids.map((id) => srcById.get(id)).filter(Boolean);
  const unresolved = ids.filter((id) => !srcById.has(id));
  const yearInfo = data.years.find((y) => String(y.year) === String(h.year));
  const verified = yearInfo && yearInfo.verifiedAt ? fmtDate(yearInfo.verifiedAt) : null;
  const facts = [
    ['Official hunt code', h.huntCode],
    ['Hunt name', h.name],
    ['State', s.name],
    ['Data year', h.year],
    ['Species', h.species],
    ['Weapon', h.weapon],
    ['Residency', RESIDENCY[h.residency] || h.residency],
    ['Unit(s)', list(h.units)],
    ['Season dates', seasonLabel(h)],
    ['Legal animal / bag limit', h.bagLimit],
    ['Last verified', verified],
  ];
  const paid = ['Quota / tags', 'Applicants by residency', 'Draw odds', ...(s.hasPoints ? ['Points it took to draw'] : []), 'Historical draw results', 'Harvest success', 'Strategy analysis'];
  const otherYears = entry.years.filter((y) => String(y) !== String(h.year));
  return `${crumbs([['/', 'Home'], ['/states/', 'States'], [`/${s.slug}/`, s.name], [`/${entry.path}`, `Hunt ${h.huntCode}`]])}
${pageHead(`${esc(s.name)} · ${esc(h.year)} data`, `${esc(h.huntCode)} — ${esc(h.name)}`, `Official hunt code <strong>${esc(h.huntCode)}</strong>. Always confirm with the <a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agency)}</a> before applying.`)}
<section class="section"><div class="wrap state-layout">
  <div>
    <h2 class="h-sub">Hunt details</h2>
    <dl class="facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(orDash(v))}</dd></div>`).join('')}</dl>
    ${otherYears.length ? `<p class="small">This hunt code also appears in HuntPlan data for ${otherYears.map(esc).join(', ')}. Hunt codes can be reused across years; the details above are for ${esc(h.year)}.</p>` : ''}
    ${!s.hasPoints ? `<p class="small">${esc(s.name)} has no preference point system — this hunt is drawn at random.</p>` : ''}
    <div class="empty-state locked" id="hunt-paid" data-hunt-id="${esc(h.id)}" data-state="${esc(s.slug)}">
      <span class="pill pill-soon">Subscription required</span>
      <h2>Draw odds, quotas and strategy</h2>
      <ul class="checks">${paid.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <p>These are included with a ${esc(s.name)} subscription. <a class="btn btn-accent" href="/pricing/">See plans</a></p>
    </div>
    <h2 class="h-sub">Official sources</h2>
    ${sources.length ? `<ul>${sources.map(sourceLink).join('')}</ul>` : `<p>Source unavailable for this record. See <a href="/sources/${s.slug}/">${esc(s.name)} sources</a>.</p>`}
    ${unresolved.length ? `<p class="small">Source reference${unresolved.length === 1 ? '' : 's'} ${unresolved.map(esc).join(', ')} not found in the source registry.</p>` : ''}
    <p class="small">Something wrong? <a href="/report-data/">Report incorrect data</a> for hunt ${esc(h.huntCode)}.</p>
    ${disclaimerBlock()}
  </div>
  <aside class="side">
    <div class="side-card"><h3>Actions</h3>
      <a href="/hunts/?state=${esc(s.slug)}&amp;code=${encodeURIComponent(h.huntCode)}">Open in Hunt Finder</a>
      <a href="/hunts/compare/">Compare hunts</a>
      <a href="/five-year-plan/">Add to Five-Year Plan</a>
      ${sources[0] ? `<a href="${esc(sources[0].url)}" rel="noopener">Open official source</a>` : ''}
    </div>
    <div class="side-card"><h3>Data year</h3><p>${esc(h.year)}${dataYearOf(s) && String(dataYearOf(s)) !== String(h.year) ? ` (current: ${esc(dataYearOf(s))})` : ''}</p><a href="/data-status/">Data status</a></div>
    <div class="side-card"><h3>${esc(s.name)}</h3><a href="/${s.slug}/">${esc(s.name)} overview →</a></div>
  </aside>
</div></section>`;
}

/** Every hunt detail page across live states. */
export function huntPages() {
  const out = [];
  for (const s of LIVE_STATES) {
    for (const entry of huntIndex(s.slug)) {
      const h = entry.hunt;
      out.push({
        path: entry.path,
        title: `${s.name} Hunt ${h.huntCode} — ${h.name}`,
        description: `${s.name} hunt code ${h.huntCode}: ${h.name}. ${h.species || ''} ${h.weapon || ''}, ${h.year} data year, with official ${s.agencyShort} sources.`.replace(/\s+/g, ' ').trim(),
        body: huntBody(s, entry),
        bodyClass: 'hunt',
      });
    }
  }
  return out;
}
