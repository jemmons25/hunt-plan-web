// Rules and glossary for the cross-state slugs (src/western-data.mjs crossStateSlugs(): the 10 new western states
// and Idaho), built from each state's imported regulations.json and glossary.json (docs/WESTERN-DATA.md), and rules
// for Oregon, from its own booklet file (src/oregon-rules.mjs). Oregon has no /oregon/glossary/: its words are in its
// guide (/oregon/guide/words/).
//
//   /<slug>/rules/                    the state's regulations grouped by HuntPlan topic, resident / nonresident
//                                     lists, and a search box (public/js/rules-search.js, works without JS: the
//                                     lists are static)
//   /<slug>/rules/<topic>/[<n>/]      every section filed under that topic, the agency's text word for word, with
//                                     booklet, page and source. Long topics are split into pages of ≤ PAGE_TEXT
//                                     characters of agency text (and ≤ PAGE_RECORDS sections).
//   /<slug>/glossary/                 every glossary term: the agency's definition first, then HuntPlan's plain words
//   /rules/                           hub: every state's rules and glossary (Oregon's glossary link goes to its guide)
//   /glossary/ and /glossary/<letter>/ every term across states, grouped by term; each state's own definition,
//                                     never merged
//   dist/data/w/<slug>/rules-index.json  public search index (emit(), called by build.mjs through src/pages.mjs)
//
// Filing rule: a regulations record has a list of HuntPlan topic labels (`topic`, HuntPlan's search labels, not
// agency text). Each record is shown on exactly one topic page: the page of its FIRST label (records with no label
// go on "no-topic"). Its other labels are listed on the record. Nothing here adds, edits or summarises agency
// text: `text`, `section`, `agency_definition` and source lines are shown exactly as the data file holds them.
// Regulations and glossary are public (no paid field is read here).

import { plainNote, sourceLabel } from './source-names.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { esc, pageHead, crumbs, disclaimerBlock, hasRoute } from './layout.mjs';
import { crossStateSlugs, westernState } from './western-data.mjs';
import { CROSS_STATE, codeSlug } from './western-slugs.mjs';
import { oregonRegulations } from './oregon-rules.mjs';
import { agencyName } from './western-agency.mjs';
import { RULES_CHART_ASSETS, rulesMatrix, subjectBars, subjectsOf } from './charts-rules.mjs';

export const RULES_CSS = '/rules.css';
export const PAGE_TEXT = 120000; // characters of agency text per topic page (one long section may exceed it)
export const PAGE_RECORDS = 120;
export const NO_TOPIC = { slug: 'no-topic', label: 'No topic label' };
export const LABELS_NOTE =
  'Topic, “applies to” and residency are HuntPlan’s search labels, added to help you find things. They are not the agency’s words. The section titles and text are the agency’s, word for word.';
