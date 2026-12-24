// Washington state profile for the western state pages.
// Source: /home/user/app-latest (state-data/wa, planner-data/wa, state-data/_shared/DRAW_SYSTEMS.md).
// Every line is cited in `cite` below. Nothing here is estimated: where WDFW prints nothing, the text says so.

export default {
  slug: 'washington',
  name: 'Washington',
  abbr: 'WA',
  status: 'available',
  dataYear: 2026,
  agency: 'Washington Department of Fish and Wildlife',
  agencyShort: 'WDFW',
  agencyUrl: 'https://wdfw.wa.gov/',
  pointSystem: 'Weighted points (formula not printed)',
  hasPoints: true,
  // Species names exactly as state-data/wa/app/hunts.json uses them, big game first.
  species: ['deer', 'elk', 'moose', 'bighorn sheep', 'mountain goat', 'black bear', 'cougar', 'turkey'],
  app: { name: null, platforms: [], released: false },
  summary:
    'Washington special permits are drawn with a weighted-point system: each application earns one point in that species category, and hunters who have not been selected before get a better chance. WDFW does not print the formula, and its booklet and rules describe no share of permits set aside for top point holders or for residents. General seasons for deer, elk, black bear and cougar need no drawing: you buy the licence and tag over the counter.',
  drawFacts: [
    ['Draw type', 'One weighted-point special permit drawing, done by computer'],
    ['Points', 'One point per application, kept separately for each species category. Drawn in a category: those points go to zero. Points cannot be moved to another person or category'],
    ['How tags are split', 'WDFW’s booklet and rules describe no share held for the most points, and WDFW does not say whether any permits go by a plain random draw. WDFW does not print how the points are weighted'],
    ['Choices', 'One application per category, with up to 4 hunt choices (2 in Quality Deer and Quality Elk)'],
    ['Groups', 'Up to 8 for deer and elk, 2 for goat, moose and bighorn sheep, 4 for turkey. The group’s points are averaged'],
    ['Nonresidents', 'No nonresident cap or share in WDFW’s booklet or rules: one permit number per hunt, for everybody. A nonresident application costs $152.30 (resident $9.61, or $18.72 in a quality category)'],
    ['Once in a lifetime', 'Mountain goat, an Any Ram bighorn sheep and an antlered bull moose. Waived for raffle and auction hunts'],
  ],
  strategyNotes: [
    'Your points build only in the category you apply in, and drawing in one category does not touch your points in another.',
    'The Point Saver option buys a point without entering the drawing, at the application price ($9.61 resident, $152.30 nonresident).',
    'If you draw and can’t go, return the permit at least two weeks before the season opens to have your points restored.',
    'Applicants for moose, mountain goat or bighorn sheep must have passed hunter education first, or be born before January 1, 1972.',
    'Deer, elk, black bear and cougar general seasons are sold over the counter to residents and nonresidents, so you can hunt in a year you don’t draw.',
  ],
  unitTerm: { singular: 'GMU', plural: 'GMUs' },
  huntKinds: {
    controlled: 'Special permit and raffle hunts',
    general: 'General season',
  },
  residencyNote:
    'A resident has kept a permanent home in Washington for at least 90 days before buying a licence and is not licensed as a resident in another state; nonresidents enter the same drawings and buy the same licences at nonresident prices.',
  gaps: [
    'WDFW does not print the point formula; its booklet and rule say only “weighted point”.',
    'WDFW does not say whether all first choices are drawn before any second choice.',
    'WDFW does not say how a group’s average points are rounded.',
    'The booklet’s 2025 applications and average points are one figure for everyone, not split by residency or by point level.',
    'WDFW does not print what the multi-season tag “point” does; its rule says that drawing is random.',
    'WDFW posts its draw results and harvest reports on wdfw.wa.gov. HuntPlan has not loaded them yet, so Washington draw odds and harvest are not shown.',
  ],
  sources: [
    { label: 'WDFW 2026 Big Game Hunting Seasons & Regulations (PDF, eRegulations)', url: 'https://www.eregulations.com/assets/docs/resources/WA/26WAHD_LR2.pdf', published: '2026-05-21' },
    { label: 'WDFW 2026 Corrections to Regulations (Big Game errata)', url: 'https://www.eregulations.com/assets/docs/resources/WA/2026-Big-Game-Errata_5.21.26.pdf', published: '2026-05-21' },
    { label: 'WDFW 2026-2027 Game Bird and Small Game Hunting Regulations (PDF)', url: 'https://www.eregulations.com/assets/docs/resources/WA/26WAGB-LR2_2026-09-09-205915_glxw.pdf', published: '2026-09-09' },
    { label: 'Special Permit Application Instructions (eRegulations web copy)', url: 'https://www.eregulations.com/washington/hunting/special-permit-application-instructions', published: '2026-09-28' },
    { label: 'License, Tags & Permit Fees (eRegulations web copy)', url: 'https://www.eregulations.com/washington/hunting/license-tags-permit-fees', published: '2026-09-28' },
    { label: 'Washington 2026-2027 Multi-Season Permits (PDF)', url: 'https://www.eregulations.com/assets/docs/resources/WA/Washington-2026-2027-Multi-Season-Permits.pdf', published: '2026-04-16' },
    { label: 'Win Your Dream Hunt: WDFW raffle hunts (PDF)', url: 'https://www.eregulations.com/assets/docs/resources/WA/WA-Win-Your-Dream-Hunt.pdf', published: '2026-04-16' },
    { label: 'WAC 220-412-080 Special hunting season permits', url: 'https://app.leg.wa.gov/WAC/default.aspx?cite=220-412-080', published: '2026-08-27' },
    { label: 'WAC 220-412-090 Multi-season deer and elk tags', url: 'https://app.leg.wa.gov/WAC/default.aspx?cite=220-412-090', published: '2026-04-07' },
  ],
  cite: {
    summary:
      'DRAW_SYSTEMS.md WA: "A weighted-point permit drawing system is used. Applicants who have not been selected in the past have a better chance..." and "Each application earns one point" (26WAHD_LR2.pdf p.20); "no top-point share found"; "Nonresident limits: none found". Over the counter: STATUS.md item 5 and draws.json WA-LICENSE-BIG-GAME-2026 ("Sold over the counter; no drawing.").',
    'drawFacts[0]': 'WAC 220-412-080(4)(d): "Permits will be drawn by computer selection using a weighted point selection system." (DRAW_SYSTEMS.md WA)',
    'drawFacts[1]': '26WAHD_LR2.pdf p.20: "Points accumulate within each species category. Each application earns one point. When selected, a hunter\'s points for that category resets to zero. Points cannot be transferred between individuals or categories." (DRAW_SYSTEMS.md WA)',
    'drawFacts[2]': 'DRAW_SYSTEMS.md WA: "one weighted drawing; no top-point share found"; planner.json point_systems how_tags_are_split_null_reason: "No share is set aside for the highest point holders and no second random pool is described"; entries_formula_null_reason. DRAW_SYSTEMS.md WA: "Random share: not stated by WDFW."',
    'drawFacts[3]': 'WAC 220-412-080(4)(c): "four choices for all categories except the quality category for deer and elk will allow two choices"; (4)(b) "only one application ... for each category" (RULES_SHEET.md 4.4).',
    'drawFacts[4]': 'RULES_SHEET.md 3.1, booklet p.19 (PDF 21): "8 - Deer & Elk", "2 - Goat, Moose, & Bighorn Sheep", "4 - Turkey"; planner.json party_rule: "The points accumulated by each hunter in the group are averaged and applied to the group application."',
    'drawFacts[5]': 'DRAW_SYSTEMS.md WA "Nonresident limits: none found in WDFW\'s booklet or rule chapters"; RULES_SHEET.md 5.1 (one permit number per hunt) and 5.4 ($152.30 vs $9.61 or $18.72 quality).',
    'drawFacts[6]': 'WAC 220-412-080(2)(a) (RULES_SHEET.md 8.2-8.4); booklet p.16 (PDF 18): "The \u201cOnce in a Lifetime Harvest" restriction is waived for auction and raffle hunts." (RULES_SHEET.md 8.6)',
    'strategyNotes[0]': '26WAHD_LR2.pdf p.20: "Points accumulate within each species category... When selected, a hunter\'s points for that category resets to zero."',
    'strategyNotes[1]': 'planner.json point_systems WA-SPECIAL-PERMIT-DEER buy_without_applying: "Point Saver option ... at the price of the application: $9.61 resident, $152.30 nonresident" (draw WA-SPECIAL-POINTS-2026).',
    'strategyNotes[2]': 'RULES_SHEET.md 1.4, booklet: "You may return your permit up to two weeks before the season opens to have your points restored."; WAC 220-412-080 (h).',
    'strategyNotes[3]': 'WAC 220-412-080(2)(b): "Applicants for all mountain goat, moose, and/or bighorn sheep special hunting season permits must have either successfully completed hunter education prior to submitting an application, or have a birth date prior to January 1, 1972." (RULES_SHEET.md 8.4)',
    'strategyNotes[4]': 'STATUS.md item 5: every general season "says which licence it needs ... that residents and nonresidents may both buy it"; hunts.json season_type "general" (deer, elk, black bear, cougar lines).',
    residencyNote: 'RULES_SHEET.md 5.4 booklet definition: "maintained a permanent place of abode within this state for at least 90 days immediately preceding an application for a WDFW license ... not licensed to hunt or fish as a resident in another state"; RCW 77.08.075 (11.2). Same drawings: RULES_SHEET.md 5.1-5.2.',
    gaps: 'STATUS.md "Not settled" items 1-3; planner.json gaps[0], [1], [9]; draws.json WA-MULTI-SEASON-2027 points_system ("how it is used is not printed"); WAC 220-412-090(1)(d) "randomly drawn".',
  },
};
