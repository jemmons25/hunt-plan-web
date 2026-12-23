// State registry. Adding a state = adding an entry here (plus its data, rules
// and sources when they are verified). Pages, sitemap, sources and app pages
// are generated from this list automatically.
//
// status: 'available' | 'coming-soon'
// dataYear: null until verified data is loaded — pages then show "Data Coming Soon"
// rather than inventing values (spec §99).

export const STATES = [
  {
    slug: 'oregon',
    name: 'Oregon',
    abbr: 'OR',
    status: 'available',
    // Static fallback for code that cannot read data/ (Pages Functions). Pages read the real
    // year from data/states/oregon/ (src/site-data.mjs dataYearOf), which the app sync writes.
    dataYear: 2026,
    agency: 'Oregon Department of Fish and Wildlife',
    agencyShort: 'ODFW',
    agencyUrl: 'https://myodfw.com/',
    pointSystem: 'Preference points',
    hasPoints: true,
    // The app's species names (states/or/src/pack/species.js SPECIES), so they match hunt.species.
    // Pages show data/app/oregon/species.json when it is synced.
    species: ['Buck Deer', 'Elk', 'Pronghorn', 'Antlerless Deer', 'Spring Bear', 'Bighorn Sheep', 'Rocky Mountain Goat'],
    // The shipped app (data/app/oregon/identity.json): OR HuntPlan, App Store id 6764496918.
    app: { name: 'OR HuntPlan', platforms: ['iOS', 'Android'], released: true },
    summary:
      'Oregon controlled hunts are drawn on preference points: 75% of each hunt’s tags go to the applicants with the most points and 25% are drawn at random. Bighorn sheep and mountain goat are once-in-a-lifetime random draws, and Premium Hunts are a separate long-shot drawing that does not use points.',
    // Summaries of the OR HuntPlan Guide (data/app/oregon/guide.json); the state page shows the full app text.
    drawFacts: [
      ['Draw type', 'Preference-point controlled hunt draw'],
      ['How tags are split', '75% to the applicants with the most points, 25% at random among first-choice applicants'],
      ['Choices', 'Points count only on your first choice; a second choice gets only tags left after every first choice'],
      ['Premium Hunts', 'A separate long-shot drawing that does not use or cost preference points'],
      ['Nonresidents', 'Up to 5% of deer and elk tags, 3% of pronghorn tags'],
    ],
    strategyNotes: [
      'Read the odds for your own points and residency on every hunt.',
      'Decide each year whether to burn points or keep building.',
      'Use second choices only on hunts that do not fill on first choices.',
      'Add Premium Hunt applications as a separate long-shot layer.',
    ],
  },
  {
    slug: 'idaho',
    name: 'Idaho',
    abbr: 'ID',
    status: 'available',
    dataYear: 2026, // static fallback; pages read data/states/idaho/
    agency: 'Idaho Department of Fish and Game',
    agencyShort: 'IDFG',
    agencyUrl: 'https://idfg.idaho.gov/',
    pointSystem: 'No preference point system',
    hasPoints: false,
    // The app's species names (states/id/src/pack/species.js SPECIES).
    species: ['Elk', 'Deer', 'White-tailed Deer', 'Pronghorn', 'Moose', 'Bighorn Sheep', 'Mountain Goat', 'Black Bear'],
    // ID HuntPlan 1.0.0 (1): built, not yet in a store (identity.json has no App Store id).
    app: { name: 'ID HuntPlan', platforms: ['iOS', 'Android'], released: false },
    summary:
      'Idaho has no preference or bonus points: every controlled hunt is a random drawing, so applying in past years does not help. Instead, drawing some hunts makes you wait before you can apply again, and nonresidents can get at most one tag in a hunt with 19 or fewer tags and at most 10 percent in a bigger hunt.',
    // Summaries of the ID HuntPlan Guide and rules sheet (data/app/idaho/guide.json, rules.json).
    drawFacts: [
      ['Draw type', 'Random controlled hunt draw'],
      ['Points', 'No Preference Point System'],
      ['Choices', 'A first choice and an optional second choice; no third choice'],
      ['Nonresidents', 'At most one tag in a hunt with 19 or fewer tags, at most 10% in a bigger hunt (IDAPA 13.01.04). A ceiling, not a share held for nonresidents'],
      ['Waiting periods', 'Drawing an antlered-only deer or elk hunt, or any pronghorn hunt, in the first drawing means no application for that kind of hunt the next year'],
    ],
    strategyNotes: [
      'Read IDFG’s own resident and nonresident first-choice results for each hunt.',
      'Remember the waiting periods before using a first choice on a hard hunt.',
      'Moose, bighorn sheep and mountain goat: one of the three a year, and it rules out most other controlled hunts.',
      'Plan a general-season fallback for years you don’t draw.',
    ],
  },
  {
    slug: 'new-mexico',
    name: 'New Mexico',
    abbr: 'NM',
    status: 'available',
    // No New Mexico pack in the app repo yet: no verified data, every page shows Data Coming Soon.
    dataYear: null,
    agency: 'New Mexico Department of Game and Fish',
    agencyShort: 'NMDGF',
    agencyUrl: 'https://wildlife.dgf.nm.gov/',
    pointSystem: 'No preference point system',
    hasPoints: false,
    species: ['Elk', 'Deer', 'Pronghorn', 'Oryx', 'Ibex', 'Bighorn sheep', 'Barbary sheep'],
    app: null,
    summary:
      'New Mexico runs a random draw with no preference points. HuntPlan does not have verified New Mexico data yet: hunt codes, quotas and odds will appear only after they are loaded from NMDGF’s own reports.',
    drawFacts: [
      ['Draw type', 'Random draw'],
      ['Points', 'No Preference Point System'],
      ['Data', 'Data Coming Soon'],
    ],
    strategyNotes: [
      'Read odds by residency pool, not overall applicant counts.',
      'Apply every year — there is no point to lose by sitting out, but nothing builds either.',
    ],
  },
  { slug: 'wyoming', name: 'Wyoming', abbr: 'WY', status: 'coming-soon' },
  { slug: 'montana', name: 'Montana', abbr: 'MT', status: 'coming-soon' },
  { slug: 'colorado', name: 'Colorado', abbr: 'CO', status: 'coming-soon' },
  { slug: 'arizona', name: 'Arizona', abbr: 'AZ', status: 'coming-soon' },
  { slug: 'utah', name: 'Utah', abbr: 'UT', status: 'coming-soon' },
  { slug: 'nevada', name: 'Nevada', abbr: 'NV', status: 'coming-soon' },
  { slug: 'washington', name: 'Washington', abbr: 'WA', status: 'coming-soon' },
  { slug: 'california', name: 'California', abbr: 'CA', status: 'coming-soon' },
];