const RES_LABEL = { all: 'Everyone', R: 'Residents only', NR: 'Nonresidents only' };
const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (v == null ? '' : String(v));
const plural = (n, w, many = `${w}s`) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? w : many}`;
const isPublicUrl = (u) => /^https?:\/\//i.test(str(u)) && !/github\.com|githubusercontent\.com/i.test(str(u));
const OREGON = 'oregon';
const nameOf = (slug) => (slug === OREGON ? 'Oregon' : (CROSS_STATE.find((s) => s.slug === slug) || {}).name || slug);
/** Every state with rules pages, Oregon first. */
export const rulesSlugs = () => [...(oregonRegulations() ? [OREGON] : []), ...crossStateSlugs()];
const glossaryHref = (slug) => (slug === OREGON ? '/oregon/guide/words/' : `/${slug}/glossary/`);
const glossaryName = (slug) => (slug === OREGON ? 'Oregon: words you will see' : `${nameOf(slug)} glossary`);

/** The records behind one state's rules pages: { st, name, manifest, regulations, glossary } or null. */
function rulesSource(slug) {
  if (slug !== OREGON) return westernState(slug);
  const d = oregonRegulations();
  return d && { st: 'or', name: 'Oregon', manifest: { agency: d.agency }, regulations: d.records, glossary: [] };
}

// ---------------------------------------------------------------------------
// Model: one state's rules filed by topic and paginated. Pure (no HTML), shared by pages, emit and tests.

const uniqueSlugger = () => {
  const used = new Set();
  return (base, fallback) => {
    const b = base || fallback;
    let s = b;
    for (let n = 2; used.has(s); n++) s = `${b}-${n}`;
    used.add(s);
    return s;
  };
};

const models = new Map();
/** { slug, name, agency, years, records, topics: [{ slug, label, records, pages: [{ n, path, records }] }],
 *  byId: Map(id → { topic, page, anchor }) } or null when the cache is missing. */
export function rulesModel(slug) {
  if (models.has(slug)) return models.get(slug);
  const st = rulesSource(slug);
  let m = null;
  if (st) {
    const topicSlug = uniqueSlugger();
    const anchorOf = uniqueSlugger();
    const topics = new Map();
    for (const r of st.regulations) {
      const label = str(arr(r.topic)[0]).trim();
      const key = label || '\u0000none';
      if (!topics.has(key)) topics.set(key, { label: label || NO_TOPIC.label, records: [], none: !label });
      topics.get(key).records.push(r);
    }
    // Labelled topics A–Z, the unlabelled group last. Slugs are given in that order so they are stable.
    const list = [...topics.values()].sort((a, b) => (a.none - b.none) || a.label.localeCompare(b.label, 'en'));
    const byId = new Map();
    for (const t of list) {
      t.slug = t.none ? topicSlug(NO_TOPIC.slug) : topicSlug(codeSlug(t.label), 'topic');
      t.pages = [];
      let cur = null;
      for (const r of t.records) {
        const len = str(r.text).length;
        if (!cur || (cur.records.length && (cur.chars + len > PAGE_TEXT || cur.records.length >= PAGE_RECORDS))) {
          const n = t.pages.length + 1;
          cur = { n, path: `${slug}/rules/${t.slug}/${n > 1 ? `${n}/` : ''}`, records: [], chars: 0 };
          t.pages.push(cur);
        }
        cur.records.push(r);
        cur.chars += len;
        // r-<codeSlug(id)>, the anchor links already use, when that is the id itself in lower case; otherwise
        // the record's own id (URL-safe: letters, digits, '.', '_', '-'), so no character of it is lost
        // (Wyoming's "33850-…-development-of-big-" keeps its trailing '-').
        const slugId = codeSlug(r.id);
        const raw = String(r.id);
        const anchor = anchorOf(`r-${slugId !== raw.toLowerCase() && /^[A-Za-z0-9._-]+$/.test(raw) ? raw : slugId}`, 'r');
        byId.set(r.id, { topic: t, page: cur, anchor });
      }
      t.counts = countRes(t.records);
    }
    const years = [...new Set(st.regulations.map((r) => r.year).filter(Boolean))].sort();
    m = { slug, name: st.name, st: st.st, agency: agencyName(slug, st.manifest && st.manifest.agency) || '', years, records: st.regulations, topics: list, byId, glossary: st.glossary, state: st };
  }
  models.set(slug, m);
  return m;
}

const countRes = (records) => {
  const c = { all: 0, R: 0, NR: 0, other: 0 };
  for (const r of records) c[r.residency in RES_LABEL ? r.residency : 'other']++;
  return c;
};

/** Glossary anchors for one state's terms: [{ term record, anchor }], in file order. */
const glossCache = new Map();
export function glossaryEntries(slug) {
  if (!glossCache.has(slug)) glossCache.set(slug, buildGlossaryEntries(slug));
  return glossCache.get(slug);
}
function buildGlossaryEntries(slug) {
  const st = westernState(slug);
  if (!st) return null;
  const anchorOf = uniqueSlugger();
  return st.glossary.map((g) => {
    const sp = arr(g.species).length ? `-${codeSlug(arr(g.species).join('-'))}` : '';
    const base = `t-${codeSlug(g.term) || 'term'}`;
    return { g, anchor: anchorOf(base + (st.glossary.some((o) => o !== g && codeSlug(o.term) === codeSlug(g.term)) ? sp : ''), 't') };
  });
}

/** Public search index for one state (dist/data/w/<slug>/rules-index.json). */
export function rulesIndex(slug) {
  const m = rulesModel(slug);
  if (!m) return null;
  const pages = [];
  const pageIdx = new Map();
  for (const t of m.topics) for (const p of t.pages) {
    pageIdx.set(p, pages.length);
    pages.push(`/${p.path}`);
  }
  return {
    slug,
    state: m.st,
    name: m.name,
    agency: m.agency,
    note: LABELS_NOTE,
    count: m.records.length,
    fields: ['page', 'anchor', 'section', 'residency', 'topics', 'applies_to', 'text'],
    pages,
    topics: m.topics.map((t) => ({ slug: t.slug, label: t.label, pages: t.pages.map((p) => pageIdx.get(p)) })),
    records: m.records.map((r) => {
      const at = m.byId.get(r.id);
      return [pageIdx.get(at.page), at.anchor, str(r.section), str(r.residency), arr(r.topic).join(' · '), arr(r.applies_to).join(', '), str(r.text)];
    }),
  };
}

/** Writes dist/data/w/<slug>/rules-index.json for every state with data. Returns the number of files written. */
export function emit(out) {
  let n = 0;
  for (const slug of rulesSlugs()) {
    const idx = rulesIndex(slug);
    if (!idx) continue;
    const file = join(out, 'data', 'w', slug, 'rules-index.json');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(idx));
    n++;
  }
  return n;
}

// ---------------------------------------------------------------------------
// HTML helpers

const pagesOf = (s) => {
  const p = [];
  const one = (v) => (v == null || v === '' ? null : v);
  if (one(s.page) != null) p.push(one(s.page_end) != null && s.page_end !== s.page ? `pages ${s.page}–${s.page_end}` : `page ${s.page}`);
  else if (arr(s.pages).length) p.push(`pages ${arr(s.pages).join(', ')}`);
  if (one(s.printed_page) != null) p.push(`printed page ${s.printed_page}`);
  return p.join(', ');
};

/** One source line: booklet · file · page · law · web link. `extra` supplies the booklet name when the source has none. */
export function sourceHtml(src, extra) {
  const s = src && typeof src === 'object' ? src : {};
  const booklet = str(s.booklet || s.title || (extra && extra.booklet));
  const parts = [];
  if (booklet) parts.push(`<cite>${esc(booklet)}</cite>`);
  else if (s.file) parts.push(`<cite>${esc(sourceLabel(s.file))}</cite>`);
  const pg = pagesOf(s);
  if (pg) parts.push(esc(pg));
  if (s.law) parts.push(esc(s.law));
  if (s.where && !pg) parts.push(esc(s.where));
  if (isPublicUrl(s.url)) parts.push(`<a href="${esc(s.url)}" rel="noopener">agency page</a>`);
  return parts.length ? parts.join(' · ') : 'Source not given in the data file';
}

// Text shown exactly as the data files hold it (the agency's section titles, text, terms and definitions, and the
// app's plain-words lines, which may quote an agency code such as “TBD”) is marked data-verbatim: scripts/qa.mjs
// leaves it out of its banned-placeholder check, because that text is never edited here.
const vb = (s) => `<span data-verbatim>${esc(s)}</span>`;
const crumbsFor = (items) => crumbs([['/', 'Home'], ...items]);
const wrap = (inner, cls = '') => `<section class="section section-tight"><div class="wrap rules-main${cls ? ` ${cls}` : ''}">${inner}${disclaimerBlock()}</div></section>`;
const resChip = (r) => `<span class="chip chip-sm rules-res" data-res="${esc(r)}">${esc(RES_LABEL[r] || r || 'Not labelled')}</span>`;
const yearText = (m, records = m.records) => [...new Set(records.map((r) => r.year).filter(Boolean))].sort().join(', ');
/** The booklets Oregon's sections are from: each linked, with the number of sections. */
const oregonBooklets = () =>
  `<p class="small">From these ODFW booklets:</p><ul class="link-list">${oregonRegulations()
    .sources.map((s) => `<li><a href="${esc(s.url)}" rel="noopener">${esc(s.booklet)}</a> <span class="small">${plural(s.sections, 'section')}</span></li>`)
    .join('')}</ul>`;
const comingSoon = (slug, what) => wrap(`<div class="empty-state"><h2>Data Coming Soon</h2><p>${esc(nameOf(slug))} ${esc(what)} are not loaded in this build yet.</p></div>`);

// Sections and glossary lines that print draw or harvest figures lose those lines in the public data
// (src/western-fields.mjs withholdPaidText marks them paid_text_withheld / paid_line_withheld).
const PAID_SECTION_NOTE = 'Part of this section gives draw or harvest figures (applicants, permits awarded, hunter success or the date a quota filled), which are part of HuntPlan Pro. Pro members see them in the Pro section of each hunt’s page. The full section is in the agency’s booklet below.';
const PAID_LINE_NOTE = 'This line prints draw or harvest figures, which are part of HuntPlan Pro, so it is not quoted here.';
// When no hunt page's Pro section shows the withheld text (src/western-data.mjs marks it paid_not_in_pro), the
// note does not promise Pro: the text is left out because it prints draw figures, and the agency's source has it.
const PAID_SECTION_NOTE_SOURCE = 'Part of this section gives draw or harvest figures (applicants, permits awarded, hunter success or the date a quota filled), so HuntPlan leaves it out here. The full section is in the agency’s booklet below.';
const PAID_LINE_NOTE_SOURCE = 'This line prints draw or harvest figures, so HuntPlan does not quote it here. It is in the agency’s source below.';
const sectionNote = (r) => (r.paid_not_in_pro ? PAID_SECTION_NOTE_SOURCE : PAID_SECTION_NOTE);
const lineNote = (o) => (o && o.paid_not_in_pro ? PAID_LINE_NOTE_SOURCE : PAID_LINE_NOTE);

function recordHtml(m, r) {
  const at = m.byId.get(r.id);
  const labels = arr(r.topic);
  const text = str(r.text);
  const path = arr(r.extra && r.extra.section_path);
  const chapter = r.extra && r.extra.chapter;
  return `<article class="rules-rec" id="${esc(at.anchor)}" data-res="${esc(r.residency)}">
