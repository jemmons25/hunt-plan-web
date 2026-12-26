// "Get Yours": where a hunter looks up the points they hold, state by state. Shown beside every box that asks for points.
// Each address is the agency's own account page; the note says where the agency gives it (checked 2026-12-26).
// Import-free: the page builder uses it too. States without points (Alaska, Idaho, New Mexico) have no entry.
const LINKS = {
  oregon: { st: 'OR', name: 'Oregon', url: 'https://odfw.huntfishoregon.com/login' }, // myodfw.com/articles/how-check-and-earn-preference-points
  arizona: { st: 'AZ', name: 'Arizona', url: 'https://accounts.azgfd.com/' }, // azgfd.com big game draw page: "the only source for … viewing bonus points"
  california: { st: 'CA', name: 'California', url: 'https://www.licenses.wildlife.ca.gov/internetsales/' }, // wildlife.ca.gov/Licensing/Online-Sales: "Lookup drawing results, preference points…"
  colorado: { st: 'CO', name: 'Colorado', url: 'https://www.cpwshop.com/home.page' }, // cpw.state.co.us primary draw page: "Check your preference points on CPWShop.com"
  montana: { st: 'MT', name: 'Montana', url: 'https://myfwp.mt.gov/fwpExtPortal/login/login.jsp' }, // MyFWP FAQ: view "bonus points, preference points"
  nevada: { st: 'NV', name: 'Nevada', url: 'https://www.ndowlicensing.com/' }, // NDOW big game booklet, application step 3: "check your bonus points"
  utah: { st: 'UT', name: 'Utah', url: 'https://www.utahdraws.com/' }, // wildlife.utah.gov/licenses/points: "View my drawing history and points"
  washington: { st: 'WA', name: 'Washington', url: 'https://fishhunt.dfw.wa.gov/login' }, // WDFW's special hunt account. WDFW prints no line saying where the point total shows.
  wyoming: { st: 'WY', name: 'Wyoming', url: 'https://wgfapps.wyo.gov/Dashboard/Dashboard.aspx' }, // wgfd.wyo.gov preference points page: "View Your Preference Points"
};
export const POINTS_LINKS = Object.freeze(LINKS);

/** The state's entry by slug ("oregon") or postal code ("OR"), or null. */
export const pointsLink = (state) => (Object.hasOwn(LINKS, String(state)) ? LINKS[state] : Object.values(LINKS).find((x) => x.st === state) || null);

/** The small link for one state's points box; '' for a state without points. Opens beside the form being filled in. */
export function getYours(state) {
  const x = pointsLink(state);
  return x ? `<a class="get-yours" href="${x.url}" target="_blank" rel="noopener">Get Yours<span class="visually-hidden">: look up your ${x.name} points (opens a new tab)</span></a>` : '';
}

/** For one box that covers several states: the state's own link when one state with points is picked, else My Points, which has them all. */
export function getYoursFor(slugs = []) {
  const withPoints = slugs.filter(pointsLink);
  return withPoints.length === 1 ? getYours(withPoints[0]) : '<a class="get-yours" href="/points/">Get Yours<span class="visually-hidden">: look up your points in each state</span></a>';
}
