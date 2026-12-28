// Figures for the reading pages: rules, glossary, Learn, species and the state guides (docs/CHARTS.md rules apply).
//
// Draw mechanics come from each agency's printed rule in the planner's public point systems (how_tags_are_split,
// entries_formula) and the apps' Guide. They show how a drawing works. They are never odds: no applicants, tags
// drawn or point levels drawn are read here. Where an agency prints no formula or share, the figure says so.
import { esc, isBlank, num, plural } from './hunt-html.mjs';
import { LIVE_STATES } from './states.mjs';
import { westernState } from './western-data.mjs';
import { CROSS_STATE } from './western-slugs.mjs';
import { sourceLabel } from './source-names.mjs';
import { CHART_ASSETS, chartHunts } from './chart-data.mjs';
import { BIG_GAME_GROUPS, fromAppHunt } from '../public/js/finder-core.js';
import { HUNT_YEAR, MONTHS, MONTH_NAMES, barList, chartCard, columns, heatKey, heatStep, heatTable, tagBins, tagColumns } from '../public/js/charts.js';

export const RULES_CHARTS_CSS = '<link rel="stylesheet" href="/rules-charts.css">';
export const RULES_CHART_ASSETS = `${CHART_ASSETS}\n${RULES_CHARTS_CSS}\n<script type="module" src="/js/rules-learn.js"></script>`;

const arr = (v) => (Array.isArray(v) ? v : []);
const nameOf = (slug) => (CROSS_STATE.find((s) => s.slug === slug) || LIVE_STATES.find((s) => s.slug === slug) || {}).name || slug;

/* ------------------------------------------------------- rule subjects -- */

// The states' own topic labels differ ("license", "licenses and tags", "licenses and permits"). These plain subjects
// gather them so states can be compared; the first match wins. They are HuntPlan's, like the labels themselves.
const SUBJECTS = [
  ['Unit boundaries', /boundar|hunt area descriptions/],
  ['Residents and nonresidents', /resident|residency/],
  ['Chronic wasting disease', /\bcwd\b|chronic|disease/],
  ['Youth, age and hunter education', /youth|hunter education|\bage\b|mentor|apprentice|seniors/],
  ['Disabled hunters and veterans', /disab|veteran|military/],
  ['Fees and refunds', /\bfees?\b|price|refund|payment/],
  ['Definitions', /definition|^terms$/],
  ['Trapping, birds and small game', /trap|furbear|fur animal|waterfowl|bird|small game|crane|dove|upland/],
  ['Weapons and ammunition', /weapon|rifle|handgun|shotgun|muzzle|ammunition|nontoxic|archery|crossbow|scope|optic|air gun/],
  ['Seasons, limits and quotas', /season|bag|quota|legal animal|antlerless|over.the.counter|leftover/],
  ['Applying and the draw', /application|\bdraw\b|deadline|points?\b|waiting|lifetime|\bparty\b|\bgroup\b|controlled hunt/],
  ['Legal hours and hunter orange', /hours|orange/],
  ['Bait, dogs, calls and drones', /bait|dogs?\b|\bcalls?\b|decoy|drone|camera|electronics|falconry|technology/],
  ['Penalties', /penalt|violat|unlawful|illegal|felony|prohibited acts/],
  ['Tagging, reporting and transport', /tagging|report|check|evidence|transport and|transport$|transport,|meat|carcass|salvage|retriev|possession|wasting/],
  ['Guides and outfitters', /guide|outfitter/],
  ['Vehicles and roads', /vehicle|road|\bohv\b|\batvs?\b/],
  ['Land, access and closures', /land|trespass|access|wilderness|refuge|closed|closure|wildlife (management )?area|ranching|cwmu/],
  ['Licenses, tags and permits', /licen|\btags?\b|permit|stamp/],
];
export const OTHER_SUBJECT = 'General and other';
export const subjectOf = (label) => {
  const t = String(label || '').toLowerCase();
  return (SUBJECTS.find(([, re]) => re.test(t)) || [OTHER_SUBJECT])[0];
};
export const subjectId = (subject) => `s-${subject.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

/** A state's topics gathered by subject, most sections first and "General and other" last. m: rulesModel(). */
export function subjectsOf(m) {
  const by = new Map();
  for (const t of m.topics) {
    const k = t.none ? OTHER_SUBJECT : subjectOf(t.label);
    if (!by.has(k)) by.set(k, { subject: k, id: subjectId(k), n: 0, topics: [] });
    const g = by.get(k);
    g.topics.push(t);
    g.n += t.records.length;
  }
  for (const g of by.values()) g.topics.sort((a, b) => b.records.length - a.records.length || a.label.localeCompare(b.label));
  return [...by.values()].sort((a, b) => (a.subject === OTHER_SUBJECT) - (b.subject === OTHER_SUBJECT) || b.n - a.n);
}

/** Bars that are also the page's index: each one jumps to that subject's topics. */
export function subjectBars(m) {
  const list = subjectsOf(m);
  return chartCard({
    title: `What ${m.name}’s rules cover`,
    sub: 'Number of sections on each subject. Pick a bar to jump to its topics.',
    cls: 'rc-nav',
    body: barList(list.map((g) => ({ label: g.subject, href: `#${g.id}`, value: g.n, tip: `${g.subject}: ${plural(g.n, 'section')} in ${plural(g.topics.length, 'topic')}` }))),
  });
}

