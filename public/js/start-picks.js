// The hunts /start/ suggests: first the ones whose last draw came down close to the points this hunter holds, and, from a
// few questions about what matters (success, trophy, odds, price, land), the ones that fit best. No DOM
// (tests/start.test.mjs). Every figure is the agency's (the Pro views of finder-core.js); a hunt without the figure asked
// for is counted and left out, never guessed.
import { figures, reportWords } from './finder-reports.js';
import { privateLand } from './start-core.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const pts = (n) => `${n} ${n === 1 ? 'point' : 'points'}`;

/** What matters most → [label, sub, needs Pro]. */
export const WANTS = {
  success: ['Higher success', 'More hunters filled their tag', true],
  trophy: ['Trophy potential', 'Bigger bulls, bucks and rams', true],
  draw: ['Best chance to draw', 'At your points, last time', true],
  tags: ['More tags', 'Hunts with the most tags', false],
  cost: ['Lower price', 'License, application and tag', false],
};
export const AREAS = { public: ['Mostly public land', '60% or more', true], wild: ['Big wilderness', '25% or more designated', true], tame: ['Little or no wilderness', 'Under 5%', true] };
export const SEXES = { male: 'Buck, bull or ram', female: 'Antlerless, cow, doe or ewe' };
const SEX = { elk: ['Bull', 'Cow or antlerless'], moose: ['Bull', 'Cow or antlerless'], bison: ['Bull', 'Cow'], deer: ['Buck', 'Doe or antlerless'], pronghorn: ['Buck', 'Doe or fawn'], 'bighorn sheep': ['Ram', 'Ewe'], 'mountain goat': ['Billy', 'Nanny'] };
/** The animal a tag is good for, from the agency's bag limit: "Bull", "Cow or antlerless", "Either sex"; '' when it doesn't say. */
export const animalOf = (F) => (F.spike ? 'Spike bull' : F.bag === 'either' ? 'Either sex' : F.bag === 'male' || F.bag === 'female' ? (SEX[F.group] || ['Male', 'Female'])[F.bag === 'male' ? 0 : 1] : '');
export const RATES = { 25: '25% or more', 50: '50% or more' };

export const emptyWants = () => ({ want: '', bag: '', area: '', rate: '' });
export function readWants(params) {
  const one = (k, of) => (Object.hasOwn(of, params.get(k) || '') ? params.get(k) : '');
  return { want: one('want', WANTS), bag: one('bag', SEXES), area: one('area', AREAS), rate: one('rate', RATES) };
}

/* ------------------------------------------------------ near my points -- */

/** How far under and over the points held a hunt's last level may be and still count as near. */
export const NEAR = { under: 3, over: 2 };
/** Is this hunt near? `held` = points entered (null = none entered); `need` = the level of the last draw (finder-fit.js). */
export const isNear = (held, need) => isNum(held) && held > 0 && isNum(need) && need > 0 && need >= held - NEAR.under && need <= held + NEAR.over;
/** Levels the hunter already reaches first, the highest of them first (the best use of the points); then the closest above. */
export const nearOrder = (held, need) => (need <= held ? held - need : 100 + need - held);

/** What the last draw says, for one hunt: "At least half drew at 5 points last time. You have 6." */
export function levelWords(fit, held) {
  if (!fit || !isNum(fit.need)) return '';
  const said = fit.needKind === 'lowest' ? `${pts(fit.need)} was the lowest level drawn last time` : fit.needKind === 'target' ? `The target from the last draw is ${pts(fit.need)}` : `At least half drew at ${pts(fit.need)} last time`;
  return `${said}${isNum(held) ? `. You have ${held}` : ''}`;
}

/* ------------------------------------------------------------- figures -- */

