// Last drawing's counts on this year's hunts.
//
// When an agency prints next season's hunts, the app data carries the new seasons and tags beside the results of the
// drawing before (Oregon: 2027 hunts, 2026 draw). The sync fills `applicants` / `successful` only from the hunt's own
// year, so they are empty then. This puts the newest earlier drawing's counts back, with the year they belong to:
//   hunt.drawYear     the drawing `applicants` and `successful` come from (missing: the hunt's own year)
//   hunt.harvestYear  the season `harvestSuccess` comes from, as the app's own source line prints it
// A hunt the agency prints as new, or whose area changed, never takes another hunt's results.
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const has = (o) => !!o && Object.values(o).some(isNum);
const pick = (rec, keys) => Object.fromEntries(['resident', 'nonresident', 'total'].map((k, i) => [k, isNum(rec[keys[i]]) ? rec[keys[i]] : null]));

// The app's draw report files name their counts in three ways (the same lists as scripts/sync-app-data.mjs COUNT_MAPS).
export const COUNT_MAPS = [
  { applicants: ['resident_first_choice_apps', 'nonresident_first_choice_apps', 'first_choice_apps'], successful: ['resident_first_choice_selected', 'nonresident_first_choice_selected', 'first_choice_selected'] },
  { applicants: ['residentFirstChoiceApplicants', 'nonResidentFirstChoiceApplicants', 'firstChoiceApplicants'], successful: ['residentFirstChoiceDrawn', 'nonResidentFirstChoiceDrawn', 'firstChoiceDrawn'] },
  { applicants: ['residentApplicants', 'nonresidentApplicants', 'totalApplicants'], successful: ['residentDrawn', 'nonresidentDrawn', 'totalDrawn'] },
];

/** True when last year's results are not this hunt's: the agency prints it as new, or its area changed. */
export const startsOver = (h) => { const d = (h && h.details) || {}; return d.isNew === true || Object.keys(d).some((k) => /^areaChangedFor\d{4}$/.test(k) && Number(k.slice(-4)) === h.year && d[k] === true); };

/** The first-choice counts the app record holds for one drawing: { applicants, successful } or null. */
export function countsOf(details, year) {
  const d = details || {};
  const own = {
    applicants: pick(d, [`residentFirstChoiceApplicants${year}`, `nonResidentFirstChoiceApplicants${year}`, `firstChoiceApplicants${year}`]),
    successful: pick(d, [`residentFirstChoiceDrawn${year}`, `nonResidentFirstChoiceDrawn${year}`, `firstChoiceDrawn${year}`]),
  };
  if (has(own.applicants) && has(own.successful)) return own;
  for (const [stem, lists] of Object.entries(d.drawOddsFiles || {})) {
    for (const rec of Object.values(lists).flat()) {
      if (Number(rec.year ?? rec.drawYear ?? (/(?:^|_)(20\d\d)(?:_|$)/.exec(stem) || [])[1]) !== year) continue;
      const score = (m) => [...m.applicants, ...m.successful].filter((f) => f in rec).length;
      const map = COUNT_MAPS.reduce((best, m) => (score(m) > score(best) ? m : best));
      const got = { applicants: pick(rec, map.applicants), successful: pick(rec, map.successful) };
      if (has(got.applicants) && has(got.successful)) return got;
    }
  }
  return null;
}

export function withPastDraw(h) {
  const d = h && h.details;
  if (!d || startsOver(h)) return h;
  let out = h;
  const printed = isNum(h.harvestSuccess) ? Number((/\b(20\d\d)\b/.exec(`${d.successRateSource || ''} ${d.successRateNotes || ''}`) || [])[1]) : NaN;
  if (printed <= h.year) out = { ...out, harvestYear: printed };
  if (has(h.applicants) || has(h.successful)) return out;
  const counts = countsOf(d, h.year - 1);
  return counts ? { ...out, ...counts, drawYear: h.year - 1 } : out;
}
