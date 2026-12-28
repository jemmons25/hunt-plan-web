// State Guide pages and app-data helpers, built from the HuntPlan apps' own content
// (data/app/<state>/*.json, synced verbatim from the app repo by scripts/sync-app-data.mjs;
// shapes in docs/APP-DATA.md). Nothing here adds a fact: every line on these pages is the
// app's text, the agency's text the app quotes, or a count of the app's records.
//
//   /<state>/guide/                 draw steps, guide topics, weapon guide, official links, data notes
//   /<state>/guide/<topic>/         one page per GUIDE_TOPICS entry (draw, odds, who, words; Idaho also steps, quotas, youth, definitions)
//   /<state>/guide/weapons/         WEAPON_GUIDE cards + the agency's weapon rules (REGULATION_NOTES.weapons)
//   /<state>/guide/draw-rules/      the app's draw-rule, party, choice, nonresident and fee text;
//                                   Idaho adds RULES.md sections 1-14 (the agency quotes)
//   /<state>/guide/regulations/     REGULATION_NOTES (youth, deer transition, data gaps) and the
//                                   agency passages the app quotes (REGULATION_SOURCES)
//
// A state with no synced app data (New Mexico today) gets no guide pages.

import { STATES } from './states.mjs';
import { esc, pageHead, crumbs, disclaimerBlock } from './layout.mjs';
import { RULES_CHART_ASSETS, feeBars, mechanicCard, stateSplit } from './charts-rules.mjs';

let dataMod = null;
try {
  dataMod = await import('./data.mjs');
} catch (err) {
  if (!(err && err.code === 'ERR_MODULE_NOT_FOUND')) throw err;
}

const load = (slug, name) => (dataMod && typeof dataMod.loadAppFile === 'function' ? dataMod.loadAppFile(slug, name) : null);
const arr = (v) => (Array.isArray(v) ? v : []);

let manifestCache;
/** data/app/manifest.json (or null). */
export function appManifest() {
  if (manifestCache === undefined) manifestCache = dataMod && typeof dataMod.loadAppManifest === 'function' ? dataMod.loadAppManifest() : null;
  return manifestCache;
}

const cache = new Map();
/**
 * Everything the app holds for one state, or null when the state has no synced app pack.
 * { slug, entry (manifest), identity, guide, text, species, rules, regulations, sources, videos }
 */
export function appData(slug) {
  if (cache.has(slug)) return cache.get(slug);
  const m = appManifest();
  const entry = (m && arr(m.states).find((s) => s.slug === slug)) || null;
  let out = null;
  if (entry) {
    out = {
      slug,
      entry,
      identity: (load(slug, 'identity') || {}).identity || null,
      guide: (load(slug, 'guide') || {}).guide || null,
      text: (load(slug, 'text') || {}).text || null,
      species: (load(slug, 'species') || {}).species || null,
      rules: load(slug, 'rules'),
      regulations: (load(slug, 'regulations') || {}).regulations || null,
      sources: load(slug, 'sources'),
      videos: load(slug, 'videos'),
    };
  }
  cache.set(slug, out);
  return out;
}

/** Odds words exactly as the apps define them (app/src/ui/theme.js ODDS_LEVELS). */
export const ODDS_LEVELS = [
  ['Very likely', '90% or better'],
  ['Good chance', '50% to 89%'],
  ['Possible', '25% to 49%'],
  ['Long shot', '5% to 24%'],
  ['Very unlikely', 'under 5%'],
];
export const ODDS_GENERAL = 'No draw needed';
export const ODDS_UNKNOWN = 'Odds not available';

// Never send visitors to the private app repository: only agency and other public links.
export const isPublicUrl = (u) => /^https?:\/\//i.test(String(u || '')) && !/github\.com|githubusercontent\.com/i.test(String(u));
export const extLink = (url, label) =>
  isPublicUrl(url) ? `<a href="${esc(url)}" rel="noopener">${esc(label || url)}</a>` : esc(label || url || '');

const hostOf = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

