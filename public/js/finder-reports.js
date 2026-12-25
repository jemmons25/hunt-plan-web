// The Hunt Finder's "Reports" filters: every kind of figure the states report about a hunt, with the words for it and
// the states that report it. The figures are paid and come from src/finder-reports.mjs through the finder's paid rows.
// Pure data and functions, no DOM: used by the browser, the build's tests and finder-core.js.

export const REPORT_GROUPS = { draw: 'Draw demand', harvest: 'Harvest reports', size: 'Antlers, horns and age', herd: 'Herd counts', land: 'Land and access' };

const W = { ak: 'alaska', az: 'arizona', ca: 'california', co: 'colorado', id: 'idaho', mt: 'montana', nv: 'nevada', nm: 'new-mexico', or: 'oregon', ut: 'utah', wa: 'washington', wy: 'wyoming' };
const st = (codes) => codes.split(' ').map((c) => W[c]);

/**
 * key → { group, label, unit (the words after the number), hint, in (states that report it), low (the sort starts with
 * the lowest) }. tests/finder-reports.test.mjs checks `in` against the state files.
 */
export const REPORTS = {
  applicants: { group: 'draw', label: 'First-choice applicants', unit: 'first-choice applicants', hint: 'For your residency, in the last drawing.', in: st('ak az ca co id mt nv nm or ut wy'), low: true },
  hunters: { group: 'harvest', label: 'Hunters in the field', unit: 'hunters', hint: 'Last season, on this hunt.', in: st('ak az co id nv or ut wa wy'), low: true },
  sold: { group: 'harvest', label: 'Licenses sold', unit: 'licenses sold', hint: 'Last season.', in: st('nm'), low: true },
  taken: { group: 'harvest', label: 'Animals taken', unit: 'animals taken', hint: 'Last season, on this hunt.', in: st('ak az co id nv or ut wa wy') },
  males: { group: 'harvest', label: 'Bucks, bulls and other males taken', unit: 'males taken', hint: 'Last season, on this hunt.', in: st('co id nm or wa wy') },
  district: { group: 'harvest', label: 'Animals taken in the whole district', unit: 'animals taken in the district', hint: 'Montana reports by district, every license together.', in: st('mt') },
  days: { group: 'harvest', label: 'Days hunted per hunter', unit: 'days per hunter', hint: 'Utah and New Mexico print it. Elsewhere HuntPlan divides hunter days by hunters.', in: st('co id nm or ut wa wy'), low: true },
  happy: { group: 'harvest', label: 'Hunter satisfaction', unit: 'satisfaction rating', hint: 'The hunters’ own rating, up to 5.', in: st('nm ut') },
  deer4: { group: 'size', label: 'Bucks with 4 points or more, %', unit: '% of bucks had 4 points or more', hint: 'Montana by district and California by deer zone. Worked out from counts in Montana, California, Oregon and Washington.', in: st('ca id mt nv or wa') },
  deer5: { group: 'size', label: 'Bucks with 5 points or more, %', unit: '% of bucks had 5 points or more', in: st('id') },
  elk6: { group: 'size', label: 'Bulls with 6 points or more, %', unit: '% of bulls had 6 points or more', hint: 'Montana by district. Worked out from counts in Montana and Oregon.', in: st('id mt nv or') },
  spike: { group: 'size', label: 'Spike bulls, %', unit: '% of bulls were spikes', in: st('id or'), low: true },
  beam50: { group: 'size', label: 'Elk with antlers 50 inches or longer, %', unit: '% of elk had 50-inch antlers', in: st('nv') },
  elkPoints: { group: 'size', label: 'Average elk points', unit: 'average elk points', hint: 'Arizona’s “Ave. Points” column.', in: st('az') },
  spread: { group: 'size', label: 'Average moose antler spread, inches', unit: 'in. average antler spread', in: st('id') },
  horn15: { group: 'size', label: 'Pronghorn with horns 15 inches or longer, %', unit: '% of pronghorn had 15-inch horns', in: st('nv') },
  hornLength: { group: 'size', label: 'Average horn length, inches', unit: 'in. average horn length', in: st('id') },
  hornBase: { group: 'size', label: 'Average horn circumference, inches', unit: 'in. average horn circumference', in: st('id') },
  score: { group: 'size', label: 'Average ram score', unit: 'average ram score', hint: 'Arizona’s “Mean Score” column for bighorn sheep.', in: st('az') },
  age: { group: 'size', label: 'Average ram age', unit: 'average ram age', hint: 'Arizona’s “Mean Age” column for bighorn sheep.', in: st('az') },
  muleBuck: { group: 'size', label: 'Arizona “Mule Deer % Buck”', unit: '% (Mule Deer % Buck)', hint: 'Arizona prints the heading only.', in: st('az') },
  whitetailBuck: { group: 'size', label: 'Arizona “White-tailed Deer % Buck”', unit: '% (White-tailed Deer % Buck)', hint: 'Arizona prints the heading only.', in: st('az') },
  ratio: { group: 'herd', label: 'Bucks per 100 does, or bulls per 100 cows', unit: 'males per 100 females', hint: 'The herd these units belong to.', in: st('co nm or') },
  herd: { group: 'herd', label: 'Elk in the herd', unit: 'elk in the herd', hint: 'The agency’s estimate. New Mexico prints a low and a high.', in: st('nm or') },
  wild: { group: 'land', label: 'Designated wilderness, %', unit: '% wilderness', hint: 'Measured from maps for the whole unit. Idaho prints it.', in: st('ak az ca co id mt nv nm or ut wa') },
  bma: { group: 'land', label: 'Block Management acres', unit: 'Block Management acres', hint: 'Private land open to hunters in Montana, by district.', in: st('mt') },
  roads: { group: 'land', label: 'Highway miles in the unit', unit: 'highway miles', hint: 'Primary and secondary roads in Alaska, measured from maps.', in: st('ak'), low: true },
};

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);