/** States against subjects (/rules/): every cell opens that state's topics on that subject. */
export function rulesMatrix(models) {
  if (!models.length) return '';
  const st = models.map((m) => ({ m, subj: new Map(subjectsOf(m).map((g) => [g.subject, g])) }));
  const rows = [...SUBJECTS.map(([s]) => s), OTHER_SUBJECT]
    .map((s) => ({ s, cells: st.map((x) => x.subj.get(s) || null) }))
    .filter((r) => r.cells.some(Boolean))
    .sort((a, b) => (a.s === OTHER_SUBJECT) - (b.s === OTHER_SUBJECT) || b.cells.filter(Boolean).length - a.cells.filter(Boolean).length || a.s.localeCompare(b.s));
  const body = `<div class="ch-heat-wrap rc-matrix"><table class="ch-heat"><caption class="visually-hidden">Number of rule sections on each subject, by state</caption><thead><tr><th scope="col">Subject</th>${models.map((m) => `<th scope="col"><a href="/${m.slug}/rules/">${esc(String(m.st).toUpperCase())}<span class="visually-hidden">, ${esc(m.name)} rules</span></a></th>`).join('')}</tr></thead><tbody>${rows
    .map((r) => {
      const top = Math.max(...r.cells.map((c) => (c ? c.n : 0)));
      return `<tr><th scope="row">${esc(r.s)}</th>${r.cells
        .map((c, i) => (c ? `<td class="q${heatStep(c.n, top)}" data-tip="${esc(`${models[i].name}, ${r.s}: ${plural(c.n, 'section')}`)}"><a href="/${models[i].slug}/rules/#${c.id}" aria-label="${esc(`${models[i].name}, ${r.s}: ${plural(c.n, 'section')}`)}">${c.n.toLocaleString('en-US')}</a></td>` : `<td class="q0" data-tip="${esc(`${models[i].name}, ${r.s}: no section labelled with this subject`)}"><span class="rc-none">0</span></td>`))
        .join('')}</tr>`;
    })
    .join('')}</tbody></table></div>`;
  return chartCard({
    title: 'Find a rule in any state',
    sub: 'Pick a number to open that state’s rules on that subject.',
    body,
    level: 'h2',
    note: `${heatKey('Fewer', 'More')} The number of sections in each state’s regulations, shaded along each row. A long section and a short one both count once, so a bigger number doesn’t mean stricter rules. HuntPlan sorts the sections into subjects.`,
  });
}

/* ------------------------------------------------------ draw mechanics -- */

const systems = (slug) => {
  const st = westernState(slug);
  return arr(st && st.plannerPublic && st.plannerPublic.point_systems);
};
const inEffect = (p) => !p.effective_from && !/-2028-/.test(String(p.system_id));