// Labels for the guide's OFFICIAL_LINKS keys (the app opens these from the Guide tab).
const OFFICIAL_LINK_LABELS = {
  howDrawWorks: 'How the controlled hunt draw works',
  applyHub: 'Apply for a controlled hunt',
  weapons: 'Legal hunting weapons',
  weaponsOdfw: 'Weapon rules (agency page)',
  regs: 'Big game regulations',
  licensing: 'Licenses, tags and applications',
  points: 'Preference points',
  nonresident: 'Nonresident tags and quotas',
  mooseSheepGoat: 'Moose, bighorn sheep and mountain goat rules',
  superHunt: 'Super Hunt',
};

/** [label, url] for every distinct public OFFICIAL_LINKS entry of a state. */
export function officialLinks(slug) {
  const d = appData(slug);
  const links = (d && d.guide && d.guide.OFFICIAL_LINKS) || {};
  const seen = new Set();
  const out = [];
  for (const [k, url] of Object.entries(links)) {
    if (!isPublicUrl(url) || seen.has(url)) continue;
    // Idaho's pack has no preference points: its `points` slot holds the nonresident page.
    if (k === 'points' && slug === 'idaho') continue;
    seen.add(url);
    out.push([OFFICIAL_LINK_LABELS[k] || k, url, hostOf(url)]);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Tiny Markdown renderer for the app's rules sheet (RULES.md). Handles what that file
// uses: headings, paragraphs, lists, block quotes, tables, **bold**, *italic*, `code`,
// [links](url) and bare URLs. HTML comments (the quote-check markers) are dropped.

function inline(s) {
  let t = esc(s);
  t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:]|$)/g, '$1<em>$2</em>');
  t = t.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, (_, label, url) => (isPublicUrl(url) ? `<a href="${url}" rel="noopener">${label}</a>` : label));
  t = t.replace(/(^|[\s(])(https?:\/\/[^\s)<"]+[^\s)<".,;:])/g, (_, pre, url) => (isPublicUrl(url.replace(/&amp;/g, '&')) ? `${pre}<a href="${url}" rel="noopener">${url}</a>` : pre + url));
  return t;
}

export function mdToHtml(md, { headingShift = 1, slugPrefix = '' } = {}) {
  const lines = String(md || '').replace(/<!--[\s\S]*?-->/g, '').replace(/\r/g, '').split('\n');
  const out = [];
  let para = [];
  let list = null; // { items: [] }
  let quote = [];
  let table = null;
  const flushPara = () => {
    if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`);
    para = [];
  };
  const flushList = () => {
    if (list) out.push(`<ul>${list.items.map((x) => `<li>${inline(x)}</li>`).join('')}</ul>`);
    list = null;
  };
  const flushQuote = () => {
    if (quote.length) out.push(`<blockquote><p>${inline(quote.join(' '))}</p></blockquote>`);
    quote = [];
  };
  const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const flushTable = () => {
    if (table && table.length) {
      const [head, ...rows] = table;
      out.push(
        `<div class="table-scroll" style="overflow-x:auto"><table class="table"><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows
          .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`)
          .join('')}</tbody></table></div>`
      );
    }
    table = null;
  };
  const flushAll = () => {
    flushPara();
    flushList();
    flushQuote();
    flushTable();
  };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) {
      flushAll();
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      flushAll();
      const level = Math.min(6, h[1].length + headingShift);
      const text = h[2].trim();
      const num = /^(\d+)\./.exec(text);
      const id = num ? ` id="${slugPrefix}${num[1]}"` : '';
      out.push(`<h${level}${id}>${inline(text)}</h${level}>`);
      continue;
    }
    if (/^\s*\|/.test(line)) {
      flushPara();
      flushList();
      flushQuote();
      if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) continue; // separator row
      (table ||= []).push(cells(line));
      continue;
    }
    if (table) flushTable();
    if (/^>\s?/.test(line)) {
      flushPara();
      flushList();
      quote.push(line.replace(/^>\s?/, ''));
      continue;
    }
    if (quote.length) flushQuote();
    const li = /^\s*[-*]\s+(.*)$/.exec(line);
    if (li) {
      flushPara();
      (list ||= { items: [] }).items.push(li[1]);
      continue;
    }
    if (list && /^\s{2,}\S/.test(line)) {
      list.items[list.items.length - 1] += ' ' + line.trim();
      continue;
    }
    flushList();
    if (/^---+$/.test(line.trim())) {
      flushPara();
      continue;
    }
    para.push(line.trim());
  }
  flushAll();
  return out.join('\n');
}

