// What one more year of waiting costs in each point system: the license a state wants before it gives a point, and the
// point or application itself. Read by /start/ (public/js/start-core.js) to add up a long plan. docs/START.md.
//
// Only cost ids are kept here. Every amount, name and quote comes from the state's fee file (src/costs-data.mjs), so next
// year's prices need no change here, and an id that is no longer in the fee file stops the build. Fees are free data.
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { costsDoc } from './costs-data.mjs';

const both = (R, NR = R) => ({ R, NR });
const each = (stem) => both([`${stem}-R`], [`${stem}-NR`]);
const join2 = (a, b) => both([...a.R, ...b.R], [...a.NR, ...b.NR]);

const AZ_YEAR = both(['AZ-LIC-HUNT-R', 'AZ-POINT-R'], ['AZ-LIC-COMBO-NR', 'AZ-POINT-NR']);
const CA_LICENSE = both(['CA-2026-LICENSE-RES'], ['CA-2026-LICENSE-NR']);
const CO_YEAR = join2(join2(each('CO-QUAL-SMALLGAME'), each('CO-HABITAT')), each('CO-APP'));
const NV_YEAR = both(['NV-LIC-HUNT-R', 'NV-POINT-ONLY', 'NV-APP-PROCESSING'], ['NV-LIC-COMBO-NR', 'NV-POINT-ONLY', 'NV-APP-PROCESSING']);
const UT_LICENSE = each('UT-LIC-HUNT-18-64');
const WA_APP = both(['WA-2026-APP-RES'], ['WA-2026-APP-NR']);
const WA_QUALITY = both(['WA-2026-APP-QUALITY-RES'], ['WA-2026-APP-QUALITY-NR']);
const waLicense = (kind) => both([`WA-2026-${kind}-LICENSE-RES`], [`WA-2026-${kind}-LICENSE-NR`]);

const FIVE = 'You lose your points for an animal if you don’t apply for it five years in a row.';
const TWO_NV = 'You lose your points in a category if you don’t apply in it two years in a row.';
const TWO_WY = 'You lose your points for an animal if you go two years in a row without applying or buying a point.';
const WA_KEEP = 'WDFW prints no rule that points are lost for skipping a year.';
const WA_FIRST = 'WDFW sells the permit application only after you have picked your deer or elk license, so the license is counted every year.';
const CO_2028 = 'Colorado changes its draw and its point fees from 2028. These are today’s rules and prices.';
const UT_CARD = 'Utah adds a card fee to online payments. It isn’t counted here.';
const MT_ASK = 'FWP’s text doesn’t say whether a point bought by itself also needs a conservation or base license. Neither is counted in the waiting years.';

const ca = (kind) => ({ year: join2(CA_LICENSE, both([`CA-2026-${kind}-APP-ALL`])), lose: FIVE });
const CA_DEER = { year: join2(CA_LICENSE, both(['CA-2026-DEER-APP-RES'], ['CA-2026-DEER-APP-NR'])), lose: FIVE, note: 'California sells the first deer application and deer tag as one item, so a deer point costs the full price every year.' };
const CO_BIG = { year: CO_YEAR, lose: 'Colorado can erase points after 10 years without applying or buying a license for that animal.', note: CO_2028 };
const CO_MSG = { year: join2(CO_YEAR, each('CO-POINTFEE-MSG')), note: `The first three points only qualify you. After that, each year adds weight in the draw. ${CO_2028}` };
const ut = (app) => ({ year: join2(UT_LICENSE, each(app)), note: UT_CARD });
const wa = (license, app = WA_APP, more = {}) => ({ year: license ? join2(waLicense(license), app) : app, lose: WA_KEEP, ...(license === 'DEER' || license === 'ELK' ? { note: WA_FIRST } : {}), ...more });

/**
 * Point system id → its yearly cost, or a list of them, the first whose `of` (a pattern on the system's category or
 * animal) fits.  year: { R, NR } cost ids · lose: when points are lost · note: what else to know · cap: the most points
 * the agency lets anyone hold.
 */
