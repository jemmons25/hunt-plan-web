// Colorado state profile. Every line is from Colorado Parks and Wildlife (CPW) text as quoted in
// /home/user/app-latest/state-data/_shared/DRAW_SYSTEMS.md (CO section) and
// /home/user/app-latest/state-data/co/inventory/RULES_SHEET.md, and from state-data/co/app/*.json.
// Rules described are the 2026 rules (CPW's "Until January 1, 2028" paragraphs). See `cite`.
export default {
  slug: 'colorado',
  name: 'Colorado',
  abbr: 'CO',
  status: 'available',
  dataYear: 2026,
  agency: 'Colorado Parks and Wildlife',
  agencyShort: 'CPW',
  agencyUrl: 'https://cpw.state.co.us/',
  pointSystem: 'Preference points (weighted for moose, sheep, goat)',
  hasPoints: true,
  species: [
    'elk',
    'deer',
    'pronghorn',
    'moose',
    'rocky mountain bighorn sheep',
    'desert bighorn sheep',
    'mountain goat',
    'bear',
    'mountain lion',
    'turkey',
    'small game',
    'waterfowl',
    'furbearers',
  ],
  app: { name: null, platforms: [], released: false },
  summary:
    'Colorado draws deer, elk, pronghorn and bear on preference points: the applicants with the most points go first, except on the hardest hunts, where up to 20 percent of licenses go to a random hybrid draw. Moose, Rocky Mountain bighorn sheep and mountain goat use a weighted random draw once you hold three points, and desert bighorn is a plain random draw with no points.',
  drawFacts: [
    ['Draw type', 'Primary draw on preference points for deer, elk, pronghorn and bear; weighted random draw for moose, Rocky Mountain bighorn sheep and mountain goat; random draw for desert bighorn'],
    ['How tags are split', 'Most points first. On CPW’s list of hard-to-draw hunt codes (10 or more resident points), up to 20% of licenses go to a random hybrid draw for applicants with at least 5 points'],
    ['Choices', 'One application per species, up to 4 hunt code choices. Only the first choice uses or earns points'],
    ['Nonresidents', 'Deer, elk, pronghorn, bear: up to 20% of a hunt code if it took residents 6 or more points, up to 25% if fewer. Moose, sheep, goat: no more than 10%'],
    ['Before you apply', 'Buy or hold a qualifying hunting license for the current license year before the primary or secondary draw'],
    ['Secondary draw', 'No preference points used or earned; youth ages 12–17 get priority'],
    ['Waiting periods', 'Five-year wait after a Rocky Mountain bighorn ram or a mountain goat; one antlered moose in a lifetime; desert bighorn once in a lifetime; no Rocky Mountain and desert bighorn in the same year'],
  ],
  strategyNotes: [
    'Points count only on your first choice. Second, third and fourth choices, the secondary draw, leftover and over-the-counter licenses don’t use or earn points.',
    'Points are by species, not by hunt code, unit, season or weapon, and can’t be transferred to another hunter.',
    'Drawing your first choice costs all your points for that species, regular and weighted.',
    'For moose, Rocky Mountain bighorn and mountain goat, points stop at three; after that each missed first choice adds a weighted point that improves, but does not guarantee, your random number.',
    'CPW changes the big game draw starting with the 2028 draw (half of each hunt code’s quota by preference points, half by a bonus draw), so 2026 and 2027 results describe a system that is ending.',
  ],
  unitTerm: { singular: 'GMU', plural: 'GMUs' },
  huntKinds: {
    controlled: 'Limited license (draw)',
    general: 'Over-the-counter license',
    'youth extension': 'Youth extended season',
  },
  residencyNote:
    'Residents and nonresidents apply in the same draws, but nonresidents are held to CPW’s caps (up to 20 or 25 percent of a hunt code for deer, elk, pronghorn and bear; no more than 10 percent of moose, sheep and goat licenses), and CPW prints resident and nonresident results in separate columns.',
  gaps: [
    'CPW prints no draw odds percent. Any percent shown is worked out from CPW’s own applicant and license counts and labelled that way.',
    'Second, third and fourth choice results are printed only as totals, not by point level.',
    'Harvest by antler size, harvest by residents versus nonresidents, and public-land share of harvest are not published.',
    'Bear hunter numbers are not published (CPW gives licenses sold).',
    'Harvest for hunt codes with too few survey answers is not printed, which is not the same as zero.',
    'CPW’s draw reports print only the hunt code, not its units or dates, and CPW publishes no crosswalk for codes that changed between years.',
  ],
  sources: [
    {
      label: '2026 Colorado Big Game hunting brochure',
      url: 'https://cpw.widen.net/s/5wvx7rggrd/colorado-big-game-hunting-brochure',
      published: '2026-02',
    },
    {
      label: 'Big Game Brochure Corrections',
      url: 'https://cpw.widen.net/content/p29lq58wnd/pdf/Big%20Game%20Brochure%20Corrections.pdf',
      published: '2026-03-18',
    },
    {
      label: '2026 Colorado Sheep and Goat hunting brochure',
      url: 'https://cpw.widen.net/content/z2h9subprn/pdf/Colorado-Sheep-and-Goat-brochure.pdf',
      published: '2026-02-11',
    },
    {
      label: 'Chapter W-2 Big Game (Parks and Wildlife Commission regulations)',
      url: 'https://cpw.widen.net/content/bw0r7vszga/pdf/Chapter-W-2--Big-Game-Regulations.pdf',
      published: '2026-11-04',
    },
    {
      label: '2026 Colorado Turkey hunting brochure',
      url: 'https://cpw.widen.net/content/g0ofyas5kc/pdf/Colorado-Turkey-Hunting-Brochure.pdf',
      published: '2025-12-16',
    },
    {
      label: '2026 Draw Recap Report (elk)',
      url: 'https://cpw.widen.net/content/tl5sj6pnkb/pdf/PostDrawRecapReport_ELK-26_05142026_1426.pdf',
      published: '2026-05-14',
    },
    {
      label: '2026 Draw Recap Report (deer)',
      url: 'https://cpw.widen.net/content/mirgybedih/pdf/PostDrawRecapReport_DEER-26_05112026_1505.pdf',
      published: '2026-05-11',
    },
    {
      label: 'Big game draw changes starting 2028 (CPW policy document)',
      url: 'https://cpw.widen.net/content/xpj1vx0mkp/pdf/WebsiteFINALDrawChanges.pdf',
      published: '2026-02-24',
    },
  ],
  cite: {
    summary:
      'DRAW_SYSTEMS.md CO: "Priority goes to those with the most points, except when the license quota or nonresident cap would be exceeded, and except for the hybrid draw." (big-game brochure p.19); "Hunt codes that require 10 or more resident preference points to draw ... up to 20 percent of the available licenses may be issued through a random drawing." (p.29); "For moose, Rocky Mountain bighorn sheep and mountain goat, applicants with at least three preference points will be awarded a weighted preference point ..." (p.13); "Preference points do not apply to desert bighorn sheep. The draw for desert bighorn sheep is random." (sheep-and-goat brochure p.13)',
    'drawFacts[0]':
      'DRAW_SYSTEMS.md CO "Points" quotes (big-game brochure p.19, p.13; sheep-and-goat brochure p.13); planner.json point_systems CO-PREF-DEER-ELK-PRONGHORN-BEAR, CO-WEIGHTED-*, CO-DESERT-BIGHORN-RANDOM; draws.json CO-BG-PRIMARY-2026, CO-SG-PRIMARY-2026',
    'drawFacts[1]':
      'DRAW_SYSTEMS.md CO "Split": big-game brochure p.19 and p.29 ("have at least five preference points for that species will automatically enter the hybrid draw"); RULES_SHEET.md 2.2 (Chapter W-2 #206.B.4.j.1.a, p.23)',
    'drawFacts[2]':
      'DRAW_SYSTEMS.md CO "Choices": "you may fill in up to 4 hunt code choices" (big-game brochure p.14); "Second-, third-, fourth-choice ... don’t use or generate points." (p.19)',
    'drawFacts[3]':
      'DRAW_SYSTEMS.md CO "Nonresident limits": big-game brochure p.14 (25% if fewer than six points); planner.json CO-PREF nonresident_share (20% if six or more, brochure p.14 item 1); "Nonresident hunters shall receive no more than 10% of available moose, bighorn sheep and mountain goat licenses for all hunt codes." (Chapter W-2 p.25)',
    'drawFacts[4]':
      'DRAW_SYSTEMS.md CO "Prerequisite": "All applicants must first purchase ... or hold a qualifying hunting license for the current license year before applying for either the primary or secondary draws." (big-game brochure p.14)',
    'drawFacts[5]':
      'DRAW_SYSTEMS.md CO "Secondary draw": "This draw does not use preference points, and you cannot apply for them. Youth ages 12–17 receive priority for all licenses." (big-game brochure p.14)',
    'drawFacts[6]':
      'RULES_SHEET.md 8.1-8.4: sheep-and-goat brochure p.5 items 2, 3, 4, 5 (ram five-year wait, goat five-year wait, desert bighorn "once in a lifetime", no RM and desert bighorn same year); Chapter W-2 #205.A.5.a p.11 ("The lifetime bag limit for antlered moose is one, except when taken on an auction or raffle license ...")',
    'strategyNotes[0]':
      'big-game brochure p.19: "Second-, third-, fourth-choice, over-the-counter, leftover limited licenses and the secondary draw don’t use or generate points." (DRAW_SYSTEMS.md CO)',
    'strategyNotes[1]':
      'big-game brochure p.19: "Preference points are not transferable between hunters. Points are awarded for specific species, not for hunt codes, sex, unit(s), season(s) or method of take." (DRAW_SYSTEMS.md CO)',
    'strategyNotes[2]':
      'RULES_SHEET.md 1.5: "If you are issued a first-choice license, all accumulated preference points for that species become void and return to zero." (big-game brochure p.19 item 4); "Once a hunter applies and successfully draws their first choice license, they will forfeit all of their preference points (regular and weighted)." (CPW primary-draw web page)',
    'strategyNotes[3]':
      'RULES_SHEET.md: "Hunters can only accumulate up to three points for moose, Rocky Mountain bighorn sheep and mountain goat. If you have three preference points and you fail to draw a first-choice license, you will receive weighted preference." and the divide-by-(weighted points + 1) random number rule (big-game brochure p.19 items 3-4; Chapter W-2 #206.B.4.j.1.b)',
    'strategyNotes[4]':
      'RULES_SHEET.md 6: "Beginning January 1, 2028, for the general public drawing for deer, elk, bear and pronghorn, a split draw will be used ... with half of the quota going to a preference point draw, and half going to a bonus draw." (Chapter W-2); planner.json gaps ("2022-2026 results describe the system that ends after the 2027 draw")',
    residencyNote:
      'DRAW_SYSTEMS.md CO nonresident quotes (big-game brochure p.14; Chapter W-2 p.25); STATUS.md section 0 (adult resident and adult nonresident columns of CPW’s Draw Recap Reports)',
    gaps: 'STATUS.md section 6; planner.json gaps (no odds percent; choices 2-4 as totals only; hunt code only in recaps; no crosswalk)',
    unitTerm: 'RULES_SHEET.md: "\\"GMU\\" is a game management unit."; hunts.json area_text and CPW quotes use "GMUs"',
    huntKinds:
      'hunts.json season_type values controlled/general/youth extension; CPW terms "limited license", "Over-the-counter (OTC) licenses" (big-game brochure p.13), "Youth Extended Season" (big-game brochure p.27)',
  },
};
