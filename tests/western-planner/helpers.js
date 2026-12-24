// Shared by the tests: loads the fixture states and checks that a record id names a record in the fixtures.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadStates } from '../../engine/western/index.js';

export const FX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
export const TODAY = '2026-12-24';
export const APP_ROOTS = [path.join(FX, 'state-data', '{st}', 'app')];
export const PLANNER_ROOT = path.join(FX, '_planner');

const cache = new Map();
export function fixtures(states) {
  const key = states.join(',');
  if (!cache.has(key)) cache.set(key, loadStates(states, { appRoots: APP_ROOTS, plannerRoot: PLANNER_ROOT, drawsFallbackRoots: [] }));
  return cache.get(key);
}

const files = new Map();
function file(p) {
  if (!files.has(p)) files.set(p, fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null);
  return files.get(p);
}

/** Returns the record a HuntPlan record id points to in the fixtures, or null. */
export function resolveRecordId(id) {
  const m = String(id).match(/^([A-Z]{2})\/(hunts|odds|draws|planner)\.json(.*)$/);
  if (!m) return null;
  const [, st, kind, rest] = m;
  if (kind === 'planner') {
    const pl = file(path.join(PLANNER_ROOT, st, 'planner.json'));
    if (!pl) return null;
    let r = rest.match(/^:point_systems:([^.]+)(\.(.+))?$/);
    if (r) { const s = pl.point_systems.find((x) => x.system_id === r[1]); return s && r[3] ? s[r[3]] ?? null : s || null; }
    r = rest.match(/^:hunt_features:(.+)$/);
    if (r) return pl.hunt_features.find((x) => String(x.hunt_id) === r[1]) || null;
    r = rest.match(/^#(costs|history|same_year_limits|hunt_features)\[(\d+)\]/);
    if (r) {
      const rec = (pl[r[1]] || [])[Number(r[2])] || null;
      const y = rest.match(/\.years\((\d+)\)/);
      return rec && y ? rec.years.find((x) => String(x.year) === y[1]) || null : rec;
    }
    return null;
  }
  const data = file(path.join(FX, 'state-data', st.toLowerCase(), 'app', `${kind}.json`));
  if (!data) return null;
  if (kind === 'draws') { const r = rest.match(/^:(.+)$/); return r ? data.records.find((d) => d.draw_id === r[1]) || null : null; }
  const r = rest.match(/^#(\d+)$/);
  return r ? data.records[Number(r[1])] || null : null;
}
