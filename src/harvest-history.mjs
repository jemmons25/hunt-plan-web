// Harvest by year: each hunt's lines from its state's harvest reports for the last five seasons
// (app repo state-data/<st>/app/harvest_history.json, made and checked in state-data/_harvest_history).
//
// Agencies redraw areas and give old hunt numbers to new hunts, so a year is shown only when the report itself names
// the same thing: same number and name (Washington), same number, area and weapon (Idaho), same number, name and
// weapon (Utah), same hunt name, residency, weapon, units and season (Nevada), same number and name (Oregon), same code,
// place, period and sex (California elk and pronghorn), or an area whose name has not changed (Wyoming). Alaska and
// California's deer hunts keep their codes. Montana reports by district only. Every figure is the agency's own. Only
// Oregon's are added up: a hunt printed on several unit lines gets one whole-hunt figure, as in the app. The result is a paid feature, `harvest_by_year` (src/western-fields.mjs PAID_FEATURE_RE).

import { reportName } from './washington-harvest.mjs';
import { startsOver } from './past-draw.mjs';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const unit = (u) => String(u ?? '').replace(/^(GMU|Unit|Hunt Area)\s+/i, '').replace(/^0+(?=\d)/, '');
const push = (m, k, v) => { if (m.has(k)) m.get(k).push(v); else m.set(k, [v]); };
const MAX_AREAS = 50;
/** Montana's estimates come from a search tool: the file's own address only answers a form, so the tool's page is linked. */
const MT_TOOL = 'https://myfwp.mt.gov/fwpPub/harvestReports';

/** harvest_history.json → its records by hunt number and by area, per species. */
export function historyIndex(doc) {
  const byHunt = new Map();
  const byArea = new Map();
  const list = new Map();
  for (const r of doc.records) {
    if (r.hunt) push(byHunt, `${r.species}|${r.hunt}`, r);
    if (r.area) push(byArea, `${r.species}|${unit(r.area)}`, r);
    push(list, r.species, r);
  }
  return { st: doc.state, sources: doc.sources, byHunt, byArea, list };
}

const TAG_STATES = new Set(['OR', 'CA']);
const RES_ORDER = { all: 0, R: 1, NR: 2, unknown: 3 };
/** One report line as shown. A report that prints 0 hunters beside animals taken did not estimate hunters. */
function row(r, index) {
  const hunters = isNum(r.hunters) && !(r.hunters === 0 && r.harvest > 0) ? r.hunters : null;
  // Oregon's sheep and goats and California print success per tag, not per hunter.
  const perTag = TAG_STATES.has(index.st) && hunters === null;
  const out = { year: r.year, hunters, taken: isNum(r.harvest) ? r.harvest : null, success_pct: (hunters || perTag) && isNum(r.success_pct) ? r.success_pct : null };
  const tags = perTag && !r.group_rate ? r.tags_issued ?? (index.st === 'OR' ? r.permits : null) : null;
  if (isNum(tags)) out.tags = tags;
  if (r.residency && r.residency !== 'all') out.residency = r.residency;
  return out;
}
function group(label, lines, index) {
  const rows = [...lines].sort((a, b) => b.year - a.year || RES_ORDER[a.residency] - RES_ORDER[b.residency]).map((r) => row(r, index)).filter((x) => x.taken !== null || x.success_pct !== null);
  if (!rows.length) return null;
  const urls = new Map();
  for (const r of lines) { const s = index.sources[r.src]; if (s) urls.set(r.year, s.request ? MT_TOOL : s.url); }
  return { label, rows, urls: [...urls].sort((a, b) => b[0] - a[0]) };
}
const newest = (lines) => lines.reduce((a, b) => (b.year > a.year ? b : a));
/** The lines whose `same(line)` reads as it does on the newest line. */
const sameAsNewest = (lines, same) => { if (!lines.length) return []; const k = same(newest(lines)); return lines.filter((r) => same(r) === k); };

const KIND = { mule: 'mule deer', 'white-tailed': 'white-tailed deer', md: 'mule deer', wt: 'white-tailed deer' };

// ---- Oregon

