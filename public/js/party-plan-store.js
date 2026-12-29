// Where the party plan is kept: this browser, and the account when signed in (/api/party-plan). The account's version
// number goes with each save, so a plan changed on another device is never written over without asking.
import { api, getMe, maybeSignedIn } from './lib.js';
import { cleanPlan } from './party-plan-core.js';

const KEY = 'hp_party_plan';
const read = () => { try { const x = JSON.parse(localStorage.getItem(KEY)); return x && x.plan ? { ...x, plan: cleanPlan(x.plan) } : null; } catch { return null; } };
const write = (x) => { try { if (x) localStorage.setItem(KEY, JSON.stringify(x)); else localStorage.removeItem(KEY); return true; } catch { return false; } };

/** Signing out leaves none of the account's own plan in this browser. */
export function forgetAccountPlan() { const x = read(); if (x && x.account) write(null); }

/**
 * { plan(), signedIn, shared(), link(), other(), problem, save(plan, onSaved), overwrite(onSaved), remove(), share(on) }
 * onSaved hears { where: 'browser' | 'account', ok, error, newer: plan | null }.
 */
export async function openPlan() {
  let at = read() || { plan: null };
  let rev = 0;
  let shared = false;
  let other = null; // a plan made here before signing in, when the account has its own
  let problem = null;
  let timer = null;
  let busy = Promise.resolve();
  let unsent = false;
  let version = 0; // counts this page's own changes
  const me = await getMe();
  let account = false;
  if (me) {
    const r = await api('/api/party-plan');
    if (r.ok) {
      account = true;
      rev = r.data.rev;
      shared = !!r.data.shared;
      if (r.data.plan) {
        const mine = at.plan && !at.account ? at.plan : at.account && at.unsent ? at.plan : null;
        if (mine && JSON.stringify(mine) !== JSON.stringify(r.data.plan)) other = mine;
        at = { plan: r.data.plan, account: true, link: shared && at.account ? at.link : null };
        write(at);
      } else if (at.plan && !at.account) {
        at = { ...at, account: true };
        unsent = true;
      } else if (at.account) { at = { plan: null }; write(null); }
    } else problem = r.error;
  } else if (at.account && !maybeSignedIn()) { at = { plan: null }; write(null); }

  const put = (keepalive = false) => api('/api/party-plan', { method: 'PUT', body: { plan: at.plan, rev }, keepalive });
  const send = (onSaved = () => {}) => {
    clearTimeout(timer); timer = null;
    // One save at a time: the next one needs the number this one gets.
    busy = busy.then(async () => {
      if (!unsent || !at.plan) return;
      const mine = version;
      const r = await put();
      if (r.ok) { rev = r.data.rev; if (mine === version) { unsent = false; at.unsent = false; write(at); } onSaved({ where: 'account', ok: true }); if (unsent) send(onSaved); return; }
      if (r.status === 409 && r.data && r.data.code === 'changed_elsewhere') { rev = r.data.rev; onSaved({ where: 'account', ok: false, newer: r.data.plan, gone: !r.data.plan, error: r.error }); return; }
      onSaved({ where: 'account', ok: false, error: r.error });
    });
    return busy;
  };
  addEventListener('pagehide', () => { if (account && unsent && timer && at.plan) put(true); });
  if (account && unsent) send();
  return {
    problem,
    signedIn: () => account,
    plan: () => at.plan,
    shared: () => shared,
    link: () => at.link || null,
    other: () => other,
    save(plan, onSaved = () => {}) {
      at = { ...at, plan: cleanPlan(plan), ...(account || at.account ? { account: true, unsent: true } : {}) };
      version += 1;
      const ok = write(at);
      onSaved({ where: 'browser', ok, error: ok ? null : 'This browser blocks saving, so the plan lasts only until you leave this page.' });
      if (account) { unsent = true; clearTimeout(timer); timer = setTimeout(() => send(onSaved), 700); }
    },
    /** The newer plan from the other device, taken as it is. */
    take(plan) { at = { ...at, plan, unsent: false }; unsent = false; write(at); },
    /** This page's plan again, over the newer one just read. */
    overwrite: (onSaved) => { unsent = true; return send(onSaved); },
    async remove() {
      clearTimeout(timer); timer = null;
      await busy;
      unsent = false;
      if (account) { const r = await api('/api/party-plan', { method: 'DELETE' }); if (!r.ok) return r; rev = 0; shared = false; }
      at = { plan: null }; write(null);
      return { ok: true };
    },
    async share(on) {
      if (on && timer) await send();
      await busy;
      const r = await api('/api/party-plan', { method: 'POST', body: { share: on } });
      if (!r.ok) return r;
      shared = on;
      at.link = on ? `${location.origin}/party-plan/shared/#${r.data.token}` : null;
      write(at);
      return { ok: true, link: at.link };
    },
  };
}
