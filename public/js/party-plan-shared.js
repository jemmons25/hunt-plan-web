// /party-plan/shared/#<token>: a plan someone shared, to read only. The token stays after the # and goes to the server in
// the body of one request, so it is in no address the server keeps.
import { api, esc, initHeader, readJSONAttr } from './lib.js';
import { goToYear, gridHTML, moneyHTML, openForPrint, summaryText, yearHTML, yearsHTML } from './party-plan-view.js';

const root = document.getElementById('party-shared');
if (root) {
  initHeader();
  const names = Object.fromEntries(readJSONAttr(root, 'data-states', []).map((s) => [s.slug, s.name]));
  const nameOf = (s) => names[s] || s;
  let open = false;
  const show = async () => {
    const token = location.hash.slice(1);
    if (open && !/^[A-Za-z0-9_-]{20,100}$/.test(token)) return; // “Skip to content” and the like
    const r = /^[A-Za-z0-9_-]{20,100}$/.test(token) ? await api('/api/shared-plan', { method: 'POST', body: { token } }) : { ok: false, status: 404 };
    if (!r.ok) {
      root.innerHTML = r.status === 404 ? '<h2>This link doesn’t open a plan</h2><p>It may have been turned off, or part of it is missing. Ask the person who sent it for a new one.</p>' : `<h2>The plan could not be loaded</h2><p>${esc(r.error || 'Try again in a minute.')}</p>`;
      return;
    }
    const { plan } = r.data;
    open = true;
    const n = plan.people.length;
    root.innerHTML = `<h2>${esc(plan.name || `A hunting plan for ${n === 1 ? plan.people[0].name : `${n} people`}`)}</h2>
      ${plan.rows.length ? `<p class="pp-lead">${esc(summaryText(plan))}</p>${gridHTML(plan, nameOf)}<h3>What each person pays</h3>${moneyHTML(plan)}<h3>Year by year</h3>${yearsHTML(plan, (y) => yearHTML(plan, y, { nameOf }))}` : '<p>No years are planned yet.</p>'}
      <p class="small">Shared by someone in this party. It is a plan, not a promise: draws, prices and seasons change every year. Prices are what each agency charges today. Check each hunt with the agency before you apply.</p>
      <p class="pp-go"><button type="button" class="btn btn-ghost btn-ghost-dark" data-print>Print</button> <a class="btn btn-accent" href="/party-plan/">Make your own party plan</a></p>`;
    root.querySelector('[data-print]').addEventListener('click', () => window.print());
  };
  openForPrint(root);
  root.addEventListener('click', goToYear); // the link's own # stays in the address
  addEventListener('hashchange', show);
  show();
}
