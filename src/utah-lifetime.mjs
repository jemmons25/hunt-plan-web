// Utah's general-season draw fills lifetime license holders first, whatever points they hold. The Division counts them in
// each point line ("SuccessfulByLifetimeCount"). A level where every hunter who drew holds a lifetime license does not show
// what the draw takes, so it is not the "lowest points that drew". The Division's counts are kept as printed; the lifetime
// count is added to the level (extra.lifetime_drawn) so the page can say it.

const num = (v) => typeof v === 'number' && Number.isFinite(v);

/** { 'adult|0': 41 }: lifetime permits by pool and point level, from one odds record's own agency lines. */
export function lifetimeByLevel(o) {
  const out = {};
  for (const s of o.source_lines || []) {
    let x = null;
    try { x = JSON.parse(typeof s === 'string' ? s : s.line); } catch { continue; }
    if (!x || !num(x.Point) || !(x.SuccessfulByLifetimeCount > 0)) continue;
    const k = `${x.IsYouth ? 'youth' : 'adult'}|${x.Point}`;
    out[k] = (out[k] || 0) + x.SuccessfulByLifetimeCount;
  }
  return out;
}

const lowest = (rows) => rows.reduce((low, r) => (num(r.point_level) && r.drawn > ((r.extra || {}).lifetime_drawn || 0) && (low === null || r.point_level < low) ? r.point_level : low), null);
const RES = { R: 'resident', NR: 'nonresident' };

/** One paid hunt with the lowest level that drew without a lifetime license. A hunt with no such permits comes back as it was. */
export function utahLifetime(hunt) {
  let history = hunt.history;
  const odds = (hunt.odds || []).map((o) => {
    const by = lifetimeByLevel(o);
    if (!Object.keys(by).length) return o;
    const rows = (o.by_point_level || []).map((r) => {
      const n = by[`${(r.extra || {}).pool || 'adult'}|${r.point_level}`];
      return n && n <= r.drawn ? { ...r, extra: { ...r.extra, lifetime_drawn: n } } : r;
    });
    const pools = (o.extra || {}).lowest_point_level_drawn_by_pool;
    const pool = (p) => lowest(rows.filter((r) => ((r.extra || {}).pool || 'adult') === p));
    const low = pool('adult') ?? lowest(rows); // youth have their own permits and their own table
    history = (history || []).map((h) => (h.residency !== o.residency && h.residency !== RES[o.residency] ? h : { ...h, years: (h.years || []).map((y) => (y.year === o.odds_year && num(y.lowest_point_level_drawn) ? { ...y, lowest_point_level_drawn: low } : y)) }));
    return { ...o, by_point_level: rows, lowest_point_level_drawn: low, extra: { ...o.extra, ...(pools ? { lowest_point_level_drawn_by_pool: { ...pools, adult: pool('adult'), youth: pool('youth') } } : {}) } };
  });
  return { ...hunt, odds, history };
}
