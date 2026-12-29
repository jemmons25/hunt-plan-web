// /calendar/: every draw, sale, season and harvest report date of the 12 states in one month view, list and season chart.
// The page holds the filters, the words and the "what each state publishes" table; public/js/calendar.js fills it from
// /data/calendar.json (src/calendar-data.mjs). Without JavaScript the same draw dates are on /deadlines/.
import { crumbs, esc, pageHead } from './layout.mjs';
import { calendarData } from './calendar-data.mjs';
import { BIG_GAME, FAMILIES, REMINDERS, STATUS, TYPES, shortDate } from '../public/js/calendar-core.js';

let data;
const load = () => (data ??= calendarData());

const cap = (s) => s[0].toUpperCase() + s.slice(1);

function coverage(D) {
  const head = TYPES.map(([, label]) => `<th scope="col">${esc(label)}</th>`).join('');
  const rows = Object.entries(D.states).map(([slug, st]) => {
    const cells = TYPES.map(([k, label]) => {
      const c = D.coverage[slug][k];
      const count = c.n ? `<a href="/calendar/?state=${slug}&amp;type=${k}&amp;view=list&amp;past=1">${c.n.toLocaleString('en-US')} ${c.n === 1 ? 'date' : 'dates'}</a>` : '';
      const words = c.words ? `<span class="small">${count ? 'Also: ' : 'No dated record. '}${esc(c.words)}</span>` : '';
      return `<td data-label="${esc(label)}">${count || (words ? '' : '<span class="cal-none">No record</span>')}${words}</td>`;
    }).join('');
    return `<tr><th scope="row">${esc(st.name)} <span class="small">${esc(st.agency)}</span></th>${cells}</tr>`;
  }).join('\n');
  return `<div class="table-scroll" tabindex="0" role="region" aria-label="What each state publishes"><table class="table table-compact table-stack cal-cover"><thead><tr><th scope="col">State</th>${head}</tr></thead><tbody>
${rows}
</tbody></table></div>`;
}

const option = (v, l) => `<option value="${esc(v)}">${esc(l)}</option>`;

