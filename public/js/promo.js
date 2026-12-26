// Promo codes on the Account page (docs/PROMO-CODES.md). Everyone: a box to use a code. The site owner instead sees
// the codes: make one, copy its link, turn it off or on. The server decides who the owner is (/api/promo-codes).
import { api, clearMe, esc, fmtDate, listFrom, setStatus, toast } from './lib.js';

/** The code in a tester's link (/account/?promo=HUNT-7K3M-9QXT), or ''. */
export const promoFromUrl = (search = location.search) => (new URLSearchParams(search).get('promo') || '').trim().slice(0, 32);

export const promoLink = (code, origin = location.origin) => `${origin}/account/?promo=${encodeURIComponent(code)}`;

/** "Every state is open with your promo code until Jan 25, 2027." or '' without one. */
export function promoLine(access) {
  if (!access || !access.promo) return '';
  return `Every state is open with your promo code${access.promo.until ? ` until <strong>${esc(fmtDate(access.promo.until))}</strong>` : ''}.`;
}

/** The box where an account uses a code. `onAccess(access)` runs with the new Access. */
export function initPromo(box, access, onAccess) {
  const code = promoFromUrl();
  const line = promoLine(access);
  box.innerHTML = `
    ${line ? `<p>${line}</p>` : ''}
    <form class="hp-form" novalidate>
      <label>Promo code<input name="code" value="${esc(code)}" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="32" aria-describedby="promo-hint">
        <span id="promo-hint" class="hf-hint">For the HuntPlan website. App Store and Google Play codes are used in the store.</span></label>
      <p class="hp-status" role="alert" hidden></p>
      <button type="submit" class="btn btn-accent">Use code</button>
    </form>`;
  box.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = e.target.querySelector('[name=code]');
    const status = e.target.querySelector('.hp-status');
    const btn = e.target.querySelector('button');
    if (!input.value.trim()) { setStatus(status, 'Enter your promo code.', 'error'); input.focus(); return; }
    btn.disabled = true;
    setStatus(status, 'Checking your code…');
    const r = await api('/api/promo', { method: 'POST', body: { code: input.value } });
    btn.disabled = false;
    if (!r.ok) { setStatus(status, r.unauthorized ? 'Your session ended. Sign in again.' : r.error, 'error'); input.focus(); return; }
    clearMe();
    // Drop the code from the address, so reloading doesn't offer it again.
    if (code) history.replaceState(null, '', location.pathname);
    initPromo(box, r.data.access, onAccess);
    onAccess(r.data.access);
    toast(r.data.alreadyUsed ? 'You already have access from this code.' : 'Code accepted. Every state is open.', 'success');
  });
}

const codeFacts = (c) => [
  c.days ? `${c.days} ${c.days === 1 ? 'day' : 'days'} of access` : 'Access until you turn it off',
  c.maxUses ? `${c.uses} of ${c.maxUses} uses` : `${c.uses} ${c.uses === 1 ? 'use' : 'uses'}, no limit`,
].join(' · ');