/** Entries for a number of points under an agency's printed formula; null when it printed none. */
export function entriesFor(p, points) {
  const f = p && p.entries_formula;
  if (!f || typeof f.square !== 'boolean') return null;
  const n = points + (Number(f.add_points_before) || 0);
  return (f.square ? n * n : n * (Number(f.per_point) || 1)) + (Number(f.plus) || 0);
}
const formulaWords = (f) => `${f.square ? 'points × points' : 'points'}${f.plus ? ` + ${f.plus}` : ''}`;
const dots = (n) => `<span class="rc-dots" style="--k:${n}" aria-hidden="true"></span>`;
const dotRows = (p, most) =>
  `<ul class="rc-rows">${Array.from({ length: most + 1 }, (_, i) => {
    const n = entriesFor(p, i);
    return `<li><span>${plural(i, 'point')}</span>${dots(n)}<strong>${plural(n, 'entry', 'entries')}</strong></li>`;
  }).join('')}</ul>`;

/** The formula each entries figure uses, one per state: [{ slug, name, p }]. */
export function formulaStates() {
  return CROSS_STATE.map(({ slug, name }) => ({ slug, name, p: systems(slug).find((p) => inEffect(p) && entriesFor(p, 0) !== null) })).filter((x) => x.p);
}

const kindStates = (test) => CROSS_STATE.filter(({ slug }) => systems(slug).some((p) => inEffect(p) && test(p))).map(({ slug }) => slug);
const MAIN_RANDOM = ['alaska', 'idaho', 'new-mexico'];

/** How each kind of drawing works. Order: points matter most first. */
export function mechanics() {
  const f = formulaStates();
  const sq = f.find((x) => x.p.entries_formula.square);
  const plain = f.find((x) => !x.p.entries_formula.square);
  const weighted = systems('colorado').some((p) => p.kind === 'weighted' && /dividing that random application number by the number of weighted preference points .* plus one/.test(JSON.stringify(p.how_tags_are_split)));
  return [
    {
      key: 'preference',
      title: 'Preference points: a line',
      text: 'The people with the most points are served first. Your points hold your place in line.',
      figure: `<ol class="rc-line" aria-label="Order tags are handed out">${[5, 4, 3, 2, 1, 0].map((n) => `<li><strong>${n}</strong><span class="visually-hidden">${n === 1 ? 'point' : 'points'}</span></li>`).join('')}</ol><p class="rc-ends" aria-hidden="true"><span>First in line</span><span>Last</span></p>`,
      states: ['oregon', ...kindStates((p) => p.kind === 'preference')],
      note: 'Many of these states also hold some tags for a random drawing. See the next chart.',
    },
    plain && {
      key: 'bonus',
      title: 'Bonus points: more entries',
      text: 'It is still a drawing, but each point puts your name in one more time.',
      figure: dotRows(plain.p, 3),
      states: kindStates((p) => p.kind === 'bonus'),
    },
    sq && {
      key: 'squared',
      title: 'Squared bonus points',
      text: `Your points are multiplied by themselves before the drawing, so later points add more than early ones. Shown: ${sq.name}’s formula.`,
      figure: dotRows(sq.p, 3),
      states: kindStates((p) => p.kind === 'bonus_squared'),
    },
    weighted && {
      key: 'weighted',
      title: 'Weighted points: a lower number',
      text: 'In Colorado, your random number is divided by your weighted points plus one. The lowest numbers draw.',
      figure: `<ul class="rc-rows rc-shrink">${[0, 1, 3].map((n) => `<li><span>${plural(n, 'point')}</span><span class="rc-track" aria-hidden="true"><span style="width:${100 / (n + 1)}%"></span></span><strong>number ÷ ${n + 1}</strong></li>`).join('')}</ul>`,
      states: kindStates((p) => p.kind === 'weighted'),
      note: 'Washington also weights by points but doesn’t print its formula.',
    },
    {
      key: 'random',
      title: 'No points: one entry each',
      text: 'Every application is a fresh start. Applying in past years doesn’t help.',
      figure: `<ul class="rc-rows"><li><span>First year</span>${dots(1)}<strong>1 entry</strong></li><li><span>Tenth year</span>${dots(1)}<strong>1 entry</strong></li></ul>`,
      states: MAIN_RANDOM.filter((s) => systems(s).some((p) => p.kind === 'none')),
      note: 'Several point states also use a plain random drawing for some species.',
    },
  ].filter(Boolean);
}

