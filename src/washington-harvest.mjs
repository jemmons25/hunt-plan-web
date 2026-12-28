// Washington's 2025 special permit results (app repo state-data/wa/app/harvest_2025.json, from WDFW's game harvest
// report pages), joined to the 2026 permit hunts.
//
// WDFW renumbers its hunts, so a hunt takes last year's figures only when the number, the name and the species are all
// the same (case and punctuation aside). The report names neither the weapon nor the dates, which the note says.
// It prints one count of applicants for all choices and all point levels, so it is shown as a count and never as a
// hunter's chance of drawing.

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
/** A name as the report prints it, without the unit it adds to sheep and goat hunts ("Hill - Sheep Unit 20" → "Hill"). */
export const reportName = (s) => String(s || '').replace(/ - (Mountain Goat|Sheep) Unit [\w-]+$/, '');
const keyOf = (id, name, species) => `${id}|${norm(name)}|${norm(species)}`;

/** harvest_2025.json → Map of its records by hunt number, name and species, plus the numbers it holds. */
export function washingtonIndex(doc) {
  const map = new Map();
  const ids = new Set();
  for (const r of (doc && doc.records) || []) { map.set(keyOf(r.hunt_id, reportName(r.name), r.species), r); ids.add(`${r.hunt_id}|${norm(r.species)}`); }
  return { map, ids };
}

/** One hunt's paid features with last year's results laid in (a copy), or the same object when there are none.
 * hunt = { hunt_id, name, species } of the 2026 hunt. */
export function washingtonHarvest(f, hunt, index) {
  if (!f || !hunt || !index || !index.map.size) return f;
  const because = (why) => ({ harvest_success_published: null, harvest_success_published_reason: why, null_reasons: { ...f.null_reasons, harvest_success_published: why } });
  const r = index.map.get(keyOf(hunt.hunt_id, hunt.name, hunt.species));
  if (!r) {
    if (!index.ids.has(`${hunt.hunt_id}|${norm(hunt.species)}`)) return f;
    return { ...f, ...because('WDFW’s 2025 report lists a different hunt under this number, so last year’s results are not shown.') };
  }
  const c = r.columns_as_printed;
  const n = (k) => { const x = c[k]; return x === undefined ? null : Number(String(x).replace(/,/g, '')); };
  const bySex = {};
  for (const [label, k] of [['Antlered', 'Antlered Harvest'], ['Antlerless', 'Antlerless Harvest'], ['Male', 'Males Killed'], ['Female', 'Females Killed']]) if (isNum(n(k))) bySex[label] = n(k);
  const points = {};
  for (const k of Object.keys(c)) if (/^\d\+? Point$/.test(k)) points[k] = n(k);
  const source = { url: r.source.url, table: r.source.table };
  const out = {
    ...f,
    harvest: {
      year: r.year, hunters: r.hunters, harvest: r.harvest, success_pct: r.hunters ? r.success_pct_published : null,
      ...(isNum(r.hunter_days) ? { hunter_days: r.hunter_days } : {}), ...(Object.keys(bySex).length ? { by_sex_or_age: bySex } : {}), source,
    },
    harvest_year: r.year,
    harvest_success_published: r.hunters ? r.success_pct_published : null,
    harvest_success_note: 'Last year’s results for the hunt with the same number and name. WDFW’s report does not say if the weapon or dates changed.',
    harvest_applicants_2025: r.applicants_all_choices,
    harvest_permits_issued_2025: r.permits_issued,
  };
  if (Object.keys(points).length) out.harvest_antler_points = points;
  if (!r.hunters) Object.assign(out, because('WDFW’s 2025 report shows no hunters for this hunt, so there is no success rate.'));
  else if (out.null_reasons) { const { harvest_success_published: _r, ...rest } = out.null_reasons; out.null_reasons = rest; }
  return out;
}