const OR_SPECIES = { 'buck deer': 'deer', 'antlerless deer': 'deer', elk: 'elk', pronghorn: 'pronghorn', 'spring bear': 'black bear', 'bighorn sheep': 'bighorn sheep', 'rocky mountain goat': 'mountain goat' };
// ODFW's spellings of one name over the years, its slips included ("Tiago", "Sixer", "Silves", "Scott Mtn", "Cooper Cr").
const OR_WORD = { creek: 'cr', river: 'rvr', south: 's', fort: 'ft', mtns: 'mtn', buttes: 'butte', cascades: 'cascade', tiago: 'tioga', sixer: 'sixes', silves: 'silvies', scott: 'stott', cooper: 'copper', yout: 'youth' };
const OR_DROP = new Set(['unit', 'lands', 'muzzleloader', 'muzzleloade']); // the weapon has a report of its own
const orName = (s) => String(s || '').toLowerCase().replace(/^melrose - (?=n bank)/, '').replace(/^imnaha unit \((.*)\)$/, '$1')
  .split(/[^a-z0-9]+/).map((w) => OR_WORD[w] || w).filter((w) => w && !OR_DROP.has(w)).join(' ');

/** General seasons: what ODFW has called their lines in its reports → the season's name on the page. */
const OR_GENERAL = {
  'GEN-DEER-WEST': ['deer', [[/^(General Western Deer|Western General Rifle Deer|General Any Legal Weapon Western Oregon Tag)$/, '']]],
  'GEN-DEER-ARCH': ['deer', [[/^Early Bow Deer$/, 'early season'], [/^Late Bow Deer$/, 'late season']]],
  'GEN-ELK-WEST': ['elk', [[/Coast 1st Season|1st Coast Season/i, 'Coast first season'], [/Coast 2nd Season|2nd Coast Season/i, 'Coast second season'], [/West Cascade/, 'West Cascade season']]],
  'GEN-ELK-ROCKY': ['elk', [[/Rocky Mtn/, 'second season']]],
  'GEN-ELK-ARCH': ['elk', [[/^Western Elk Archery$/, ''], [/^Eastern Elk Archery$/, '']]],
  'GEN-ELK-DAMAGE': ['elk', [[/^General Season Antlerless Elk Damage/, '']]],
};

/** One figure a year for the whole hunt: ODFW prints a line for each unit the hunt is open in. */
function wholeHunt(lines) {
  return [...new Set(lines.map((r) => r.year))].map((year) => {
    const own = lines.filter((r) => r.year === year);
    const hunted = own.filter((r) => r.hunters || r.permits || r.harvest);
    if (own.length === 1 || hunted.length < 2) return hunted[0] || own[0];
    const sum = (k) => own.reduce((s, r) => s + (r[k] || 0), 0);
    const base = sum('hunters') || sum('permits');
    return { ...own[0], hunters: own.some((r) => isNum(r.hunters)) ? sum('hunters') : undefined, permits: own.some((r) => isNum(r.permits)) ? sum('permits') : undefined, harvest: sum('harvest'), success_pct: base ? Math.round((sum('harvest') / base) * 100) : null, unitLines: own.length };
  });
}

// ---- California elk and pronghorn: the parts of a hunt's name that make it the same hunt

const caPlace = (s) => { const t = String(s || '').toLowerCase().replace(/\bn\/?ortheastern\b/, 'northeastern'); const z = /zone (\d)/.exec(t); return z ? `zone ${z[1]}` : (t.match(/[a-z]+/) || [''])[0]; };
const caParts = (s) => {
  const t = String(s || '').toLowerCase();
  const sex = /either.?\s?sex/.test(t) ? 'either' : /antlerless/.test(t) ? 'antlerless' : /spike/.test(t) ? 'spike' : /\b(bull|buck)\b/.test(t) ? 'male' : '';
  return [caPlace(t), sex, (/per(?:iod)? (\d+)/.exec(t) || [])[1] || '', /apprentice/.test(t), /archery/.test(t) && !/muzzle?l|muzzler/.test(t)];
};
/** Same place, sex, apprentice and archery words, and the same period where both names give one. */
const caSame = (a, b) => { const x = caParts(a); const y = caParts(b); return x.every((v, i) => v === y[i] || (i === 2 && (!v || !y[i]))); };