/** One mechanics card. `links` false leaves the states out (a state's own guide page). */
export function mechanicCard(key, { level = 'h3', links = true } = {}) {
  const m = mechanics().find((x) => x.key === key);
  if (!m) return '';
  return `<article class="rc-mech"><${level} class="chart-title">${esc(m.title)}</${level}><p>${esc(m.text)}</p><div class="rc-fig">${m.figure}</div>${
    links ? `<p class="rc-who"><strong>Used in</strong> ${m.states.map((s) => `<a href="/${s}/">${esc(nameOf(s))}</a>`).join(', ')}</p>${m.note ? `<p class="chart-note">${esc(m.note)}</p>` : ''}` : ''
  }</article>`;
}

export function mechanicsSection() {
  return `<h2 class="h-sub" id="systems">The ways a state can draw tags</h2>
<p>A state can use more than one of these, for different species. These drawings show the rule at work. They aren’t odds.</p>
<div class="rc-mechs">${mechanics().map((m) => mechanicCard(m.key)).join('')}
<article class="rc-mech rc-cta"><h3 class="chart-title">Which one is yours?</h3><p>See every state side by side, or put your points in every state into one plan.</p><p><a class="btn btn-accent btn-sm" href="/plan/">Open the planner</a> <a class="btn btn-ghost btn-sm" href="/states/">Compare states</a></p></article></div>`;
}

const quoteOf = (src) => arr(src).concat(src && !Array.isArray(src) ? [src] : []).find((s) => s && s.quote);
export const MAX_POINTS = 10;

/** What a number of points turns into, for each state whose agency prints the formula. The slider moves the mark. */
export function entriesChart(at = 3) {
  const list = formulaStates();
  if (!list.length) return '';
  const top = Math.max(...list.map((x) => entriesFor(x.p, MAX_POINTS)));
  const montana = systems('montana').find((p) => p.kind === 'bonus_squared' && !p.entries_formula);
  const body = `<div class="rc-slide" data-rc-slide hidden><label for="rc-points">Your bonus points: <output for="rc-points">${at}</output></label><input type="range" id="rc-points" min="0" max="${MAX_POINTS}" value="${at}" step="1"></div>
<div class="rc-panels">${list
    .map(({ slug, name, p }) => `<div class="rc-panel" data-rc-panel><h3><a href="/${slug}/">${esc(name)}</a></h3><p class="rc-formula">${esc(formulaWords(p.entries_formula))}</p><p class="rc-out" aria-live="off"><strong>${entriesFor(p, at)}</strong> entries</p>${columns(
      Array.from({ length: MAX_POINTS + 1 }, (_, i) => ({ label: String(i), value: entriesFor(p, i), on: i === at, show: false, tip: `${name}, ${plural(i, 'point')}: ${plural(entriesFor(p, i), 'entry', 'entries')}` })),
      { max: top, cls: 'has-on rc-cols' }
    )}<p class="rc-axis">Bonus points</p></div>`)
    .join('')}</div>
<details class="rc-quotes"><summary>The agencies’ own words</summary>${list
    .map(({ slug, name, p }) => {
      const q = quoteOf(p.entries_formula.source);
      return q ? `<blockquote><p>“<span data-verbatim>${esc(q.quote)}</span>”</p><p class="small">${esc(name)}: ${esc(sourceLabel(q.file))}${q.page ? `, page ${esc(q.page)}` : ''}${q.where ? `, ${esc(q.where)}` : ''}</p></blockquote>` : '';
    })
    .join('')}</details>`;
  return chartCard({
    title: 'How many entries do your points buy?',
    sub: 'Simple arithmetic from the formula each agency prints. All drawn to the same scale.',
    body,
    level: 'h2',
    id: 'entries',
    note: `This is not your chance of drawing. An entry only competes inside its own state’s drawing, so ten entries in one state aren’t worth ten in another.${montana ? ' Montana squares its points too, but its agency prints two different counts for the same points, so HuntPlan doesn’t pick one.' : ''}`,
  });
}

