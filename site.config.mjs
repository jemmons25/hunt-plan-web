// Central site settings. Change these in ONE place.
// When a custom domain is connected, update SITE_URL and rebuild — nothing else
// in the codebase hardcodes the domain.

export const SITE = {
  name: 'HuntPlan',
  tagline: 'Draw Smarter. Scout Harder. Hunt More.',
  url: process.env.SITE_URL || 'https://hunt-plan.pages.dev',
  description:
    'Western HuntPlan: hunts, draw deadlines, point systems and rules for the western states from each wildlife agency’s own records, a 20-year western planner, and OR HuntPlan, the Oregon draw-odds app.',

  // Contact details shown on Support, Privacy, Terms and Delete Account pages.
  // This is the privacy and support contact printed in the shipped OR HuntPlan privacy
  // policy (app repo tooling/pc_build/site/privacy.html), which the apps and store
  // listings link to. Use an inbox you actually monitor: Apple and Google reviewers check it.
  supportEmail: process.env.SUPPORT_EMAIL || 'jemmons.je@gmail.com',

  // Legal entity that operates HuntPlan (used in Privacy Policy and Terms).
  legalEntity: process.env.LEGAL_ENTITY || 'HuntPlan',
  // Developer / publisher line exactly as the shipped OR HuntPlan privacy policy prints it.
  publisher: process.env.PUBLISHER || 'Jemmons25 / Joe Emmons',
  governingState: process.env.GOVERNING_STATE || 'Oregon',

  // Dates shown on legal pages. Update whenever the policy text changes.
  // Effective date = the OR HuntPlan policy's effective date (July 28, 2026); revised when
  // the app policy and the website policy were merged into one page.
  policyEffectiveDate: 'July 28, 2026',
  policyRevisedDate: 'December 23, 2026',
  privacyRevisedDate: 'December 29, 2026',  // the Privacy Policy's own date; the line above is the Terms'

  // Build/version label shown in the footer.
  version: process.env.CF_PAGES_COMMIT_SHA ? process.env.CF_PAGES_COMMIT_SHA.slice(0, 7) : 'dev',
};

// Which features are free vs. part of a paid plan. Keep configurable (spec §97).
// Mirrors the apps' own Pro line (docs/APP-DATA.md "Gating in the apps").
export const ACCESS = {
  public: [
    'Hunt Finder cards: hunt number, name, odds label for your points and residency, bag, season, weapon, tags',
    'Three full hunt pages every 12 hours in the apps',
    'The Guide: draw steps, guide topics, words you will see, weapon guide',
    'State overviews, official sources and data status on this website',
    'Every western state on this website: hunts, seasons, tags, draw deadlines, fees, point rules, regulations and glossary',
    'The Western planner: points in every state, deadlines, costs and same-year rules',
  ],
  paid: [
    'My Hunt Plan: multi-year application strategy',
    'Hunters and party planning',
    'Draw applications with second-choice odds',
    'All Hunts with full odds tables and history',
    'Premium Hunts (Oregon)',
    'Saved and target hunts',
    'Tools and research: maps, TMA library, access permits, seed calculator (Oregon)',
    'Other western states, with the all-states access (no price yet): draw odds at your points, earlier years’ results, harvest success and the planner’s draw chances',
  ],
};
