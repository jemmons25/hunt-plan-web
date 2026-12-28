// Last season's official results for a hunt whose own aren't out yet. Joe, 2026-12-28: "Can we use older data and just
// flag it until new data is posted?" Everything made here carries the year it is from and is shown with it.
//
//   New Mexico  gave its 2027-28 hunts new numbers and has not published a full list of old and new. A 2027 hunt takes
//               the 2026 result of the one 2026 hunt with the same animal, unit, area wording, weapon, bag limit, who may
//               hunt, and season days (moved one year, three days either way), when neither has a second match.
//   Washington  prints last year's applications and permits for each hunt, never who drew: permits ÷ applications, all
//               point levels together, is all that can be said.
const DAY = 864e5;
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const list = (v) => (Array.isArray(v) ? v : []);

/** The hunt's area and who may hunt it, without page numbers, disease notes and how the words are joined. */
export function areaWords(name) {
  return String(name || '').toLowerCase()
    .replace(/,?\s*cwd detected[^)]*?see p(?:age|\.)\s*\d+/g, ' ').replace(/\([^)]*\bpage\b[^)]*\)/g, ' ')
    .replace(/&/g, ' and ').replace(/\s+-\s+/g, ' / ')
    .replace(/[(),.:/–]/g, ' ').replace(/\s+/g, ' ').trim();
}
const sameUnits = (h) => list(h.units).map(String).sort().join('+');
const keyOf = (h) => [h.species, sameUnits(h), h.weapon, h.bag_limit, areaWords(h.name)].join('|');
const days = (h) => list(h.season_dates).map((d) => [Date.parse(d.open), Date.parse(d.close)]);
function sameDays(now, then) {
  const [a, b] = [days(now), days(then)];
  return a.length > 0 && a.length === b.length && a.every(([o, c], i) => [o - b[i][0], c - b[i][1]].every((x) => Math.abs(x / DAY - 365) <= 3));
}

/** New Mexico: Map(2027 hunt's code → the 2026 hunt), one to one only. `hunts` = westernState('new-mexico').hunts. */
export function renumbered(hunts) {
  const drawn = hunts.filter((h) => h.kind === 'draw');
  const latest = Math.max(...drawn.map((h) => h.year));
  const then = new Map();
  for (const h of drawn.filter((x) => x.year === latest - 1)) { const k = keyOf(h); then.set(k, [...(then.get(k) || []), h]); }
  const out = new Map();
  const taken = new Map();
  for (const h of drawn.filter((x) => x.year === latest)) {
    if (!list(h.odds).length || !h.odds.every((o) => /new code/i.test(o.no_odds_reason || ''))) continue; // it has its own result
    const hits = (then.get(keyOf(h)) || []).filter((x) => sameDays(h, x));
    if (hits.length !== 1) continue;
    out.set(h.code, hits[0]);
    taken.set(hits[0].code, (taken.get(hits[0].code) || 0) + 1);
  }
  for (const [code, h] of out) if (taken.get(h.code) > 1) out.delete(code);
  return out;
}

/** The 2027 hunt's paid finder row with the 2026 hunt's figures in it, each marked with the year and the old number. */
export function withOlderRow(row, old, oldRow) {
  const o = oldRow.o.filter((x) => num(x.a) !== null).map((x) => ({ ...x, old: old.hunt_id }));
  if (!o.length) return row;
  const out = { ...row, o };
  if (num(row.hs) === null && num(oldRow.hs) !== null) {
    out.hs = oldRow.hs;
    out.hsy = oldRow.hsy;
    out.hsn = `Last season’s result, printed for the hunt’s old number, ${old.hunt_id}.`;
    out.rp = { ...oldRow.rp, ...row.rp };
  }
  return out;
}

/** Washington: { y, a: applications, t: permits, avg: average points } of the newest matched year, or null. */
export function washingtonOverall(paid) {
  const years = list(paid && paid.history).flatMap((x) => list(x.years))
    .filter((y) => num(y.applicants) !== null && num(y.tags) !== null && (!y.same_hunt_check || y.same_hunt_check.result === 'same hunt'));
  const y = years.sort((a, b) => b.year - a.year)[0];
  return y ? { y: y.year, a: y.applicants, t: y.tags, avg: num(y.average_points) } : null;
}