const TROPHY = {
  deer: ['deer4', 'name', 'ratio'], elk: ['elk6', 'name', 'elkPoints', 'ratio'], 'bighorn sheep': ['score', 'hornLength', 'name'],
  pronghorn: ['horn15', 'hornLength', 'name'], moose: ['spread', 'name'], 'mountain goat': ['hornLength', 'name'],
};
// Names an agency gives to its better hunts. "Limited Entry" alone says how a tag is had, not how good the hunt is.
const BETTER = /quality|premium/i;
const first = (d) => String(Array.isArray(d) ? d[0] : d || '').replace(/^[A-Z/]+: /, '');

/** One hunt's trophy figure: { key, value, words }, or null when the agency gives none (or the tag isn't for a male). */
export function trophyOf(F, P, res) {
  if (!P || (F.bag !== 'male' && F.bag !== 'either')) return null;
  for (const key of TROPHY[F.group] || []) {
    if (key === 'name') {
      const d = P.trophy && P.trophy.designation ? first(P.trophy.designation) : '';
      if (BETTER.test(d)) return { key, value: 1, words: `The agency lists it as “${d}”` };
      continue;
    }
    const v = figures(P.report(key, res));
    if (v.length) return { key, value: Math.min(...v), words: `${reportWords(key, P.report(key, res))}${F.slug === 'montana' ? ' (whole district)' : F.slug === 'california' ? ' (whole deer zone)' : ''}` };
  }
  return null;
}
export const successOf = (P) => (P && P.harvest && isNum(P.harvest.value) ? P.harvest.value : null);
export const publicOf = (P) => (P && P.publicLand && isNum(P.publicLand.value) ? P.publicLand.value : null);
export const wildOf = (P, res) => { const v = P ? figures(P.report('wild', res)) : []; return v.length ? Math.max(...v) : null; };
/** Fewer hunters than this and a success rate says little. */
export const FEW_HUNTERS = 10;

const inArea = (area, P, res) => {
  if (!area) return true;
  const v = area === 'public' ? publicOf(P) : wildOf(P, res);
  return v === null ? null : area === 'public' ? v >= 60 : area === 'wild' ? v >= 25 : v < 5;
};

/** Where a value stands among its own kind, 0 to 1. Agencies measure antlers differently, so trophy figures are only ranked inside one state, animal and measure. */
function standing(rows) {
  const by = new Map();
  for (const r of rows) { const k = `${r.F.slug}|${r.F.group}|${r.trophy.key}`; if (!by.has(k)) by.set(k, []); by.get(k).push(r.trophy.value); }
  for (const v of by.values()) v.sort((a, b) => a - b);
  for (const r of rows) {
    const v = by.get(`${r.F.slug}|${r.F.group}|${r.trophy.key}`);
    let lo = 0; let hi = v.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (v[mid] < r.trophy.value) lo = mid + 1; else hi = mid; }
    r.at = r.trophy.key === 'name' ? 0.9 : v.length > 1 ? lo / (v.length - 1) : 0.5;
    if (r.trophy.key === 'ratio') r.at *= 0.7; // males per 100 females counts the herd, not antlers: behind a measured size or a quality label
  }
}

/** The best first, but no state and animal takes more than `each` places until every other has had its turn. */
export function mixed(rows, each = 3) {
  const rounds = new Map();
  return rows.map((r, i) => { const k = `${r.F.slug}|${r.F.group}`; const n = rounds.get(k) || 0; rounds.set(k, n + 1); return { r, i, round: Math.floor(n / each) }; })
    .sort((a, b) => a.round - b.round || a.i - b.i).map((x) => x.r);
}

/**
 * The hunts to choose from: the ones start-core.js sortHunts() kept, each once, without private-land-only hunts.
 *   ctx { fit(F), paid(F), held(F) → points or null, cost(F, res) → { total } | null }
 */