// Drawings shown in the split chart: point system id → what it covers. Shares come from the data, never from here.
const SPLIT_LABELS = {
  'AZ-BONUS': 'Big game, turkey and sandhill crane',
  'CA-PREF-DEER-PREMIUM': 'Premium deer',
  'CA-PREF-DEER-APPRENTICE': 'Apprentice deer',
  'CA-PREF-ELK': 'Elk, pronghorn and bighorn sheep hunts with 4 or more tags',
  'CO-PREF-DEER-ELK-PRONGHORN-BEAR': 'Deer, elk, pronghorn and bear, outside the hybrid draw',
  'CO-HYBRID-DRAW': 'Hybrid draw for the hardest-to-draw hunts. The random share needs 5 points or more',
  'CO-WEIGHTED-MOOSE': 'Moose, mountain goat and Rocky Mountain bighorn sheep',
  'CO-DESERT-BIGHORN-RANDOM': 'Desert bighorn sheep',
  'ID-CONTROLLED-RANDOM': 'Every controlled hunt',
  'MT-NR-COMBO-PREF': 'Nonresident combination licenses',
  'MT-BONUS-SQUARED': 'Special permits and licenses',
  'NV-BG-BONUS': 'Big game',
  'NM-BIG-GAME-RANDOM': 'Big game',
  'UT-BONUS-LE-DEER': 'Limited-entry and once-in-a-lifetime hunts',
  'UT-PREF-ANTLERLESS': 'Antlerless deer, antlerless elk and doe pronghorn. 20% of the permits are kept for hunters 17 or younger',
  'WY-PREF-MOOSE-SHEEP': 'Moose and bighorn sheep; nonresident elk, deer and pronghorn',
  'WY-RANDOM': 'Drawings that don’t use points',
};
const CLS = { rank: 'c-usfs', weighted: 'c-blm', random: 'c-state' };
const HOW = { rank: 'to the most points', weighted: 'at random, with points helping', random: 'at random' };
const howOf = (by) => {
  const b = String(by || '');
  if (b === 'points_rank') return 'rank';
  if (/weighted|random_min_5_points|^random draw number/.test(b)) return b === 'random_min_5_points' ? 'random' : 'weighted';
  return /^random/.test(b) ? 'random' : null;
};

/** One drawing's shares as [{ how, pct, max }] adding to 100, or null when the agency's rule doesn't give them. */
export function sharesOf(p) {
  let split = arr(p.how_tags_are_split);
  const big = split.find((x) => x.quota === '4 or more');
  if (big) split = [{ share_pct: big.share_pct, by: big.by }, { share_pct: 100 - big.share_pct, by: big.rest }];
  const parts = split.map((x) => ({ how: howOf(x.by), pct: typeof x.share_pct === 'number' ? x.share_pct : null, max: x.share_is_maximum === true || x.share_qualifier === 'up to' }));
  if (!parts.length || parts.some((x) => !x.how)) return null;
  const known = parts.reduce((n, x) => n + (x.pct || 0), 0);
  const open = parts.filter((x) => x.pct === null);
  if (open.length > 1 || known > 100) return null;
  if (open.length) Object.assign(open[0], { pct: 100 - known, rest: true });
  else if (known < 100) {
    // The rest of a drawing whose entries the agency's own formula describes (Arizona).
    if (!parts.some((x) => x.max) || !p.entries_formula) return null;
    parts.push({ how: 'weighted', pct: 100 - known, max: false, rest: true });
  }
  const out = [];
  for (const x of parts) {
    const same = out.find((y) => y.how === x.how);
    if (same) same.pct += x.pct;
    else out.push(x);
  }
  return out.sort((a, b) => Object.keys(HOW).indexOf(a.how) - Object.keys(HOW).indexOf(b.how));
}
export const sharesText = (parts) => {
  if (parts.length === 1) return `All ${HOW[parts[0].how]}`;
  const t = [...parts].sort((a, b) => !!a.rest - !!b.rest).map((x) => `${x.rest && parts.some((y) => y.max) ? 'the rest' : `${x.max ? 'up to ' : ''}${x.pct}%`} ${HOW[x.how]}`).join(', ');
  return t[0].toUpperCase() + t.slice(1);
};

/** Oregon's split, read from its app Guide's own sentence. */
export function oregonShares(text) {
  const a = /(\d+)% of the tags go to the people with the most points/.exec(String(text || ''));
  const b = /other (\d+)% are drawn at random/.exec(String(text || ''));
  return a && b && Number(a[1]) + Number(b[1]) === 100 ? [{ how: 'rank', pct: Number(a[1]), max: false }, { how: 'random', pct: Number(b[1]), max: false }] : null;
}

