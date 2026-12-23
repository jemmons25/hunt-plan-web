// Central site settings. Change these in ONE place.
// When a custom domain is connected, update SITE_URL and rebuild — nothing else
// in the codebase hardcodes the domain.

export const SITE = {
  name: 'HuntPlan',
  tagline: 'Draw Smarter. Scout Harder. Hunt More.',
  url: process.env.SITE_URL || 'https://hunt-plan.pages.dev',
  description:
    'HuntPlan turns western hunting draw information into a real application strategy — what to apply for, what you can realistically draw, and how to plan the next five years.',

  // Contact details shown on Support, Privacy, Terms and Delete Account pages.
  // Use an inbox you actually monitor: Google Play and Apple reviewers check it.
  supportEmail: process.env.SUPPORT_EMAIL || 'support@huntplan.app',

  // Legal entity that operates HuntPlan (used in Privacy Policy and Terms).
  legalEntity: process.env.LEGAL_ENTITY || 'HuntPlan',
  governingState: process.env.GOVERNING_STATE || 'Oregon',

  // Dates shown on legal pages. Update whenever the policy text changes.
  policyEffectiveDate: 'November 11, 2026',
  policyRevisedDate: 'November 11, 2026',

  // Build/version label shown in the footer.
  version: process.env.CF_PAGES_COMMIT_SHA ? process.env.CF_PAGES_COMMIT_SHA.slice(0, 7) : 'dev',
};

// Which features are public vs. part of a paid plan. Keep configurable (spec §97).
export const ACCESS = {
  public: ['Homepage', 'State overviews', 'Official sources', 'Compliance & support', 'Pricing', 'Planning education'],
  paid: ['Full hunt data by hunt code', 'Draw odds history', 'Strategy recommendations', 'Saved hunts', 'Hunt comparison', 'Five-Year Planner', 'Maps & unit tools'],
};