function calendarPage(D) {
  const used = new Set(D.events.flatMap((e) => e.sp).filter((s) => s !== 'all' && s !== 'big game'));
  const big = BIG_GAME.filter((g) => used.has(g));
  const years = [...new Set(D.events.map((e) => e.d.slice(0, 4)))].sort();
  const body = `${crumbs([['/', 'Home'], ['/calendar/', 'Hunting calendar']])}
${pageHead('Calendar', 'Hunting calendar', 'When to apply, buy points, check results, pay, hunt and report, in 12 states. Every date comes from the state agency. A date that isn’t out yet is listed as not released, never guessed.')}
<section class="section section-tight"><div class="wrap">
  <div class="cal" id="cal" data-src="/data/calendar.json">
  <noscript><p class="callout">The calendar needs JavaScript. Every draw date is also on <a href="/deadlines/">Draw deadlines</a>, with calendar files for each state.</p></noscript>
  <form class="cal-filters" id="cal-filters" aria-label="Filter the calendar">
    <details class="cal-pick" id="cal-states"><summary><span class="cal-lab">States</span><span class="cal-val" id="cal-states-v">All 12 states</span></summary>
      <div class="cal-pop"><div class="cal-popbar"><button type="button" class="cal-link" data-clear="state">Show all states</button></div>${Object.entries(D.states).map(([slug, s]) => `<label class="cal-check"><input type="checkbox" name="state" value="${slug}"> ${esc(s.name)}</label>`).join('')}</div></details>
    <label class="cal-sel"><span class="cal-lab">Species</span><select name="species">${option('', 'All species')}<optgroup label="Big game and turkey">${big.map((g) => option(g, cap(g))).join('')}</optgroup><optgroup label="Birds and small game">${FAMILIES.map(([k, l]) => option(k, l)).join('')}</optgroup></select></label>
    <details class="cal-pick" id="cal-types"><summary><span class="cal-lab">Kinds of date</span><span class="cal-val" id="cal-types-v">All kinds</span></summary>
      <div class="cal-pop"><div class="cal-popbar"><button type="button" class="cal-link" data-clear="type">Show all kinds</button></div>${TYPES.map(([k, l]) => `<label class="cal-check"><input type="checkbox" name="type" value="${k}"> <i class="cal-dot t-${k}" aria-hidden="true"></i>${esc(l)}</label>`).join('')}</div></details>
    <label class="cal-sel"><span class="cal-lab">Residency</span><select name="res">${option('', 'Everyone')}${option('R', 'Residents')}${option('NR', 'Nonresidents')}</select></label>
  </form>
  <div class="cal-bar">
    <div class="cal-views" role="group" aria-label="View"><button type="button" data-view="month" aria-pressed="true">Month</button><button type="button" data-view="list" aria-pressed="false">List</button><button type="button" data-view="seasons" aria-pressed="false">Seasons</button></div>
    <button type="button" class="cal-mine" id="cal-mine" aria-pressed="false">My calendar</button>
    <label class="cal-check cal-past" id="cal-past-l" hidden><input type="checkbox" id="cal-past"> Show past dates</label>
  </div>
  <p class="cal-count" id="cal-count" role="status" aria-live="polite">Loading the dates…</p>
  <div id="cal-mybox"></div>
  <div id="cal-view"></div>
  <div class="info-card cal-export" id="cal-export" hidden>
    <h2 class="h-sub">Put these dates in your own calendar</h2>
    <p id="cal-export-w"></p>
    <div class="cal-export-row"><label class="cal-sel"><span class="cal-lab">Remind me</span><select id="cal-remind">${REMINDERS.map(([n, l]) => option(String(n), l)).join('')}</select></label>
    <button type="button" class="btn btn-accent" id="cal-download">Download (.ics)</button></div>
    <p class="small">The file is made on your device and opens in Apple, Google and Outlook calendars. The reminder comes from your calendar app: HuntPlan sends no emails or alerts. If a date changes later, download the file again.</p>
  </div>
  <p class="cal-key"><span><i class="cal-line is-firm" aria-hidden="true"></i>Solid edge: confirmed</span><span><i class="cal-line is-soft" aria-hidden="true"></i>Dashed edge and a word such as “yearly” or “tentative”: check it with the agency</span></p>
  <h2 class="h-sub" id="not-released">Not released yet</h2>
  <p>The agency has not printed these dates in the records HuntPlan holds. The last deadline shown is a past date. It is not a forecast.</p>
  <div id="cal-later"><p class="cal-none">Loading…</p></div>
  </div>
  <h2 class="h-sub" id="states">What each state publishes</h2>
  <p>Counts of dates in the agency records HuntPlan holds${D.read ? `, read by ${esc(shortDate(D.read))}` : ''} (${years[0]} to ${years[years.length - 1]}). “No record” means HuntPlan holds no such date. The state may still have a deadline, so ask the agency.</p>
  <details class="dl-fold cal-coverbox"><summary>Show the table for all ${Object.keys(D.states).length} states</summary>
  ${coverage(D)}
  </details>
  <h2 class="h-sub">How sure is a date?</h2>
  <dl class="cal-sure">${Object.values(STATUS).map(([w, t]) => `<div><dt>${esc(w)}</dt><dd>${esc(t)}</dd></div>`).join('')}</dl>
  <p>Season lines join every hunt of one species in a state, so “first hunts open” is the earliest of many. Check your own hunt’s dates in the <a href="/hunts/">Hunt Explorer</a>.</p>
  <p class="cta-row"><a class="btn btn-sm btn-ghost btn-ghost-dark" href="/deadlines/">Draw deadlines, fees and sources</a> <a class="btn btn-sm btn-ghost btn-ghost-dark" href="/plan/">Application Planner</a></p>
</div></section>
<script type="module" src="/js/calendar.js"></script>`;
  return {
    path: 'calendar/',
    title: 'Hunting calendar: application, season and harvest report dates in 12 states',
    description: 'Application openings and deadlines, point purchase windows, draw results, tag sales, seasons and harvest report deadlines for 12 western states, with calendar downloads.',
    body,
    styles: ['/hunts.css', '/deadlines.css', '/calendar.css'],
  };
}

export function pages() {
  const D = load();
  return D.events.length ? [calendarPage(D)] : [];
}

/** dist/data/calendar.json, written by build.mjs. */
export function files() {
  const D = load();
  const { coverage: _, ...pub } = D; // the table is on the page
  return D.events.length ? [{ path: 'data/calendar.json', content: JSON.stringify(pub) }] : [];
}