export function splitRows(oregonText) {
  const rows = [];
  const or = oregonShares(oregonText);
  if (or) rows.push({ slug: 'oregon', what: 'Controlled hunts on preference points', parts: or });
  for (const { slug } of CROSS_STATE)
    for (const p of systems(slug)) {
      const what = SPLIT_LABELS[p.system_id];
      const parts = what && inEffect(p) ? sharesOf(p) : null;
      if (parts) rows.push({ slug, what, parts, id: p.system_id });
    }
  const alaska = systems('alaska').find((p) => p.kind === 'none' && arr(p.how_tags_are_split).some((x) => x.by === 'random_no_points'));
  if (alaska) rows.push({ slug: 'alaska', what: 'Drawing permits', parts: [{ how: 'random', pct: 100, max: false }] });
  const w = (r, how) => (r.parts.find((x) => x.how === how) || { pct: 0 }).pct;
  return rows.sort((a, b) => w(b, 'rank') - w(a, 'rank') || w(b, 'weighted') - w(a, 'weighted') || nameOf(a.slug).localeCompare(nameOf(b.slug)));
}

const splitRow = (r, name) => `<li><p class="rc-name">${name ? `<a href="/${r.slug}/">${esc(nameOf(r.slug))}</a> ` : ''}<span>${esc(r.what)}</span></p><div class="rc-bar"><div class="ch-split" aria-hidden="true">${r.parts.map((x) => `<span class="${CLS[x.how]}" style="width:${x.pct}%" data-tip="${esc(`${nameOf(r.slug)}: ${sharesText(r.parts)}`)}"></span>`).join('')}</div><p>${esc(sharesText(r.parts))}</p></div></li>`;
const splitKey = (rows) => `<ul class="ch-legend">${Object.keys(HOW).filter((h) => rows.some((r) => r.parts.some((x) => x.how === h))).map((h) => `<li><span class="ch-key ${CLS[h]}"></span>${esc(HOW[h][0].toUpperCase() + HOW[h].slice(1))}</li>`).join('')}</ul>`;

/** Every state's drawings by how much goes to the most points (/learn/). */
export function splitChart(oregonText) {
  const rows = splitRows(oregonText);
  if (!rows.length) return '';
  return chartCard({
    title: 'Where do the most points win?',
    sub: 'How each drawing hands out its tags, from “all to the most points” to “all at random”',
    body: `${splitKey(rows)}<ul class="rc-splits">${rows.map((r) => splitRow(r, true)).join('')}</ul>`,
    level: 'h2',
    id: 'splits',
    note: 'From each agency’s printed draw rules. Montana’s random share of combination licenses is only for applicants with no points. Washington prints no split, and Utah’s general-season buck deer fills lifetime license holders and youth first, so neither is drawn here. States may also cap nonresidents or hold tags for youth and landowners.',
  });
}

/** One state's own split (Oregon guide). */
export function stateSplit(slug, oregonText) {
  const rows = splitRows(oregonText).filter((r) => r.slug === slug);
  return rows.length ? chartCard({ title: 'Who gets the tags', sub: 'Shares of each hunt’s tags', body: `${splitKey(rows)}<ul class="rc-splits">${rows.map((r) => splitRow(r, false)).join('')}</ul>` }) : '';
}

/* ------------------------------------------------------------- species -- */