const RULES = {
  OR(h, index) {
    const general = OR_GENERAL[h.hunt_id];
    if (general) {
      const [species, seasons] = general;
      const out = [];
      for (const [re, label] of seasons) {
        const units = new Map();
        for (const r of index.list.get(species) || []) if (!r.hunt && r.area && re.test(r.name)) push(units, r.area, r);
        for (const [u, lines] of units) if (lines.some((r) => r.year === 2025)) out.push(group(`${u}${label ? `, ${label}` : ''}`, lines, index));
      }
      return { note: 'ODFW’s general season lines by unit, estimated from its mandatory hunter survey. Hunters who also held a controlled hunt tag on the same season are on lines of their own and are not counted here.', groups: out };
    }
    const species = OR_SPECIES[h.species];
    if (!species || h.startsOver) return null;
    const linesOf = (code, name) => (index.byHunt.get(`${species}|${code}`) || []).filter((r) => orName(r.name) === orName(name));
    const several = (lines) => (lines.some((r) => r.unitLines) ? ' Where ODFW prints a line for each unit the hunt is open in, the lines are added up and the rate is worked out from them.' : '');
    const what = species === 'bighorn sheep' || species === 'mountain goat' ? 'ODFW’s lines for this hunt number and name. Success is per tag.' : 'ODFW’s lines for this hunt number and name, estimated from its mandatory hunter survey.';
    const own = wholeHunt(linesOf(h.hunt_id, h.name));
    if (own.length) return { note: what + several(own), groups: [group(`Hunt ${h.hunt_id}`, own, index)] };
    // Eastern Oregon's deer hunts got new numbers and borders for 2026. ODFW's own table says which old hunts they overlap.
    // Last year's line under that number is the old hunt; earlier years have to carry its name.
    const former = (h.formerHunts || []).filter((x) => x.percentOverlap >= 50).map((x) => {
      const last = (index.byHunt.get(`${species}|${x.oldHuntNumber}`) || []).find((r) => r.year === 2025);
      return { x, name: last && last.name, lines: last ? wholeHunt(linesOf(x.oldHuntNumber, last.name)) : [] };
    }).filter((x) => x.lines.length);
    if (!former.length) return null;
    return {
      note: `This hunt has a new number and new borders since 2026, so it has no harvest of its own yet. These are ODFW’s lines for the former hunt${former.length > 1 ? 's' : ''} that its conversion table matches to this one at 50% overlap or more. The area may differ.${several(former.flatMap((x) => x.lines))}`,
      groups: former.map(({ x, name, lines }) => group(`Former hunt ${x.oldHuntNumber}, ${name.replace('Cnake', 'Snake').replace('Chenimnus', 'Chesnimnus')} (${x.percentOverlap}% overlap)`, lines, index)),
    };
  },
  CA(h, index) {
    if (h.species === 'deer') {
      const m = /^([BC])$|^D3-5$/.exec(h.hunt_id);
      const codes = !m ? [h.hunt_id] : m[1] === 'B' ? ['B1', 'B2', 'B3', 'B4', 'B5', 'B6'] : m[1] === 'C' ? ['C1', 'C2', 'C3', 'C4'] : ['D3', 'D4', 'D5'];
      return {
        note: `CDFW’s lines for this ${m ? 'zone group' : 'zone or hunt code'}. “Taken” is CDFW’s estimate, which allows for hunters who did not report. ${m ? 'One tag is good in every zone of the group, so CDFW prints one success rate for the whole group, shown here on each zone.' : 'Success is per tag issued.'} CDFW’s hunting digest prints an earlier estimate, so its percent can differ.`,
        groups: codes.map((c) => group(m ? `Zone ${c}` : `Hunt ${c}`, index.byHunt.get(`deer|${c}`) || [], index)),
      };
    }
    if (h.species !== 'elk' && h.species !== 'pronghorn') return null;
    const lines = (index.byHunt.get(`${h.species}|${h.hunt_id}`) || []).filter((r) => caSame(r.name, h.name));
    return { note: `CDFW’s lines for the years when this hunt code had the same place and animal. “Taken” is what hunters reported, and success is per tag offered, used or not. CDFW’s printed reports stop at ${h.species === 'elk' ? 2022 : 2023}.`, groups: [group(`Hunt ${h.hunt_id}`, lines, index)] };
  },
  WY(h, index) {
    // 001-GEN, 001-8; bear, lion and wolf areas have no license type (001). A nonresident region (A) and a youth season
    // (082-GEN-YOUTH) are hunted on the general license.
    const id = String(h.hunt_id);
    if (/CLOSED/.test(id)) return null;
    const region = /^[A-Z]$/.test(id);
    const type = region || /^\d+-GEN/.test(id) ? 'GEN' : /^\d+$/.test(id) ? null : (id.match(/^\d+-(\w+)$/) || [])[1];
    if (type === undefined) return null;
    const out = [];
    // WGFD prints a linked area in front of the line ("(128) 1 140 …"): its own line belongs to the same hunt.
    const linked = (h.units || []).flatMap((u) => (index.byArea.get(`${h.species}|${unit(u)}`) || []).filter((r) => type !== null && r.hunt === type).map((r) => (/^\((\d+)\)/.exec(r.line || '') || [])[1])).filter(Boolean);
    for (const u of [...new Set([...(h.units || []).map(unit), ...linked.map(unit)])]) {
      const area = (index.byArea.get(`${h.species}|${unit(u)}`) || []).filter((r) => (r.hunt || null) === type);
      const isOther = (r) => /^\(Other\)/i.test(r.line || '');
      for (const [season, other] of [...new Set(area.map((r) => `${r.season || ''}|${isOther(r) ? 1 : ''}`))].map((k) => k.split('|'))) {
        const lines = sameAsNewest(area.filter((r) => (r.season || '') === season && isOther(r) === !!other), (r) => norm(r.name));
        if (!lines.length) continue;
        const what = type === 'GEN' ? ', general license' : type ? `, type ${type}` : '';
        out.push(group(`Hunt area ${unit(u)}${what}${KIND[season] ? `, ${KIND[season]}` : ''}${other ? ', the line WGFD calls “Other”' : ''}`, lines, index));
      }
    }
    return { note: region ? 'WGFD’s general license lines for each hunt area in the region. It counts residents and nonresidents together on them.' : /YOUTH/.test(id) ? 'WGFD’s general license lines for this hunt area, hunters of every age.' : `WGFD’s harvest report lines for this hunt area${type ? ' and license type' : ''}.`, groups: out };
  },
  MT(h, index) {
    const out = [];
    const named = `${h.name || ''}`;
    for (const u of h.units || []) {
      const all = index.byArea.get(`${h.species}|${unit(u)}`) || [];
      let seasons = [...new Set(all.map((r) => r.season || ''))];
      if (h.species === 'deer') {
        const mule = /mule/i.test(named);
        const white = /white/i.test(named);
        seasons = mule && !white ? ['md'] : white && !mule ? ['wt'] : ['md', 'wt'];
      } else if (h.species === 'black bear') seasons = ['Spring & Fall'];
      for (const s of seasons) {
        const g = group(`${/^Region|^WMU/.test(u) ? u : `District ${u}`}${KIND[s] ? `, ${KIND[s]}` : s ? `, ${s.toLowerCase().replace('&', 'and')}` : ''}`, all.filter((r) => (r.season || '') === s), index);
        out.push(g);
      }
    }
    return { note: 'FWP reports harvest for the whole district, counting every license used there, not this license alone. It prints no success rate.', groups: out };
  },
  ID(h, index) {
    const sp = h.species === 'white-tailed deer' ? 'deer' : h.species;
    if (/^\d{4}$/.test(h.hunt_id)) {
      const own = h.line2025 || {};
      const lines = h.species === 'bighorn sheep' ? ['california', 'rocky mountain'].flatMap((k) => index.byHunt.get(`${k} bighorn sheep|${h.hunt_id}`) || []) : index.byHunt.get(`${sp}|${h.hunt_id}`) || [];
      // The 2025 line has to be the one the app data matched to this hunt; earlier years have to name the same area and weapon.
      const now = lines.find((r) => r.year === 2025 && r.area === own.area && norm(r.weapon) === norm(own.weapon));
      if (!now) return null;
      return { note: 'IDFG’s lines for this hunt number, in the years when it had the same hunt area and weapon.', groups: [group(`Hunt ${h.hunt_id}`, lines.filter((r) => r.species === now.species && r.area === now.area && r.weapon === now.weapon), index)] };
    }
    const out = [];
    const words = norm(h.weapon);
    for (const u of h.units || []) {
      const all = (index.byArea.get(`${sp}|${unit(u)}`) || []).filter((r) => r.season_type === 'general');
      for (const k of [...new Set(all.map((r) => r.weapon || r.season || ''))]) {
        if (k && all[0].weapon && !words.includes(norm(k))) continue;
        out.push(group(`Unit ${u}${k ? `, ${k.toLowerCase()}` : ''}`, all.filter((r) => (r.weapon || r.season || '') === k), index));
      }
    }
    return { note: /deer|elk/.test(sp) ? 'IDFG’s general season lines by unit. They count every general tag used in the unit.' : 'IDFG’s lines by unit. They count every animal reported in the unit.', groups: out };
  },
  NV(h, index, f) {
    const list = index.list.get(h.species) || [];
    const day = (s) => { const m = /([A-Z][a-z]{2})[a-z]* (\d\d)/.exec(s || ''); return m ? 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(m[1]) / 3 * 30.4 + Number(m[2]) : null; };
    let now;
    if (h.species === 'black bear') now = list.find((r) => r.year === 2025 && r.name === 'Black Bear Either Sex' && r.residency === (/^Nonresident/.test(h.name) ? 'NR' : 'R'));
    else {
      const [res, name, weapon, units, season] = String((f.harvest_2025 && f.harvest_2025.hunt_key) || '').split(' | ');
      now = list.find((r) => r.year === 2025 && r.name === name && r.weapon === weapon && norm(r.area) === norm(units) && r.season === season && (r.residency === 'NR') === /^N/.test(res));
    }
    if (!now) return null;
    const lines = [now];
    for (const y of [2024, 2023, 2022]) {
      const same = list.filter((r) => r.year === y && r.name === now.name && r.residency === now.residency && r.weapon === now.weapon && (h.species === 'black bear' || norm(r.area) === norm(now.area)));
      // Early and late seasons in one unit group are separate hunts: the season has to open within a week of this one's.
      const fit = same.filter((r) => r.season === now.season || (day(r.season) !== null && Math.abs(day(r.season) - day(now.season)) <= 7));
      if (fit.length === 1) lines.push(fit[0]);
    }
    return { note: 'NDOW’s lines for the same hunt, residency, weapon and units, with a season that opened within a week of 2025’s. “Taken” is NDOW’s count of successful hunters. NDOW calls these figures preliminary.', groups: [group('This hunt', lines, index)] };
  },
  WA(h, index) {
    if (/^\d{4}$/.test(h.hunt_id)) {
      const lines = (index.byHunt.get(`${h.species}|${h.hunt_id}`) || []).filter((r) => norm(reportName(r.name)) === norm(h.name));
      return { note: 'WDFW’s lines for the years when this number belonged to a hunt with the same name. The report does not say if the weapon or dates changed.', groups: [group(`Hunt ${h.hunt_id}`, lines, index)] };
    }
    if (h.species !== 'cougar' && h.species !== 'black bear') return null;
    return {
      note: `WDFW’s general season lines for each game management unit in this hunt unit.${h.species === 'cougar' ? ' WDFW prints no count of cougar hunters.' : ''}`,
      groups: (h.units || []).map((u) => group(String(u), index.byArea.get(`${h.species}|${unit(u)}`) || [], index)),
    };
  },
  AK(h, index, f) {
    // The app data compared ADF&G's descriptions and found another hunt under this number: its lines are not this hunt's.
    if (/is not joined to the current hunt/.test(f.harvest_success_published_reason || '')) return null;
    const lines = index.byHunt.get(`${h.species}|${h.hunt_id}`) || [];
    return { note: 'ADF&G’s reported harvest for this hunt number. The year is the regulatory year, July through June. The hunt’s area, dates or permits may have changed between years.', groups: [group(`Hunt ${h.hunt_id}`, lines, index)] };
  },
  UT(h, index, f) {
    const place = (s) => norm(String(s || '').replace(/\s+CWMU\s*$/i, '')); // the hunt list says "Deseret CWMU", the report "Deseret"
    const weapon = (s) => { const w = norm(String(s || '').replace(/^.*?(Limited Entry on General Season|Limited Entry|General Season|OIAL|Once-in-a-Lifetime|CWMU)\s*/i, '')); return /anyweapon|anylegalweapon/.test(w) ? 'any' : w; };
    const all = (index.byHunt.get(`${h.species}|${h.hunt_id}`) || []).filter((r) => place(r.name) === place(h.name) && !/Youth/i.test(r.weapon || ''));
    const mine = weapon(h.weapon);
    const lines = all.filter((r) => { const w = weapon(r.weapon); return w === mine || (!w && mine === 'any'); });
    if (!lines.length) return null;
    const g = group(`Hunt ${h.hunt_id}`, lines, index);
    const now = f.harvest;
    if (g && now && now.year === 2025 && isNum(now.harvest)) g.rows.unshift({ year: 2025, hunters: isNum(now.hunters) ? now.hunters : null, taken: now.harvest, success_pct: isNum(now.success_pct) ? now.success_pct : null });
    return { note: 'DWR’s lines for the years when this number had the same unit name and weapon. DWR works out success from its raw survey answers.', groups: [g] };
  },
};