<h2 class="rules-h"><a class="rules-self" href="#${esc(at.anchor)}">${vb(r.section)}</a></h2>
${chapter && !path.length ? `<p class="rules-path small">${vb(chapter)}</p>` : path.length > 1 ? `<p class="rules-path small">${path.map((x) => vb(x)).join(' › ')}</p>` : ''}
${text ? `<div class="rules-text" data-verbatim>${esc(text)}</div>` : r.paid_text_withheld ? '' : `<p class="rules-text rules-empty">The data file has this heading with no text under it. Read the section in the agency’s own booklet or page below.</p>`}
${r.paid_text_withheld ? `<p class="rules-text rules-empty rules-paid">${sectionNote(r)}</p>` : ''}
<p class="rules-src small"><strong>Source:</strong> ${sourceHtml(r.source, r.extra)}</p>
<p class="rules-labels small"><span class="visually-hidden">HuntPlan labels: </span>${resChip(r.residency)} ${labels.length ? `Topics: ${labels.map((x) => esc(x)).join(' · ')}` : 'No topic label'}${arr(r.applies_to).length ? ` · Applies to: ${arr(r.applies_to).map((x) => esc(x)).join(', ')}` : ''}</p>
</article>`;
}

const resFilter = (id) => `<form class="rules-filter" data-rules-filter hidden aria-label="Show sections for">
<fieldset><legend>Show sections for</legend>
<label><input type="radio" name="${id}" value="any" checked> Everyone</label>
<label><input type="radio" name="${id}" value="R"> Residents</label>
<label><input type="radio" name="${id}" value="NR"> Nonresidents</label>
</fieldset><p class="small rules-filter-note" aria-live="polite"></p></form>`;

// ---------------------------------------------------------------------------
// Pages

function topicPages(m) {
  const out = [];
  const base = [['/rules/', 'Rules'], [`/${m.slug}/rules/`, `${m.name} rules`]];
  for (const t of m.topics) {
    for (const p of t.pages) {
      const many = t.pages.length > 1;
      const pager = many
        ? `<nav class="rules-pager" aria-label="${esc(t.label)} pages"><span>Page ${p.n} of ${t.pages.length}:</span> ${t.pages
            .map((q) => (q === p ? `<span aria-current="page">${q.n}</span>` : `<a href="/${q.path}">${q.n}</a>`))
            .join(' ')}</nav>`
        : '';
      const first = p.records[0];
      const last = p.records[p.records.length - 1];
      out.push({
        path: p.path,
        title: `${m.name} Rules: ${t.label}${many ? ` (page ${p.n})` : ''}`,
        description: `${m.name} hunting regulations filed under “${t.label}”: ${plural(t.records.length, 'section')}, the ${m.agency || 'agency'}’s text word for word with booklet and page.`,
        styles: [RULES_CSS, '/hunts.css'],
        body: `${crumbsFor([...base, [`/${t.pages[0].path}`, t.label], ...(many ? [[`/${p.path}`, `Page ${p.n}`]] : [])])}