/** The public part of a pack's RULES.md: "How to read this" and the numbered rule sections 1-14. */
export function publicRulesMarkdown(md) {
  const text = String(md || '');
  if (!text) return '';
  const parts = text.split(/\n(?=## )/);
  const keep = parts.filter((p) => {
    const head = (/^## (.*)/.exec(p) || [])[1] || '';
    if (/^How to read this/i.test(head)) return true;
    const n = /^(\d+)\./.exec(head);
    return n && Number(n[1]) >= 1 && Number(n[1]) <= 14;
  });
  // Drop lines that point at research files inside the private app repository.
  return keep
    .map((p) => p.split('\n').filter((l) => !/research\/|`[^`]*\.md`/.test(l)).join('\n'))
    .join('\n\n');
}

// ---------------------------------------------------------------------------

const ul = (items) => (arr(items).length ? `<ul class="checks">${arr(items).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
const needLine = (n) => (n && typeof n === 'object' ? n.text : n);

const guideNav = (s, current) => {
  const d = appData(s.slug);
  const topics = arr(d && d.guide && d.guide.GUIDE_TOPICS);
  const items = [
    [`/${s.slug}/guide/`, 'Guide home'],
    ...topics.map((t) => [`/${s.slug}/guide/${t.key}/`, t.title]),
    [`/${s.slug}/guide/weapons/`, 'Weapon guide'],
    [`/${s.slug}/guide/draw-rules/`, 'Draw rules'],
    [`/${s.slug}/guide/regulations/`, 'Regulation notes'],
    [`/${s.slug}/rules/`, 'Every rule by topic'],
  ];
  return `<div class="side-card"><h3>${esc(s.name)} guide</h3>${items
    .map(([href, label]) => (href === current ? `<span aria-current="page"><strong>${esc(label)}</strong></span>` : `<a href="${href}">${esc(label)}</a>`))
    .join('')}</div>`;
};

const sideCards = (s, current) => {
  const d = appData(s.slug);
  const links = officialLinks(s.slug);
  return `<aside class="side" aria-labelledby="guide-side-${esc(s.slug)}">
    <h2 class="visually-hidden" id="guide-side-${esc(s.slug)}">More from the ${esc(s.name)} guide</h2>
    ${guideNav(s, current)}
    ${links.length ? `<div class="side-card"><h3>Official links</h3>${links.map(([l, u]) => extLink(u, l)).join('')}</div>` : ''}
    <div class="side-card"><h3>From the app</h3><p>${esc((d.identity && d.identity.appName) || '')} ${esc((d.identity && d.identity.appVersion) || '')} · data ${esc(d.entry.dataVersion || '')}</p><a href="/apps/${s.slug}/">About the app →</a></div>
  </aside>`;
};

const reviewedLine = (d) => {
  const g = d.guide || {};
  const against = d.text && d.text.TEXT && d.text.TEXT.guideReviewedAgainst;
  return g.GUIDE_REVIEWED || against
    ? `<p class="small">Guide reviewed${g.GUIDE_REVIEWED ? ` ${esc(g.GUIDE_REVIEWED)}` : ''}${against ? ` against ${esc(against)}` : ''}. This is the same text the ${esc((d.identity && d.identity.appName) || 'app')} Guide tab shows.</p>`
    : '';
};

function topicBody(s, d, topic) {
  const links = (d.guide && d.guide.OFFICIAL_LINKS) || {};
  const sections = arr(topic.sections)
    .map(
      (sec) => `<h2 class="h-sub">${esc(sec.heading)}</h2>
${sec.levels ? `<dl class="facts">${ODDS_LEVELS.map(([w, r]) => `<div><dt>${esc(w)}</dt><dd>${esc(r)}</dd></div>`).join('')}</dl><p class="small">The apps always print the word and the percent together. A general (over-the-counter) hunt shows “${esc(ODDS_GENERAL)}”; a hunt with no published result at your level shows “${esc(ODDS_UNKNOWN)}”.</p>` : ''}
${ul(sec.points)}`
    )
    .join('');
  const glossary = arr(topic.glossary).length
    ? `<dl class="facts">${topic.glossary.map(([w, m]) => `<div><dt>${esc(w)}</dt><dd>${esc(m)}</dd></div>`).join('')}</dl>`
    : '';
  const src = topic.source && links[topic.source.url] ? `<p>${extLink(links[topic.source.url], topic.source.label)}</p>` : '';
  return `${sections}${glossary}${src}`;
}

function weaponsBody(s, d) {
  const g = d.guide || {};
  const cards = Object.entries(g.WEAPON_GUIDE || {})
    .map(
      ([, w]) => `<div class="feature-card"><h3>${esc(w.title)}${w.label && w.label !== w.title ? ` <span class="small">· ${esc(w.label)}</span>` : ''}</h3>
<p>${esc(w.oneLine)}</p>
<h4>What you need</h4>${ul(arr(w.need).map(needLine))}
${w.good ? `<p><strong>Good to know:</strong> ${esc(w.good)}</p>` : ''}</div>`
    )
    .join('');
  // Per-species lines exactly as the app's weaponNeedLines(weapon, species) returns them.
  const wnl = g.weaponNeedLines || {};
  const speciesList = arr(d.species && d.species.SPECIES);
  const perSpecies = Object.keys(wnl).length
    ? `<h2 class="h-sub">By species</h2><p class="small">What the app lists for each weapon when you pick a species.</p><div class="faq">${Object.entries(wnl)
        .map(
          ([weapon, bySp]) =>
            `<details><summary>${esc((g.WEAPON_GUIDE && g.WEAPON_GUIDE[weapon] && g.WEAPON_GUIDE[weapon].title) || weapon)}</summary><dl class="facts">${speciesList
              .filter((sp) => Array.isArray(bySp[sp]))
              .map((sp) => `<div><dt>${esc(sp)}</dt><dd>${bySp[sp].map((x) => esc(x)).join('<br>')}</dd></div>`)
              .join('')}</dl></details>`
        )
        .join('')}</div>`
    : '';
  const regs = arr(d.regulations && d.regulations.REGULATION_NOTES && d.regulations.REGULATION_NOTES.weapons);
  const regsHtml = regs.length
    ? `<h2 class="h-sub">The agency’s weapon rules</h2>${regs
        .map(
          (r) => `<h3>${esc(r.title)}</h3>${String(r.body || '')
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean)
            .map((l) => `<p>${esc(l)}</p>`)
            .join('')}${r.source || r.sourceUrl ? `<p class="small">${r.sourceUrl ? extLink(r.sourceUrl, r.source || 'Source') : esc(r.source)}</p>` : ''}`
        )
        .join('')}`
    : '';
  const wLink = g.OFFICIAL_LINKS && (g.OFFICIAL_LINKS.weapons || g.OFFICIAL_LINKS.weaponsOdfw);
  return `<h2 class="visually-hidden">Weapons and what they require</h2><div class="steps three">${cards}</div>${perSpecies}<div class="prose">${regsHtml}</div>${wLink ? `<p>${extLink(wLink, 'Official weapon rules')}</p>` : ''}`;
}

const feeTable = (rows) => (arr(rows).length ? RULES_CHART_ASSETS + feeBars(rows) : '');

function drawRulesBody(s, d) {
  const T = (d.text && d.text.TOOL_TEXT) || {};
  const X = (d.text && d.text.TEXT) || {};
  const L = (d.text && d.text.TOOL_LINKS) || {};
  const rules = d.rules || {};
  const nr = rules.nonResident || {};
  const c = rules.constants || {};
  const feeKey = Object.keys(nr).find((k) => /FEES/.test(k));
  const feeNote = feeKey && nr[feeKey] && nr[feeKey].note;
  const parts = [];
  if (arr(T.drawRulesBullets).length)
    parts.push(`<h2 class="h-sub" id="draw">${esc(T.drawRulesTitle || `How the ${s.name} draw works`)}</h2>${ul(T.drawRulesBullets)}${L.controlledHuntNavigation ? `<p>${extLink(L.controlledHuntNavigation, T.drawRulesLink || 'Official controlled hunt information')}</p>` : ''}`);
  if (arr(X.drawAppBullets).length) parts.push(`<h2 class="h-sub" id="choices">Choices on the application</h2>${ul(X.drawAppBullets)}`);
  if (arr(T.partyRulesBullets).length || X.partyAverageRule)
    parts.push(
      `<h2 class="h-sub" id="party">Party and group applications</h2>${X.partyAverageRule ? `<p>${esc(X.partyAverageRule)}</p>` : ''}${ul(T.partyRulesBullets)}<p>${[
        L.controlledApps ? extLink(L.controlledApps, T.partyRulesLink || 'Party rules') : '',
        T.partyRulesLawUrl ? extLink(T.partyRulesLawUrl, T.partyRulesLawLabel || 'Official rule') : '',
      ]
        .filter(Boolean)
        .join(' · ')}</p>`
    );
  if (arr(T.youthTagsBullets).length) parts.push(`<h2 class="h-sub" id="youth">Youth</h2>${ul(T.youthTagsBullets)}${L.youth ? `<p>${extLink(L.youth, T.youthTagsLink || 'Youth hunting')}</p>` : ''}`);
  if (X.leftoverTags) parts.push(`<h2 class="h-sub" id="leftover">Leftover tags</h2><p>${esc(X.leftoverTags)}</p>`);
  if (arr(nr.nonResidentStateInfoBullets).length || arr(nr.nonResidentFeeRows).length)
    parts.push(
      `<h2 class="h-sub" id="nonresidents">Nonresidents</h2>${ul(nr.nonResidentStateInfoBullets)}<h3>Nonresident planning prices in the app</h3>${feeTable(nr.nonResidentFeeRows)}${feeNote ? `<p class="small">${esc(feeNote)}</p>` : ''}`
    );
  const thresholds = [];
  if (c.STRATEGY_FIRST_CHOICE_DRAW_THRESHOLD != null) thresholds.push(`My Hunt Plan treats a first choice as “drawable now” at ${esc(c.STRATEGY_FIRST_CHOICE_DRAW_THRESHOLD)}% or better.`);
  if (c.SECOND_CHOICE_MIN_DRAW_CHANCE != null) thresholds.push(`A second choice is suggested only when its chance is at least ${esc(c.SECOND_CHOICE_MIN_DRAW_CHANCE)}%.`);
  for (const k of ['NO_POINTS_TEXT', 'NO_PROJECTION_TEXT', 'SEED_NOT_AVAILABLE', 'ONE_SPECIES_SHUT_OUT_TEXT']) if (c[k]) thresholds.push(String(c[k]));
  if (c.COMPUTED_LABEL) thresholds.push(`A percent marked “worked out”: ${c.COMPUTED_LABEL}`);
  if (thresholds.length) parts.push(`<h2 class="h-sub" id="app-math">How the app uses these rules</h2>${ul(thresholds)}`);
  const md = publicRulesMarkdown(rules.rulesMarkdown);
  if (md)
    parts.push(
      `<h2 class="h-sub" id="rules-sheet">${esc(s.name)} draw rules in plain words, with the agency’s own words</h2><p class="small">The rules sheet the ${esc((d.identity && d.identity.appName) || 'HuntPlan')} app is built from. Every quote was checked word for word against the agency document it names.</p><div class="prose">${mdToHtml(md, { headingShift: 1, slugPrefix: 'rule-' })}</div>`
    );
  return parts.join('\n');
}

function regulationsBody(s, d) {
  const n = (d.regulations && d.regulations.REGULATION_NOTES) || {};
  const src = arr(d.regulations && d.regulations.REGULATION_SOURCES);
  const titles = { youth: 'Youth hunters', deerTransition: 'Deer hunt area transition', dataGaps: 'What the data does not include' };
  const parts = [];
  for (const [k, v] of Object.entries(n)) {
    if (k === 'weapons' || !arr(v).length) continue;
    const label = titles[k] || k.replace(/([A-Z])/g, ' $1').replace(/^./, (x) => x.toUpperCase());
    parts.push(`<h2 class="h-sub" id="${esc(k)}">${esc(label)}</h2>${ul(v.map((x) => (typeof x === 'string' ? x : x.body || x.title || '')))}`);
  }
  if (src.length) {
    parts.push(
      `<h2 class="h-sub" id="agency-text">The agency passages the app quotes</h2><div class="prose">${src
        .map(
          (r) => `<h3>${esc(r.heading)}</h3><blockquote><p>${esc(r.text)}</p></blockquote><p class="small">${extLink(
            r.url && r.pdfPages && r.pdfPages[0] ? `${r.url}#page=${r.pdfPages[0]}` : r.url,
            `${r.booklet || r.file || 'Source'}${r.printedPages ? `, printed p. ${r.printedPages}` : ''}`
          )}</p>`
        )
        .join('')}</div>`
    );
  }
  parts.push(`<p>Weapon rules are on the <a href="/${s.slug}/guide/weapons/">weapon guide</a>.</p>`);
  return parts.join('\n');
}

/** Short links block for the state page. */
export function guideSummary(s) {
  const d = appData(s.slug);
  if (!d || !d.guide) return '';
  return `<div class="link-grid">${arr(d.guide.GUIDE_TOPICS)
    .map((t) => `<a class="link-card" href="/${s.slug}/guide/${t.key}/"><strong>${esc(t.title)}</strong><span>${esc(t.summary)}</span></a>`)
    .join('')}<a class="link-card" href="/${s.slug}/guide/weapons/"><strong>Weapon guide</strong><span>What each weapon season needs.</span></a><a class="link-card" href="/${s.slug}/guide/draw-rules/"><strong>Draw rules</strong><span>Party, choices, nonresidents, fees and leftover tags.</span></a></div>`;
}

/** How this state's drawing works, drawn: the split of tags and the kind of drawing. */
function drawFigure(s, d) {
  const step = arr(d.guide && d.guide.DRAW_STEPS).find((x) => x.icon === 'ic_trend');
  return `${RULES_CHART_ASSETS}<section class="rc-guide" aria-label="How the drawing works"><h2 class="visually-hidden">How the drawing works</h2>${mechanicCard(s.hasPoints ? 'preference' : 'random', { links: false })}${stateSplit(s.slug, step && step.text)}</section>`;
}

/** Every guide page for every state with synced app data. */
export function guidePages() {
  const out = [];
  for (const s of STATES) {
    const d = appData(s.slug);
    if (!d || !d.guide) continue;
    const g = d.guide;
    const base = `${s.slug}/guide/`;
    const appName = (d.identity && d.identity.appName) || `HuntPlan ${s.name}`;
    const crumbBase = [['/', 'Home'], ['/states/', 'States'], [`/${s.slug}/`, s.name], [`/${base}`, 'Guide']];
    const wrap = (current, inner) => `<section class="section"><div class="wrap state-layout"><div style="min-width:0;overflow-wrap:anywhere">${inner}${reviewedLine(d)}${disclaimerBlock()}</div>${sideCards(s, current)}</div></section>`;

    // Guide home
    const steps = arr(g.DRAW_STEPS);
    const honesty = arr(g.DATA_HONESTY);
    out.push({
      path: base,
      title: `${s.name} Hunting Guide: How the Draw Works`,
      description: `The ${appName} guide in plain words: how the ${s.name} draw works, reading your chance, who can apply, the words you will see and what each weapon season needs.`,
      body: `${crumbs(crumbBase)}
${pageHead(`${esc(s.name)} · ${esc(appName)} Guide`, `${esc(s.name)} hunting guide`, `The plain-words guide from the ${esc(appName)} app. Free in the app, and here.`)}
${wrap(
  `/${base}`,
  `${steps.length ? `<h2 class="h-sub">The draw in ${steps.length} steps</h2><ol class="rc-steps">${steps.map((st) => `<li><h3>${esc(st.title)}</h3><p>${esc(st.text)}</p></li>`).join('')}</ol>${drawFigure(s, d)}` : ''}
<h2 class="h-sub">Guide topics</h2>${guideSummary(s)}
<p><a href="/${base}regulations/">Regulation notes →</a> · <a href="/${s.slug}/rules/">Every ${esc(s.name)} rule by topic →</a></p>
${honesty.length ? `<h2 class="h-sub">Where the numbers come from</h2>${ul(honesty)}` : ''}`
)}`,
    });

    for (const t of arr(g.GUIDE_TOPICS)) {
      out.push({
        path: `${base}${t.key}/`,
        title: `${s.name} Guide: ${t.title}`,
        description: `${t.title} — ${t.summary} From the ${appName} guide.`,
        body: `${crumbs([...crumbBase, [`/${base}${t.key}/`, t.title]])}
${pageHead(`${esc(s.name)} guide`, esc(t.title), esc(t.summary))}
${wrap(`/${base}${t.key}/`, `${t.key === 'draw' ? drawFigure(s, d) : ''}${topicBody(s, d, t)}`)}`,
      });
    }

    out.push({
      path: `${base}weapons/`,
      title: `${s.name} Weapon Guide`,
      description: `What rifle, archery and muzzleloader seasons need in ${s.name}, from the ${appName} weapon guide and the agency's weapon rules.`,
      body: `${crumbs([...crumbBase, [`/${base}weapons/`, 'Weapon guide']])}
${pageHead(`${esc(s.name)} guide`, 'Weapon guide', 'What each weapon season needs, in plain words, followed by the agency’s own rules.')}
${wrap(`/${base}weapons/`, weaponsBody(s, d))}`,
    });

    out.push({
      path: `${base}draw-rules/`,
      title: `${s.name} Draw Rules`,
      description: `${s.name} controlled hunt draw rules as the ${appName} app applies them: ${s.hasPoints ? 'preference points, ' : 'no points, '}choices, party applications, nonresidents, fees and leftover tags.`,
      body: `${crumbs([...crumbBase, [`/${base}draw-rules/`, 'Draw rules']])}
${pageHead(`${esc(s.name)} guide`, `${esc(s.name)} draw rules`, `The rules the ${esc(appName)} app’s odds and plans follow, with links to the agency’s pages.`)}
${wrap(`/${base}draw-rules/`, `<p><a href="/draw-systems/${s.slug}/">How the ${esc(s.name)} draw works, step by step →</a></p>${drawRulesBody(s, d)}`)}`,
    });

    out.push({
      path: `${base}regulations/`,
      title: `${s.name} Regulation Notes`,
      description: `${s.name} regulation notes from the ${appName} app: youth hunters, data gaps and the agency passages the app quotes.`,
      body: `${crumbs([...crumbBase, [`/${base}regulations/`, 'Regulation notes']])}
${pageHead(`${esc(s.name)} guide`, 'Regulation notes', 'Notes the app shows beside the hunts, with the agency’s wording where the app quotes it.')}
${wrap(`/${base}regulations/`, `<p><a href="/${s.slug}/rules/">Every ${esc(s.name)} rule by topic, in the agency’s own words →</a></p>${regulationsBody(s, d)}`)}`,
    });
  }
  return out;
}
