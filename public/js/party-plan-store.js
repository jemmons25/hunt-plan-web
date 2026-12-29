// Where the party plan is kept: this browser, and the account when signed in (/api/party-plan). The account's version
// number goes with each save, so a plan changed on another device is never written over without asking: after such an
// answer nothing is sent until the hunter has chosen (take() or overwrite()). A plan the account doesn't have yet (made
// before signing in, or changed while offline) stays in this browser until it is sent or turned down.
import { api, getMe, maybeSignedIn } from './lib.js';
import { cleanPlan } from './party-plan-core.js';

const KEY = 'hp_party_plan';
const OTHER = 'hp_party_plan_other';
const read = (k = KEY) => { try { const x = JSON.parse(localStorage.getItem(k)); return x && x.plan ? { ...x, plan: cleanPlan(x.plan) } : null; } catch { return null; } };
const write = (x, k = KEY) => { try { if (x) localStorage.setItem(k, JSON.stringify(x)); else localStorage.removeItem(k); return true; } catch { return false; } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const markOf = async (link) => {
  try { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(link.split('#')[1])))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16); } catch { return null; }
};

/** Signing out leaves none of the account's own plan in this browser. */
export function forgetAccountPlan() { const x = read(); if (x && x.account) write(null); write(null, OTHER); }

/**
 * { plan(), signedIn, shared(), link(), other(), drop(), problem, waiting(), save(plan, onSaved), take(plan), overwrite(onSaved), remove(), share(on) }
 * onSaved hears { where: 'browser' | 'account', ok, error, newer: plan | null, gone }.
 * other(): { plan, why: 'before' (made before signing in) | 'unsent' (changes that never reached the account) } or null.
 */
export async function openPlan() {
  let at = read() || { plan: null };
  let other = read(OTHER);
  let rev = 0;
  let clash = null; // { rev }: the account's plan is another one, and the hunter hasn't chosen yet
  let shared = false;
  let problem = null;
  let timer = null;
  let busy = Promise.resolve();
  let unsent = false;
  let heard = () => {};
  let version = 0; // counts this page's own changes
  const me = await getMe();
  const who = (me && me.user && me.user.id) || null;
  let account = false;
  if (me) {
    const r = await api('/api/party-plan');
    if (at.account && at.who && who && at.who !== who) { at = { plan: null }; other = null; write(null); write(null, OTHER); } // another account's
    if (r.ok) {
      account = true;
      rev = r.data.rev;
      shared = !!r.data.shared;
      const waiting = at.plan && (!at.account || at.unsent) ? at : null;
      if (waiting && waiting.account && waiting.rev === rev && !same(waiting.plan, r.data.plan)) unsent = true; // nobody else changed it: just send it
      else if (r.data.plan) {
        if (waiting && !same(waiting.plan, r.data.plan)) { other = { plan: waiting.plan, why: waiting.account ? 'unsent' : 'before' }; write(other, OTHER); }
        const link = shared && at.account && at.link && (!r.data.mark || await markOf(at.link) === r.data.mark) ? at.link : null;
        at = { plan: r.data.plan, account: true, who, rev, link };
        write(at);
      } else if (at.plan && !at.account) {
        at = { ...at, account: true, who, unsent: true, rev };
        write(at);
        unsent = true;
      } else if (at.account) {
        if (waiting) { other = { plan: waiting.plan, why: 'unsent' }; write(other, OTHER); }
        at = { plan: null }; write(null);
      }
    } else problem = r.error;
  } else if (at.account && !maybeSignedIn()) { at = { plan: null }; write(null); }
  if (!account) other = null;

  const put = (keepalive = false) => api('/api/party-plan', { method: 'PUT', body: { plan: at.plan, rev }, keepalive });
  const send = (onSaved = heard) => {
    heard = onSaved;
    clearTimeout(timer); timer = null;
    // One save at a time: the next one needs the number this one gets.
    busy = busy.then(async () => {
      if (!unsent || !at.plan || clash) return;
      const mine = version;
      const r = await put();
      if (r.ok) {
        rev = r.data.rev;
        at.rev = rev;
        if (mine === version) { unsent = false; at.unsent = false; }
        write(at);
        onSaved({ where: 'account', ok: true });
        if (unsent) send(onSaved);
        return;
      }
      if (r.status === 409 && r.data && r.data.code === 'changed_elsewhere') { clash = { rev: r.data.rev }; onSaved({ where: 'account', ok: false, newer: r.data.plan, gone: !r.data.plan, error: r.error }); return; }
      onSaved({ where: 'account', ok: false, error: r.error });
    });
    return busy;
  };
  addEventListener('pagehide', () => { if (account && unsent && timer && at.plan && !clash) put(true); });
  addEventListener('online', () => { if (account && unsent) send(); });
  if (account && unsent) send();
  return {
    problem,
    signedIn: () => account,
    waiting: () => !!clash,
    plan: () => at.plan,
    shared: () => shared,
    link: () => at.link || null,
    other: () => other,
    /** The other plan was used or turned down. */
    drop() { other = null; write(null, OTHER); },
    save(plan, onSaved = () => {}) {
      at = { ...at, plan: cleanPlan(plan), ...(account || at.account ? { account: true, who: who || at.who || null, unsent: true, rev: account ? rev : at.rev } : {}) };
      version += 1;
      const ok = write(at);
      onSaved({ where: 'browser', ok, error: ok ? null : 'This browser blocks saving, so the plan lasts only until you leave this page.' });
      if (account) { heard = onSaved; unsent = true; clearTimeout(timer); timer = setTimeout(() => send(onSaved), 700); }
    },
    /** The newer plan from the other device, taken as it is. */
    take(plan) { if (clash) { rev = clash.rev; clash = null; } clearTimeout(timer); timer = null; at = { ...at, plan, unsent: false, rev }; unsent = false; write(at); },
    /** This page's plan again, over the newer one just read. */
    overwrite(onSaved) { if (clash) { rev = clash.rev; clash = null; } unsent = true; return send(onSaved); },
    /** The plan is gone here and in the account. A plan changed on another device since is only deleted when `sure`. */
    async remove(sure = false) {
      clearTimeout(timer); timer = null;
      await busy;
      if (account && (rev || clash)) {
        const r = await api('/api/party-plan', { method: 'DELETE', body: sure ? {} : { rev } });
        if (!r.ok) return { ...r, changed: r.status === 409 };
        rev = 0; shared = false;
      }
      unsent = false; clash = null;
      at = { plan: null }; write(null);
      return { ok: true };
    },
    async share(on) {
      if (on && (timer || unsent)) await send();
      await busy;
      if (clash) return { ok: false, error: 'This plan was changed on another device. Choose which one to keep first.' };
      const r = await api('/api/party-plan', { method: 'POST', body: { share: on } });
      if (!r.ok) return r;
      shared = on;
      at.link = on ? `${location.origin}/party-plan/shared/#${r.data.token}` : null;
      write(at);
      return { ok: true, link: at.link };
    },
  };
}
