// /link/ — "Use my Pro on the website" (docs/APP-LINK.md). The app opens
//   https://<site>/link/#rc=<RevenueCat app user ID>&s=<state>
// The ID travels in the URL fragment, which browsers never send to the server or in a Referer. /js/link.js reads it,
// removes it from the address bar at once, and links the app purchase to the signed-in website account
// (POST /api/link-app). Not for search engines (noindex).

import { STATES } from './states.mjs';
import { esc, pageHead } from './layout.mjs';

export function pages() {
  const apps = STATES.filter((s) => s.app && s.app.released && s.status === 'available').map((s) => ({ slug: s.slug, abbr: s.abbr, name: s.name, app: s.app.name }));
  const appNames = apps.map((a) => a.app).join(' or ') || 'HuntPlan';
  return [
    {
      path: 'link/',
      title: 'Use your app subscription on the website',
      description: 'Link your HuntPlan app subscription to your HuntPlan website account.',
      noindex: true,
      body: `${pageHead('Account', 'Use your app subscription on the website', `Already subscribed in ${esc(appNames)}? Link it to a free HuntPlan website account and the same state is unlocked here — no second subscription.`)}
<section class="section"><div class="wrap narrow">
  <div id="link-app" data-apps='${esc(JSON.stringify(apps))}' aria-live="polite">
    <div class="empty-state">
      <h2>Linking needs JavaScript</h2>
      <p>Turn on JavaScript in your browser, then open the link from the app again.</p>
    </div>
  </div>
  <h2 class="h-sub">How it works</h2>
  <ul class="checks">
    <li>In the app, tap <strong>Use my Pro on the website</strong> (needs an app version with that button). This page opens with a one-time code that identifies your app purchase.</li>
    <li>Sign in to your HuntPlan website account, or create one. The app itself still doesn’t need an account.</li>
    <li>HuntPlan checks with our subscription provider that the purchase is active, then unlocks that state on your account. Renewals carry over automatically.</li>
  </ul>
  <p class="small">Your subscription stays with Apple or Google: manage or cancel it there. You can unlink an app any time under <a href="/account/#apps">Account → Apps linked</a>. See the <a href="/privacy/">Privacy Policy</a> and <a href="/billing-help/">Subscription &amp; billing help</a>.</p>
</div></section>
<link rel="stylesheet" href="/app.css">
<script type="module" src="/js/link.js"></script>`,
    },
  ];
}