${pageHead(`${esc(m.name)} rules · HuntPlan topic`, esc(t.label[0].toUpperCase() + t.label.slice(1)), `${plural(t.records.length, 'section')} from the ${esc(m.agency || 'agency')}’s ${esc(yearText(m, t.records))} regulations${many ? `, split over ${t.pages.length} pages` : ''}. Each section is the agency’s text, word for word.`)}
${wrap(`<p class="small rules-note">${esc(LABELS_NOTE)} Each section is filed under the first topic HuntPlan gave it; its other topics are listed under it. <a href="/${m.slug}/rules/">All ${esc(m.name)} topics and search</a> · <a href="${glossaryHref(m.slug)}">${esc(glossaryName(m.slug))}</a></p>
${resFilter(`res-${t.slug}-${p.n}`)}
${pager}
${many ? `<p class="small">This page: “${vb(first.section)}” to “${vb(last.section)}”.</p>` : ''}
${contents(m, p.records)}
<div class="rules-list">${p.records.map((r) => recordHtml(m, r)).join('\n')}</div>
${pager.replace('pages">', 'pages, bottom of page">')}
<p><a href="/${m.slug}/rules/">← All ${esc(m.name)} rule topics</a></p>`)}
<script type="module" src="/js/rules-search.js"></script>`,
      });
    }
  }
  return out;
}

/** The sections on one topic page, closed until asked for. Left out on short pages. */
const contents = (m, records) =>
  records.length < 5
    ? ''
    : `<details class="rules-toc"><summary>Jump to a section (${records.length} on this page)</summary><ol>${records.map((r) => `<li><a href="#${esc(m.byId.get(r.id).anchor)}">${vb(r.section)}</a></li>`).join('')}</ol></details>`;

/** Sections grouped under their topic, one closed list per topic. */
function sectionLinks(m, records) {
  return m.topics
    .map((t) => [t, records.filter((r) => m.byId.get(r.id).topic === t)])
    .filter(([, l]) => l.length)
    .sort((a, b) => b[1].length - a[1].length)
    .map(([t, l]) => `<details class="rules-toc"><summary>${esc(t.label)} (${l.length})</summary>${linkList(m, l)}</details>`)
    .join('');
}

function linkList(m, records) {
  return `<ul class="link-list">${records
    .map((r) => {
      const at = m.byId.get(r.id);
      return `<li><a href="/${at.page.path}#${esc(at.anchor)}">${vb(r.section)}</a></li>`;
    })
    .join('')}</ul>`;
}

function indexPage(slug) {
  const m = rulesModel(slug);
  const name = nameOf(slug);
  const head = [['/rules/', 'Rules'], [`/${slug}/rules/`, `${name} rules`]];
  if (!m)
    return {
      path: `${slug}/rules/`,
      title: `${name} Hunting Rules`,
      description: `${name} hunting regulations by topic. Data Coming Soon.`,
      styles: [RULES_CSS],
      body: `${crumbsFor(head)}${pageHead(`${esc(name)} · Rules`, `${esc(name)} hunting rules`, '')}${comingSoon(slug, 'regulations')}`,
    };
  const c = countRes(m.records);
  const rOnly = m.records.filter((r) => r.residency === 'R');
  const nrOnly = m.records.filter((r) => r.residency === 'NR');
  const only = (t) => [t.counts.R ? `${t.counts.R} for residents only` : '', t.counts.NR ? `${t.counts.NR} for nonresidents only` : ''].filter(Boolean).join(', ');
  const cards = subjectsOf(m)
    .map((g) => `<section class="rules-subject" id="${g.id}"><h3>${esc(g.subject)} <span class="learn-count">${plural(g.n, 'section')}</span></h3><ul>${g.topics
      .map((t) => `<li><a href="/${t.pages[0].path}">${esc(t.label)}</a><strong>${t.records.length.toLocaleString('en-US')}</strong>${only(t) ? `<span class="small">${only(t)}</span>` : ''}</li>`)
      .join('')}</ul></section>`)
    .join('');
  const topicOpts = m.topics.map((t, i) => `<option value="${i}">${esc(t.label)}</option>`).join('');
  return {
    path: `${slug}/rules/`,
    title: `${name} Hunting Rules by Topic`,
    description: `Every ${name} hunting regulation section HuntPlan holds (${plural(m.records.length, 'section')}), grouped by topic, with resident and nonresident lists and search. The ${m.agency || 'agency'}’s own words.`,
    styles: [RULES_CSS, '/hunts.css', '/learn.css'],
    body: `${crumbsFor(head)}
