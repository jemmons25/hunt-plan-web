// Western states' hunt lists (static) and the build files the hunt-page Function reads (docs/WESTERN-HUNTS.md).
//
//   /<slug>/hunts/                       every hunt, by species, then drawn hunts / other hunt types / general
//                                        seasons. A state with more than LIST_INLINE_MAX hunts lists its big
//                                        species (≥ SPECIES_PAGE_MIN hunts) on their own pages.
//   /<slug>/hunts/species/<species>/     one species' hunts, same groups
//   /<slug>/hunts/<code>/                NOT static: functions/[state]/hunts/[code].js renders it on request
//                                        (Cloudflare Pages takes 20,000 files; these states have ~15,500 hunts).
//
// emitWesternHuntAssets(out, pages) (build.mjs, after the static pages are written) writes:
//   dist/_data/w/site.json               { url, page, notFound, headers, routes, speciesPages } — the page shell
//                                        (src/layout.mjs output with TOKENS), the static `/*` headers from
//                                        public/_headers (CSP …), the build's short routes, species page links
//   dist/_data/w/<slug>/pub/page.json    the state's page facts + source web addresses (data/western/sources)
// and returns the hunt detail paths for the sitemap.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE } from '../site.config.mjs';
import { layout, crumbs, hasRoute } from './layout.mjs';
import { esc, pageHead, disclaimerBlock, isBlank, plural, shown, HUNTS_CSS } from './hunt-html.mjs';
import { proKindsFor } from './pro-kinds.mjs';
import { westernSlugs, westernState } from './western-data.mjs';
import { codeSlug } from './western-slugs.mjs';
import { TOKENS, inWords, speciesLabel, kindGroup, kindLabel, huntId, huntPath, areaText, seasonSummary, sexOf, tagsSummary } from './western-hunt-render.mjs';
import { huntNumber } from './hunt-top.mjs';
import { tagBinsBySpecies } from './chart-data.mjs';
import { LIST_SCRIPTS, LIST_STYLES, listHead, listTools, seasonAttr, seasonWeaponAttr, unitAttr, speciesCharts, speciesIndex, tagAttr, westernFacts, TOOLS_MIN } from './charts-huntlists.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const LIST_INLINE_MAX = 600;
export const SPECIES_PAGE_MIN = 40;

// Optional state profiles (src/western/states/<slug>.mjs, written by the profiles work): agencyShort, agencyUrl,
// unitTerm. Without one the page uses the agency name from the import and the web site its source files are on.
const PROFILES = {};
for (const slug of westernSlugs()) {
  try {
    PROFILES[slug] = (await import(`./western/states/${slug}.mjs`)).default || null;
  } catch (err) {
    if (!(err && err.code === 'ERR_MODULE_NOT_FOUND')) throw err;
    PROFILES[slug] = null;
  }
}

function loadSources(slug) {
  const f = join(ROOT, 'data', 'western', 'sources', `${slug}.json`);
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).files || {} : {};
}

/** The site its source files are on (most files), as "https://host/", or null. */
function sourceHome(sources) {
  const n = new Map();
  for (const r of Object.values(sources)) {
    try {
      const u = new URL(r.url);
      n.set(u.origin, (n.get(u.origin) || 0) + 1);
    } catch {
      /* skip */
    }
  }
  const top = [...n.entries()].sort((a, b) => b[1] - a[1])[0];
  return top ? `${top[0]}/` : null;
}

const metaCache = new Map();
/** Page facts for one state (also written to page.json for the Function). */
export function westernPageMeta(slug) {
  if (metaCache.has(slug)) return metaCache.get(slug);
  const state = westernState(slug);
  if (!state) return null;
  const p = PROFILES[slug] || {};
  const sources = loadSources(slug);
  const agency = p.agency || state.manifest.agency || `${state.name} wildlife agency`;
  const meta = {
    slug,
    st: state.st,
    name: state.name,
    agency,
    agencyShort: p.agencyShort || agency,
    agencyUrl: p.agencyUrl || sourceHome(sources),
    // A profile's unitTerm is { singular, plural } ("hunt area", "GMU"); an older string form keeps " / area".
    unitTerm:
      p.unitTerm && typeof p.unitTerm === 'object' && typeof p.unitTerm.singular === 'string' && p.unitTerm.singular.trim()
        ? speciesLabel(p.unitTerm.singular.trim())
        : typeof p.unitTerm === 'string' && p.unitTerm.trim()
          ? `${speciesLabel(p.unitTerm.trim())} / area`
          : null,
    commit: state.manifest.app && state.manifest.app.commit,
    generated: state.manifest.generated || null,
    tagBins: tagBinsBySpecies(slug),
    sources,
  };
  metaCache.set(slug, meta);
  return meta;
}

