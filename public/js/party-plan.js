// /party-plan/ (src/party-plan-pages.mjs, docs/PARTY-PLAN.md): one 20-year plan for everyone who hunts together.
// The people, homes and points are My Points' own; hunts, prices and Pro figures load as on /start/. party-years.js makes
// the plan, party-plan-view.js draws it, party-plan-store.js keeps it. A saved plan holds hunts and prices only: points
// and last draws are worked out again each time it opens, with every hunt left where it is.
import { esc, fmtDate, fmtNum, initHeader, readJSONAttr, signInHref } from './lib.js';
import { BIG_GAME_GROUPS, emptyFilters } from './finder-core.js';
import { createHunterStore } from './finder-hunter.js';
import { pointsFor } from './finder-fit.js';
import { todayIso } from './my-hunter-ui.js';
import { loadPartyRules, setPerson } from './people-ui.js';
import { dollars } from './costs.js';
import { hrefOf, loadCosts, loadState, searchCtx } from './search-data.js';
import { SEXES, animalOf, candidates, emptyWants } from './start-picks.js';
import { ruleFor, sortHunts } from './start-core.js';
import { balanceOf } from './start-years.js';
import { YEARS, choices, planParty } from './party-years.js';
import { PLAN_VERSION, cleanPlan, pastOf, planStart, resultOf, trimPlan, withResult } from './party-plan-core.js';
import { firstYear, partyTodo, pointLabel, registers, todoHTML, todoICS, todoText } from './party-todo.js';
import { buyWords, goToYear, gridHTML, huntOf, moneyHTML, namesText, openForPrint, summaryText, yearHTML, yearsHTML } from './party-plan-view.js';
import { openPlan } from './party-plan-store.js';

const root = document.getElementById('party-plan');
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n, one, many = `${one}s`) => `${fmtNum(n)} ${n === 1 ? one : many}`;
const EVERY = { 1: 'Every year', 2: 'Every 2 years', 3: 'Every 3 years', 5: 'Every 5 years' };
const WEAPONS = { rifle: 'Rifle or any legal weapon', archery: 'Bow', muzzleloader: 'Muzzleloader' };
const RESULT = { drew: 'Drew the tag', bought: 'Bought the tag', not: 'Did not draw', points: 'Bought points only', skipped: 'Didn’t apply' };

if (root) init();