${pageHead(`${esc(name)} · Rules`, `${esc(name)} hunting rules`, `${plural(m.records.length, 'section')} of the ${esc(m.agency || 'agency')}’s ${esc(yearText(m))} regulations, in the agency’s own words, grouped by topic.`)}
${RULES_CHART_ASSETS}
${wrap(`${slug === OREGON ? oregonBooklets() : ''}<form class="rules-search" id="rules-search" data-slug="${esc(slug)}" data-index="/data/w/${esc(slug)}/rules-index.json" role="search" hidden>
<h2 class="h-sub">Search ${esc(name)} rules</h2>
<div class="rules-search-row">
<label>Words to find<input type="search" name="q" autocomplete="off" placeholder="e.g. hunter orange, transport, bonus point"></label>
<label>Show sections for<select name="res"><option value="any">Everyone</option><option value="R">Residents</option><option value="NR">Nonresidents</option></select></label>
<label>Topic<select name="topic"><option value="">All topics</option>${topicOpts}</select></label>
</div>
<p class="small" id="rules-search-status" aria-live="polite"></p>
<ol class="rules-results" id="rules-search-results"></ol>
</form>
${subjectBars(m)}
<h2 class="h-sub" id="topics">Every topic</h2>
<p class="small">${c.all.toLocaleString('en-US')} sections are for everyone, ${c.R.toLocaleString('en-US')} for residents only and ${c.NR.toLocaleString('en-US')} for nonresidents only${c.other ? `, and ${c.other} have no residency label` : ''}.</p>
<div class="rules-subjects">${cards}</div>
<h2 class="h-sub" id="nonresidents">Sections for nonresidents only (${nrOnly.length})</h2>
${nrOnly.length ? sectionLinks(m, nrOnly) : '<p>HuntPlan labelled no section as nonresident only. Sections for everyone apply to nonresidents too.</p>'}
<h2 class="h-sub" id="residents">Sections for residents only (${rOnly.length})</h2>
${rOnly.length ? sectionLinks(m, rOnly) : '<p>HuntPlan labelled no section as resident only. Sections for everyone apply to residents too.</p>'}
<p>${hasRoute(`/draw-systems/${slug}/`) ? `<a href="/draw-systems/${slug}/">How the ${esc(name)} draw works →</a> · ` : ''}<a href="${glossaryHref(slug)}">${esc(glossaryName(slug))} →</a> · ${slug === OREGON ? '<a href="/oregon/guide/regulations/">Short rule notes from the Oregon guide →</a> · ' : ''}<a href="/rules/">Rules for other states</a></p>
<p class="small rules-note">${esc(LABELS_NOTE)} The subjects that gather the topics are HuntPlan’s too.</p>`)}
<script type="module" src="/js/rules-search.js"></script>`,
  };
}

const exampleHtml = (ex) => {
  if (!ex) return '';
  if (typeof ex === 'string') return `<p><strong>Example:</strong> ${vb(ex)}</p>`;
  const line = ex.line || ex.quote || ex.text;
  if (!line && (ex.paid_line_withheld || ex.paid_text_withheld)) return `<p><strong>Example from the agency:</strong> <span class="small">${lineNote(ex)} (${sourceHtml(ex)})</span></p>`;
  return line ? `<p><strong>Example from the agency:</strong> “${vb(line)}” <span class="small">(${sourceHtml(ex)})</span></p>` : '';
};

const otherDefs = (g) => {
  const list = [...arr(g.other_definitions), ...arr(g.other_agency_wordings)];
  if (!list.length) return '';
  return `<details class="gl-more"><summary>Other agency wordings (${list.length})</summary><ul class="source-list">${list
    .map((o) => {
      if (typeof o === 'string') return `<li>${vb(o)}</li>`;
      const txt = o.text || o.definition || o.quote || o.line || o.wording;
      const src = o.source && typeof o.source === 'object' ? o.source : o;
      return `<li>${txt ? `“${vb(txt)}”` : o.paid_line_withheld || o.paid_text_withheld ? `<span class="small">${lineNote(o)}</span>` : ''} <span class="small">(${sourceHtml(src)})</span></li>`;
    })
    .join('')}</ul></details>`;
};

function termHtml(slug, entry, anchors) {
  const { g, anchor } = entry;
  const def = str(g.agency_definition);
  const src = g.source && typeof g.source === 'object' ? g.source : null;
  const related = arr(g.related_terms)
    .map((t) => {
      const a = anchors.get(str(t).toLowerCase());
      return a ? `<a href="#${esc(a)}">${vb(t)}</a>` : vb(t);
    })
    .join(', ');
  return `<article class="gl-term" id="${esc(anchor)}">