const natural = (a, b) => huntId(a).localeCompare(huntId(b), 'en', { numeric: true }) || a.code.localeCompare(b.code);

function groupsOf(hunts) {
  const m = new Map();
  for (const h of hunts) {
    const g = kindGroup(h);
    if (!m.has(g.key)) m.set(g.key, { ...g, hunts: [] });
    m.get(g.key).hunts.push(h);
  }
  return [...m.values()].sort((a, b) => a.order - b.order || a.heading.localeCompare(b.heading)).map((g) => ({ ...g, hunts: g.hunts.sort(natural) }));
}

// Sort keys and season marks ride on the cells (src/charts-huntlists.mjs); public/js/huntlists-table.js reads them.
const factsCache = new WeakMap();
const factsOf = (h) => {
  if (!factsCache.has(h)) factsCache.set(h, westernFacts(h));
  return factsCache.get(h);
};

/** The hunt's name, or where the agency gives it none (Colorado) its units or area in the agency's own words. */
export function nameOrArea(slug, h) {
  if (!isBlank(h.name)) return String(h.name);
  const long = areaText(h).length > 160 && Array.isArray(h.units) && h.units.length;
  const area = long ? h.units.join(', ') : areaText(h).replace(/[\s,;]+$/, '');
  const term = (westernPageMeta(slug).unitTerm || 'Unit').replace(/ \/ .*/, '');
  const words = /^\d[\d,;\s]*$/.test(area) ? `${term}${/\D/.test(area) ? 's' : ''} ${area}` : area;
  return [words, sexOf(h)].filter(Boolean).join(', ');
}

/** The units under a name that several hunts of one table share (Nevada names a hunt by its animal and weapon). */
function sharedNameUnits(slug, hunts) {
  const names = new Map();
  for (const h of hunts) if (!isBlank(h.name)) names.set(h.name, (names.get(h.name) || 0) + 1);
  const term = (westernPageMeta(slug).unitTerm || 'Unit').replace(/ \/ .*/, '');
  return (h) => {
    const list = (Array.isArray(h.units) ? h.units : []).filter((u) => !isBlank(u)).map(String);
    if (!((names.get(h.name) || 0) > 1) || !list.length || list.join(', ').length > 80) return '';
    return ` <span class="small">${esc(list.every((u) => /^\d/.test(u)) ? `${term}${list.length > 1 ? 's' : ''} ${list.join(', ')}` : list.join(', '))}</span>`;
  };
}

function huntTable(slug, hunts, { year }, headId) {
  const units = sharedNameUnits(slug, hunts);
  return `<div class="hl-box" data-for="${esc(headId)}"><table class="table table-compact hunt-list hl">${listHead(['h', 'n', 'w', 's', 't', ...(year ? ['y'] : [])], hunts.some((h) => isBlank(h.name)) ? { n: 'Name or area' } : {})}<tbody>${hunts
    .map(
      (h) =>
        `<tr><td><a href="/${huntPath(slug, h.code)}"${huntNumber(h).number ? '' : ' class="no-num"'}>${esc(huntNumber(h).number || 'No number')}</a></td><td${unitAttr(h.units)}>${esc(nameOrArea(slug, h))}${units(h)}${h.closed_to_nonresidents === true ? ' <span class="chip chip-sm">Residents only</span>' : ''}${h.youth && h.youth.youth_only === true ? ' <span class="chip chip-sm">Youth</span>' : ''}</td><td>${esc(shown(h.weapon))}</td><td${seasonAttr(factsOf(h))}${seasonWeaponAttr(factsOf(h))}>${esc(seasonSummary(h))}</td><td${tagAttr(factsOf(h), tagsSummary(h))}>${esc(tagsSummary(h))}</td>${year ? `<td>${esc(h.year)}</td>` : ''}</tr>`
    )
    .join('')}</tbody></table></div>`;
}

