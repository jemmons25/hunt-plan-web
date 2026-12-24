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

// Real app screens for the marketing pages (public/img/app/<state>/). Every image is a screenshot of the app's own
// code, rendered by the app repo's browser test harness (tooling/test_harness: react-native-web in a 393x852 phone
// viewport at 2x, purchases replaced by the harness stub; `?pro=1` = a Pro subscriber). Nothing is drawn or edited
// by hand. The hunter is the harness's test hunter (elk 6, buck deer 4, pronghorn 9, antlerless deer 1, spring bear
// 2 points) under the app's default name "Hunter 1". Saved as WebP, 750 px wide. Headings use the harness's stand-in
// for the iOS condensed font, so they differ slightly from a phone.
// To refresh: rebuild with the harness and replace the files (same names), then update `shot` and the alt text.
// Idaho: the ID HuntPlan build in testing (app/ core + states/id/, not in a store). Its top bar still reads
// "OR HuntPlan" (app/src/ui/kit.js TopBar ignores its title), so the two Idaho screens that show the top bar are
// cropped below it until that is fixed in the app.
export const APP_SCREENS = {
  oregon: {
    shot: 'OR HuntPlan 2.1.5 (159), the build shipped to the App Store, captured December 23, 2026',
    screens: [
      { file: 'home.webp', title: 'Home', w: 750, h: 1626, caption: 'Your points, your residency, one tap to hunts you can draw.', alt: 'OR HuntPlan Home screen: "Oregon · 2026 hunt data. Find a hunt you can actually draw." with 654 hunts, 7 animals and the 2026 data year, a Find my hunts button, the Oregon resident / Nonresident switch and preference points for elk, buck deer, antlerless deer, pronghorn and spring bear.' },
      { file: 'find-hunts.webp', title: 'Find Hunts', w: 750, h: 1626, caption: 'Pick the animal, weapon, points and residency. Hunts come back sorted by your chance.', alt: 'Find Hunts screen: Your hunt card set to Elk, any weapon, 6 points, Resident; quick filters such as Draw this year and Good 2nd choice; sorted by best chance; 253 hunts, the first card Hunt 260M Minam, Eagle Cap, 100% Very likely.' },
      { file: 'hunt-detail.webp', title: 'Hunt page', w: 750, h: 1626, caption: 'Every hunt page starts with your odds at your points, then the facts that matter.', alt: 'Hunt page for elk hunt 254Y1 Mt Emily as an Oregon resident with 6 points: a 0.2% Unlikely odds badge explaining that 6 points puts you in the random 25% of tags, one bull elk, October 28 to November 15, any legal weapon, 74% success rate in 2025, 44% public land, and the rifle rules with a link to the official weapon rules.' },
      { file: 'draw-odds.webp', title: 'Draw odds', w: 750, h: 1626, caption: 'The full point table from ODFW’s draw results, with your level highlighted. Pro.', alt: '2026 Draw Odds table for hunt 254Y1: random chance 0.2% (15 random tags for 8,084 pool applicants), 100% from 23 to 27 points with the 24-point row highlighted, and a 5-year resident trend of tags and target points from 2021 to 2024.' },
      { file: 'unit-video.webp', title: 'Unit video', w: 750, h: 1626, caption: 'A narrated map tour of the unit, right on the hunt page.', alt: 'Video tour card for Mount Emily, Unit 54: a narrated map tour to watch before you apply, with Play all 3 parts (4:07) and the parts Elk Hunts and Draw Odds, The Land, and Getting In and Camping.' },
      { file: 'my-hunt-plan.webp', title: 'My Hunt Plan', w: 750, h: 1626, caption: 'A 5- or 10-year plan with first choices, second choices and point resets. Pro.', alt: 'My Hunt Plan screen for a Pro subscriber: the advisor that builds a 5- or 10-year plan with first-choice targets, second-choice options and point reset years, the party picker with Hunter 1, and the selected hunter’s elk points with the projected 2027 average.' },
      { file: 'hunt-map.webp', title: 'Hunt map', w: 750, h: 1626, caption: 'Units colored by your best chance. Tap one to see its hunts.', alt: 'Elk hunt map: 62 of 69 units have a hunt for you, a map of Oregon’s units colored by your best chance (very likely, very unlikely, odds not available, no match), zoom buttons and weapon chips.' },
      { file: 'guide.webp', title: 'Guide', w: 750, h: 1626, caption: 'How the draw works, in plain words. Free.', alt: 'Hunting guide: "Oregon hunting, made simple. No jargon. Each card links to the official rule." with How the draw works open, explaining general-season and controlled hunts and how preference points work.' },
      { file: 'pro-paywall.webp', title: 'Pro', w: 750, h: 1626, caption: 'Pro: $1.99 a month or $12.99 a year, through Apple or Google.', alt: 'Unlock OR Hunt Plan Pro screen: unlimited full hunt descriptions, the multi-year Draw App, 5- and 10-year strategy, target and saved hunts, overlapping hunt pressure, projected 2027 odds, youth and mentor planning, public land and access notes, no locked hunt data, no ads; Monthly $1.99 per month and Yearly $12.99 per year.' },
    ],
  },
  idaho: {
    shot: 'the ID HuntPlan build in testing (version 1.0.0, build 1, not yet in a store), captured December 23, 2026',
    screens: [
      { file: 'find-hunts.webp', title: 'Find Hunts', w: 750, h: 1519, caption: 'Idaho is a random draw: the app says so and drops the points.', alt: 'Idaho Find Hunts screen: Your hunt card set to Elk, any weapon, My points Not used, Resident; a Random drawing note that elk tags are drawn at random so the chance is the same for everyone; 249 hunts sorted by best chance.' },
      { file: 'draw-odds.webp', title: 'Draw odds', w: 750, h: 1626, caption: 'IDFG’s own resident and nonresident results, and what IDFG doesn’t publish.', alt: 'Draw Odds for Idaho elk hunt 2001: overall 2026 resident 5%, resident 5%, nonresident 2%, a note that for a random hunt the app shows the overall first-choice result, and an access profile with land by managing agency for hunt area 11.' },
      { file: 'hunt-map.webp', title: 'Hunt map', w: 750, h: 1519, caption: 'Idaho’s elk units, colored by your chance.', alt: 'Idaho elk hunt map: 49 of 100 units have a hunt for you, with Idaho’s units colored by your best chance.' },
      { file: 'guide.webp', title: 'Guide', w: 750, h: 1626, caption: 'Idaho’s draw rules, in plain words.', alt: 'Idaho hunting guide: "Idaho hunting, made simple." with How the draw works open: general-season and controlled hunts, no preference or bonus points, and first and second choices.' },
    ],
  },
};
