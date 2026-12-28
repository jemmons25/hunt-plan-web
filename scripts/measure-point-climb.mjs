#!/usr/bin/env node
// How fast the points needed to draw have really climbed ("point creep"), measured from the agencies' own past draws.
//
//   node scripts/measure-point-climb.mjs           write data/point-climb.json   (needs .cache/western)
//   node scripts/measure-point-climb.mjs --check   exit 1 when the file is out of date
//
// The level of a draw is the finder's own (public/js/finder-fit.js halfLevel): the lowest points at which half drew.
// Oregon uses the target points of its app record. A hunt counts when three or more years are matched to it. Averages go
// by state, residency and level (0-6, 7-14, 15+); a state with few hunts leans on the average of all states (20 hunts' worth).
// `test` is the check on real draws: the first half of each hunt's years predicts its last year. docs/START.md.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { halfLevel } from '../public/js/finder-fit.js';
import { TIERS, tierOf } from '../public/js/start-years.js';
import { releaseWesternPaid, westernPaid } from '../src/western-data.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = `${ROOT}data/point-climb.json`;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const LEAN = 20;
const PREFERENCE = new Set(['wyoming', 'colorado']);
const round = (n) => Math.round(n * 100) / 100;
const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;

const hunts = []; // { slug: 'utah|NR', levels: Map(year → level) }
for (const slug of ['arizona', 'colorado', 'montana', 'nevada', 'utah', 'wyoming']) {
  for (const h of Object.values(westernPaid(slug).hunts)) {
    for (const line of h.history || []) {
      const levels = new Map();
      for (const y of line.years || []) {
        const lv = y.by_point_level || [];
        if (!lv.length || lv.some((x) => x.weighted_points)) continue; // Colorado sheep, goat and moose count two kinds of points
        const at = halfLevel(lv.map((x) => [x.point_level ?? null, x.point_level_min ?? null, x.point_level_max ?? null, x.point_level_printed ?? null, x.applicants ?? null, x.drawn ?? null, x.odds_pct_published ?? null]), PREFERENCE.has(slug));
        if (at !== null && !levels.has(y.year)) levels.set(y.year, at);
      }
      if (levels.size >= 3) hunts.push({ slug: `${slug}|${line.residency === 'nonresident' || line.residency === 'NR' ? 'NR' : 'R'}`, levels });
    }
  }
  releaseWesternPaid(slug);
}
for (const h of JSON.parse(readFileSync(`${ROOT}data/states/oregon/2027.json`, 'utf8')).hunts) {
  const levels = new Map(((h.details || {}).historicDrawTrend || []).filter((t) => isNum(t.targetPoints)).map((t) => [t.year, t.targetPoints]));
  if (levels.size >= 3) hunts.push({ slug: 'oregon|R', levels });
}

const years = (h) => [...h.levels.keys()].sort((a, b) => a - b);
/** Average climb a year from one of each hunt's years to another: rates[slug][tier]. */
function rates(pick) {
  const by = {};
  const all = TIERS.map(() => []);
  for (const h of hunts) {
    const [a, b] = pick(years(h));
    if (b <= a) continue;
    const v = (h.levels.get(b) - h.levels.get(a)) / (b - a);
    const t = tierOf(h.levels.get(a));
    ((by[h.slug] ??= TIERS.map(() => []))[t]).push(v);
    all[t].push(v);
  }
  const every = all.map(mean);
  const lean = (v, t) => Math.max(0, (v.reduce((x, y) => x + y, 0) + LEAN * every[t]) / (v.length + LEAN));
  return { all: every.map((x) => Math.max(0, x)), n: all.map((v) => v.length), by: Object.fromEntries(Object.entries(by).map(([s, ts]) => [s, { climb: ts.map((v, t) => round(lean(v, t))), hunts: ts.map((v) => v.length) }])) };
}
const ends = (ys) => [ys[0], ys[ys.length - 1]];
const mid = (ys) => ys[Math.floor(ys.length / 2)];
const whole = rates(ends);
const early = rates((ys) => [ys[0], mid(ys)]);
const APP = [0.04, 0.085, 0.13]; // the Oregon app's planning rates
const off = (f) => TIERS.map((_, t) => {
  const e = hunts.flatMap((h) => {
    const ys = years(h);
    const [m, b] = [mid(ys), ys[ys.length - 1]];
    const at = h.levels.get(m);
    return b - m < 2 || m === ys[0] || tierOf(at) !== t ? [] : [h.levels.get(b) - (at + f(h.slug, t) * (b - m))];
  });
  return { hunts: e.length, off: round(mean(e.map(Math.abs))), low: round(mean(e)), later: Math.round((100 * e.filter((x) => x > 1).length) / e.length) };
});
const span = hunts.flatMap(years);
const doc = {
  note: 'Worked out by HuntPlan from the agencies’ published draws. Not an agency figure. scripts/measure-point-climb.mjs',
  from: Math.min(...span), to: Math.max(...span), tiers: TIERS, hunts: hunts.length,
  states: whole.by, all: { climb: whole.all.map(round), hunts: whole.n },
  test: { climb: off((s, t) => early.by[s].climb[t]), none: off(() => 0), app: off((s, t) => APP[t]) },
};
const text = `${JSON.stringify(doc, null, 1)}\n`;
if (process.argv.includes('--check')) {
  if (readFileSync(OUT, 'utf8') !== text) { console.error('data/point-climb.json is out of date: run node scripts/measure-point-climb.mjs'); process.exit(1); }
  console.log('data/point-climb.json is up to date');
} else { writeFileSync(OUT, text); console.log(text); }