/** A hunt's paid features with `harvest_by_year` added (a copy), or the same object when the reports have no line for it. */
export function withHarvestHistory(f, hunt, index) {
  const rule = index && RULES[index.st];
  if (!rule || !hunt) return f;
  const got = rule({ ...hunt, features: f || null }, index, f || {});
  if (!got) return f;
  const groups = got.groups.filter(Boolean);
  if (!groups.length || groups.length > MAX_AREAS) return f;
  const years = groups.flatMap((g) => g.rows.map((r) => r.year));
  const sources = new Map(groups.flatMap((g) => g.urls || []).map(([y, u]) => [`${y}|${u}`, { year: y, url: u }]));
  const more = {};
  // The app data has no bear, lion or wolf line for Wyoming and says so; the report has one, shown by year.
  if (/^no 2025 WGFD harvest line/.test((f && f.harvest_success_published_reason) || '') && years.includes(2025)) more.harvest_success_published_reason = 'WGFD’s 2025 lines are under Harvest by year.';
  return { ...(f || {}), ...more, harvest_by_year: { note: got.note, sources: [...sources.values()].sort((a, b) => b.year - a.year), groups: groups.map(({ label, rows }) => ({ label, rows })) } };
}

/** Oregon's and Idaho's hunts come from the app packs (data/states): the same join, as `details.harvestByYear` on a copy. */
export function withPackHarvestHistory(hunt, index) {
  if (!index || !hunt || !hunt.details) return hunt;
  if (index.st === 'OR') {
    const own = { hunt_id: String(hunt.huntCode), species: String(hunt.species || '').toLowerCase(), name: hunt.name, startsOver: startsOver(hunt), formerHunts: hunt.details.legacyHunts };
    const got = withHarvestHistory({}, own, index).harvest_by_year;
    return got ? { ...hunt, details: { ...hunt.details, harvestByYear: got } } : hunt;
  }
  const rows = Array.isArray(hunt.details.successRateRows) ? hunt.details.successRateRows : [];
  const line2025 = rows.find((r) => r.year === 2025 && String(r.huntCode) === String(hunt.huntCode)) || null;
  const f = withHarvestHistory({}, { hunt_id: String(hunt.huntCode), species: String(hunt.species || '').toLowerCase(), units: hunt.units, weapon: hunt.weapon, line2025 }, index);
  return f.harvest_by_year ? { ...hunt, details: { ...hunt.details, harvestByYear: f.harvest_by_year } } : hunt;
}