<h2 class="rules-h"><a class="rules-self" href="#${esc(anchor)}">${vb(g.term)}</a>${arr(g.species).length ? ` <span class="chip chip-sm">${esc(arr(g.species).join(', '))}</span>` : ''}</h2>
${arr(g.also_called).length ? `<p class="small"><strong>Also called:</strong> ${arr(g.also_called).map((x) => vb(x)).join(', ')}</p>` : ''}
${def
  ? `<div class="gl-def"><p class="gl-kicker">The agency’s definition</p><div class="rules-text" data-verbatim>${esc(def)}</div><p class="rules-src small"><strong>Source:</strong> ${sourceHtml(src)}</p></div>`
  : `<div class="gl-def gl-none"><p class="gl-kicker">The agency’s definition</p><p>${esc(plainNote(g.not_defined_reason) || 'The agency does not define this term.')}</p>${src ? `<p class="rules-src small"><strong>Where the word is used:</strong> ${sourceHtml(src)}${src.line ? ` — “${vb(src.line)}”` : src.paid_line_withheld ? ` — <span class="small">${lineNote(src)}</span>` : ''}</p>` : ''}</div>`}
${otherDefs(g)}
${g.plain_words ? `<div class="gl-plain"><p class="gl-kicker">${esc(g.plain_words_label || 'In plain words, by HuntPlan')}</p><p>${vb(g.plain_words)}</p></div>` : ''}
${exampleHtml(g.example)}
${related ? `<p class="small"><strong>Related terms:</strong> ${related}</p>` : ''}
</article>`;
}

function glossaryPage(slug) {
  const name = nameOf(slug);
  const entries = glossaryEntries(slug);
  const head = [['/glossary/', 'Glossary'], [`/${slug}/glossary/`, `${name} glossary`]];
  const base = { path: `${slug}/glossary/`, title: `${name} Hunting Glossary`, styles: [RULES_CSS, '/hunts.css', '/learn.css'] };
  if (!entries) return { ...base, description: `${name} hunting terms. Data Coming Soon.`, body: `${crumbsFor(head)}${pageHead(`${esc(name)} · Glossary`, `${esc(name)} hunting glossary`, '')}${comingSoon(slug, 'glossary terms')}` };
  const m = rulesModel(slug);
  const anchors = new Map();
  for (const e of entries) if (!anchors.has(e.g.term.toLowerCase())) anchors.set(e.g.term.toLowerCase(), e.anchor);
  const sorted = [...entries].sort((a, b) => a.g.term.localeCompare(b.g.term, 'en', { sensitivity: 'base' }));
  const defined = entries.filter((e) => e.g.agency_definition).length;
  return {
    ...base,
    description: `${plural(entries.length, 'term')} ${name} hunters will see, each with the ${m.agency || 'agency'}’s own definition and source first, then a plain-words line by HuntPlan.`,
    body: `${crumbsFor(head)}