export function candidates(model, ctx) {
  const rows = [];
  for (const g of [...model.now, ...model.plans]) {
    for (const F of g.hunts) if (!privateLand(F)) rows.push({ plan: g.way ? null : g, F, res: g.res, way: g.way || 'points', fit: ctx.fit(F), P: ctx.paid(F), held: g.way ? null : ctx.held(F), total: (ctx.cost(F, g.res) || {}).total ?? null, lost: (ctx.cost(F, g.res) || {}).lostIfNotDrawn ?? null });
  }
  return rows;
}

const inBudget = (budget) => (r) => !budget || r.total === null || r.total <= budget;
const byCode = (a, b) => a.F.slug.localeCompare(b.F.slug) || a.F.code.localeCompare(b.F.code, 'en', { numeric: true });

/** Hunts near the points held, best use of the points first: { rows, over } (over = left out by the budget). */
export function nearHunts(rows, { budget = null } = {}) {
  const near = rows.filter((r) => r.way === 'points' && r.fit && r.fit.group !== 'party' && isNear(r.held, r.fit.need));
  const ok = near.filter(inBudget(budget));
  ok.sort((a, b) => nearOrder(a.held, a.fit.need) - nearOrder(b.held, b.fit.need) || (successOf(b.P) ?? -1) - (successOf(a.P) ?? -1) || byCode(a, b));
  return { rows: mixed(ok), over: near.length - ok.length };
}

/** Does a hunt pass the area, success and male or antlerless answers? true, false, or null = the agency gives no figure. */
export function passes(r, w) {
  if (w.bag && (w.bag === 'male' ? r.F.bag !== 'male' && r.F.bag !== 'either' : r.F.bag !== 'female')) return false;
  const area = inArea(w.area, r.P, r.res);
  const success = successOf(r.P);
  if (area === false || (w.rate && success !== null && success < Number(w.rate))) return false;
  return area === null || (w.rate && success === null) ? null : true;
}

/**
 * Hunts that fit the answers, best first: { rows, over, blank } (blank = no figure from the agency for what was asked).
 * `bands` = the years picked: a hunt whose points take longer (or aren't known) is left out when one is.
 */
export function fittingHunts(all, w, { budget = null, when = '', bandOf } = {}) {
  let blank = 0;
  const keep = [];
  for (const r of all) {
    const fits = passes(r, w);
    if (fits === false) continue;
    const success = successOf(r.P);
    // Without Pro a hunt's years aren't known, so any points hunt can be a medium or long one.
    if (when && (r.way !== 'points' ? when !== 'short' : r.fit ? bandOf(r.fit.years) !== when : when === 'short')) continue;
    if (fits === null) { blank += 1; continue; }
    const row = { ...r, success, trophy: w.want === 'trophy' ? trophyOf(r.F, r.P, r.res) : null };
    if (w.want === 'success') {
      const n = figures(r.P && r.P.report('hunters', r.res));
      if (success === null || (n.length && Math.min(...n) < FEW_HUNTERS)) { blank += 1; continue; }
    }
    if (w.want === 'trophy' && !row.trophy) { blank += 1; continue; }
    if (w.want === 'draw' && !(r.way === 'open' || (r.fit && isNum(r.fit.pct) && !r.fit.few))) { blank += 1; continue; }
    if (w.want === 'cost' && r.total === null) { blank += 1; continue; }
    if (w.want === 'tags' && !isNum(r.F.tags.total)) { blank += 1; continue; }
    keep.push(row);
  }
  if (w.want === 'trophy') standing(keep);
  const ok = keep.filter(inBudget(budget));
  const chance = (r) => (r.way === 'open' ? 101 : r.fit.pct);
  const score = { success: (r) => r.success, trophy: (r) => r.at, draw: chance, tags: (r) => r.F.tags.total, cost: (r) => -r.total }[w.want] || (() => 0);
  ok.sort((a, b) => score(b) - score(a) || (b.success ?? -1) - (a.success ?? -1) || (b.F.tags.total ?? 0) - (a.F.tags.total ?? 0) || byCode(a, b));
  return { rows: mixed(ok), over: keep.length - ok.length, blank };
}