function groupSections(slug, hunts, opts, idPrefix, level = 'h3') {
  return groupsOf(hunts)
    .map((g) => `<${level} class="h-sub" id="${esc(`${idPrefix}${codeSlug(g.key)}`)}">${esc(g.heading)} <span class="count">${esc(plural(g.hunts.length, 'hunt'))}</span></${level}>${huntTable(slug, g.hunts, opts, `${idPrefix}${codeSlug(g.key)}`)}`)
    .join('\n');
}

function bySpecies(hunts) {
  const m = new Map();
  for (const h of hunts) {
    const k = codeSlug(h.species) || 'other';
    if (!m.has(k)) m.set(k, { key: k, label: speciesLabel(h.species), hunts: [] });
    m.get(k).hunts.push(h);
  }
  return [...m.values()].sort((a, b) => b.hunts.length - a.hunts.length || a.label.localeCompare(b.label));
}

const countsLine = (hunts) => {
  const g = groupsOf(hunts);
  return g.map((x) => `${plural(x.hunts.length, 'hunt')} ${x.key === 'draw' ? 'drawn' : x.key === 'general' ? 'general / OTC' : x.key === 'earlier' ? 'earlier numbers' : x.heading.replace(/ hunts$| seasons$/i, '').toLowerCase()}`).join(' · ');
};

const freeNote = (meta) =>
  `<p class="small">Seasons, weapons, tag counts, quotas and application codes are free. Draw odds by residency and point level, applicants, history and harvest are part of the HuntPlan all-states plan (<a href="/pricing/">see plans</a>). Every line is from ${esc(meta.agency)}'s own files; always confirm with the agency before applying.</p>`;