${pageHead(`${esc(name)} · Glossary`, `${esc(name)} hunting glossary`, `${plural(entries.length, 'term')}. The ${esc(m.agency || 'agency')}’s definition comes first, with where it is printed. The plain-words line under it is HuntPlan’s, and says so.`)}
${wrap(`<p class="small">${defined} of ${entries.length} terms have a definition printed by the agency. For the rest, the entry says why there isn’t one. <a href="/${slug}/rules/">${esc(name)} rules</a> · <a href="/glossary/">Look a term up in other states</a></p>
<nav class="rules-jump" aria-label="Terms"><ul class="learn-chips">${sorted.map((e) => `<li><a href="#${esc(e.anchor)}">${vb(e.g.term)}</a></li>`).join('')}</ul></nav>
<div class="rules-list">${sorted.map((e) => termHtml(slug, e, anchors)).join('\n')}</div>`)}`,
  };
}

// Cross-state hubs ------------------------------------------------------------

function rulesHub(slugs) {
  const cards = slugs
    .map((slug) => {
      const m = rulesModel(slug);
      const g = m ? m.glossary.length : 0;
      return `<div class="learn-state"><h3>${esc(nameOf(slug))}</h3>${
        m
          ? `<p class="small">${esc(m.agency)} · ${esc(yearText(m))}</p><ul class="learn-links"><li><a href="/${slug}/rules/">Rules by topic</a><span class="small">${plural(m.records.length, 'section')} in ${plural(m.topics.length, 'topic')}</span></li><li><a href="/${slug}/glossary/">Glossary</a><span class="small">${plural(g, 'term')}</span></li>${slug === 'idaho' ? '<li><a href="/idaho/guide/">Idaho guide</a><span class="small">The plain-words guide from the Idaho app</span></li>' : ''}</ul>`
          : `<p>Data Coming Soon.</p><ul class="learn-links"><li><a href="/${slug}/rules/">Rules</a></li><li><a href="/${slug}/glossary/">Glossary</a></li></ul>`
      }</div>`;
    })
    .join('');
  const orRules = rulesModel(OREGON);
  const or = `<div class="learn-state"><h3>Oregon</h3>${orRules ? `<p class="small">${esc(orRules.agency)} · ${esc(yearText(orRules))}</p>` : ''}<ul class="learn-links">${orRules ? `<li><a href="/oregon/rules/">Rules by topic</a><span class="small">${plural(orRules.records.length, 'section')} in ${plural(orRules.topics.length, 'topic')}</span></li>` : ''}<li><a href="/oregon/guide/words/">Words you will see</a></li><li><a href="/oregon/guide/regulations/">Rule notes</a><span class="small">Short notes from the Oregon app</span></li><li><a href="/oregon/guide/">Oregon guide</a></li></ul></div>`;
  return {
    path: 'rules/',
    title: 'Hunting Rules by State',
    description: 'Hunting regulations for every western state HuntPlan covers, in each agency’s own words, grouped by topic and searchable, with a glossary for each state.',
    styles: [RULES_CSS, '/learn.css'],
    body: `${crumbsFor([['/rules/', 'Rules']])}
${pageHead('Rules', 'Hunting rules by state', 'Each state’s regulations in the agency’s own words, grouped by topic so you can find what you need before you hunt out of state.')}
${RULES_CHART_ASSETS}
${wrap(`${rulesMatrix([OREGON, ...slugs].map(rulesModel).filter(Boolean))}
<p><a href="/glossary/">Look up a word across states</a>.</p>
<h2 class="h-sub">Rules and glossary for each state</h2>
<div class="learn-states rules-hub">${or}${cards}</div>
<p class="small rules-note">${esc(LABELS_NOTE)}</p>`, 'rules-wide')}`,
  };
}

const termKey = (t) =>
  str(t)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[“”"'‘’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const letterOf = (key) => (/^[a-z]/.test(key) ? key[0] : '0-9');

/** Cross-state term groups: Map(key → { key, letter, terms: [{ slug, entry }] }). */
export function glossaryGroups(slugs = crossStateSlugs()) {
  const groups = new Map();
  for (const slug of slugs) {
    const entries = glossaryEntries(slug);
    if (!entries) continue;
    for (const e of entries) {
      const key = termKey(e.g.term) || codeSlug(e.g.term) || e.g.term;
      if (!groups.has(key)) groups.set(key, { key, letter: letterOf(key), label: e.g.term, terms: [] });
      groups.get(key).terms.push({ slug, entry: e });
    }
  }
  return groups;
}

/** A filter box over a list already on the page (public/js/rules-learn.js); hidden without JavaScript. */
export const filterBox = (label, items, groups) =>
  `<div class="rc-filter" data-list-filter="${esc(items)}" data-group="${esc(groups)}" role="search" hidden><label>${esc(label)}<input type="search" autocomplete="off"></label><p class="small" role="status"></p></div>`;

function glossaryHubs(slugs) {
  const groups = [...glossaryGroups(slugs).values()].sort((a, b) => a.key.localeCompare(b.key, 'en'));
  const letters = [...new Set(groups.map((g) => g.letter))].sort((a, b) => (a === '0-9' ? -1 : b === '0-9' ? 1 : a.localeCompare(b)));
  const gAnchor = (g) => `g-${codeSlug(g.key) || 'term'}`;
  const letterNav = (cur) =>
    `<nav aria-label="Letters"><ul class="learn-chips">${letters.map((l) => (l === cur ? `<li><a aria-current="page" href="/glossary/${l}/">${l.toUpperCase()}</a></li>` : `<li><a href="/glossary/${l}/">${l.toUpperCase()}</a></li>`)).join('')}</ul></nav>`;
  const stateAbbr = (slug) => (CROSS_STATE.find((s) => s.slug === slug) || {}).st.toUpperCase();
  const out = [];
  out.push({
    path: 'glossary/',
    title: 'Hunting Glossary Across States',
    description: `Look up a hunting word in every state HuntPlan covers: ${groups.length.toLocaleString('en-US')} terms, each state’s own definition shown separately.`,
    styles: [RULES_CSS, '/learn.css'],
    body: `${crumbsFor([['/glossary/', 'Glossary']])}