/** A report's figures for one hunt as a list ([] when there is none). */
export const figures = (v) => (v === null || v === undefined ? [] : [].concat(v).filter(isNum));

/** True when one of the hunt's figures is inside [min, max] ('' = open end); null when the hunt has none. */
export function reportFits(v, [min = '', max = ''] = []) {
  const list = figures(v);
  if (!list.length) return null;
  return list.some((n) => (min === '' || n >= Number(min)) && (max === '' || n <= Number(max)));
}

const ONE = { applicants: 'first-choice applicant', hunters: 'hunter', sold: 'license sold', taken: 'animal taken', males: 'male taken' };
/** "134 hunters", "21.4 / 30.1% wilderness". */
export function reportWords(key, v) {
  const list = figures(v);
  if (!list.length || !REPORTS[key]) return '';
  const shown = list.slice(0, 4).map((n) => n.toLocaleString('en-US')).join(' / ');
  const { unit } = REPORTS[key];
  return `${shown}${list.length > 4 ? ` and ${list.length - 4} more` : ''}${unit.startsWith('%') ? '' : ' '}${list.length === 1 && list[0] === 1 ? ONE[key] || unit : unit}`;
}

/** Words for a picked range: "Hunters in the field: 10 to 200". */
export function rangeWords(key, [min = '', max = ''] = []) {
  const n = (x) => Number(x).toLocaleString('en-US');
  return `${REPORTS[key].label}: ${min !== '' && max !== '' ? `${n(min)} to ${n(max)}` : min !== '' ? `${n(min)} or more` : `${n(max)} or less`}`;
}

export const LAND_OPTIONS = { open: 'Leave out private-land-only hunts', private: 'Private-land-only hunts' };
export const WAIT_OPTIONS = { 0: 'No waiting period', 3: '3 years or less', 5: '5 years or less', 10: 'Not once in a lifetime' };
