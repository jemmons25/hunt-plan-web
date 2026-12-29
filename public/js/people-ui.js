// The browser side of people.js: the store of /api/party, the party's rules for the pages with draw figures, and the
// "Showing: Ana" bar under the header of every page (header.js).
import { api, esc, getMe, maybeSignedIn } from './lib.js';
import { UNSENT_PARTY, UNSENT_PROFILE, createSync, merge3 } from './two-devices.js';
import { PARTY, PERSON, activeHunter, mergeParty, partyContext, partyIsEmpty, partyOn, peopleOf, readParty, withoutHunter } from './people.js';

const PROFILE = 'hp_western_profile';
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, v); return true; } catch { return false; } };
export const localParty = () => readParty(get(PARTY));
export const localProfile = () => { try { return JSON.parse(get(PROFILE)); } catch { return null; } };

/** Remember who is shown, without opening the page again (/points/ redraws itself). */
export function setPerson(id) {
  if (!set(PERSON, id)) return false;
  try { sessionStorage.removeItem('hp_compare_who'); } catch { /* storage blocked */ }
  return true;
}
/** Show another person: every page reads the choice when it opens, so the page is opened again without the old one. */
export function showPerson(id) {
  if (!setPerson(id)) return false;
  const to = withoutHunter(location.href);
  if (to === location.href) location.reload(); else location.replace(to);
  return true;
}

/** { problem, doc(), change(fn, onSaved) }. `ask`: the page asks for the session anyway, so an unknown one is looked up. The account's record wins; what this browser had before signing in is added. `fn` is run again on the newer record when another device saved in between, so it must change only the record it is given. */
export async function openParty({ ask = false } = {}) {
  let doc = localParty();
  let account = false;
  let timer = null;
  const me = ask || maybeSignedIn() || doc.account ? await getMe() : null;
  const theirs = (party) => ({ ...readParty(party), account: true });
  const sync = createSync({
    put: ({ states, hunts }, baseVersion, leaving) => api('/api/party', { method: 'PUT', body: { party: { version: 1, states, hunts }, baseVersion }, keepalive: !!leaving }),
    from: (d) => ({ record: d.party ? theirs(d.party) : null, version: d.updatedAt }),
    get: () => doc,
    set: (p) => { doc = p; set(PARTY, JSON.stringify(p)); },
    merge: (...x) => theirs(merge3(...x)),
    kept: { key: UNSENT_PARTY, read: get, write: set, who: me && me.user.id, ours: (box) => box.who === me.user.id },
  });
  const send = () => { clearTimeout(timer); timer = null; return sync.push(); };
  let problem = null;
  if (me) {
    const r = await api('/api/party');
    if (r.ok) {
      account = true;
      const mine = !doc.account && !partyIsEmpty(doc) ? doc : null;
      doc = sync.open(theirs(r.data && r.data.party), r.data ? r.data.updatedAt : undefined);
      if (mine) { doc = { ...mergeParty(doc, mine), account: true }; sync.add((there) => mergeParty(there, mine)); }
      set(PARTY, JSON.stringify(doc));
      if (sync.waiting()) send();
    } else problem = r.error;
  }
  const flush = () => { clearTimeout(timer); timer = null; sync.leave(); };
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  return {
    problem,
    doc: () => doc,
    /** onSaved hears { where, ok, error }, as my-hunter.js's store says it. */
    change(fn, onSaved = () => {}) {
      if (!account) doc = localParty(); // another tab may have changed it
      doc = fn(doc);
      const ok = set(PARTY, JSON.stringify(doc));
      onSaved({ where: 'browser', ok, error: ok ? null : 'This browser blocks saving, so your entries last only until you leave this page.' });
      if (account) { sync.add(fn); clearTimeout(timer); timer = setTimeout(() => send().then((r) => onSaved({ where: 'account', ok: r.ok, error: r.error })), 500); }
    },
  };
}
/** Signing out leaves none of the account's own record in this browser. */
export function forgetAccountParty() { try { if (localParty().account) localStorage.removeItem(PARTY); localStorage.removeItem(UNSENT_PARTY); localStorage.removeItem(UNSENT_PROFILE); } catch { /* storage blocked */ } }

let rules = null;
/** The states' party rules (public, /data/w/party.json) and the engine's own arithmetic, loaded only when needed. */
export function loadPartyRules() {
  rules ||= Promise.all([fetch('/data/w/party.json').then((r) => (r.ok ? r.json() : null)), import('/engine/western/plan.js'), import('/engine/western/normalize.js')])
    .then(([doc, plan, words]) => (doc ? { doc, E: { partyPoints: plan.partyPoints, partyLimit: plan.partyLimit, speciesMatches: words.speciesMatches } } : null)).catch(() => null)
    .then((x) => { if (!x) rules = null; return x; });
  return rules;
}
let synced = null;
/**
 * The party whose rules are on for the person shown (people.js partyContext), or null. { failed: true } when a party is on
 * and its rules can't be loaded, so a page never shows one person's figures as the party's.
 */
export async function activeParty(profile = localProfile()) {
  // Signed in: the first page on a new device waits for the account's record; after that this browser's copy is used at
  // once and brought up to date behind it, for the next page.
  if (maybeSignedIn() && !synced) { synced = openParty().catch(() => null); if (!localParty().account) await synced; }
  const doc = localParty();
  if (!Object.keys(doc.states).some((slug) => partyOn(profile, doc, slug))) return null;
  const r = await loadPartyRules();
  return r ? partyContext(profile, doc, r.doc, r.E) : { failed: true, states: {}, bySlug: {}, key: 'failed' };
}
/** One line for a page whose figures follow a party: which states, who, and where to change it. `slugs` = the page's states. */
export function partyNote(party, slugs = null) {
  if (!party) return '';
  if (party.failed) return '<p class="callout hp-warn">Your party’s rules could not be loaded, so these figures are for one hunter. Reload the page to try again.</p>';
  const on = Object.values(party.states).filter((x) => !slugs || slugs.includes(x.state.slug));
  return on.length ? `<p class="callout who-party"><strong>Party rules are on:</strong> ${on.map((x) => `${esc(x.state.name)} (${esc(x.members.map((h) => h.name).join(', '))})`).join('; ')}. <a href="/points/${on.length === 1 ? `#${esc(on[0].state.slug)}` : ''}">Change</a></p>` : '';
}

/** The bar under the header, only when there is someone to switch to. */
export function drawPersonBar(header, profile = localProfile()) {
  let bar = document.querySelector('.who-bar');
  const people = peopleOf(profile);
  if (people.length < 2) { if (bar) bar.remove(); return; }
  const now = (activeHunter(profile) || people[0]).id;
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'who-bar';
    header.after(bar);
    bar.addEventListener('change', (e) => { if (e.target.matches('select')) showPerson(e.target.value); });
  }
  bar.innerHTML = `<div class="wrap"><label for="who-pick">Showing</label><select id="who-pick">${people.map((p) => `<option value="${esc(p.id)}"${p.id === now ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select><a href="/points/#people">People and parties</a></div>`;
}