export const LIVE_STATES = STATES.filter((s) => s.status === 'available');
export const SOON_STATES = STATES.filter((s) => s.status === 'coming-soon');

// Source categories every state source page lists (spec §54).
// [label, description, registry category key from ARCHITECTURE `Source.category`]
export const SOURCE_CATEGORIES = [
  ['Big game regulations', 'Season dates, legal weapons, bag limits and unit boundaries for the data year.', 'regulations'],
  ['Hunt codes', 'The official hunt numbers you enter on your application.', 'hunt-codes'],
  ['Draw results & odds', 'Applicants, tags issued and successful applicants by residency.', 'draw-results'],
  ['Quotas / tag numbers', 'Tags authorized per hunt for the data year.', 'quotas'],
  ['Harvest statistics', 'Hunter success and harvest reports.', 'harvest'],
  ['Unit information', 'Unit maps, boundaries and land ownership.', 'units'],
  ['Application deadlines', 'Application periods, payment and results dates.', 'deadlines'],
];

// Apps covered by the Privacy Policy (spec §46): the website plus every state app that
// exists (built or released). Names must match the store listings.
export const APPS_COVERED = [
  { name: 'HuntPlan website', platforms: ['Web'] },
  ...STATES.filter((s) => s.app).map((s) => ({ name: s.app.name, platforms: s.app.platforms, released: !!s.app.released, state: s.slug })),
];