/** The owner's list of codes and the form that makes one. */
export async function initPromoOwner(box) {
  const r = await api('/api/promo-codes');
  if (!r.ok) { box.innerHTML = `<p class="small" role="alert">${esc(r.error || 'Promo codes could not be loaded.')}</p>`; return; }
  let codes = listFrom(r.data, 'codes');
  box.innerHTML = `
    <p>Give a code to a tester. They make a free account, enter the code, and every state and Pro feature on this website opens. It doesn’t change the phone apps.</p>
    <form class="hp-form" novalidate>
      <label>Code (optional)<input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="32" aria-describedby="promo-code-hint">
        <span id="promo-code-hint" class="hf-hint">Leave blank for one that’s hard to guess, or type your own.</span></label>
      <label>Note to yourself (optional)<input name="note" autocomplete="off" maxlength="100"></label>
      <label>How long access lasts<select name="days">
        <option value="30">30 days</option><option value="90" selected>90 days</option><option value="365">1 year</option><option value="">Until I turn the code off</option>
      </select></label>
      <label>How many people can use it<input name="maxUses" type="number" min="1" max="100000" step="1" inputmode="numeric" value="10" aria-describedby="promo-max-hint">
        <span id="promo-max-hint" class="hf-hint">Leave blank for no limit.</span></label>
      <p class="hp-status" role="alert" hidden></p>
      <button type="submit" class="btn btn-accent">Make code</button>
    </form>
    <h3 class="acct-h3">Your codes</h3>
    <div class="acct-promo-list" aria-live="polite"></div>`;
  const list = box.querySelector('.acct-promo-list');

  function render() {
    if (!codes.length) { list.innerHTML = '<p class="small">No codes yet.</p>'; return; }
    list.innerHTML = `<ul class="acct-saved-list">${codes.map((c) => `<li>
      <div><strong>${esc(c.code)}</strong> <span class="hp-access hp-access-${c.active ? 'included' : 'locked'}">${c.active ? 'On' : 'Off'}</span>
        <p class="small">${esc(codeFacts(c))}${c.note ? ` · ${esc(c.note)}` : ''}</p></div>
      <div class="hp-row">
        ${c.active ? `<button type="button" class="btn btn-sm hp-btn-quiet" data-copy="${esc(c.code)}" aria-label="Copy link for ${esc(c.code)}">Copy link</button>` : ''}
        <button type="button" class="btn btn-sm hp-btn-quiet" data-toggle="${esc(c.code)}" aria-label="Turn ${c.active ? 'off' : 'on'} ${esc(c.code)}">Turn ${c.active ? 'off' : 'on'}</button>
      </div></li>`).join('')}</ul>
    <p class="small">Turning a code off ends access for everyone who used it. Turning it back on restores any time they had left.</p>`;
  }

  box.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const status = form.querySelector('.hp-status');
    const btn = form.querySelector('[type=submit]');
    const max = form.maxUses;
    // A number box gives '' for text it can't read; that must not become "no limit".
    if (max.validity.badInput || (max.value !== '' && !(Number.isInteger(Number(max.value)) && Number(max.value) >= 1))) {
      setStatus(status, 'Enter a whole number of people, or leave it blank for no limit.', 'error');
      max.focus();
      return;
    }
    btn.disabled = true;
    const r = await api('/api/promo-codes', {
      method: 'POST',
      body: { code: form.code.value, note: form.note.value, days: form.days.value ? Number(form.days.value) : null, maxUses: max.value ? Number(max.value) : null },
    });
    btn.disabled = false;
    if (!r.ok) { setStatus(status, r.error, 'error'); return; }
    setStatus(status, '');
    codes = [r.data.code, ...codes];
    form.reset();
    render();
    toast(`Code ${r.data.code.code} is ready to share`, 'success');
  });

  list.addEventListener('click', async (e) => {
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      const link = promoLink(copy.dataset.copy);
      try { await navigator.clipboard.writeText(link); toast('Link copied', 'success'); } catch { toast(`Copy this link: ${link}`); }
      return;
    }
    const b = e.target.closest('[data-toggle]');
    if (!b) return;
    const c = codes.find((x) => x.code === b.dataset.toggle);
    if (c.active && c.uses && !confirm(`Turn off ${c.code}? Everyone who used it loses the access it gave them.`)) return;
    b.disabled = true;
    const r = await api('/api/promo-codes', { method: 'PATCH', body: { code: c.code, active: !c.active } });
    if (!r.ok) { b.disabled = false; toast(r.error || 'Could not change that code.', 'error'); return; }
    codes = codes.map((x) => (x.code === c.code ? r.data.code : x));
    render();
    const again = [...list.querySelectorAll('[data-toggle]')].find((x) => x.dataset.toggle === c.code);
    if (again) again.focus();
  });
  render();
}
