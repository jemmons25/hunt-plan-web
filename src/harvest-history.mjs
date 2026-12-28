// Harvest by year: each hunt's lines from its state's harvest reports for the last five seasons
// (app repo state-data/<st>/app/harvest_history.json, made and checked in state-data/_harvest_history).
//
// Agencies redraw areas and give old hunt numbers to new hunts, so a year is shown only when the report itself names
// the same thing: same number and name (Washington), same number, area and weapon (Idaho), same number, name and
// weapon (Utah), same hunt name, residency, weapon, units and season (Nevada), or an area whose name has not changed
// (Wyoming). Alaska keeps its hunt numbers. Montana reports by district only. Every figure is the agency's own;
// nothing is added up. The result is a paid feature, `harvest_by_year` (src/western-fields.mjs PAID_FEATURE_RE).

import { reportName } from './washington-harvest.mjs';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const unit = (u) => String(u ?? '').replace(/^(GMU|Unit|Hunt Area)\s+/i, '').replace(/^0+(?=\d)/, '');
const push = (m, k, v) => { if (m.has(k)) m.get(k).push(v); else m.set(k, [v]); };
const MAX_AREAS = 40;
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

const RES_ORDER = { all: 0, R: 1, NR: 2, unknown: 3 };
/** One report line as shown. A report that prints 0 hunters beside animals taken did not estimate hunters. */
function row(r, index) {
  const hunters = isNum(r.hunters) && !(r.hunters === 0 && r.harvest > 0) ? r.hunters : null;
  const out = { year: r.year, hunters, taken: isNum(r.harvest) ? r.harvest : null, success_pct: hunters && isNum(r.success_pct) ? r.success_pct : null };
  if (r.residency && r.residency !== 'all') out.residency = r.residency;
  return out;
}
function group(label, lines, index) {
  const rows = [...lines].sort((a, b) => b.year - a.year || RES_ORDER[a.residency] - RES_ORDER[b.residency]).map((r) => row(r, index)).filter((x) => x.taken !== null);
  if (!rows.length) return null;
  const urls = new Map();
  for (const r of lines) { const s = index.sources[r.src]; if (s) urls.set(r.year, s.request ? MT_TOOL : s.url); }
  return { label, rows, urls: [...urls].sort((a, b) => b[0] - a[0]) };
}
const newest = (lines) => lines.reduce((a, b) => (b.year > a.year ? b : a));
/** The lines whose `same(line)` reads as it does on the newest line. */
const sameAsNewest = (lines, same) => { if (!lines.length) return []; const k = same(newest(lines)); return lines.filter((r) => same(r) === k); };

const KIND = { mule: 'mule deer', 'white-tailed': 'white-tailed deer', md: 'mule deer', wt: 'white-tailed deer' };

const RULES = {
  WY(h, index) {
    // 001-GEN, 001-8; bear, lion and wolf areas have no license type (001). A nonresident region (A) and a youth season
    // (082-GEN-YOUTH) are hunted on the general license.
    const id = String(h.hunt_id);
    if (/CLOSED/.test(id)) return null;
    const region = /^[A-Z]$/.test(id);
    const type = region || /^\d+-GEN/.test(id) ? 'GEN' : /^\d+$/.test(id) ? null : (id.match(/^\d+-(\w+)$/) || [])[1];
    if (type === undefined) return null;
    const out = [];
    for (const u of h.units || []) {
      const area = (index.byArea.get(`${h.species}|${unit(u)}`) || []).filter((r) => (r.hunt || null) === type);
      for (const season of [...new Set(area.map((r) => r.season || ''))]) {
        const lines = sameAsNewest(area.filter((r) => (r.season || '') === season), (r) => norm(r.name));
        if (!lines.length) continue;
        const what = type === 'GEN' ? ', general license' : type ? `, type ${type}` : '';
        out.push(group(`Hunt area ${unit(u)}${what}${KIND[season] ? `, ${KIND[season]}` : ''}`, lines, index));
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
    const weapon = (s) => { const w = norm(String(s || '').replace(/^.*?(Limited Entry on General Season|Limited Entry|General Season|OIAL|Once-in-a-Lifetime|CWMU)\s*/i, '')); return /anyweapon|anylegalweapon/.test(w) ? 'any' : w; };
    const all = (index.byHunt.get(`${h.species}|${h.hunt_id}`) || []).filter((r) => norm(r.name) === norm(h.name) && !/Youth/i.test(r.weapon || ''));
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

/** Idaho's hunts come from the app pack (data/states/idaho): the same join, as `details.harvestByYear` on a copy. */
export function withIdahoHarvestHistory(hunt, index) {
  if (!index || !hunt || !hunt.details) return hunt;
  const rows = Array.isArray(hunt.details.successRateRows) ? hunt.details.successRateRows : [];
  const line2025 = rows.find((r) => r.year === 2025 && String(r.huntCode) === String(hunt.huntCode)) || null;
  const f = withHarvestHistory({}, { hunt_id: String(hunt.huntCode), species: String(hunt.species || '').toLowerCase(), units: hunt.units, weapon: hunt.weapon, line2025 }, index);
  return f.harvest_by_year ? { ...hunt, details: { ...hunt.details, harvestByYear: f.harvest_by_year } } : hunt;
}