export const YEARLY = {
  arizona: { 'AZ-BONUS': { year: AZ_YEAR, lose: FIVE } },
  california: {
    'CA-PREF-DEER-PREMIUM': CA_DEER, 'CA-PREF-ELK': ca('ELK'), 'CA-PREF-PRONGHORN': ca('PRONGHORN'), 'CA-PREF-BIGHORN-SHEEP': ca('BIGHORN-SHEEP'),
  },
  colorado: {
    'CO-PREF-DEER-ELK-PRONGHORN-BEAR': CO_BIG,
    'CO-WEIGHTED-MOOSE': CO_MSG, 'CO-WEIGHTED-ROCKY-MOUNTAIN-BIGHORN-SHEEP': CO_MSG, 'CO-WEIGHTED-MOUNTAIN-GOAT': CO_MSG,
    'CO-PREF-TURKEY': { year: join2(each('CO-2027-HABITAT'), each('CO-2027-TURKEY-APP')), lose: 'Colorado erases turkey points after 10 years without applying or buying a turkey license.' },
  },
  montana: {
    'MT-NR-COMBO-PREF': {
      year: { NR: ['MT-COST-002', 'MT-COST-004', 'MT-COST-008-COMBO', 'MT-COST-051'] }, cap: 3,
      lose: 'You lose these points if you skip the next year’s drawing.',
      note: 'You also pay for the combination license when you apply. Montana refunds it if you don’t draw, so it is counted only in the year you draw.',
    },
    'MT-BONUS-SQUARED': [
      { of: 'moose|sheep|goat', year: both(['MT-COST-048'], ['MT-COST-050']), note: MT_ASK },
      { year: both(['MT-COST-048'], ['MT-COST-049']), note: MT_ASK },
    ],
  },
  nevada: { 'NV-BG-BONUS': { year: NV_YEAR, lose: TWO_NV }, 'NV-TURKEY-BONUS': { year: NV_YEAR, lose: TWO_NV } },
  oregon: { 'OR-PREF': { year: both(['OR-2027-HUNTING-LICENSE-RES', 'OR-2027-POINT-SAVER'], ['OR-2027-HUNTING-LICENSE-NR', 'OR-2027-POINT-SAVER']) } },
  utah: {
    'UT-BONUS-LE-DEER': ut('UT-POINT'), 'UT-BONUS-LE-ELK': ut('UT-POINT'), 'UT-BONUS-LE-PRONGHORN': ut('UT-POINT'), 'UT-BONUS-OIAL': ut('UT-POINT'), 'UT-PREF-GENERAL-DEER': ut('UT-POINT'),
    'UT-BONUS-BEAR': ut('UT-APP-BEAR'), 'UT-BONUS-ANTLERLESS-MOOSE-EWE-SHEEP': ut('UT-APP-ANTLERLESS'), 'UT-PREF-ANTLERLESS': ut('UT-APP-ANTLERLESS'), 'UT-BONUS-TURKEY-LE': ut('UT-APP-TURKEY-LE'),
  },
  washington: {
    'WA-SPECIAL-PERMIT-DEER': [{ of: 'quality', ...wa('DEER', WA_QUALITY) }, wa('DEER')],
    'WA-SPECIAL-PERMIT-ELK': [{ of: 'quality', ...wa('ELK', WA_QUALITY) }, wa('ELK')],
    'WA-SPECIAL-PERMIT-MOOSE': [{ of: 'antlered bull', ...wa(null, WA_QUALITY) }, wa(null)],
    'WA-SPECIAL-PERMIT-BIGHORN-SHEEP': [{ of: 'any ram', ...wa(null, WA_QUALITY) }, wa(null)],
    'WA-SPECIAL-PERMIT-MOUNTAIN-GOAT': wa(null, WA_QUALITY),
    'WA-SPECIAL-PERMIT-TURKEY': wa('SMALL-GAME', both(['WA-2026-APP-TURKEY-RES'], ['WA-2026-APP-TURKEY-NR'])),
  },
  wyoming: {
    'WY-PREF-MOOSE-SHEEP': [
      { of: 'moose', year: both(['WY-COST-037'], ['WY-COST-039']), lose: TWO_WY },
      { of: 'sheep', year: both(['WY-COST-038'], ['WY-COST-040']), lose: TWO_WY },
    ],
    'WY-PREF-NR-ELK-DEER-ANTELOPE': [['elk', '051'], ['deer', '052'], ['pronghorn', '053']].map(([of, n]) => ({ of, year: { NR: [`WY-COST-${n}`] }, lose: TWO_WY })),
  },
};

/** Every { slug, system, rule } of the table. */
export const yearlyRules = () => Object.entries(YEARLY).flatMap(([slug, t]) => Object.entries(t).flatMap(([system, r]) => [r].flat().map((rule) => ({ slug, system, rule }))));

/** Throws when a cost id is gone, is another residency's, or has no price: a plan must never add up with a fee left out. */
export function checkYearly(docOf = costsDoc) {
  const bad = [];
  for (const { slug, system, rule } of yearlyRules()) {
    const by = new Map(((docOf(slug) || {}).costs || []).map((c) => [c.cost_id, c]));
    for (const [res, ids] of Object.entries(rule.year)) {
      for (const id of ids) {
        const c = by.get(id);
        const why = !c ? 'is not in the fee file' : ![res, 'both'].includes(c.residency) ? `is for ${c.residency}` : !(c.amount > 0) ? 'has no price' : null;
        if (why) bad.push(`${slug} ${system} ${res}: ${id} ${why}`);
      }
    }
  }
  if (bad.length) throw new Error(`src/point-costs.mjs: ${bad.join('; ')}`);
}

/** dist/data/w/point-costs.json */
export function emitPointCosts(outDir) {
  checkYearly();
  const dir = join(outDir, 'data', 'w');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'point-costs.json'), JSON.stringify(YEARLY));
  // How fast levels climbed, by state: averages over many hunts, no hunt's own figure (scripts/measure-point-climb.mjs).
  copyFileSync(new URL('../data/point-climb.json', import.meta.url), join(dir, 'point-climb.json'));
}