const COLS = HUNT_YEAR.map((m) => MONTHS[m - 1]);
const COL_NAMES = HUNT_YEAR.map((m) => MONTH_NAMES[m - 1]);
const monthsOf = (recs) => HUNT_YEAR.map((m) => recs.filter((r) => r.months.includes(m)).length);
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** Season months by weapon, tag sizes, and the same animal in other states. weapon(h) names a hunt's weapon. */
export function speciesCharts(s, label, hunts, weapon) {
  const recs = hunts.map((h) => ({ ...fromAppHunt(h, s), w: weapon(h) || 'Weapon not listed' }));
  if (!recs.length) return '';
  const by = new Map();
  for (const r of recs) by.set(r.w, [...(by.get(r.w) || []), r]);
  const rows = [...by].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).map(([w, l]) => ({ label: w, values: monthsOf(l) }));
  const undated = recs.filter((r) => !r.months.length).length;
  const bins = tagBins(recs.map((r) => r.tags.total));
  const tagged = bins.reduce((a, b) => a + b, 0);
  const group = recs[0].group;
  const states = BIG_GAME_GROUPS.includes(group)
    ? LIVE_STATES.map((x) => ({ slug: x.slug, label: x.name, value: chartHunts(x.slug).filter((h) => h.group === cap(group)).length })).filter((x) => x.value).sort((a, b) => b.value - a.value)
    : [];
  const cards = [
    chartCard({
      title: `When you can hunt ${label.toLowerCase()} in ${s.name}`,
      sub: 'Hunts with at least one season day in the month',
      cls: 'chart-wide',
      body: heatTable(rows, COLS, { corner: 'Weapon', caption: `${s.name} ${label} hunts open in each month, by weapon`, colNames: COL_NAMES }),
      note: `${heatKey('Fewer', 'More')} A hunt open in two months counts in both.${undated ? ` ${esc(plural(undated, 'hunt'))} with no season dates here ${undated === 1 ? 'is' : 'are'} left out.` : ''}`,
    }),
    tagged >= 3 && chartCard({
      title: 'How many tags does a hunt have?',
      sub: 'Number of hunts, by the size of the hunt’s tag number',
      body: tagColumns(bins),
      note: `${esc(plural(tagged, 'hunt'))} with a published tag number.${recs.length > tagged ? ` ${(recs.length - tagged).toLocaleString('en-US')} more have none printed.` : ''}`,
    }),
    states.length > 1 && chartCard({
      title: `${cap(group)} hunts in each state`,
      sub: `Number of ${group} hunts in this site’s data. Pick a state to see them.`,
      body: barList(states.map((x) => ({ label: x.label, value: x.value, href: `/${x.slug}/${x.slug === 'oregon' || x.slug === 'idaho' ? 'species' : 'hunts'}/`, tip: `${x.label}: ${plural(x.value, 'hunt')}` }))),
      note: 'States split their hunts differently, so more hunts doesn’t mean more tags.',
    }),
  ].filter(Boolean);
  return cards.length ? `<div class="chart-grid">${cards.join('')}</div>` : '';
}

/** Every species of one state by month. list: [{ label, href, hunts }]. */
export function speciesIndexCharts(s, list) {
  const rows = list.map((x) => ({ ...x, recs: x.hunts.map((h) => fromAppHunt(h, s)) }));
  const undated = rows.reduce((n, r) => n + r.recs.filter((x) => !x.months.length).length, 0);
  return `<div class="chart-grid rc-top">${chartCard({
    title: `What’s open when in ${s.name}`,
    sub: 'Hunts with at least one season day in the month. Pick a species to see its hunts.',
    cls: 'chart-wide',
    level: 'h2',
    body: heatTable(rows.map((r) => ({ label: r.label, href: r.href, values: monthsOf(r.recs) })), COLS, { corner: 'Species', caption: `${s.name} hunts open in each month, by species`, colNames: COL_NAMES, perRow: true }),
    note: `${heatKey('Fewer', 'More')} Each species is shaded against its own busiest month.${undated ? ` ${esc(plural(undated, 'hunt'))} with no season dates here ${undated === 1 ? 'is' : 'are'} left out.` : ''}`,
  })}</div>`;
}

/* ---------------------------------------------------------------- fees -- */

/** A price table with a bar under each price, all on one scale. A row with no dollar figure gets no bar. */
export function feeBars(rows) {
  const val = (v) => (/^\$[\d,.]+$/.test(String(v).trim()) ? num(String(v).replace(/[$,]/g, '')) : null);
  const top = Math.max(0, ...rows.map(([, v]) => val(v) || 0));
  return `<table class="table rc-fees"><thead><tr><th scope="col">Item</th><th scope="col">Planning price</th></tr></thead><tbody>${rows
    .map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}${!isBlank(val(v)) && top ? `<span class="rc-fee" aria-hidden="true" style="width:${Math.max(1, Math.round((val(v) / top) * 1000) / 10)}%"></span>` : ''}</td></tr>`)
    .join('')}</tbody></table>`;
}
