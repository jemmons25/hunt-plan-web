// The home page's hunt map: picking a species or a month recounts and recolors the states. The counts are in the
// page (data-counts, built by src/charts-home.mjs from the Hunt Finder's own rows); nothing is fetched. Without
// this script the map shows every hunt and the form still opens the Hunt Finder.

/** Index of the "no season dates" count in a state's row: [total, Jan … Dec, undated]. */
export const UNDATED = 13;

/** Shade 0 to 5: none, then under 10%, 30%, 50% and 75% of the largest state, then the rest. */
export const mapStep = (v, max) => (!v ? 0 : 1 + [0.1, 0.3, 0.5, 0.75].filter((c) => v / max >= c).length);

/** The picked view: { rows: [{ slug, n, step }], total, undated }. `month` is '' or 1–12. */
export function mapView(counts, species, month) {
  const m = Number(month) || 0;
  const rows = Object.entries(counts[species] || {}).map(([slug, c]) => ({ slug, n: c[m], undated: c[UNDATED] }));
  const max = Math.max(1, ...rows.map((r) => r.n));
  return {
    rows: rows.map((r) => ({ slug: r.slug, n: r.n, step: mapStep(r.n, max) })),
    total: rows.reduce((t, r) => t + r.n, 0),
    undated: m ? rows.reduce((t, r) => t + r.undated, 0) : 0,
  };
}

/** The Hunt Finder address for a view (its own URL filters: states, species, months). */
export function finderHref({ slug = '', species = '', month = '' } = {}) {
  const q = new URLSearchParams();
  if (slug) q.set('states', slug);
  if (species) q.set('species', species);
  if (month) q.set('months', month);
  if (String(q)) q.set('youth', 'all'); // the map counts youth hunts too
  return `/hunts/${String(q) ? `?${q}` : ''}`;
}

function start(form) {
  const counts = JSON.parse(form.dataset.counts);
  const $ = (s) => form.querySelector(s);
  const picked = (name) => $(`input[name="${name}"]:checked`).value;
  const fmt = (n) => n.toLocaleString('en-US');
  const total = $('.wm-total');

  function draw() {
    const species = picked('species');
    const month = picked('months');
    const v = mapView(counts, species, month);
    for (const r of v.rows) {
      const a = $(`[data-slug="${r.slug}"]`);
      a.setAttribute('class', a.getAttribute('class').replace(/\bq\d\b/, `q${r.step}`));
      a.querySelector('.wm-n').textContent = fmt(r.n);
      a.setAttribute('aria-label', `${a.querySelector('text').textContent} ${fmt(r.n)} ${r.n === 1 ? 'hunt' : 'hunts'}, ${a.dataset.name}`);
      a.setAttribute('href', species || month ? finderHref({ slug: r.slug, species, month }) : `/${r.slug}/`);
    }
    total.textContent = fmt(v.total);
    $('.wm-month-name').textContent = month ? $('input[name="months"]:checked').closest('label').title : 'any month';
    $('.wm-undated').textContent = v.undated ? ` ${fmt(v.undated)} more ${v.undated === 1 ? 'has' : 'have'} no season dates the map can read.` : '';
  }

  // Play: step through the hunting year, July to June, one month at a time.
  const months = [...form.querySelectorAll('input[name="months"]')];
  const play = document.createElement('button');
  play.type = 'button';
  play.className = 'wm-play';
  let timer = 0;
  const label = () => (play.textContent = timer ? 'Stop' : 'Play the season');
  function stop() {
    clearInterval(timer);
    timer = 0;
    total.removeAttribute('aria-live');
    label();
  }
  function step() {
    const i = months.findIndex((x) => x.checked);
    months[(i + 1) % months.length].checked = true;
    draw();
    if (i + 1 === months.length) stop(); // back at "Any"
  }
  play.addEventListener('click', () => {
    if (timer) return stop();
    total.setAttribute('aria-live', 'off');
    months[0].checked = true;
    timer = setInterval(step, 1000);
    label();
    step();
  });
  label();
  $('.wm-when').append(play);

  form.addEventListener('change', () => {
    if (timer) stop();
    draw();
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    // The button counts every state on the map, so the Hunt Finder opens with all of them (it starts with two).
    const slug = mapView(counts, '', '').rows.map((r) => r.slug).join(',');
    location.assign(finderHref({ slug, species: picked('species'), month: picked('months') }));
  });
  addEventListener('pageshow', draw); // the browser may bring back an earlier pick
  draw();
}

if (typeof document !== 'undefined') {
  const form = document.getElementById('west-map');
  if (form) start(form);
}
