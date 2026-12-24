// Nevada state profile for the HuntPlan website.
// Built from /home/user/app-latest (ORHUNTPLAN multi-state): state-data/nv/STATUS.md,
// state-data/_shared/DRAW_SYSTEMS.md (NV section and summary row), state-data/nv/app/draws.json,
// state-data/nv/app/hunts.json, planner-data/nv/planner.json, state-data/nv/sources/source_record.json,
// state-data/nv/inventory/RULES_SHEET.md and DRAW_CALENDAR.md. Nothing here is estimated.

export default {
  slug: 'nevada',
  name: 'Nevada',
  abbr: 'NV',
  status: 'available',
  // Hunts (seasons and quotas) are the 2026 Commission Regulations; draw odds are NDOW's 2025 Main Draw tables.
  dataYear: 2026,
  agency: 'Nevada Department of Wildlife',
  agencyShort: 'NDOW',
  agencyUrl: 'https://www.ndow.org/',
  pointSystem: 'Bonus points (squared, plus one)',
  hasPoints: true,
  // Big game first, as hunts.json spells them; wild turkey is the one small game draw with its own bonus points.
  species: [
    'mule deer',
    'elk',
    'pronghorn',
    'desert bighorn sheep',
    'california bighorn sheep',
    'rocky mountain bighorn sheep',
    'mountain goat',
    'moose',
    'black bear',
    'mountain lion',
    'wild turkey',
  ],
  app: { name: null, platforms: [], released: false },
  summary:
    'Nevada uses bonus points that are squared: each point you hold is squared and one is added, and that is how many random draw numbers your application gets. Tags go out from the lowest draw number up, with no share set aside for the people with the most points, so more points raise your chances but never guarantee a tag. Residents and nonresidents have separate quotas for each hunt, set at about 90% resident and 10% nonresident.',
  drawFacts: [
    ['Draw type', 'Weighted random draw: applications are ranked by their lowest draw number and tags are awarded from the lowest number up'],
    ['Points', 'Bonus points, kept per hunt category (antlered mule deer, antlerless elk, spike elk and so on). Points squared, plus one, is the number of draw numbers you get'],
    ['How tags are split', 'No top-point share: every tag is awarded by draw number'],
    ['Choices', 'Up to five units and seasons per species and sex class'],
    ['Nonresidents', 'Separate resident and nonresident quotas for each hunt, about 90% resident and 10% nonresident (Commission Policy 24)'],
    ['One tag per species', 'Once you draw a tag for a species, your other applications for that species become ineligible'],
    ['Waiting periods', 'After drawing: bighorn ram and mountain goat 10 open seasons, antlered elk 7, antelope horns longer than ears 3, bighorn ewe 2, moose for life'],
  ],
  strategyNotes: [
    'Points are squared, so each extra point adds more draw numbers than the last, but NDOW says even the most points do not guarantee a tag.',
    'Your points are used and reset to zero when you draw or buy a tag, including a first-come, first-served tag.',
    'Apply, or buy a $10 bonus point only application, in each category at least every other year: points are forfeited after two years in a row without applying when a season is open.',
    'Drawing a Silver State tag does not reset your bonus points for that category.',
    'Nonresidents who apply for the guided mule deer draw may not apply for a nonresident deer tag in the main draw the same year.',
  ],
  unitTerm: { singular: 'unit', plural: 'units' },
  huntKinds: {
    controlled: 'Tag hunt (main draw, specialty drawing, raffle or auction)',
    general: 'Over-the-counter tag (mountain lion) or licence-only small game season',
  },
  residencyNote:
    'NDOW publishes a separate resident and nonresident quota for each hunt, and each Nevada hunt number is for one residency only (for example Hunt 2151 residents, Hunt 2251 nonresidents).',
  gaps: [
    'NDOW has not posted its 2026 draw tables yet, so the draw odds shown are from the 2025 Main Draw.',
    'NDOW prints how many applied and how many drew at each bonus point level, but no draw odds percent.',
    'NDOW’s draw tables print no hunt number; HuntPlan ties each table to its hunt number through the Commission’s quota regulation.',
    'NDOW posts no draw tables for elk depredation, desert bighorn 1-horn and management rams, Partnership in Wildlife, Silver State, the second draw or first-come, first-served tags.',
    'NDOW posts no draw report for wild turkey, swan or other small game draws.',
    'NDOW publishes no public-versus-private land harvest split and no total hunter-days.',
    'Mountain lion has no tag quota: tags are sold over the counter.',
    'NDOW has not posted its 2027 big game application dates yet.',
  ],
  sources: [
    {
      label: '2026-2027 Nevada Big Game Seasons, Applications & Hunting Regulations (booklet PDF)',
      url: 'https://www.eregulations.com/assets/docs/resources/NV/26NVBG_LR3.pdf',
      published: '2026-06-26',
    },
    {
      label: 'Commission Regulation 26-11: 2026-2027 Big Game Quotas',
      url: 'https://www.ndow.org/wp-content/uploads/2026/08/CR-26-11-2026-2027-Big-Game-Quota-NBWC-Approved-May-2026.pdf',
      published: '2026-05-09',
    },
    {
      label: 'NDOW 2026 Big Game Application FAQ',
      url: 'https://www.ndow.org/wp-content/uploads/2026/03/2026-Big-Game-Application-FAQ.pdf',
      published: '2026-02-03',
    },
    {
      label: 'Big game application process (eRegulations edition of the NDOW booklet)',
      url: 'https://www.eregulations.com/nevada/hunting/big-game/application-process',
      published: '2026-03-10',
    },
    {
      label: 'NDOW Apply & Buy: Hunting',
      url: 'https://www.ndow.org/apply-buy/apply-buy-hunting/',
      published: '2026-11-23',
    },
    {
      label: 'NDOW: Bonus Point Program',
      url: 'https://www.ndow.org/blog/bonus-point-program/',
      published: '2024-06-12',
    },
    {
      label: 'NDOW: Bonus Point Data (2025 draw tables)',
      url: 'https://www.ndow.org/blog/bonus-point-data/',
      published: '2026-04-28',
    },
    {
      label: '2025 Nevada Big Game Hunt Data (harvest spreadsheet)',
      url: 'https://www.ndow.org/wp-content/uploads/2026/03/2025-Nevada-Big-Game-Hunt-Data.xlsx',
      published: '2026-03-06',
    },
    {
      label: '2026-2027 Nevada Small Game Seasons and Regulations (booklet PDF)',
      url: 'https://www.eregulations.com/assets/docs/guides/26NVSG_LR.pdf',
      published: 'not stated',
    },
  ],
  cite: {
    summary:
      'DRAW_SYSTEMS.md NV: "Applications with bonus points are assigned additional random numbers by squaring the bonus point total and adding one for the current year." (ereg application-process); "there is no guarantee that a hunter will draw a tag ... just because he or she may have more bonus points than anyone else" (ndow_blog_bonus-point-program.html); "Quotas for resident and non-resident allocations are set in Commission Policy 24 at approximately 90% resident – 10% non-resident."',
    'drawFacts[0]':
      'planner.json NV-BG-BONUS how_tags_are_split, ndow_apply-buy-hunting.html: "Applications are then ranked from lowest to highest draw number. Tags are awarded beginning with the lowest draw number and continue in order until all available tags are awarded or all applications have been evaluated."',
    'drawFacts[1]':
      'planner.json NV-BG-BONUS applies_to_note ("Points are kept per hunt category (antlered mule deer, antlerless elk, spike elk and so on), not per species") and entries_formula, 2026-Big-Game-Application-FAQ.pdf p.3: "(BP²) + 1 = # of chances to receive a low draw number."',
    'drawFacts[2]': 'DRAW_SYSTEMS.md summary row NV: "No top-point share; every tag by lowest random draw number".',
    'drawFacts[3]':
      'planner.json choices_source, ereg application-process (same words 26NVBG_LR3.pdf printed p.12): "Applicants can choose up to five (5) different units and seasons per species and sex class so long as there are five (5) different hunt choices available."',
    'drawFacts[4]': 'DRAW_SYSTEMS.md NV, ereg application-process: "Quotas for resident and non-resident allocations are set in Commission Policy 24 at approximately 90% resident – 10% non-resident."',
    'drawFacts[5]': 'DRAW_SYSTEMS.md NV, ndow_apply-buy-hunting.html: "An applicant may draw only one tag per species. Once an applicant is awarded a tag for a species, all other applications for that species — regardless of type or sex — become ineligible."',
    'drawFacts[6]':
      'planner.json NV-BG-BONUS waiting_periods, table "Eligibility Waiting Periods" (ereg application-process; 26NVBG_LR3.pdf printed p.12): Bighorn Sheep Ram & PIW 10 open seasons; Mountain Goat 10; Antlered Elk & PIW 7; Antelope - Horns Longer & PIW 3; Bighorn Sheep Ewe 2; Moose "ineligible to apply in their lifetime".',
    'strategyNotes[0]':
      'entries_formula (FAQ p.3, BP² + 1) and ndow_blog_bonus-point-program.html: "there is no guarantee that a hunter will draw a tag for the unit group of his or her choice just because he or she may have more bonus points than anyone else."',
    'strategyNotes[1]':
      'planner.json NV-BG-BONUS points_lost_when: "Bonus points are used and reset to zero when an applicant is successfully awarded or purchases a tag."; NV-FCFS: "Bonus points are also not necessary in order to purchase a tag through the First Come, First Served program but will revert to zero (0) upon purchase."',
    'strategyNotes[2]':
      'planner.json NV-BG-BONUS points_lost_when: "bonus points are forfeited if an applicant fails to apply for a hunt category for two consecutive years when a season for that category is available."; buy_without_applying, ndow_blog_bonus-point-program.html: "You can also purchase bonus points without applying for a tag. This requires a non-refundable $10 application fee for each bonus point only application, and the purchase of a hunting license."',
    'strategyNotes[3]':
      'planner.json NV-SILVER-STATE points_lost_when: "If an applicant is successful in a Silver State Tag Drawing, his or her bonus point total will not revert to zero for the category of species or subspecies for which he or she applied."',
    'strategyNotes[4]': 'DRAW_SYSTEMS.md NV, leg_NAC-502.html (NAC 502.4237(2)): "May not apply for a nonresident deer tag in the main drawing in the same year."',
    unitTerm: 'hunts.json area_text holds unit numbers ("011", "012 - 014"); NDOW groups them as "unit group" (DRAW_CALENDAR.md).',
    huntKinds: 'hunts.json season_type: controlled 1,082, general 57; STATUS.md: "Lion is the only general season (tags over the counter)"; small game general seasons need "no tag: license, stamps and HIP".',
    residencyNote: 'STATUS.md App-ready round: "Each Nevada hunt number is for one residency (Hunt 2151 residents, Hunt 2251 nonresidents)".',
    gaps: 'STATUS.md section 2 "What NDOW does not publish" and Gaps; planner.json gaps; DRAW_CALENDAR / STATUS draws round ("NDOW has not posted the 2027 big game dates").',
  },
};
