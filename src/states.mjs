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
    dataYear: null,
    agency: 'Oregon Department of Fish and Wildlife',
    agencyShort: 'ODFW',
    agencyUrl: 'https://myodfw.com/',
    pointSystem: 'Preference points',
    hasPoints: true,
    species: ['Deer', 'Elk', 'Pronghorn', 'Bighorn sheep', 'Mountain goat'],
    summary:
      'Oregon controlled hunts run on preference points, with a separate random-draw Premium Hunt program. HuntPlan helps you decide where to spend points, where to build them, and when a Premium Hunt is worth the long shot.',
    drawFacts: [
      ['Draw type', 'Preference-point controlled hunt draw'],
      ['How tags are split', 'Most tags go to applicants with the most points; a share is drawn at random'],
      ['Premium Hunts', 'Separate random draw — treat as long-shot opportunities, not point hunts'],
      ['Choices per application', 'Multiple hunt choices; first choice determines point use'],
      ['Strategy focus', 'Target-point planning, first vs. second choice, point creep'],
    ],
    strategyNotes: [
      'Know the points it historically took to draw each hunt code, by residency.',
      'Decide each year whether to burn points or keep building.',
      'Use second choices only where they can realistically draw.',
      'Add Premium Hunt applications as a separate long-shot layer.',
    ],
  },
  {
    slug: 'idaho',
    name: 'Idaho',
    abbr: 'ID',
    status: 'available',
    dataYear: null,
    agency: 'Idaho Department of Fish and Game',
    agencyShort: 'IDFG',
    agencyUrl: 'https://idfg.idaho.gov/',
    pointSystem: 'No preference point system',
    hasPoints: false,
    species: ['Deer', 'Elk', 'Pronghorn', 'Moose', 'Bighorn sheep', 'Mountain goat'],
    summary:
      'Idaho controlled hunts are a random draw with no preference or bonus points. Every year is a fresh chance, so the strategy is picking hunts where your odds and your goals line up — and pairing them with general-season opportunity.',
    drawFacts: [
      ['Draw type', 'Random controlled hunt draw'],
      ['Points', 'No Preference Point System'],
      ['Nonresidents', 'Nonresident share of controlled hunt tags is limited by state rules'],
      ['Annual opportunity', 'General-season tags offer hunting in years you don’t draw'],
      ['Strategy focus', 'Odds-to-quality tradeoffs, annual opportunity, species choice'],
    ],
    strategyNotes: [
      'Compare quota against applicant counts for each hunt code.',
      'Balance high-odds hunts with occasional quality long shots.',
      'Plan a general-season fallback for years you don’t draw.',
      'Coordinate Idaho choices with point-building in other states.',
    ],
  },
  {
    slug: 'new-mexico',
    name: 'New Mexico',
    abbr: 'NM',
    status: 'available',
    dataYear: null,
    agency: 'New Mexico Department of Game and Fish',
    agencyShort: 'NMDGF',
    agencyUrl: 'https://wildlife.dgf.nm.gov/',
    pointSystem: 'No preference point system',
    hasPoints: false,
    species: ['Elk', 'Deer', 'Pronghorn', 'Oryx', 'Ibex', 'Bighorn sheep', 'Barbary sheep'],
    summary:
      'New Mexico runs a pure random draw with no preference points and a fixed resident / nonresident license allocation. Some of the West’s best units are drawable any year — if you choose them well.',
    drawFacts: [
      ['Draw type', 'Random draw'],
      ['Points', 'No Preference Point System'],
      ['License allocation', 'Fixed resident and nonresident pools set by state law'],
      ['Choices per application', 'Up to three hunt choices per species'],
      ['Strategy focus', 'Quality long shots vs. realistic choices, every single year'],
    ],
    strategyNotes: [
      'Read odds by residency pool, not overall applicant counts.',
      'Order three choices from long shot to realistic.',
      'Apply every year — there is no point to lose by sitting out, but nothing builds either.',
      'Use New Mexico as the annual lottery in a multi-state plan.',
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

// Apps covered by the Privacy Policy (spec §46). One entry per live state app,
// plus the website. Names must match the store listings. Add a state → its app
// is added here automatically.
export const APPS_COVERED = [
  { name: 'HuntPlan website', platforms: ['Web'] },
  ...LIVE_STATES.map((s) => ({ name: s.appName || `HuntPlan ${s.name}`, platforms: s.appPlatforms || ['iOS', 'Android'], state: s.slug })),
];
