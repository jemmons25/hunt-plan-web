// Charts for /states/ and /draw-systems/: how each state splits its tags, and what a bonus point buys.
//
// The only shares drawn are the ones in the planner's point systems (planner.json how_tags_are_split) and, for
// Oregon, which has no planner file, the "How tags are split" line of its registry facts. Nothing is worked out:
//   - "up to 20%" is drawn at its ceiling, striped, and printed "Up to 20%";
//   - what a record leaves unsaid is drawn as a hatched part called "The rest", without a number;
//   - a record that says what happens to the rest ("the rest at random") gets that color, still without a number;
//   - a draw with no published share has no bar at all, only the record's own words.
import { esc, plural } from './hunt-html.mjs';
import { westernState } from './western-data.mjs';
import { CROSS_STATE_SLUGS } from './western-slugs.mjs';
import { BIG_GAME_GROUPS, speciesGroup } from '../public/js/finder-core.js';
import { drawNumbers } from '../public/js/states-ui.js';
import { splitBar } from '../public/js/charts.js';

const arr = (v) => (Array.isArray(v) ? v : []);
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
const verbatim = (s) => `<span data-verbatim>${esc(s)}</span>`;
/** A note as reader text: no trailing internal id, capital first letter, full stop. */
const sentence = (s) => {
  const t = cap(String(s).replace(/\s*\((?:[A-Z0-9]+(?:-[A-Z0-9]+)+)\)\s*(?=\.?$)/, '').trim());
  return /[.!?”"]$/.test(t) ? t : `${t}.`;
};

/** The four ways a share is given out: [class, name, what it means for you]. */
export const SPLIT_KEY = {
  points: ['dw-points', 'Most points first', 'Tags go down the line, starting with the hunters who hold the most points.'],
  weighted: ['dw-weighted', 'Random, points help', 'A drawing where more points give you better chances, but never a sure tag.'],
  random: ['dw-random', 'Random', 'A drawing where your point total gives you no edge.'],
  youth: ['dw-youth', 'Held for youth', 'Set aside for young hunters.'],
};

/** Which of the four a split line is, or null for sales, leftovers and anything else that is not a drawing. */
export function splitKind(by, kind) {
  if (by === 'points_rank') return 'points';
  if (['weighted_random', 'random_weighted_by_points', 'random_weighted_by_squared_points', 'bonus_draw'].includes(by)) return 'weighted';
  if (['random', 'random_no_points', 'random_all_unsuccessful', 'random_min_5_points'].includes(by)) return 'random';
  if (by === 'youth_reserved') return 'youth';
  // Nevada's records say it in words: "random draw number, lowest first", in a system whose points are squared.
  if (typeof by === 'string' && /^random draw number/.test(by)) return kind === 'bonus_squared' || kind === 'bonus' ? 'weighted' : 'random';
  return null;
}

const WHO = { random_all_unsuccessful: 'Random, among everyone not yet drawn', random_min_5_points: 'Random, among applicants with at least 5 points' };
const isShare = (t) => typeof t.share_pct === 'number';
const ofWhatIsLeft = (t) => !!t.of || /^the permits left/.test(t.share_qualifier || '');
const short = (q) => (q && q.length <= 12 ? q : '');

function part(t, k) {
  const [cls, name] = SPLIT_KEY[k];
  const least = /\(a minimum of [\d.]+%\)/.test(t.pool || '');
  const q = t.share_is_maximum ? 'up to' : short(t.share_qualifier) || (least ? 'at least' : '');
  return {
    label: t.pool ? `Random: ${t.pool.replace(/\s*\(a minimum of [\d.]+%\)/, '')}` : ofWhatIsLeft(t) && t.share_qualifier ? `${name}, of ${t.share_qualifier}` : WHO[t.by] || name,
    cls: `${cls}${/^up to$/i.test(q) ? ' dw-max' : ''}`,
    value: t.share_pct,
    printed: cap(`${q ? `${q} ` : ''}${t.share_pct}%`),
  };
}

/**
 * One point system as { parts, quotas, text, notes }: parts for splitBar(), quotas = the small-hunt table some
 * agencies print ({ quota, points, random }), text = plain words when no share is published.
 */
export function splitOf(p) {
  const lines = arr(p.how_tags_are_split).filter((t) => t && typeof t === 'object');
  const quotas = lines.filter((t) => typeof t.quota === 'number').map((t) => ({ quota: t.quota, points: t.by_points, random: t.random }));
  const main = lines.filter((t) => typeof t.quota !== 'number');
  const sized = main.filter((t) => isShare(t) && splitKind(t.by, p.kind) && !(ofWhatIsLeft(t) && main.length > 1));
  const others = main.filter((t) => !sized.includes(t));
  const notes = [];
  for (const t of main) {
    if (t.words) notes.push(sentence(t.words));
    const q = t.share_qualifier || '';
    if (q && !short(q) && !ofWhatIsLeft(t) && q !== 'the other half') notes.push(sentence(main.length > 1 ? `${SPLIT_KEY[splitKind(t.by, p.kind)]?.[1] || 'This part'}: ${q}` : q));
    if (t.rounding) notes.push(sentence(`${t.share_pct}% is ${t.rounding}`));
  }
  const total = sized.reduce((n, t) => n + t.share_pct, 0);
  if (!sized.length || total > 100) {
    // The agency's words come as text or as a cite ({ file, page, quote }).
    const words = (t) => (typeof t.agency_words === 'string' ? t.agency_words : t.agency_words?.quote);
    const said = main.flatMap((t) => [t.share_note, words(t) ? `${cap(SPLIT_KEY[splitKind(t.by, p.kind)]?.[1] || '')}: “${words(t)}”` : '']).filter(Boolean);
    const text = said.length ? said.map(sentence).join(' ') : p.how_tags_are_split_null_reason ? sentence(p.how_tags_are_split_null_reason) : '';
    return { parts: [], quotas, text, notes };
  }
  const parts = sized.map((t) => part(t, splitKind(t.by, p.kind)));
  if (total < 100) {
    const named = sized.length === 1 && sized[0].rest ? splitKind(sized[0].rest, p.kind) : others.length === 1 && /^the rest\b/i.test(others[0].note || '') ? splitKind(others[0].by, p.kind) : null;
    parts.push({ label: named ? SPLIT_KEY[named][1] : 'The rest', cls: named ? SPLIT_KEY[named][0] : 'dw-rest', value: 100 - total, printed: named ? 'The rest' : 'no percent published' });
    if (others.some((t) => t.by === 'lifetime_license_holders_first')) {
      const left = others.find(ofWhatIsLeft);
      notes.push(`Lifetime license holders pick first.${left ? ` ${sentence(`${left.share_qualifier} go to the most points first`)}` : ''}`);
    }
  }
  return { parts, quotas, text: '', notes };
}

// Not a split of its own tags: "15%" is the size of the program inside general-season deer.
const NOT_A_SPLIT = new Set(['UT-DEDICATED-HUNTER']);
const isDrawing = (p) =>
  !NOT_A_SPLIT.has(p.system_id) &&
  !/raffle|auction/i.test(p.agency_name || '') &&
  (['preference', 'bonus', 'bonus_squared', 'weighted', 'hybrid'].includes(p.kind) || arr(p.how_tags_are_split).some((t) => t && splitKind(t.by, p.kind)));

const FUTURE = /,?\s*from (20\d\d)$/;

function oregonRows(s) {
  const fact = arr(s.drawFacts).find(([k]) => k === 'How tags are split');
  const m = fact && /^(\d+)% to the applicants with the most points, (\d+)% at random among first-choice applicants$/.exec(fact[1]);
  if (!m) return [];
  const rows = [
    {
      state: s, species: ['deer', 'elk', 'pronghorn', 'bear'], residency: 'both', name: 'Preference points', hunts: '', from: null, systems: 1,
      parts: [
        { label: SPLIT_KEY.points[1], cls: SPLIT_KEY.points[0], value: Number(m[1]), printed: `${m[1]}%` },
        { label: 'Random, among first-choice applicants', cls: SPLIT_KEY.random[0], value: Number(m[2]), printed: `${m[2]}%` },
      ],
      quotas: [], text: '', notes: [],
    },
  ];
  if (/Bighorn sheep and mountain goat are once-in-a-lifetime random draws/.test(s.summary))
    rows.push({ state: s, species: ['bighorn sheep', 'mountain goat'], residency: 'both', name: 'Once-in-a-lifetime draws', hunts: '', from: null, systems: 1, parts: [], quotas: [], text: 'Drawn at random. Points are not used.', notes: [] });
  return rows;
}

const cache = new Map();
/** A state's drawings, one row each; systems that differ only in species share a row. rows.more = systems left out. */
export function splitRows(s) {
  if (cache.has(s.slug)) return cache.get(s.slug);
  let rows = [];
  let more = 0;
  if (s.slug === 'oregon') rows = oregonRows(s);
  else if (CROSS_STATE_SLUGS.includes(s.slug)) {
    const st = westernState(s.slug);
    const systems = arr(st && st.plannerPublic && st.plannerPublic.point_systems);
    const by = new Map();
    for (const p of systems) {
      if (!isDrawing(p)) {
        more++;
        continue;
      }
      const a = p.applies_to || {};
      // Nevada names no species on its main system: the draws it applies to do.
      const ids = arr(a.draw_ids);
      const species = arr(a.species).length ? a.species : [...new Set(arr(st.draws).filter((d) => ids.includes(d.draw_id)).flatMap((d) => arr(d.species)))];
      const split = splitOf(p);
      const from = (FUTURE.exec(p.agency_name || '') || [])[1] || null;
      const key = JSON.stringify([p.agency_name, p.kind, a.residency, split]);
      const hunts = typeof a.hunts === 'string' ? a.hunts : arr(a.licenses).join('; ');
      const prev = by.get(key);
      if (prev) {
        prev.species = [...new Set([...prev.species, ...species])];
        if (hunts) prev.hunts = [prev.hunts, hunts].filter(Boolean).join('; ');
        prev.systems++;
      } else by.set(key, { state: s, species: [...species], residency: a.residency || 'both', name: cap((p.agency_name || p.system_id).replace(FUTURE, '')), hunts, hunts1: hunts, from, systems: 1, ...split });
    }
    rows = [...by.values()];
  }
  rows.more = more;
  cache.set(s.slug, rows);
  return rows;
}

/** The row a deer or elk hunter from another state meets first, or null. */
export const leadRow = (s) => splitRows(s).find((r) => !r.from && r.residency !== 'resident' && r.species.some((x) => ['deer', 'elk'].includes(speciesGroup(x)))) || null;

export const WHO_WORDS = { resident: 'Residents only', nonresident: 'Nonresidents only', both: '' };
const speciesWords = (list) => cap(list.join(', '));

const quotaTable = (q) =>
  q.length
    ? `<ul class="dw-quotas" aria-label="Hunts with few tags">${q
        .map((x) => `<li><span class="dw-tags" aria-hidden="true">${'<i class="dw-points"></i>'.repeat(x.points)}${'<i class="dw-random"></i>'.repeat(x.random)}</span>${esc(plural(x.quota, 'tag'))}: ${[x.points ? `${x.points} by points` : '', x.random ? `${x.random} random` : ''].filter(Boolean).join(', ')}</li>`)
        .join('')}</ul>`
    : '';

/** The bar with its legend, or the record's words where no share is published. */
export function splitHtml(r) {
  const bar = r.parts.length ? splitBar(r.parts, { label: 'How the tags are split' }) : `<p class="dw-none"><strong>No percent split published.</strong> ${verbatim(r.text || 'The agency’s record says no more.')}</p>`;
  return `${r.quotas.length ? '<p class="dw-lead">Hunts with 4 or more tags</p>' : ''}${bar}${r.quotas.length ? `<p class="dw-lead">Hunts with fewer tags</p>${quotaTable(r.quotas)}` : ''}`;
}

const groupsOf = (r) => [...new Set(r.species.map(speciesGroup))];

/** The color key, with what each way means for a hunter. */
export const splitKeyHtml = () => `<ul class="dw-key">${Object.values(SPLIT_KEY)
  .map(([cls, name, means]) => `<li><span class="ch-key ${cls}"></span><strong>${esc(name)}</strong> ${esc(means)}</li>`)
  .join('')}<li><span class="ch-key dw-rest"></span><strong>The rest</strong> The record gives no percent for this part, so none is printed here.</li><li><span class="ch-key dw-points dw-max"></span><strong>Striped</strong> An “up to” share, drawn at its most. The real share can be smaller.</li></ul>`;

/** Every state's drawings as split bars, with species and residency filters (public/js/states-ui.js). */
export function splitBoard(states) {
  const list = states.map((s) => ({ s, rows: splitRows(s) })).filter((x) => x.rows.length);
  if (!list.length) return '';
  const groups = BIG_GAME_GROUPS.filter((g) => list.filter((x) => x.rows.some((r) => groupsOf(r).includes(g))).length > 2);
  const chip = (attr, v, label, on) => `<button type="button" class="st-chip" data-${attr}="${esc(v)}" aria-pressed="${on}">${esc(label)}</button>`;
  return `<div class="chart dw-board" id="split-board">
  <div class="dw-filters">
    <div class="st-chips" role="group" aria-label="Species">${chip('species', '', 'All species', true)}${groups.map((g) => chip('species', g, cap(g), false)).join('')}</div>
    <div class="st-chips" role="group" aria-label="Where you live">${chip('who', '', 'Everyone', true)}${chip('who', 'nonresident', 'Nonresident', false)}${chip('who', 'resident', 'Resident', false)}</div>
  </div>
  <p class="small dw-status" role="status" id="split-status">${esc(plural(list.length, 'state'))}, ${esc(plural(list.reduce((n, x) => n + x.rows.length, 0), 'drawing'))}.</p>
  ${splitKeyHtml()}
  ${list
    .map(
      ({ s, rows }) => `<section class="dw-state" data-name="${esc(s.name)}"><h3><span class="state-abbr sm" aria-hidden="true">${esc(s.abbr)}</span><a href="#${esc(s.slug)}">${esc(s.name)}</a></h3><ul class="dw-rows">${rows
        .map(
          (r) => `<li class="dw-row" data-groups="${esc(groupsOf(r).join('|'))}" data-who="${esc(r.residency)}"><div class="dw-what"><strong>${esc(speciesWords(r.species))}</strong><span>${esc(r.name)}</span>${r.from || WHO_WORDS[r.residency] ? `<span>${r.from ? `<b class="dw-tag dw-tag-from">Starts in ${esc(r.from)}</b> ` : ''}${WHO_WORDS[r.residency] ? `<b class="dw-tag">${esc(WHO_WORDS[r.residency])}</b>` : ''}</span>` : ''}</div><div class="dw-split">${splitHtml(r)}${r.notes.length ? `<p class="dw-note">${[...new Set(r.notes)].map(verbatim).join(' ')}</p>` : ''}${r.hunts ? `<p class="dw-note">Applies to: ${verbatim(r.hunts)}</p>` : ''}</div></li>`
        )
        .join('')}</ul>${rows.more ? `<p class="dw-note">${esc(plural(rows.more, 'other way', 'other ways'))} to get a tag or license (leftovers, sales, raffles and special programs) ${rows.more === 1 ? 'is' : 'are'} on the <a href="/${esc(s.slug)}/#points">${esc(s.name)} page</a>.</p>` : ''}</section>`
    )
    .join('\n')}
</div>`;
}

/* ------------------------------------------------- what a point buys -- */

/** Bonus-point systems whose agency prints how many draw numbers a point total gives. One row per state and formula. */
export function entryRows(states) {
  const out = [];
  for (const s of states) {
    const st = CROSS_STATE_SLUGS.includes(s.slug) ? westernState(s.slug) : null;
    for (const p of arr(st && st.plannerPublic && st.plannerPublic.point_systems)) {
      const f = p.entries_formula;
      if (!f || typeof f.plus !== 'number' || !(f.square === true || typeof f.per_point === 'number')) continue;
      if (FUTURE.test(p.agency_name || '')) continue; // Colorado's 2028 rules: not a draw anyone can enter yet
      const formula = { square: f.square === true, per: f.per_point || 1, add: f.add_points_before || 0, plus: f.plus };
      const key = JSON.stringify(formula);
      if (!out.some((r) => r.s === s && r.key === key)) out.push({ s, key, formula });
    }
  }
  return out;
}

export function entriesChart(states, points = 5) {
  const rows = entryRows(states);
  if (!rows.length) return '';
  const vals = rows.map((r) => drawNumbers(r.formula, points));
  const top = Math.max(...vals);
  const how = (f) => (f.square ? `points squared, plus ${f.plus}` : `${f.per === 1 ? 'one' : f.per} per point, plus ${f.plus}`);
  return `<div class="chart dw-entries" id="entries">
  <h3 class="chart-title">How many draw numbers your points get you</h3>
  <p class="chart-sub">Move the slider to your points. More draw numbers means more chances at a low one, and the lowest number wins.</p>
  <label class="dw-range" for="entries-points"><span>Your points: <output id="entries-out">${points}</output></span><input type="range" id="entries-points" min="0" max="25" step="1" value="${points}"></label>
  <ul class="ch-bars">${rows
    .map((r, i) => `<li data-f="${esc(JSON.stringify(r.formula))}"><span class="ch-name"><a href="#${esc(r.s.slug)}">${esc(r.s.name)}</a> <span class="small">${esc(how(r.formula))}</span></span><span class="ch-track"><span class="ch-bar" style="width:${Math.round((vals[i] / top) * 1000) / 10}%"></span><span class="ch-val">${vals[i].toLocaleString('en-US')}</span></span></li>`)
    .join('')}</ul>
  <p class="chart-note">This counts draw numbers, not your odds. Your odds also depend on how many hunters apply and how many points they hold. Some of these states also give part of their tags to the most points first: see the bars above. Other states that weigh points in a random drawing work it differently or print no count, so they aren’t in this chart.</p>
</div>`;
}
