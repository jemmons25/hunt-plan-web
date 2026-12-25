// Rules pages (src/rules-pages.mjs).
//  /<slug>/rules/          search over dist/data/w/<slug>/rules-index.json (public agency text), loaded on first use
//  /<slug>/rules/<topic>/  "Show sections for" filter: everyone / residents / nonresidents
// The pages work without this script: every list and section is in the static HTML.

import { esc, initHeader, debounce } from './lib.js';

initHeader();

// ---- residency filter on topic pages ------------------------------------
for (const form of document.querySelectorAll('[data-rules-filter]')) {
  const recs = [...document.querySelectorAll('.rules-rec[data-res]')];
  const note = form.querySelector('.rules-filter-note');
  form.hidden = false;
  const apply = () => {
    const want = (form.querySelector('input:checked') || {}).value || 'any';
    let hidden = 0;
    for (const r of recs) {
      const res = r.dataset.res;
      const show = want === 'any' || res === 'all' || res === want;
      r.hidden = !show;
      if (!show) hidden++;
    }
    note.textContent =
      want === 'any'
        ? ''
        : `Showing ${recs.length - hidden} of ${recs.length} sections on this page: the ones for everyone plus the ones HuntPlan labelled ${want === 'R' ? 'residents' : 'nonresidents'} only.`;
  };
  form.addEventListener('change', apply);
  // The browser puts the choice back after Back or a reload. A link to a hidden section shows every section.
  addEventListener('pageshow', apply);
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    const to = a && document.getElementById(a.hash.slice(1));
    const any = form.querySelector('input[value="any"]');
    if (!to || !to.closest('.rules-rec[hidden]') || !any) return;
    any.checked = true;
    apply();
  });
}

// ---- search on the state rules page --------------------------------------
const form = document.getElementById('rules-search');
if (form) initSearch(form);

function initSearch(form) {
  const status = document.getElementById('rules-search-status');
  const list = document.getElementById('rules-search-results');
  const q = form.elements.q;
  const res = form.elements.res;
  const topic = form.elements.topic;
  const MAX = 60;
  let data = null;
  let loading = null;
  let norm = null; // lower-cased haystacks, built once

  form.hidden = false;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    run();
  });

  const load = () => {
    if (!loading) {
      status.textContent = 'Loading the rules…';
      loading = fetch(form.dataset.index, { credentials: 'same-origin' })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((j) => {
          data = j;
          norm = j.records.map((r) => `${r[2]}\n${r[4]}\n${r[5]}\n${r[6]}`.toLowerCase());
        })
        .catch(() => {
          loading = null;
          status.textContent = 'Search could not load. The topic lists below still have every section.';
        });
    }
    return loading;
  };

  // The topic <select> values are indexes into data.topics (same order as the page's topic table).
  const topicPages = () => {
    const t = topic.value === '' ? null : data.topics[Number(topic.value)];
    return t ? new Set(t.pages) : null;
  };

  const snippet = (text, words) => {
    const lower = text.toLowerCase();
    let at = -1;
    for (const w of words) {
      const i = lower.indexOf(w);
      if (i >= 0 && (at < 0 || i < at)) at = i;
    }
    const start = Math.max(0, at - 80);
    const raw = (start ? '…' : '') + text.slice(start, start + 260) + (text.length > start + 260 ? '…' : '');
    if (!words.length) return esc(raw);
    // One pass over the plain text, so a word is never marked inside a mark or an "&amp;".
    const re = new RegExp(`(${[...words].sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
    return raw.split(re).map((part, i) => (i % 2 ? `<mark>${esc(part)}</mark>` : esc(part))).join('');
  };

  async function run() {
    const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
    const want = res.value;
    // The search stays in the address, so Back from a section returns to it.
    const url = new URL(location.href);
    for (const el of [q, res, topic]) el.value && el.value !== 'any' ? url.searchParams.set(el.name, el.value) : url.searchParams.delete(el.name);
    if (url.href !== location.href) history.replaceState(null, '', url);
    if (!words.length && topic.value === '' && want === 'any') {
      list.innerHTML = '';
      status.textContent = '';
      return;
    }
    await load();
    if (!data) return;
    const pagesSet = topicPages();
    const hits = [];
    for (let i = 0; i < data.records.length; i++) {
      const r = data.records[i];
      if (want !== 'any' && r[3] !== 'all' && r[3] !== want) continue;
      if (pagesSet && !pagesSet.has(r[0])) continue;
      if (words.some((w) => !norm[i].includes(w))) continue;
      hits.push(r);
    }
    const resLabel = { all: 'Everyone', R: 'Residents only', NR: 'Nonresidents only' };
    list.innerHTML = hits
      .slice(0, MAX)
      .map(
        (r) => `<li><a href="${esc(data.pages[r[0]])}#${esc(r[1])}"><strong>${esc(r[2])}</strong></a>
<span class="small">${esc(resLabel[r[3]] || r[3])}${r[4] ? ` · ${esc(r[4])}` : ''}</span>
${r[6] ? `<p class="small">${snippet(r[6], words)}</p>` : ''}</li>`
      )
      .join('');
    status.textContent = hits.length
      ? `${hits.length.toLocaleString('en-US')} section${hits.length === 1 ? '' : 's'} found${hits.length > MAX ? `, showing the first ${MAX}. Add a word to narrow it down` : ''}.`
      : 'No sections match. Try fewer or different words.';
  }

  const later = debounce(run, 250);
  q.addEventListener('input', later);
  q.addEventListener('focus', load, { once: true });
  res.addEventListener('change', run);
  topic.addEventListener('change', run);
  const params = new URLSearchParams(location.search);
  if (params.get('q')) q.value = params.get('q');
  for (const el of [res, topic]) if ([...el.options].some((o) => o.value === params.get(el.name))) el.value = params.get(el.name);
  if (q.value || topic.value || res.value !== 'any') run();
}
