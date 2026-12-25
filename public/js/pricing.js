// Pricing & Plans — mounts on #plans (data-src="/api/offerings", optional data-states).
// Shows only real offerings from RevenueCat. configured:false / no plans / API error →
// the static "Price announced at launch" content already in the page stays.

import { api, esc, getMe, initHeader, statesFrom, titleCase, isNum } from './lib.js';

const root = document.getElementById('plans');
if (root) init(root);

const PERIOD = {
  P1W: ['week', 'weekly'], P1M: ['month', 'monthly'], P3M: ['3 months', 'every 3 months'], P6M: ['6 months', 'every 6 months'], P1Y: ['year', 'yearly'],
  week: ['week', 'weekly'], weekly: ['week', 'weekly'], month: ['month', 'monthly'], monthly: ['month', 'monthly'],
  year: ['year', 'yearly'], yearly: ['year', 'yearly'], annual: ['year', 'yearly'], annually: ['year', 'yearly'],
};

async function init(root) {
  initHeader();
  const states = statesFrom(root);
  const name = (slug) => (states.find((s) => s.slug === slug) || {}).name || titleCase(slug);
  const src = root.getAttribute('data-src') || '/api/offerings';
  const [r, me] = await Promise.all([api(src), getMe()]);
  if (!r.ok || !r.data || r.data.configured === false) return; // keep static content
  const plans = (Array.isArray(r.data.plans) ? r.data.plans : []).filter((p) => p && p.id && p.title && (p.price !== null && p.price !== undefined && p.price !== ''));
  if (!plans.length) return;

  const want = new URLSearchParams(location.search).get('state');
  const current = me && me.access && me.access.plan;
  // The western states' access is in access.western; access.states calls them coming-soon.
  const included = me && me.access ? { ...(me.access.states || {}), ...(me.access.western || {}) } : {};

  const priceText = (p) => (isNum(p.price) ? p.price.toLocaleString('en-US', { style: 'currency', currency: p.currency || 'USD' }) : String(p.price));
  const per = (p) => PERIOD[p.period] || (p.period ? [String(p.period), String(p.period)] : null);
  const pickN = (p) => (p.states && typeof p.states === 'object' && !Array.isArray(p.states) && Number.isInteger(p.states.pick) ? p.states.pick : 0);
  const statesText = (p) => (p.states === 'all' ? `All HuntPlan states (${states.map((s) => s.name).join(', ')}, plus states added later)` : pickN(p) ? `Any ${pickN(p)} states you choose (pick them on your Account page after buying; change them for 7 days after buying and after each renewal)` : (Array.isArray(p.states) ? p.states.map(name).join(', ') : 'See plan details'));

  root.classList.add('plans', 'hp-plans');
  root.setAttribute('aria-live', 'polite');
  root.innerHTML = plans.map((p) => {
    const period = per(p);
    const featured = want && (p.states === 'all' || pickN(p) > 0 || (Array.isArray(p.states) && p.states.includes(want)));
    const isCurrent = current && (current === p.id || current === p.title);
    const covers = p.states === 'all' ? states.map((s) => s.slug) : Array.isArray(p.states) ? p.states : [];
    const allIncluded = covers.length > 0 && covers.every((s) => included[s] === 'included');
    let cta;
    if (isCurrent || allIncluded) cta = '<p class="hp-current"><strong>✓ Included in your access.</strong> <a href="/account/#my-access">View My Access</a></p>';
    else if (p.purchaseUrl) cta = `<a class="btn btn-accent" href="${esc(p.purchaseUrl)}">Subscribe — ${esc(priceText(p))}${period ? `/${esc(period[0])}` : ''}</a>`;
    else if (!me) cta = `<a class="btn btn-accent" href="/account/?tab=signup&amp;next=${encodeURIComponent('/pricing/')}">Create an account to subscribe</a><p class="small">Subscriptions are purchased in the HuntPlan app with the same account; access appears here automatically.</p>`;
    else cta = '<a class="btn btn-accent" href="/apps/">Subscribe in the HuntPlan app</a><p class="small">Sign in to the app with this account; your access appears on the website automatically.</p>';
    return `<article class="plan${featured ? ' plan-featured' : ''}" aria-labelledby="plan-${esc(p.id)}">
      <h3 id="plan-${esc(p.id)}">${esc(p.title)}</h3>
      <p class="price">${esc(priceText(p))}${period ? ` <span class="hp-per">per ${esc(period[0])}</span>` : ''}</p>
      <dl class="hp-facts hp-disclosure">
        <div><dt>Plan</dt><dd>${esc(p.title)}</dd></div>
        <div><dt>Price</dt><dd>${esc(priceText(p))}${p.priceNote ? ` (${esc(p.priceNote)})` : ''}, plus any applicable tax</dd></div>
        <div><dt>Billing period</dt><dd>${period ? `Billed ${esc(period[1])}` : 'Shown at checkout before you pay'}</dd></div>
        <div><dt>Access</dt><dd>${esc(statesText(p))}: hunt data, draw odds history, strategy and the Five-Year Planner for included states</dd></div>
        <div><dt>Renewal</dt><dd>Renews automatically${period ? ` every ${esc(period[0])}` : ''} at the same price until you cancel. Cancel at least 24 hours before renewal to avoid the next charge.</dd></div>
        <div><dt>Manage or cancel</dt><dd>In the App Store or Google Play where you subscribed, or see <a href="/billing-help/">Subscription &amp; billing help</a>. Deleting the app or your account does not cancel a subscription.</dd></div>
      </dl>
      ${cta}
      <p class="small">By subscribing you agree to the <a href="/terms/">Terms of Use</a>. See the <a href="/privacy/">Privacy Policy</a>.</p>
    </article>`;
  }).join('');
}
