// /budget/ (src/compare-pages.mjs): the full application budget. Everything is in budget-view.js.
import { initBudgetPage } from './budget-view.js';

const root = document.getElementById('budget');
if (root) initBudgetPage(root).catch(() => { root.innerHTML = '<p class="callout">The budget could not be loaded. Reload the page to try again.</p>'; });