async function init() {
  initHeader();
  const states = readJSONAttr(root, 'data-states', []);
  const bySlug = Object.fromEntries(states.map((s) => [s.slug, s]));
  const slugOf = Object.fromEntries(states.map((s) => [s.abbr, s.slug]));
  const nameOf = (s) => (bySlug[s] ? bySlug[s].name : s);
  const today = todayIso();
  const base = firstYear(today);
  let first = base; // the first year still to plan: planStart()
  const thisYear = Number(today.slice(0, 4));
  const hunters = createHunterStore();
  const [store] = await Promise.all([openPlan(), hunters.account().catch(() => null)]);
  const profile = () => hunters.profile() || {};
  const everyone = () => (Array.isArray(profile().hunters) ? profile().hunters : []).filter((h) => h && h.id).map((h, i) => ({ ...h, name: h.name || `Hunter ${i + 1}` }));

  const loaded = new Map();
  const docs = new Map();
  let climb = null;
  let table = null;
  let party = null; // { doc: party rules, E }
  let calendar; // /data/calendar.json, or null
  let doc = store.plan();
  let live = null; // planParty()'s answer for the plan shown, or null while it is worked out
  let crew = []; // its people
  let busy = false;
  let swap = null; // { year, id, list }
  let editing = !doc;
  first = planStart(doc, base);
  hunters.carry();

  root.innerHTML = '<div class="pp-clash" role="alert"></div><div class="pp-top" aria-live="polite"></div><section class="pp-set" aria-labelledby="pp-set-h"></section><div class="pp-out"></div>';
  const [clash, top, setEl, out] = ['.pp-clash', '.pp-top', '.pp-set', '.pp-out'].map((q) => root.querySelector(q));
  /** A choice the hunter has to make: it stays in sight until it is made. */
  const stick = (html) => { clash.innerHTML = html ? `<p class="hf-notice hf-notice-error">${html}</p>` : ''; };
  const say = (html, kind = '') => { top.innerHTML = html ? `<p class="hf-notice${kind ? ` hf-notice-${kind}` : ''}">${html}</p>` : ''; };

  /* ---------------------------------------------------------- the setup -- */

  const defaults = () => {
    const prefs = profile().preferences || {};
    return {
      every: 1, apart: 'own', bag: '', weapons: [], budget: Number.isInteger(prefs.budget_per_year) && prefs.budget_per_year > 0 ? prefs.budget_per_year : null,
      states: states.filter((s) => ((prefs.travel || {}).states || []).includes(s.abbr)).map((s) => s.slug), species: (prefs.species || []).filter((g) => BIG_GAME_GROUPS.includes(g)),
    };
  };
  const pointsOf = (h) => Object.values(h.points || {}).reduce((n, sys) => n + Object.values(sys || {}).reduce((m, v) => m + (typeof v === 'number' ? 1 : Object.values(v || {}).filter((x) => typeof x === 'number').length), 0), 0);

  function drawSetup() {
    const all = everyone();
    const set = doc ? doc.set : defaults();
    if (!all.length) {
      setEl.innerHTML = `<h2 id="pp-set-h">Who hunts with you?</h2><p>First, add each person and their home state on My Points. Points can wait. Then come back here.</p><p class="pp-go"><a class="btn btn-accent" href="/points/#people">Add your people</a></p>`;
      return;
    }
    if (!editing && doc) {
      const who = doc.people.map((p) => p.name);
      setEl.innerHTML = `<div class="pp-said"><h2 id="pp-set-h">${esc(doc.name || `Plan for ${namesText(who)}`)}</h2><p class="small">${esc([set.states.length ? set.states.map(nameOf).join(', ') : 'All 12 states', set.species.length ? set.species.map(cap).join(', ') : 'All big game', `${who.length > 1 ? 'Together' : 'Hunting'} ${EVERY[set.every] ? EVERY[set.every].toLowerCase() : `every ${set.every} years`}`, set.weapons.length ? set.weapons.map((v) => WEAPONS[v]).join(', ') : '', set.budget ? `Up to ${dollars(set.budget)} each a year` : 'No spending limit'].filter(Boolean).join('. '))}.</p><p class="pp-go"><button type="button" class="btn btn-sm hp-btn-quiet" data-do="edit">Change who, where or how much</button></p></div>`;
      return;
    }
    const was = new Map((doc ? doc.people : []).map((p) => [p.id, p]));
    const box = (name, value, label, on, sub = '', type = 'checkbox') => `<label class="st-pick"><input type="${type}" name="${name}" value="${esc(value)}"${on ? ' checked' : ''}><span><b>${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span></label>`;
    const animals = BIG_GAME_GROUPS.filter((g) => states.some((s) => s.animals.includes(g)));
    setEl.innerHTML = `<h2 id="pp-set-h" tabindex="-1">${doc ? 'Change your plan' : 'Build your party’s plan'}</h2>
    <form class="pp-form" novalidate>
      <fieldset><legend>Who is in it?</legend><ul class="pp-who">${all.map((h) => {
        const begin = was.has(h.id) && was.get(h.id).begin ? was.get(h.id).begin : '';
        const n = pointsOf(h);
        return `<li>${box('who', h.id, h.name, doc ? was.has(h.id) : true, [h.home_state ? (slugOf[h.home_state] ? nameOf(slugOf[h.home_state]) : h.home_state) : 'No home state yet', n ? `points in ${plural(n, 'box', 'boxes')}` : 'no points entered'].join(', '))}<label class="pp-begin">First year hunting<span class="visually-hidden"> for ${esc(h.name)}</span> <input type="text" inputmode="numeric" maxlength="4" name="begin-${esc(h.id)}" value="${begin}" placeholder="${first}"></label></li>`;
      }).join('')}</ul><p class="small">For a child who can’t hunt yet, type the first year they will. States set the youngest age and ask for hunter education, and the plan doesn’t check either. <a href="/youth/">Youth rules</a>. <a href="/points/#people">Add someone, or change a home state or points</a></p></fieldset>
      <fieldset><legend class="pp-often">How often do you hunt together?</legend><div class="st-grid">${Object.entries(EVERY).map(([v, t]) => box('every', v, t, Number(v) === set.every, '', 'radio')).join('')}</div></fieldset>
      <fieldset class="pp-others"><legend>And in the other years?</legend><div class="st-grid st-wide">${box('apart', 'own', 'Each person hunts on their own', set.apart !== 'rest', 'A hunt that fits that person’s points', 'radio')}${box('apart', 'rest', 'Nobody hunts', set.apart === 'rest', 'Only buy the points the plan needs', 'radio')}</div></fieldset>
      <fieldset><legend>What can each person spend in a year?</legend><label class="pp-field"><span class="visually-hidden">Dollars a year, each</span><input type="text" inputmode="numeric" name="budget" maxlength="9" value="${set.budget || ''}" placeholder="No limit"></label><p class="small">In dollars. Count licenses, applications and tags, not travel. Leave it empty for no limit.</p></fieldset>
      <fieldset><legend>What do you hunt with?</legend><p class="small">Pick none if any season is fine. Each hunt shows its weapon.</p><div class="st-grid">${Object.entries(WEAPONS).map(([v, t]) => box('weapons', v, t, set.weapons.includes(v))).join('')}</div></fieldset>
      <details class="pp-more"${set.states.length || set.species.length || set.bag ? ' open' : ''}><summary>Pick states and animals</summary>
        <fieldset><legend>States to travel to</legend><p class="small">Pick none to use all 12. The plan moves through different states, and your home state fills the years between.</p><div class="st-grid">${states.map((s) => box('states', s.slug, s.name, set.states.includes(s.slug))).join('')}</div></fieldset>
        <fieldset><legend>Animals</legend><p class="small">Pick none to use all of them.</p><div class="st-grid">${animals.map((g) => box('species', g, cap(g), set.species.includes(g))).join('')}</div></fieldset>
        <fieldset><legend>What do you want to take?</legend><div class="st-grid">${box('bag', '', 'Either', !set.bag, '', 'radio')}${Object.entries(SEXES).map(([v, t]) => box('bag', v, t, set.bag === v, '', 'radio')).join('')}</div></fieldset>
      </details>
      <p class="sr-bad st-bad" id="pp-bad" role="alert" hidden></p>
      <div class="st-go"><button type="submit" class="btn btn-accent">${doc ? 'Make the plan again' : 'Build the plan'}</button>${doc ? '<button type="button" class="hp-link-btn" data-do="cancel">Keep the plan as it is</button>' : ''}</div>
      ${doc && doc.rows.some((r) => r.locked || Object.values(r.each).some((m) => m.locked)) ? '<p class="small">Years you marked “Keep” stay where they are.</p>' : ''}
    </form>`;
    oneOrMore();
  }
  /** One person ticked: the questions about hunting together read as one hunter's. */
  function oneOrMore() {
    const form = setEl.querySelector('form');
    if (!form) return;
    const one = form.querySelectorAll('[name="who"]:checked').length === 1;
    form.querySelector('.pp-often').textContent = one ? 'How often do you want to hunt?' : 'How often do you hunt together?';
    form.querySelector('.pp-others').hidden = one;
  }

  function readSetup(form) {
    const f = new FormData(form);
    const bad = (name, message) => { const el = form.querySelector('.st-bad'); el.hidden = false; el.textContent = message; const x = form.elements.namedItem(name); const box = x && x.focus ? x : x && x[0] ? x[0] : form; box.closest('fieldset, form').append(el); if (box !== form) box.setAttribute('aria-describedby', 'pp-bad'); box.focus(); return null; };
    const picked = f.getAll('who');
    if (!picked.length) return bad('who', 'Pick at least one person.');
    const money = String(f.get('budget') || '').replace(/[$,\s]/g, '');
    if (money && (!/^\d{1,6}$/.test(money) || !Number(money))) return bad('budget', 'Type a whole number of dollars, like 1500, or leave it empty.');
    const people = [];
    for (const h of everyone().filter((x) => picked.includes(x.id))) {
      const t = String(f.get(`begin-${h.id}`) || '').trim();
      if (t && (!/^\d{4}$/.test(t) || Number(t) < 1950 || Number(t) > first + YEARS - 1)) return bad(`begin-${h.id}`, `Type a year from ${first} to ${first + YEARS - 1} for ${h.name}, or leave it empty.`);
      people.push({ id: h.id, name: h.name.slice(0, 60), home: slugOf[h.home_state] || '', begin: Number(t) > first ? Number(t) : null });
    }
    if (people.every((p) => p.begin)) return bad(`begin-${people[0].id}`, `Someone has to hunt in ${first}. Leave one box empty.`);
    form.querySelector('.st-bad').hidden = true;
    return { people, set: { every: Number(f.get('every')) || 1, apart: f.get('apart') === 'rest' ? 'rest' : 'own', states: f.getAll('states'), species: f.getAll('species'), budget: money ? Number(money) : null, bag: f.get('bag') || '', weapons: f.getAll('weapons') } };
  }

  /* ------------------------------------------------------- making a plan -- */

  /** Every state the plan uses: the ones picked and each member's own. */
  const huntsIn = (d) => d.rows.filter((r) => r.year >= first).flatMap((r) => [r.hunt && { h: r.hunt, locked: r.locked }, ...Object.values(r.each).map((m) => m.hunt && { h: m.hunt, locked: m.locked })]).filter(Boolean);
  const statesIn = (d) => { const also = [...d.people.map((p) => p.home), ...huntsIn(d).filter((x) => x.locked).map((x) => x.h.slug)]; return states.map((s) => s.slug).filter((s) => !d.set.states.length || d.set.states.includes(s) || also.includes(s)); };
  const getJson = (url) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);

  async function load(slugs) {
    await Promise.all([
      ...slugs.map(async (s) => {
        const at = loaded.get(s);
        if (!at || at.kind !== 'ok') loaded.set(s, await loadState(bySlug[s], today).catch(() => ({ slug: s, kind: 'unavailable', records: [] })));
        if (!docs.get(s)) docs.set(s, await loadCosts(s));
      }),
      climb ? null : getJson('/data/w/point-climb.json').then((t) => { climb = t; }),
      table ? null : getJson('/data/w/point-costs.json').then((t) => { table = t; }),
      party ? null : loadPartyRules().then((t) => { party = t; }),
      calendar !== undefined ? null : getJson('/data/calendar.json').then((t) => { calendar = t; }),
    ]);
    // Pro figures that didn't come are a failed load: without them the plan would be made of no-drawing hunts only.
    const failed = slugs.filter((s) => loaded.get(s).kind !== 'ok' || loaded.get(s).paidMissed || !docs.get(s));
    for (const s of failed) if (loaded.get(s).paidMissed) loaded.delete(s);
    return failed;
  }

  const sameHunt = (h, F) => h.key === F.key || (h.slug === F.slug && h.group === F.group && h.code === F.code);
  /** The people of a plan with their own hunts, points and prices, for planParty(). A kept hunt is in the list whatever was picked since. */
  let outside = new Set(); // kept hunts that what was picked since leaves out: they stay in their year and fill no other
  function people(d, all) {
    outside = new Set();
    const kept = huntsIn(d).filter((x) => all || x.locked).map((x) => x.h);
    const wide = d.set.species.length ? [...new Set([...d.set.species, ...kept.map((h) => h.group)])] : [];
    const homes = new Set(d.people.map((p) => p.home));
    const asked = (F) => (!d.set.species.length || d.set.species.includes(F.group)) && (!d.set.weapons.length || !F.weapons.length || F.weapons.some((w) => d.set.weapons.includes(w))) && (!d.set.states.length || d.set.states.includes(F.slug) || homes.has(F.slug));
    const slugs = statesIn(d);
    const mine = new Map(slugs.map((s) => [s, loaded.get(s)]));
    const memo = new Map();
    const models = new Map();
    const now = new Map(everyone().map((h) => [h.id, h]));
    return d.people.filter((p) => now.has(p.id)).map((p) => {
      const h = now.get(p.id);
      const st = h.nonresident_alien ? '' : h.home_state || '';
      const home = slugOf[st] || '';
      const residency = (slug) => (slug === home ? 'resident' : 'nonresident');
      if (!models.has(home)) models.set(home, sortHunts({ loaded: mine, docs, table, species: wide, residency, today }));
      const model = models.get(home);
      const who = hunters.read(p.id);
      const f = { ...emptyFilters(), home: st, res: 'nonresident', held: who.held, pts: who.pts || '0' };
      const ctx = searchCtx({ f, today, loaded: mine, fees: docs, units: new Set(), abbrOf: (s) => bySlug[s].abbr, memo });
      const rows = candidates(model, { fit: ctx.fit, paid: ctx.paid, held: (F) => pointsFor(F, { held: who.held, pts: who.pts }, residency(F.slug)), cost: model.costOf })
        .filter((r) => { if (asked(r.F)) return true; const k = kept.some((h) => sameHunt(h, r.F)); if (k) outside.add(r.F.key); return k; });
      return { id: p.id, name: p.name, home, begin: Math.max(0, (p.begin || first) - first), budget: d.set.budget, member: h, rows, linesOf: (F, r) => (model.costOf(F, r) || {}).lines, empty: !Object.keys(who.held).length && !who.pts };
    });
  }

  const buyOf = (plans) => {
    const seen = new Set();
    return plans.map((p) => { return { slug: p.slug, group: p.group, label: pointLabel(p).slice(0, 120) }; })
      .sort((a, b) => a.slug.localeCompare(b.slug) || a.group.localeCompare(b.group) || a.label.localeCompare(b.label))
      .filter((b) => { const k = `${b.slug}|${b.group}|${b.label}`; return !seen.has(k) && seen.add(k); }).slice(0, 12);
  };
  const unitsOf = (F) => (F.units.length ? (F.units.length < 5 ? `${/^\d/.test(F.units[0]) ? 'Unit ' : ''}${F.units.join(', ')}` : `${F.units.length} units`) : '');
  const huntDoc = (r) => ({ key: r.F.key, slug: r.F.slug, group: r.F.group, code: String(r.F.code || '').slice(0, 120), name: String(r.F.name || '').slice(0, 240), way: r.way, href: hrefOf(r.F), animal: animalOf(r.F), units: unitsOf(r.F).slice(0, 240), weapon: String(r.F.weaponText || '').slice(0, 240), total: r.total });

  /** planParty()'s years as the plan that is saved. `was`: the plan before, for its past years and what was kept. */
  function toDoc(d, P, keep = () => false) {
    const rows = P.rows.map((y) => {
      const year = first + y.t;
      return {
        year, hunt: y.hunt ? huntDoc(y.hunt) : null, locked: !!y.hunt && keep(year, null, y.hunt.F), off: d.rows.some((r) => r.year === year && r.off) && !y.hunt,
        each: Object.fromEntries(Object.entries(y.each).map(([id, m]) => [id, { on: m.on, together: m.together, hunt: m.together || !m.hunt ? null : huntDoc(m.hunt), locked: !m.together && !!m.hunt && keep(year, id, m.hunt.F), buy: buyOf(m.build), cost: m.cost }])),
      };
    });
    // Someone no longer on My Points keeps what the plan had for them.
    const away = d.people.filter((p) => !crew.some((x) => x.id === p.id));
    for (const p of away) for (const r of rows) { const old = d.rows.find((x) => x.year === r.year); r.each[p.id] = (old && old.each[p.id]) || { on: false, together: false, hunt: null, locked: false, buy: [], cost: null }; }
    restore(rows, P, d);
    // A result belongs to the hunt it was recorded for.
    const still = (x) => { const r = x.year >= first && rows.find((y) => y.year === x.year); const h = r && huntOf(r, x.who); const old = d.rows.find((y) => y.year === x.year); const was = old && huntOf(old, x.who); return !r || (h ? h.key : '') === x.key || (!!h && !!was && was.key === x.key && h.slug === was.slug && h.group === was.group && (h.code === was.code || h.name === was.name)); };
    return trimPlan(cleanPlan({ ...d, log: d.log.filter(still), rows: [...d.rows.filter((r) => r.year < first), ...rows].slice(-60) }));
  }
  /** A kept hunt that left this season's list stays in the plan, with the points bought for it, and says so. */
  function restore(rows, P, was) {
    for (const l of P.lost) {
      const r = rows.find((x) => x.year === first + l.t);
      if (!r) continue;
      const mine = l.id === null ? crew.filter((p) => r.each[p.id].on && !r.each[p.id].hunt) : crew.filter((p) => p.id === l.id && r.each[l.id].on && !r.each[l.id].together && !r.each[l.id].hunt);
      if (!mine.length || (l.id === null && r.hunt)) continue;
      const old = was.rows.find((x) => x.year === r.year);
      if (l.id === null) { r.hunt = l.hunt; r.locked = !!old && old.locked; }
      for (const p of mine) {
        const m = r.each[p.id];
        if (l.id === null) m.together = true; else { m.hunt = l.hunt; m.locked = !!old && !!old.each[p.id] && old.each[p.id].locked; }
        m.cost = null;
        if (l.hunt.way !== 'points') continue;
        for (const y of rows) {
          if (y.year >= r.year) break;
          const before = (was.rows.find((x) => x.year === y.year) || { each: {} }).each[p.id];
          const more = ((before && before.buy) || []).filter((b) => b.slug === l.hunt.slug && b.group === l.hunt.group && !y.each[p.id].buy.some((c) => c.slug === b.slug && c.group === b.group && c.label === b.label));
          if (more.length) { y.each[p.id].buy.push(...more); y.each[p.id].cost = before.cost; }
        }
      }
    }
  }
  /** Where the plan's first year stands in "together every so many years": counted from the last hunt together. */
  const phaseOf = (d) => { const old = d.rows.filter((r) => r.year < first); const from = old.filter((r) => r.hunt).pop() || old[0]; return from ? (first - from.year) % d.set.every : 0; };

  /**
   * Work the plan out. `all`: every hunt of the plan stays in its year and nothing is added (a plan opened again, or one
   * year changed); otherwise only the hunts marked “Keep” stay.
   */
  function make(d, { all = false, gone = [] } = {}) {
    crew = people(d, all);
    if (!crew.length) return null;
    const together = new Map();
    const own = new Map(crew.map((p) => [p.id, new Map()]));
    const off = new Set();
    for (const r of d.rows) {
      const t = r.year - first;
      if (t < 0 || t >= YEARS) continue;
      if (r.off) off.add(t);
      const told = (id) => !!resultOf(d, r.year, id); // applied for already: the year stays as it is
      if (r.hunt && crew.length > 1 && (all || r.locked || crew.some((p) => told(p.id)))) together.set(t, r.hunt);
      for (const p of crew) {
        const m = r.each[p.id];
        if (!m) continue;
        if (!m.together && m.hunt && (all || m.locked || told(p.id))) own.get(p.id).set(t, m.hunt);
        // One person left in the plan: the hunts kept for the party are theirs now.
        if (m.together && r.hunt && crew.length === 1 && (all || r.locked || told(p.id))) own.get(p.id).set(t, r.hunt);
      }
    }
    return planParty(crew, {
      rules: party.doc, E: party.E, bySlug: Object.fromEntries(states.map((s) => [s.slug, s.abbr])), years: YEARS, every: d.set.every, apart: d.set.apart, seed: d.seed,
      w: { ...emptyWants(), bag: d.set.bag }, picked: d.set.species, climb, passed: new Set([...d.passed.filter((k) => !k.startsWith('@')), ...outside]), off, phase: phaseOf(d),
      passedBy: new Map(crew.map((p) => [p.id, new Set(d.passed.filter((k) => k.startsWith(`@${p.id}|`)).map((k) => k.slice(p.id.length + 2)))])),
      ...(gone.length ? { hold: (t, id) => gone.some((l) => l.t === t && (l.id === null || id === null || l.id === id)) } : {}), locked: { together, own }, frozen: all, past: pastOf(d, first),
    });
  }

  /** What was kept before stays marked. */
  const keptIn = (d) => (year, id, F) => { const r = d.rows.find((x) => x.year === year); const m = id && r && r.each[id]; const h = r && (id && m && !m.together ? m.hunt : r.hunt); return !!h && (id && m && !m.together ? m.locked : r.locked) && sameHunt(h, F); };
  let savedText = '';
  const saved = (t) => { savedText = t; const el = root.querySelector('.pp-saved'); if (el) el.textContent = t; };
  const onSaved = (r) => {
    if (r.newer || r.gone) {
      stick(`${r.newer ? 'This plan was changed on another device.' : 'This plan was deleted on another device.'} Nothing more is saved to your account until you choose. <button type="button" class="hp-link-btn" data-do="take">${r.newer ? 'Show the other one' : 'Delete it here too'}</button> or <button type="button" class="hp-link-btn" data-do="mine">keep this one</button>.`);
      newer = r.newer || null;
      saved('Not saved to your account yet. Choose which plan to keep.');
    } else if (!r.ok) saved(`Not saved. ${r.error}`);
    else if (r.where === 'account') saved('Saved to your account.');
    else saved(store.waiting() ? 'Not saved to your account yet. Choose which plan to keep.' : store.signedIn() ? 'Saving…' : 'Saved in this browser.');
  };
  let newer = null;
  const keep = (d) => { doc = d; first = planStart(d, base); store.save(d, onSaved); };

  let turn = 0;
  /** Show the page as busy, let it paint, then do the sum. */
  async function work(words, fn) {
    if (busy) return;
    busy = true;
    const mine = ++turn;
    root.setAttribute('aria-busy', 'true');
    root.classList.add('pp-busy');
    out.inert = true;
    say(`<span role="status">${words}</span>`);
    await new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); });
    let done = false;
    try { done = (await fn()) !== false; } catch (err) { console.error(err); say('The plan could not be worked out. Reload the page and try again.', 'error'); }
    busy = false;
    root.removeAttribute('aria-busy');
    root.classList.remove('pp-busy');
    out.inert = false;
    if (done && mine === turn && top.querySelector('[role="status"]')) say('');
  }
  const missing = (failed) => { say(`Could not load ${esc(failed.map(nameOf).join(', '))}. <button type="button" class="hp-link-btn" data-do="reload">Try again</button>`, 'error'); return false; };
  const ready = async (d) => { const failed = await load(statesIn(d)); if (failed.length) return missing(failed); if (!party || !table) { say('The party rules or point prices could not be loaded. <button type="button" class="hp-link-btn" data-do="reload">Try again</button>', 'error'); return false; } return true; };

  const build = (next) => work(`Planning ${YEARS} years for ${plural(next.people.length, 'person', 'people')}…`, async () => {
    if (!(await ready(next))) return false;
    first = planStart(next, base);
    // Names and homes as they are on My Points now.
    const now = new Map(everyone().map((h) => [h.id, h]));
    next = { ...next, people: next.people.filter((p) => now.has(p.id)).map((p) => ({ ...p, name: now.get(p.id).name.slice(0, 60), home: slugOf[now.get(p.id).home_state] || '' })) };
    const ids = new Set(next.people.map((p) => p.id));
    next = { ...next, log: next.log.filter((x) => ids.has(x.who)), rows: next.rows.map((r) => ({ ...r, each: Object.fromEntries(Object.entries(r.each).filter(([id]) => ids.has(id))) })) };
    if (!next.people.length) { say('Nobody in this plan is on My Points any more. Pick who is in it first.', 'error'); return false; }
    if (!(await ready(next))) return false; // a home that changed can bring in one more state
    live = make(next);
    // A year kept for a hunt that isn't in the list is left alone, not filled with another.
    if (live.lost.length) { const { lost } = live; live = make(next, { gone: lost }); live.lost = lost; }
    keep(toDoc(next, live, keptIn(next)));
    editing = false;
    swap = null;
    drawSetup();
    draw();
    const h = out.querySelector('h3');
    if (h) { h.focus({ preventScroll: true }); setEl.scrollIntoView({ block: 'start' }); }
    return true;
  });
  /** One year changed, or the plan opened again: every other hunt stays, points and prices are worked out again. */
  const settle = (next, words, { save = true, focus = '' } = {}) => work(words, async () => {
    first = planStart(next, base);
    if (!(await ready(next))) return false;
    const P = make(next, { all: true });
    if (!P) { live = null; doc = next; draw(focus); return true; }
    const d = toDoc(next, P, keptIn(next));
    live = P;
    const same = JSON.stringify(cleanPlan(d)) === JSON.stringify(doc);
    // Never saved while someone in it isn't on My Points here: opening a plan takes nothing away.
    if (save && !same && crew.length === next.people.length) keep(cleanPlan(d)); else if (!same) doc = cleanPlan(d);
    swap = null;
    draw(focus);
    return true;
  });

  /* --------------------------------------------------------- the results -- */

  const lastDraw = (fit) => (fit.older && fit.older.hunt ? `in ${fit.older.year} under its old number, ${fit.older.hunt} (matched by HuntPlan, not confirmed by the agency)` : 'last time');
  const counted = (n) => typeof n === 'number' && Number.isFinite(n);
  /** Why this hunt is in this year. `party`: more than one person goes. `mixed`: they are drawn in more than one residency. */
  function noteOf(r, points, need, { party = false, mixed = false } = {}) {
    if (!r) return '';
    if (r.way === 'open') return `No drawing. Buy the license and tag. ${registers(r.F)}`.trim();
    const { fit } = r;
    if (r.way === 'random') {
      if (!fit || !counted(fit.pct)) return 'Everyone has the same chance in this draw.';
      const few = counted(fit.applicants) && counted(fit.drawn) && fit.applicants < 20 ? ` (${fmtNum(fit.drawn)} of ${fmtNum(fit.applicants)})` : '';
      return `${fmtNum(fit.pct)}% of applicants${few} drew ${esc(lastDraw(fit))}${mixed ? '. Residents and nonresidents each have their own odds, and this is the lowest' : ''}. If you don’t draw, there is no tag.`;
    }
    const known = fit && counted(fit.need);
    const said = !known ? '' : fit.needKind === 'lowest' ? `The lowest level drawn last time was ${plural(fit.need, 'point')}` : fit.needKind === 'target' ? `The target from the last draw is ${plural(fit.need, 'point')}` : `At least half drew at ${plural(fit.need, 'point')} last time`;
    if (known && need === 0) return `${said}, so no points are needed.`;
    const from = known ? fit.need + (fit.needKind === 'lowest' ? 1 : 0) : 0;
    const thin = known && fit.level && fit.level.applied < 5 ? ` Only ${fmtNum(fit.level.applied)} applied at that level and ${fmtNum(fit.level.drew)} drew, so it says little.` : '';
    const sys = r.plan && r.plan.sys;
    const sum = Math.round(points * (r.F.slug === 'wyoming' ? 10000 : 100)) / (r.F.slug === 'wyoming' ? 10000 : 100);
    return `${party ? 'Your party' : 'This hunter'} would have ${sum} ${sum === 1 ? 'point' : 'points'}${party ? ', by the agency’s own party rule' : ''}. ${said}${need - from >= 1 ? `, and it could take about ${fmtNum(need)} by then (estimate)` : ''}.${thin}${sys && sys.kind && sys.kind !== 'preference' ? ' More points raise the chance here, but no number makes it sure.' : ''}`;
  }
  const mixedIn = (r) => !!r.each && new Set([...r.each.values()].filter((x) => x.way !== 'open').map((x) => x.res)).size > 1;
  function notesFor(row) {
    const y = live && live.rows[row.year - first];
    const n = { shared: '', each: {}, warn: [], apart: '' };
    if (!y) return n;
    const lost = live.lost.filter((l) => l.t === y.t);
    for (const l of lost) n.warn.push(`${esc(l.hunt.name || l.hunt.code)} isn’t in this season’s list, or isn’t open to everyone in this year any more. Swap it for another hunt.`);
    if (y.hunt) {
      n.shared = noteOf(y.hunt, y.points, y.need, { party: crew.length > 1, mixed: mixedIn(y.hunt) });
      const told = crew.some((p) => resultOf(doc, row.year, p.id));
      if (!told && y.hunt.way === 'points' && y.points < y.need) n.warn.push(`Your party would be ${plural(Math.ceil(y.need - y.points), 'point')} short of this hunt in ${row.year}. Swap it, or expect to wait.`);
      // Only for the first hunt with these points: after it they start again.
      const spent = y.hunt.way === 'points' && live.rows.some((x) => x.t < y.t && crew.some((p) => { const h = x.each[p.id].hunt; return h && h.way === 'points' && h.plan && balanceOf(h.plan) === balanceOf(y.hunt.plan); }));
      if (y.alone && crew.length > 1 && y.need > 0 && !spent) {
        const by = new Map();
        for (const [id, t] of Object.entries(y.alone)) { const k = t === null ? '' : t; if (!by.has(k)) by.set(k, []); by.get(k).push(crew.find((p) => p.id === id).name); }
        const words = [...by].sort((a, b) => (a[0] === '' ? 99 : a[0]) - (b[0] === '' ? 99 : b[0])).map(([t, who]) => `${esc(namesText(who))} ${t === '' ? `not in these ${YEARS} years` : `in ${first + t}`}`);
        if (by.size > 1 || [...by.keys()][0] !== y.t) n.shared += ` Applying alone: ${words.join(', ')}.`;
      }
      if (y.again !== null) n.shared += ` Same hunt as ${first + y.again}.`;
    }
    for (const p of crew) {
      const m = y.each[p.id];
      if (!m || m.together || !m.hunt) continue;
      n.each[p.id] = noteOf(m.hunt, m.points, m.need) + (m.again !== null ? ` Same hunt as ${first + m.again}.` : '');
      if (m.hunt.way === 'points' && m.points < m.need && !resultOf(doc, row.year, p.id)) n.warn.push(`${esc(p.name)} would be ${plural(Math.ceil(m.need - m.points), 'point')} short in ${row.year}. Swap that hunt, or expect to wait.`);
    }
    if (doc.set.budget) for (const p of crew) if (y.each[p.id].cost > doc.set.budget) n.warn.push(`${esc(p.name)} pays ${esc(dollars(y.each[p.id].cost))} this year, over the ${esc(dollars(doc.set.budget))} you set.`);
    if (!y.hunt && crew.length > 1) n.apart = row.off ? 'You chose to hunt apart this year.' : (row.year - first + phaseOf(doc)) % doc.set.every ? 'Each on their own this year.' : crew.every((p) => !y.each[p.id].hunt) && doc.rows.some((r) => r.year < first) && row.year >= first + YEARS - (first - Math.min(...doc.rows.map((r) => r.year))) ? 'This year is new. Make the plan again to fill it.' : 'No hunt fits the whole party this year.';
    return n;
  }

  const btn = (act, year, id, words, hidden = '') => `<button type="button" class="hp-link-btn" data-do="${act}" data-year="${year}"${id ? ` data-id="${esc(id)}"` : ''}>${words}${hidden ? `<span class="visually-hidden"> ${esc(hidden)}</span>` : ''}</button>`;
  function toolsFor(r, id) {
    if (r.year < first) return '';
    const m = id ? r.each[id] : r;
    const who = id ? `${doc.people.find((p) => p.id === id).name}, ${r.year}` : `${r.year}`;
    const list = swap && swap.year === r.year && swap.id === id ? swapHTML(r, id) : '';
    if (!m.hunt) return `<span class="pp-tools">${btn('swap', r.year, id, id ? 'Pick a hunt' : 'Pick a hunt for everyone', who)}</span>${list}`;
    return `<span class="pp-tools"><button type="button" class="hp-link-btn" data-do="lock" data-year="${r.year}"${id ? ` data-id="${esc(id)}"` : ''} aria-pressed="${m.locked}">${m.locked ? 'Kept' : 'Keep'}<span class="visually-hidden"> this hunt, ${esc(who)}</span></button>${btn('swap', r.year, id, 'Swap', who)}${btn('pass', r.year, id, id ? 'Not for me' : 'Not for us', who)}${!id && doc.people.length > 1 ? btn('split', r.year, null, 'Hunt apart this year', who) : ''}</span>${list}`;
  }
  /** What a swap adds to the other years, for points: "adds $3,198 each in other years". */
  function extraOf(extra, id) {
    const list = Object.entries(extra || {}).filter(([k]) => !id || k === id).map(([, n]) => n);
    const most = Math.max(...list, 0);
    const least = Math.min(...list, 0);
    if (most >= 1) return `<span>adds ${list.length > 1 && list.some((n) => n !== most) ? 'up to ' : ''}${esc(dollars(most))}${list.length > 1 ? ' each' : ''} in other years</span>`;
    return least <= -1 && list.every((n) => n < 0) ? `<span>saves ${esc(dollars(Math.abs(Math.max(...list))))}${list.length > 1 ? ' or more each' : ''} in other years</span>` : '';
  }
  function swapHTML(r, id) {
    const rows = swap.list.map((x, i) => { const F = x.r.F; return `<li><button type="button" class="pp-choice" data-do="choose" data-i="${i}"><b>${esc(nameOf(F.slug))} ${esc(F.group)}${animalOf(F) ? `, ${esc(animalOf(F).toLowerCase())}` : ''}</b><span>${esc([F.name !== F.code ? F.name : '', unitsOf(F), F.weaponText ? cap(F.weaponText) : 'The agency’s list gives no weapon'].filter(Boolean).join('. '))}</span><span>${noteOf(x.r, x.points, x.need ?? 0, { party: !id && doc.people.length > 1, mixed: !id && mixedIn(x.r) })}</span></button><span class="pp-cost"><b>${esc(dollars(x.r.total))}</b>${extraOf(x.extra, id)}</span></li>`; }).join('');
    return `<div class="pp-swap"><p tabindex="-1">${swap.list.length ? `Hunts that also fit ${r.year}. The other years keep their hunts, but the points bought in them can change:` : `No other hunt fits ${r.year} with the rest of the plan left as it is. Raise the yearly amount, add states, or make the plan again.`}</p>${rows ? `<ul>${rows}</ul>` : ''}<button type="button" class="hp-link-btn" data-do="close">Close</button></div>`;
  }
  /** What really happened, once the year is here. */
  function resultsFor(r, id) {
    if (r.year > thisYear) return '';
    const h = huntOf(r, id);
    if (!h && !r.each[id].buy.length) return '';
    const now = resultOf(doc, r.year, id);
    const p = doc.people.find((x) => x.id === id);
    const opts = h ? (h.way === 'open' ? ['bought', 'skipped'] : ['drew', 'not', 'points', 'skipped']) : ['points', 'skipped'];
    const sid = `r-${r.year}-${id}`;
    return `<div class="pp-result"><label for="${esc(sid)}">What happened?<span class="visually-hidden"> ${esc(p.name)}, ${r.year}</span></label><select id="${esc(sid)}" data-result="${r.year}" data-id="${esc(id)}"><option value="">Not recorded</option>${opts.map((v) => `<option value="${v}"${now && now.result === v ? ' selected' : ''}>${RESULT[v]}</option>`).join('')}</select>${now && ['drew', 'bought'].includes(now.result) ? `<label class="pp-tick"><input type="checkbox" data-harvest="${r.year}" data-id="${esc(id)}"${now.harvested ? ' checked' : ''}> Filled the tag</label>` : ''}${now && h && h.way === 'points' && ['drew', 'not', 'points'].includes(now.result) ? `<button type="button" class="hp-link-btn" data-do="points" data-id="${esc(id)}" data-slug="${esc(h.slug)}">Update ${esc(p.name)}’s ${esc(nameOf(h.slug))} points</button>` : ''}</div>`;
  }

  const showPlan = () => ({ ...doc, rows: doc.rows.filter((r) => r.year >= first) });
  function whyApart() {
    if (!live || crew.length < 2) return '';
    const no = [...live.no].sort((a, b) => b[1].n - a[1].n);
    if (!no.length) return '';
    const row = ([reason, x]) => `<li><b>${esc([...x.slugs].map(nameOf).join(', '))}:</b> ${esc(reason)} <span class="small">(${plural(x.n, 'hunt')})</span></li>`;
    return `<details class="pp-why"><summary>Hunts your party can’t apply for together</summary><ul>${no.slice(0, 12).map(row).join('')}</ul></details>`;
  }

  function draw(focus = '') {
    if (!doc) { out.innerHTML = ''; return; }
    const plan = showPlan();
    if (!plan.rows.length) { out.innerHTML = '<p>Your plan’s years are over. Make a new one above.</p>'; return; }
    const pro = states.filter((s) => (loaded.get(s.slug) || {}).entitled).map((s) => s.slug);
    const empty = crew.filter((p) => p.empty).map((p) => p.name);
    const noHome = everyone().filter((h) => doc.people.some((p) => p.id === h.id) && !h.home_state).map((h) => h.name);
    const gone = doc.people.filter((p) => !everyone().some((h) => h.id === p.id)).map((p) => p.name);
    const old = doc.rows.filter((r) => r.year < first);
    const todo = live ? todoNow() : [];
    const oldOpen = !!out.querySelector('.pp-old[open]');
    const farOpen = !!out.querySelector('.pp-far[open]') || (/#y-(\d+)/.test(focus) && Number(RegExp.$1) > plan.rows[Math.min(4, plan.rows.length - 1)].year) || (swap && swap.year > plan.rows[Math.min(4, plan.rows.length - 1)].year);
    const drawn = plan.rows.some((r) => [r.hunt, ...Object.values(r.each).map((m) => m.hunt)].some((h) => h && h.way !== 'open'));
    const bare = plan.rows.filter((r) => !r.hunt && Object.values(r.each).every((m) => !m.hunt)).length;
    const last = old.length ? old[old.length - 1] : null;
    const drew = last ? doc.people.filter((p) => { const x = resultOf(doc, last.year, p.id); const h = huntOf(last, p.id); return x && x.result === 'drew' && h && h.way === 'points'; }).map((p) => p.name) : [];
    const told = last && last.year === first - 1 && doc.people.some((p) => resultOf(doc, last.year, p.id) && (last.each[p.id].buy.length || (huntOf(last, p.id) || {}).way === 'points'));
    const signIn = esc(signInHref());
    out.innerHTML = `<div class="pp-notes">
      ${gone.length ? `<p class="pp-warn">${esc(namesText(gone))} ${gone.length === 1 ? 'is' : 'are'} not on My Points on this device. The plan is shown as it was saved. Add them on <a href="/points/#people">My Points</a>, or make the plan again without them.</p>` : ''}
${told ? `<p class="pp-warn">The plan counts from the points on My Points today. If you haven’t yet, <a href="/points/">update them</a> with what happened in ${last.year}${drew.length ? `: ${esc(namesText(drew))} used points to draw` : ', the points you bought too'}. Then make the plan again.</p>` : ''}
      ${live && pro.length && !drawn ? '<p class="pp-warn">This plan has only hunts with no drawing. Make it again to add the draws and points hunts in your Pro plan.</p>' : ''}
      ${bare > 2 ? `<p class="pp-warn">${bare} years have no hunt. ${doc.set.budget ? `Not much fits under ${esc(dollars(doc.set.budget))} a year. Raise the yearly amount, or add states or animals.` : 'Add states or animals to fill them.'}</p>` : ''}
      ${doc.people.length > 4 ? '<p class="small">Many states limit how many can apply together, often to 2 to 6 people. A bigger party can apply in smaller groups for the same hunt, but each group draws on its own.</p>' : ''}
      ${noHome.length ? `<p class="pp-warn">${esc(namesText(noHome))} ${noHome.length === 1 ? 'has' : 'have'} no home state yet, so nonresident prices and tags are used. <a href="/points/#people">Add it</a></p>` : ''}
      ${live && pro.length && empty.length ? `<p class="pp-warn">${esc(namesText(empty))} ${empty.length === 1 ? 'has' : 'have'} no points entered, so the plan counts from 0. <a href="/points/">Add points</a></p>` : ''}
      ${live && !pro.length ? '<p class="st-lock"><span class="pill pill-pro">Pro</span> adds hunts you need a draw for, each in the year your party should have enough points. The free plan uses hunts with no drawing, so your points aren’t used. <a href="/pricing/">What Pro includes</a></p>' : ''}
      ${live && pro.length && pro.length < statesIn(doc).length ? `<p class="small">Points hunts and random draws come from the states in your Pro plan: ${esc(pro.map(nameOf).join(', '))}.</p>` : ''}</div>
      <h3 tabindex="-1" class="pp-lead">${esc(summaryText(plan))}</h3>
      <div class="pp-actions"><button type="button" class="btn btn-sm hp-btn-quiet" data-do="mix">Show us a different plan</button><button type="button" class="btn btn-sm hp-btn-quiet" data-do="print">Print</button><button type="button" class="btn btn-sm hp-btn-quiet" data-do="share">Share with your party</button><span class="small pp-saved" role="status">${esc(savedText || (store.signedIn() ? 'Saved to your account.' : 'Saved in this browser.'))}</span></div>
      ${store.signedIn() ? '' : `<p class="small">To keep this plan on every device and share it, <a href="${signIn}">sign in or make a free account</a>.</p>`}
      <div class="pp-share"></div>
      ${nowHTML(plan, todo)}
      ${gridHTML(plan, nameOf)}
      <details class="pp-why"><summary>New to draws and points?</summary><ul><li>A draw is a lottery for tags. You apply, and the state picks who gets one.</li><li>A point is credit for a year you applied and didn’t draw, or paid for the point alone. In many states more points give you a better chance.</li><li>A party applies together, and the state decides how your points count. <a href="/draw-systems/">How each state’s draw works</a></li></ul></details>
      ${idlePoints()}
      <h3>What each person pays</h3><p class="small">At today’s prices, for licenses, applications, points and tags. Travel isn’t counted. Agencies raise prices, so later years will likely cost more.</p>${moneyHTML(plan)}
      <section class="pp-do" aria-labelledby="pp-do-h"><h3 id="pp-do-h">What to do for ${first}</h3>${live ? `${todoHTML(todo, { esc, dollars, fmtDate })}${todo.some((x) => x.date) ? '<p><button type="button" class="btn btn-sm hp-btn-quiet" data-do="ics">Add the dates to a calendar</button> <button type="button" class="btn btn-sm hp-btn-quiet" data-do="text">Copy the list as a text</button> <span class="small pp-copied" role="status"></span></p>' : ''}` : '<p class="st-wait">Working out the dates…</p>'}</section>
      <h3>Year by year</h3>${plan.people.length ? '<p class="small">Press Keep on a hunt you like, and it stays when you make the plan again. Swap changes one hunt and leaves the rest.</p>' : ''}
      ${yearsHTML(plan, (r) => yearHTML(plan, r, { nameOf, notes: notesFor(r), tools: toolsFor, results: resultsFor }), farOpen)}
      ${old.length ? `<details class="pp-old"${oldOpen ? ' open' : ''}><summary>Years behind you</summary><ol class="pp-years">${old.map((r) => yearHTML(doc, r, { nameOf, results: resultsFor })).join('')}</ol></details>` : ''}
      ${doc.passed.length ? `<p class="small">You passed on ${plural(doc.passed.length, 'hunt')}. <button type="button" class="hp-link-btn" data-do="unpass">Put ${doc.passed.length === 1 ? 'it' : 'them'} back in the running</button></p>` : ''}
      ${whyApart()}
      <div class="st-notes"><h3>How this is worked out</h3><ul>
        <li>The plan moves through different states. A state away from home comes up again only when nothing else fits, and your home states fill the years between.</li>
        <li>Points someone already has come first, when the party can use them.</li>
        <li>A party’s points follow each agency’s own rule, from the points each person has on <a href="/points/">My Points</a>. Some states average them, and some use the lowest.</li>
        <li>A party with residents and nonresidents isn’t placed on a points hunt together, because most states count and draw them apart.</li>
        ${plan.rows.some((r) => r.year >= 2028 && [r.hunt, ...Object.values(r.each).map((m) => m.hunt)].some((h) => h && h.slug === 'colorado' && h.way === 'points')) ? '<li><b>Colorado changes its draw in 2028.</b> Part of the licenses will no longer go by preference points alone, so its years after that are the least certain here.</li>' : ''}
        ${doc.people.some((p) => !p.home) ? '<li>HuntPlan covers 12 western states. For someone who lives elsewhere, every hunt is at the nonresident price.</li>' : ''}
        <li><b>This is a plan, not a promise.</b> ${climb ? `Each points hunt starts at its last draw and rises by how fast that state’s levels climbed from ${climb.from} to ${climb.to}. That is an estimate, and a far-off year can move a lot.` : 'It starts from the last draw, and many hunts take more points over time.'}</li>
        <li>Hunts change every year. Treat the hunts after the first few years as the kind of hunt to aim for, and check each one with the agency before you apply.</li>
        <li>After each year’s draws, come back and record who drew, update everyone’s points, and make the plan again.</li></ul>
        <p><button type="button" class="hp-link-btn" data-do="remove">Delete this plan</button></p></div>`;
    if (focus) {
      const el = out.querySelector(focus);
      if (el) {
        el.focus({ preventScroll: true });
        const box = el.getBoundingClientRect();
        if (box.top < 90 || box.top > innerHeight - 80) (el.closest('.pp-year') || el).scrollIntoView({ block: 'start' });
      }
    }
  }

  /** The first year in one box: where, what to buy, what it costs and the first deadline. */
  function nowHTML(plan, todo) {
    const r = plan.rows[0];
    const on = plan.people.filter((p) => r.each[p.id] && r.each[p.id].on);
    if (!on.length) return '';
    const say = (h) => `${nameOf(h.slug)} ${h.group}${h.animal ? `, ${h.animal.toLowerCase()}` : ''}`;
    const costs = [...new Set(on.map((p) => r.each[p.id].cost))];
    const each = (n) => (n === null ? 'not known' : dollars(n));
    const hunts = r.hunt ? `${say(r.hunt)}${on.length > 1 ? ', together' : ''}` : on.map((p) => `${on.length > 1 ? `${p.name}: ` : ''}${r.each[p.id].hunt ? say(r.each[p.id].hunt) : 'no hunt'}`).join('. ');
    const buy = new Map();
    for (const p of on) for (const b of r.each[p.id].buy) { const k = buyWords(b, nameOf); buy.set(k, [...(buy.get(k) || []), p.name]); }
    const points = [...buy].map(([k, who]) => (who.length === on.length ? k : `${k} (${namesText(who)})`));
    const next = todo.find((x) => x.date);
    const draws = on.some((p) => { const h = huntOf(r, p.id); return h && h.way !== 'open'; });
    const cost = costs.length === 1 ? `${each(costs[0])}${on.length > 1 ? ' each' : ''}` : on.map((p) => `${p.name} ${each(r.each[p.id].cost)}`).join(', ');
    return `<section class="pp-now" aria-labelledby="pp-now-h"><h3 id="pp-now-h">This year to plan: ${r.year}</h3><dl><div><dt>Hunt</dt><dd>${esc(hunts)}</dd></div><div><dt>Points to buy</dt><dd>${points.length ? esc(points.join(', ')) : 'None'}</dd></div><div><dt>Cost</dt><dd>${esc(cost)}${draws ? ', if you draw' : ''}</dd></div>${next ? `<div><dt>${todo.some((x) => !x.date) ? 'First date out so far' : 'First date'}</dt><dd>${esc(fmtDate(next.date))}: ${esc(next.what)}</dd></div>` : ''}</dl><p class="small">${draws ? 'If you don’t draw, come back, record it below, and make the plan again. ' : ''}<a href="#pp-do-h">Every step for ${r.year}</a></p></section>`;
  }

  /** Points people hold that no hunt of the plan uses, with the state's own rule on losing them. */
  function idlePoints() {
    if (!live) return '';
    const rules_ = new Map();
    const lines = crew.map((p) => {
      const used = new Set(live.rows.flatMap((y) => { const m = y.each[p.id]; return [...m.build.map(balanceOf), ...(m.hunt && m.hunt.way === 'points' && m.hunt.plan ? [balanceOf(m.hunt.plan)] : [])]; }));
      const idle = new Map();
      for (const r of p.rows) if (r.way === 'points' && r.plan && r.held > 0 && !used.has(balanceOf(r.plan))) idle.set(balanceOf(r.plan), r);
      for (const r of idle.values()) { const rule = ruleFor(table, r.F.slug, r.plan.sys); if (rule && rule.lose) rules_.set(r.F.slug, rule.lose); }
      return idle.size ? `<li><b>${esc(p.name)}:</b> ${esc([...idle.values()].sort((a, b) => b.held - a.held).map((r) => `${buyWords({ slug: r.F.slug, group: r.plan.group, label: pointLabel(r.plan) }, nameOf)} ${fmtNum(r.held)}`).join(', '))}</li>` : '';
    }).filter(Boolean);
    if (!lines.length) return '';
    return `<section class="pp-idle"><h3>Points this plan doesn’t use</h3><ul>${lines.join('')}</ul>${rules_.size ? `<p class="small">${[...rules_].map(([s, t]) => `<b>${esc(nameOf(s))}:</b> ${esc(t)}`).join(' ')}</p>` : ''}<p class="small">To use them, ${doc.people.length > 1 && doc.set.every === 1 ? 'choose to hunt together every 2 years, so each person has years of their own, or ' : ''}swap a year, or press “Show us a different plan”.</p></section>`;
  }

  const todoNow = () => partyTodo({ row: live.rows[0], people: crew, nameOf, today, calendar, year: first });
  function drawShare(message = '') {
    const el = root.querySelector('.pp-share');
    if (!el) return;
    if (!store.signedIn()) { el.innerHTML = `<p class="hf-notice">Sharing needs a free account, so the link keeps working on every phone. <a href="${esc(signInHref())}">Sign in or make one</a>, and this plan comes with you.</p>`; return; }
    const link = store.link();
    el.innerHTML = `<div class="pp-sharebox"><h3 tabindex="-1">Share with your party</h3><p class="small">Anyone with the link can read the plan: first names, years, hunts and what each person pays. It doesn’t show points, home states or your email, and nobody can change your plan. Prices can still hint at who is a resident.</p>${store.shared() && link ? `<label for="pp-link">Your link</label><div class="pp-linkrow"><input id="pp-link" type="text" readonly value="${esc(link)}"><button type="button" class="btn btn-sm btn-accent" data-do="copy">Copy</button></div><p><button type="button" class="hp-link-btn" data-do="unshare">Turn off the link</button></p>` : store.shared() ? '<p>A link is on. For safety it is only shown on the device that made it.</p><p class="pp-actions"><button type="button" class="btn btn-sm btn-accent" data-do="link">Make a new link</button><button type="button" class="hp-link-btn" data-do="unshare">Turn off the link</button></p><p class="small">A new link turns the old one off.</p>' : '<p><button type="button" class="btn btn-sm btn-accent" data-do="link">Make a link</button></p>'}<p class="small" role="status">${message}</p></div>`;
  }

  /* ------------------------------------------------------------- actions -- */

  /** The plan with one hunt changed in one year. id null = the shared hunt; hunt null = none. */
  const withHunt = (d, year, id, hunt, more = {}) => ({ ...d, rows: d.rows.map((r) => {
    if (r.year !== year) return r;
    if (id) return { ...r, each: { ...r.each, [id]: { ...r.each[id], hunt, together: false, locked: !!hunt && !!more.locked } } };
    // A shared hunt takes the place of what each person had that year.
    return { ...r, hunt, off: !hunt && !!more.off, locked: !!hunt && !!more.locked, each: Object.fromEntries(Object.entries(r.each).map(([k, m]) => [k, { ...m, together: !!hunt && m.on, hunt: null, locked: false }])) };
  }) });
  const pick = (year, id, skip) => choices(crew, live, year - first, { skip, who: id || (crew.length === 1 ? crew[0].id : null), budget: doc.set.budget, n: 6 });

  const act = {
    edit() { editing = true; drawSetup(); setEl.querySelector('h2').focus(); },
    cancel() { editing = false; drawSetup(); setEl.querySelector('button').focus(); },
    reload() { if (doc && !editing) settle(doc, 'Loading your plan…', { save: false }); else { say(''); const form = setEl.querySelector('form'); if (form) form.requestSubmit(); } },
    mix() { build({ ...doc, seed: (doc.seed + 7919) % 1e9 }); },
    print() { window.print(); },
    ics() {
      const url = URL.createObjectURL(new Blob([todoICS(todoNow(), { site: location.origin })], { type: 'text/calendar' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: `huntplan-party-${first}.ics` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    },
    async text() {
      const words = todoText(todoNow(), { dollars, fmtDate, year: first });
      let ok = false;
      try { await navigator.clipboard.writeText(words); ok = true; } catch { /* no clipboard here */ }
      const el = out.querySelector('.pp-copied');
      if (el) el.textContent = ok ? 'Copied. Paste it in a text.' : 'This browser won’t copy. Select the list and copy it.';
    },
    unpass() { build({ ...doc, passed: [] }); },
    lock(b, year, id) {
      const next = { ...doc, rows: doc.rows.map((r) => (r.year !== year ? r : id ? { ...r, each: { ...r.each, [id]: { ...r.each[id], locked: !r.each[id].locked } } } : { ...r, locked: !r.locked })) };
      keep(cleanPlan(next));
      draw(`[data-do="lock"][data-year="${year}"]${id ? `[data-id="${CSS.escape(id)}"]` : ':not([data-id])'}`);
    },
    swap(b, year, id) { if (live) work(`Looking for hunts that fit ${year}…`, () => { swap = { year, id: id || null, list: pick(year, id) }; draw('.pp-swap p'); }); },
    close() { const s = swap; swap = null; draw(`[data-do="swap"][data-year="${s.year}"]${s.id ? `[data-id="${CSS.escape(s.id)}"]` : ':not([data-id])'}`); },
    choose(b) { const s = swap; settle(withHunt(doc, s.year, s.id, huntDoc(swap.list[Number(b.dataset.i)].r), { locked: true }), 'Changing that year…', { focus: `#y-${s.year}` }); },
    pass(b, year, id) {
      if (!live) return;
      const r = doc.rows.find((x) => x.year === year);
      const h = id ? r.each[id].hunt : r.hunt;
      work('Finding another hunt…', () => {
        // One person's “not for me” is theirs alone.
        const next = { ...doc, passed: [...doc.passed, id ? `@${id}|${h.key}` : h.key].slice(-300) };
        if (id) { if (!live.made.passedBy.has(id)) live.made.passedBy.set(id, new Set()); live.made.passedBy.get(id).add(h.key); } else live.made.passed.add(h.key);
        const best = pick(year, id)[0];
        const d = cleanPlan(withHunt(next, year, id, best ? huntDoc(best.r) : null));
        setTimeout(() => settle(d, 'Changing that year…', { focus: `#y-${year}` }));
      });
    },
    split(b, year) {
      if (!live) return;
      const was = doc.rows.find((r) => r.year === year).hunt;
      settle(withHunt(doc, year, null, null, { off: true }), 'Changing that year…', { focus: `#y-${year}` }).then(async () => {
        if (doc.set.apart !== 'own') return;
        // Each person's own hunt for the year, found one after the other, then put in the plan at once.
        let next = doc;
        await work('Finding each person a hunt…', async () => {
          for (const p of crew) {
            if (!doc.rows.find((r) => r.year === year).each[p.id].on) continue;
            const best = pick(year, p.id, was ? new Set([was.key]) : undefined)[0];
            if (best) next = withHunt(next, year, p.id, huntDoc(best.r));
            await new Promise((r) => { setTimeout(r, 0); });
          }
        });
        if (next !== doc) settle(next, 'Changing that year…', { focus: `#y-${year}` });
      });
    },
    share() { drawShare(); const h = root.querySelector('.pp-share h3'); if (h) h.focus(); },
    async link() { const r = await store.share(true); drawShare(r.ok ? 'Your link is ready.' : esc(r.error)); const i = root.querySelector('#pp-link'); if (i) { i.focus(); i.select(); } },
    async unshare() { const r = await store.share(false); drawShare(r.ok ? 'The link is off. It opens nothing now.' : esc(r.error)); },
    async copy() { const i = root.querySelector('#pp-link'); let ok = false; try { await navigator.clipboard.writeText(i.value); ok = true; } catch { i.select(); } drawShare(ok ? 'Copied. Paste it in a text or email.' : 'Press and hold the link to copy it.'); },
    remove(b) {
      // Asked once more in the button itself; a double press is one press.
      if (!b.dataset.sure) { b.dataset.sure = String(Date.now()); b.textContent = 'Press again to delete it for good'; return; }
      if (Date.now() - Number(b.dataset.sure) < 900) return;
      store.remove(!!b.dataset.changed).then((r) => { if (r.changed) { b.dataset.changed = '1'; b.dataset.sure = String(Date.now()); b.textContent = 'It was changed on another device. Press again to delete that one too'; return; } if (!r.ok) { say(esc(r.error), 'error'); return; } doc = null; live = null; first = base; editing = true; out.innerHTML = ''; stick(''); drawSetup(); say('Your plan was deleted.'); setEl.scrollIntoView({ block: 'start' }); const f = setEl.querySelector('h2'); if (f) f.focus({ preventScroll: true }); });
    },
    take() { if (newer) { store.take(newer); doc = newer; newer = null; saved('Saved to your account.'); stick(''); drawSetup(); settle(doc, 'Opening the other plan…', { save: false }); } else store.remove(true).then(() => location.reload()); },
    mine() { newer = null; stick(''); store.overwrite(onSaved); },
    not() { store.drop(); stick(''); },
    other() { keep(store.other().plan); store.drop(); stick(''); drawSetup(); settle(doc, 'Opening that plan…', { save: false }); },
    points(b, year, id) { setPerson(id); location.href = `/points/#${b.dataset.slug}`; },
  };

  openForPrint(root);
  root.addEventListener('click', goToYear);
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-do]');
    if (!b || !Object.hasOwn(act, b.dataset.do) || (busy && !['print', 'copy'].includes(b.dataset.do))) return;
    act[b.dataset.do](b, Number(b.dataset.year), b.dataset.id || null);
  });
  root.addEventListener('submit', (e) => {
    e.preventDefault();
    const said = readSetup(e.target);
    if (!said) return;
    const was = doc || { version: PLAN_VERSION, name: '', seed: Math.floor(Math.random() * 1e9), passed: [], rows: [], log: [] };
    // Someone taken out of the plan leaves its years and its record too.
    const ids = new Set(said.people.map((p) => p.id));
    const rows = was.rows.map((r) => ({ ...r, each: Object.fromEntries(Object.entries(r.each).filter(([id]) => ids.has(id))) }));
    build({ ...was, ...said, rows, log: was.log.filter((x) => ids.has(x.who)) });
  });
  root.addEventListener('change', (e) => {
    const t = e.target;
    if (t.name === 'who') { oneOrMore(); return; }
    const year = Number(t.dataset.result || t.dataset.harvest);
    if (!year || busy) return;
    const { id } = t.dataset;
    const h = huntOf(doc.rows.find((r) => r.year === year), id);
    const now = resultOf(doc, year, id);
    const start = first;
    keep(cleanPlan(withResult(doc, { year, who: id, key: h ? h.key : '', result: t.dataset.result ? t.value : now.result, harvested: t.dataset.harvest ? t.checked : null, at: today })));
    // Everyone's result is in: the plan starts at the next year, from today's points.
    if (start !== first) { settle(doc, 'Moving on to the next year…'); return; }
    draw(t.dataset.result ? `#${CSS.escape(t.id)}` : `[data-harvest="${year}"][data-id="${CSS.escape(id)}"]`);
  });

  if (store.problem) stick(`Your account’s plan could not be loaded: ${esc(store.problem)} This one is only in this browser.`);
  drawSetup();
  if (doc) {
    draw();
    await settle(doc, 'Checking your plan against today’s hunts, prices and points…');
    if (store.other()) stick(`${store.other().why === 'before' ? 'This browser has another plan, made before you signed in.' : 'Changes made on this device never reached your account.'} <button type="button" class="hp-link-btn" data-do="other">${store.other().why === 'before' ? 'Use that one instead' : 'Use them'}</button> or <button type="button" class="hp-link-btn" data-do="not">leave them out</button>.`);
  }
}