/** Static hunt list pages for every western state with data. */
export function pages() {
  const out = [];
  for (const slug of westernSlugs()) {
    const state = westernState(slug);
    if (!state || !state.hunts.length) continue;
    const meta = westernPageMeta(slug);
    const hunts = state.hunts;
    const years = [...new Set(hunts.filter((h) => h.current !== false).map((h) => h.year))];
    const opts = { year: years.length > 1 };
    const species = bySpecies(hunts);
    const split = hunts.length > LIST_INLINE_MAX;
    const own = split ? species.filter((s) => s.hunts.length >= SPECIES_PAGE_MIN) : [];
    const ownKeys = new Set(own.map((s) => s.key));
    const inline = species.filter((s) => !ownKeys.has(s.key));
    const spHref = (s) => (ownKeys.has(s.key) ? `/${slug}/hunts/species/${s.key}/` : `/${slug}/hunts/#${s.key}`);
    const yearsText = [...new Set(hunts.map((h) => h.year))].sort().join(' and ');
    const stateCrumb = () => (hasRoute(`/${slug}/`) ? [[`/${slug}/`, meta.name]] : []);

    out.push({
      path: `${slug}/hunts/`,
      title: `${meta.name} hunts ${yearsText} — every hunt by species`,
      description: `All ${hunts.length.toLocaleString('en-US')} ${meta.name} hunts in HuntPlan's ${yearsText} data from ${meta.agency}: drawn hunts and general seasons by species, with weapon, season dates and tag numbers.`.slice(0, 300),
      bodyClass: 'hunt-index',
      styles: LIST_STYLES,
      get body() {
        return `${crumbs([['/', 'Home'], ['/states/', 'States'], ...stateCrumb(), [`/${slug}/hunts/`, 'Hunts']])}
${pageHead(`${esc(meta.name)} · ${esc(yearsText)} data`, `${esc(meta.name)} hunts`, `${esc(hunts.length.toLocaleString('en-US'))} hunts from ${esc(meta.agency)}'s own files, grouped by species, then drawn hunts and general seasons. Sort and filter them here, or search every state in the <a href="/hunts/">Hunt Explorer</a>.`)}
${LIST_SCRIPTS}
<section class="section section-tight"><div class="wrap">
  ${speciesIndex(species.map((s) => ({ label: s.label, href: spHref(s), count: s.hunts.length, recs: s.hunts.map(factsOf) })), { state: meta.name })}
  ${inline.length ? listTools(inline.flatMap((s) => s.hunts.map(factsOf))) : ''}
  ${own.length && inline.length ? `<p class="small">${esc(own.map((s) => s.label).join(', '))} ${own.length === 1 ? 'has its' : 'have their'} own ${own.length === 1 ? 'page' : 'pages'}, linked above. The rest are listed here.</p>` : ''}
  ${inline.map((s) => `<section class="hl-species"><h2 class="h-sub" id="${esc(s.key)}">${esc(s.label)} <span class="count">${esc(plural(s.hunts.length, 'hunt'))}</span></h2>\n${speciesCharts({ recs: s.hunts.map(factsOf), label: inWords(s.label), level: 'h3' })}${groupSections(slug, s.hunts, opts, `${s.key}-`)}</section>`).join('\n')}
  ${freeNote(meta)}
  ${disclaimerBlock()}
</div></section>`;
      },
    });

    for (const s of own) {
      out.push({
        path: `${slug}/hunts/species/${s.key}/`,
        title: `${meta.name} ${inWords(s.label)} hunts — ${s.hunts.length.toLocaleString('en-US')} hunts`,
        description: `Every ${meta.name} ${inWords(s.label)} hunt in HuntPlan's ${yearsText} data from ${meta.agency}: ${countsLine(s.hunts)}. Weapon, season dates and tags for each.`.slice(0, 300),
        bodyClass: 'hunt-index',
        styles: LIST_STYLES,
        get body() {
          const groups = groupsOf(s.hunts);
          return `${crumbs([['/', 'Home'], ['/states/', 'States'], ...stateCrumb(), [`/${slug}/hunts/`, 'Hunts'], [`/${slug}/hunts/species/${s.key}/`, s.label]])}
${pageHead(`${esc(meta.name)} · ${esc(yearsText)} data`, `${esc(meta.name)} ${esc(inWords(s.label))} hunts`, `${esc(s.hunts.length.toLocaleString('en-US'))} hunts from ${esc(meta.agency)}'s own files: ${esc(countsLine(s.hunts))}.`)}
${LIST_SCRIPTS}
<section class="section section-tight"><div class="wrap">
  <nav class="jump" aria-label="On this page">${s.hunts.length >= TOOLS_MIN ? '<a class="hl-go" href="#hl-tools">Sort and filter</a>' : ''}${groups.map((g) => `<a href="#${esc(codeSlug(g.key))}">${esc(g.heading)} <span>${g.hunts.length.toLocaleString('en-US')}</span></a>`).join('')}</nav>
  ${speciesCharts({ recs: s.hunts.map(factsOf), label: `${meta.name} ${inWords(s.label)}` })}
  ${listTools(s.hunts.map(factsOf))}
  ${groupSections(slug, s.hunts, opts, '', 'h2')}
  <p><a href="/${slug}/hunts/">All ${esc(meta.name)} hunts</a></p>
  ${freeNote(meta)}
  ${disclaimerBlock()}
</div></section>`;
        },
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Build files for the Function

/** The `/*` block of public/_headers as { name: value }. */
export function staticHeaders(file = join(ROOT, 'public', '_headers')) {
  if (!existsSync(file)) return {};
  const out = {};
  let inAll = false;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (/^\S/.test(line)) {
      inAll = line.trim() === '/*';
      continue;
    }
    const m = inAll && /^\s+([A-Za-z-]+):\s*(.+)$/.exec(line);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}

/**
 * Write dist/_data/w/site.json and each state's pub/page.json. `pages` = the build's page list (for routes).
 * Returns the hunt detail paths (for the sitemap).
 */
export function emitWesternHuntAssets(out, pages) {
  const shell = (noindex) =>
    layout({ path: TOKENS.path, title: TOKENS.title, description: TOKENS.description, body: TOKENS.body, bodyClass: noindex ? '' : 'hunt', noindex });
  const routes = pages.map((p) => '/' + String(p.path).replace(/^\/+/, '')).filter((p) => p.split('/').filter(Boolean).length <= 2);
  const speciesPages = {};
  for (const p of pages) {
    const m = /^([a-z-]+)\/hunts\/species\/([a-z0-9-]+)\/$/.exec(p.path);
    if (m) (speciesPages[m[1]] ||= {})[m[2]] = `/${p.path}`;
  }
  const site = { url: SITE.url, page: shell(false), notFound: shell(true), headers: staticHeaders(), routes, speciesPages };
  const write = (file, value) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(value));
  };
  write(join(out, '_data', 'w', 'site.json'), site);
  const paths = [];
  for (const slug of westernSlugs()) {
    const state = westernState(slug);
    if (!state) continue;
    write(join(out, '_data', 'w', slug, 'pub', 'page.json'), { ...westernPageMeta(slug), pro: proKindsFor(slug) });
    for (const h of state.hunts) paths.push(huntPath(slug, h.code));
  }
  return paths;
}

export { kindLabel };
