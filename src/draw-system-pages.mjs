// "How the Draw Works": /draw-systems/<state>/, one page for each of the 12 states.
//
// The plain words, steps and examples are in src/draw-systems/<slug>.mjs. The agency's quotes, files, pages and web
// addresses are in data/draw-systems/quotes.json (scripts/build-draw-quotes.mjs). The arithmetic in the examples and
// in "Try it" is engine/draw-rules/<slug>.js. No odds, applicant counts or other Pro figures are used here.
import { sourceLabel } from './source-names.mjs';
import { readFileSync } from 'node:fs';
import { esc, pageHead, crumbs, disclaimerBlock, hasRoute } from './layout.mjs';
import { LIVE_STATES } from './states.mjs';
import { DRAW_RULE_SLUGS, loadDrawRules } from '../engine/draw-rules/index.js';
import { formHtml, resultHtml, runCalc, startValues, valuesInWords } from '../public/js/draw-sim.js';

const QUOTES = JSON.parse(readFileSync(new URL('../data/draw-systems/quotes.json', import.meta.url), 'utf8'));
const CONTENT = {};
const RULES = {};
for (const slug of DRAW_RULE_SLUGS) {
  CONTENT[slug] = (await import(`./draw-systems/${slug}.mjs`)).default;
  RULES[slug] = await loadDrawRules(slug);
}

export const TOPICS = [
  ['party', 'Parties and groups'],
  ['earn', 'How you earn points'],
  ['lose', 'How you lose points'],
  ['wait', 'Waiting periods and once-in-a-lifetime'],
  ['nr', 'Nonresident limits'],
  ['guide', 'Guides'],
  ['shares', 'Youth, landowner and outfitter shares'],
  ['after', 'After the draw: leftover and returned tags'],
];

const linkIf = (href, html) => (hasRoute(href) ? html : '');

function quoteOf(slug, key) {
  const hit = QUOTES[slug]?.[key];
  if (!hit) throw new Error(`draw-systems/${slug}: no quote for "${key}". Run scripts/build-draw-quotes.mjs.`);
  return hit;
}
const sourceName = (h) => sourceLabel(h.file);
const sourceLink = (h) => `<a href="${esc(h.url)}" rel="noopener">${esc(sourceName(h))}${h.page ? `, page ${esc(h.page)}` : ''}</a>`;

/** The agency's words behind one statement, folded. */
function words(slug, s, item) {
  if (item.gap && !item.q) return `<p class="ds-gap">No ${esc(s.agencyShort)} line found</p>`;
  const hits = [].concat(item.q || []).map((k) => quoteOf(slug, k));
  if (!hits.length) throw new Error(`draw-systems/${slug}: a statement has no quote and no gap: ${item.t || item.title || item.yes}`);
  return `<details class="ds-q"><summary>${esc(s.agencyShort)}’s words</summary>${hits
    .map((h) => `<blockquote><q data-verbatim>${esc(h.quote)}</q><footer>${sourceLink(h)}${item.table ? `, table “${esc(item.table)}”` : ''}</footer></blockquote>`)
    .join('')}</details>`;
}

const splitBar = (parts, partial) => {
  const bar = `<div class="ds-bar" aria-hidden="true">${parts.map((p, i) => `<span class="ds-part ds-part-${i + 1}" style="flex-basis:${Number(p.pct)}%">${Number(p.pct)}%</span>`).join('')}${partial ? '<span class="ds-part ds-part-rest">The rest</span>' : ''}</div>`;
  return `${bar}<ul class="ds-fork">${parts.map((p, i) => `<li class="ds-branch ds-branch-${i + 1}"><strong>${Number(p.pct)}% ${esc(p.t)}</strong>${p.d ? `<span>${esc(p.d)}</span>` : ''}</li>`).join('')}</ul>`;
};

function flowchart(slug, s, d, n) {
  const id = `draw-${n + 1}`;
  return `<section class="ds-flow" aria-labelledby="${id}">
<h3 id="${id}">${esc(d.title)}</h3>
<p class="small">${esc(d.who)}</p>
<ol class="ds-steps">${d.steps
    .map((st) => `<li><h4>${esc(st.t)}</h4>${st.d ? `<p>${esc(st.d)}</p>` : ''}${st.split ? splitBar(st.split, st.partial) : ''}${words(slug, s, st)}</li>`)
    .join('')}</ol>
${d.note ? `<div class="ds-note"><p>${esc(d.note)}</p>${d.noteQ ? words(slug, s, { q: d.noteQ }) : ''}</div>` : ''}
</section>`;
}

function calculator(slug, calc) {
  const values = startValues(calc);
  const { result, error } = runCalc(calc, values);
  if (error) throw new Error(`draw-systems/${slug}: calculator ${calc.id} fails on its own start values: ${error}`);
  const id = `calc-${calc.id}`;
  return `<section class="ds-calc" id="${id}" data-draw-sim="${esc(slug)}" data-calc="${esc(calc.id)}">
<h3>${esc(calc.title)}</h3>
<div class="ds-calc-grid">
<div><p class="small" data-example>Example with made-up numbers. ${esc(valuesInWords(calc, values))}</p><form hidden>${formHtml(calc, values, id)}</form></div>
<div data-out>${resultHtml(result)}</div>
</div>
<p class="visually-hidden" data-status role="status"></p>
</section>`;
}

const statement = (slug, s, item) => `<li><p>${esc(item.t)}</p>${words(slug, s, item)}</li>`;