${pageHead('Glossary', 'Hunting words across states', 'The same word can mean different things in different states. Pick a word to see each state’s own definition side by side. HuntPlan never merges them.')}
${RULES_CHART_ASSETS}
${wrap(`${filterBox('Find a word', '.gl-index > li', '.gl-letter')}
${letterNav('')}
<p>State glossaries: ${slugs.map((s) => `<a href="/${s}/glossary/">${esc(nameOf(s))}</a>`).join(' · ')} · Oregon: <a href="/oregon/guide/words/">words you will see</a></p>
${letters
  .map(
    (l) => `<section class="gl-letter"><h2 class="h-sub" id="letter-${l}"><a href="/glossary/${l}/">${l.toUpperCase()}</a></h2><ul class="gl-index">${groups
      .filter((g) => g.letter === l)
      .map((g) => `<li><a href="/glossary/${l}/#${esc(gAnchor(g))}">${vb(g.label)}</a> <span class="small">${[...new Set(g.terms.map((t) => stateAbbr(t.slug)))].join(' ')}</span></li>`)
      .join('')}</ul></section>`
  )
  .join('')}`)}`,
  });
  for (const l of letters) {
    const list = groups.filter((g) => g.letter === l);
    out.push({
      path: `glossary/${l}/`,
      title: `Hunting Glossary: ${l.toUpperCase()}`,
      description: `Hunting words starting with ${l.toUpperCase()}, with each state’s own definition shown separately.`,
      styles: [RULES_CSS, '/hunts.css', '/learn.css'],
      body: `${crumbsFor([['/glossary/', 'Glossary'], [`/glossary/${l}/`, l.toUpperCase()]])}
${pageHead('Glossary', `Hunting words: ${l.toUpperCase()}`, 'Each state’s own definition, kept separate. The plain-words lines are HuntPlan’s.')}
${wrap(`${letterNav(l)}
${list
  .map(
    (g) => `<section class="gl-group" id="${esc(gAnchor(g))}"><h2 class="h-sub">${vb(g.label)}</h2>${g.terms
      .map(({ slug, entry: { g: t, anchor } }) => {
        const src = t.source && typeof t.source === 'object' ? t.source : null;
        return `<div class="gl-state"><h3><a href="/${slug}/glossary/#${esc(anchor)}">${esc(nameOf(slug))}</a>${t.term !== g.label ? ` <span class="small">as “${vb(t.term)}”</span>` : ''}${arr(t.species).length ? ` <span class="chip chip-sm">${esc(arr(t.species).join(', '))}</span>` : ''}</h3>${
          t.agency_definition
            ? `<p class="gl-kicker">The agency’s definition</p><div class="rules-text" data-verbatim>${esc(t.agency_definition)}</div><p class="rules-src small"><strong>Source:</strong> ${sourceHtml(src)}</p>`
            : `<p class="gl-kicker">The agency’s definition</p><p>${esc(plainNote(t.not_defined_reason) || 'The agency does not define this term.')}</p>`
        }${t.plain_words ? `<p class="gl-kicker">${esc(t.plain_words_label || 'In plain words, by HuntPlan')}</p><p>${vb(t.plain_words)}</p>` : ''}</div>`;
      })
      .join('')}</section>`
  )
  .join('')}`)}`,
    });
  }
  return out;
}

export function pages() {
  const slugs = crossStateSlugs();
  const out = [rulesHub(slugs), ...glossaryHubs(slugs)];
  if (oregonRegulations()) out.push(indexPage(OREGON), ...topicPages(rulesModel(OREGON)));
  for (const slug of slugs) {
    out.push(indexPage(slug));
    const m = rulesModel(slug);
    if (m) out.push(...topicPages(m));
    out.push(glossaryPage(slug));
  }
  return out;
}