function statePage(s) {
  const slug = s.slug;
  const c = CONTENT[slug];
  const path = `draw-systems/${slug}/`;
  return {
    path,
    title: `How the ${s.name} draw works: points, tags and nonresidents`,
    description: `The ${s.name} hunting draw step by step: who gets the tags, points, parties, nonresident limits and leftover tags, with ${s.agencyShort}’s own words and a calculator that shows the math.`,
    styles: ['/draws.css'],
    get body() {
      const files = new Map();
      for (const h of Object.values(QUOTES[slug])) if (!files.has(h.url)) files.set(h.url, h);
      const other = LIVE_STATES.filter((x) => x.slug !== slug && CONTENT[x.slug]);
      return `${crumbs([['/', 'Home'], ['/draw-systems/', 'Draw systems'], [`/${path}`, s.name]])}
${pageHead(`${esc(s.name)} · Draw`, `How the ${esc(s.name)} draw works`, `Who gets the tags and what your points do, step by step. Open any “${esc(s.agencyShort)}’s words” to read the rule itself.`)}
<section class="section ds-page"><div class="wrap">
<nav class="jump" aria-label="On this page"><a href="#short">Short version</a><a href="#try">Try it</a><a href="#steps">Step by step</a><a href="#examples">Examples</a><a href="#mixups">Common mix-ups</a><a href="#rules">Rules</a><a href="#sources">Sources</a></nav>
${c.next ? `<div class="callout"><p>${esc(c.next.t)}</p>${words(slug, s, c.next)}</div>` : ''}
<h2 class="h-sub" id="short">The short version</h2>
<ul class="ds-short">${c.short.map(([label, text, q]) => `<li><h3>${esc(label)}</h3><p>${esc(text)}</p>${words(slug, s, { t: text, q })}</li>`).join('')}</ul>
<h2 class="h-sub" id="try">Try it</h2>
<p>This is ${esc(s.agencyShort)}’s own math on numbers you type. It is not your chance of drawing.</p>
${RULES[slug].calculators.map((calc) => calculator(slug, calc)).join('\n')}
<h2 class="h-sub" id="steps">Step by step</h2>
<div class="ds-flows">${c.draws.map((d, i) => flowchart(slug, s, d, i)).join('\n')}</div>
<h2 class="h-sub" id="examples">Worked examples</h2>
<p class="small">The hunters and numbers are made up. The math is the published rule.</p>
<ul class="ds-cards">${c.examples.map((e) => `<li><h3>${esc(e.title)}</h3><p>${esc(e.text)}</p>${words(slug, s, e)}</li>`).join('')}</ul>
<h2 class="h-sub" id="mixups">Common mix-ups</h2>
<ul class="ds-cards">${c.myths.map((m) => `<li><p class="ds-no"><b>People think:</b> ${esc(m.no)}</p><p class="ds-yes"><b>The rule:</b> ${esc(m.yes)}</p>${words(slug, s, m)}</li>`).join('')}</ul>
<h2 class="h-sub" id="rules">The rules that catch people</h2>
<div class="ds-topics">${TOPICS.map(([key, label]) => `<section aria-labelledby="t-${key}"><h3 id="t-${key}">${esc(label)}</h3><ul>${c.topics[key].map((item) => statement(slug, s, item)).join('')}</ul></section>`).join('\n')}</div>
${c.conflicts?.length ? `<h2 class="h-sub" id="conflicts">Where ${esc(s.agencyShort)}’s own pages differ</h2>
<p>Ask ${esc(s.agencyShort)} before you count on one of these.</p>
<ul class="ds-cards">${c.conflicts.map((item) => statement(slug, s, item)).join('')}</ul>` : ''}
<h2 class="h-sub" id="sources">Sources</h2>
<ul class="link-list">${[...files.values()].map((h) => `<li><a href="${esc(h.url)}" rel="noopener">${esc(sourceName(h))}</a></li>`).join('')}</ul>
<p class="small">${c.read ? `${esc(c.read)}. ` : ''}Rules change every year. Check with <a href="${esc(s.agencyUrl)}" rel="noopener">${esc(s.agencyShort)}</a> before you apply.</p>
<p class="cta-row">${linkIf(`/${slug}/`, `<a class="btn btn-sm btn-ghost btn-ghost-dark" href="/${slug}/">${esc(s.name)} state page</a>`)} ${linkIf(`/${slug}/rules/`, `<a class="btn btn-sm btn-ghost btn-ghost-dark" href="/${slug}/rules/">${esc(s.name)} rules</a>`)} ${slug === 'oregon' ? linkIf('/oregon/guide/draw-rules/', '<a class="btn btn-sm btn-ghost btn-ghost-dark" href="/oregon/guide/draw-rules/">Oregon draw rules</a>') : ''} ${linkIf('/draw-systems/', '<a class="btn btn-sm btn-ghost btn-ghost-dark" href="/draw-systems/">Compare every state</a>')}</p>
<nav class="jump" aria-label="How other states draw">${other.map((x) => `<a href="/draw-systems/${x.slug}/">${esc(x.name)}</a>`).join('')}</nav>
${disclaimerBlock()}
</div></section>
<script type="module" src="/js/draw-sim.js"></script>`;
    },
  };
}

export function pages() {
  return LIVE_STATES.filter((s) => CONTENT[s.slug]).map(statePage);
}

export default pages;
