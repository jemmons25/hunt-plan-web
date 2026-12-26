// "Choose your states" on the Account page, for a "pick your states" plan (any 3 states for one yearly price).
// Shown only when /api/me's access has `picks` (an active pick plan). Reads and saves /api/picks; the chosen states
// open on this website and in every HuntPlan app signed in to the same account.
import { api, esc, setStatus, toast } from './lib.js';

const fmtDay = (isoStr) => {
  const d = new Date(isoStr);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
};

/** Mounts the picker in `box`. `onAccess(access)` is called with the new Access after a save. */
export async function initStatePicks(box, onAccess) {
  if (!box) return;
  box.innerHTML = '<p class="small">Loading your states…</p>';
  const r = await api('/api/picks');
  if (!r.ok) {
    box.innerHTML = `<p class="small" role="alert">${esc(r.error || 'Your states could not be loaded.')}</p>`;
    return;
  }
  render(box, r.data, onAccess);
}

function render(box, p, onAccess) {
  if (!p.allowed) {
    box.closest('section')?.setAttribute('hidden', '');
    return;
  }
  box.closest('section')?.removeAttribute('hidden');
  const chosen = new Set(p.chosen);
  const until = p.changeUntil ? fmtDay(p.changeUntil) : '';
  const rule = p.canChange
    ? chosen.size
      ? `You can change your states until <strong>${esc(until)}</strong>. After that they stay set until your plan renews, and you can change them again for ${p.changeDays} days after each renewal.`
      : `Choose up to ${p.allowed} states. You can change them for ${p.changeDays} days after you first choose, and again for ${p.changeDays} days after each renewal.`
    : `Your states are set until your plan renews. You can change them for ${p.changeDays} days after each renewal.`;

  box.innerHTML = `<p>${rule}</p>
    <form class="acct-picks" novalidate>
      <fieldset ${p.canChange ? '' : 'disabled'}>
        <legend class="visually-hidden">Choose up to ${p.allowed} states</legend>
        <ul class="acct-picks-list" role="list">${p.pickable
          .map(
            (s) => `<li><label class="acct-pick"><input type="checkbox" name="state" value="${esc(s.slug)}"${chosen.has(s.slug) ? ' checked' : ''}> ${esc(s.name)}</label></li>`,
          )
          .join('')}</ul>
      </fieldset>
      <p class="small acct-picks-count" aria-live="polite"></p>
      ${p.canChange ? '<button type="submit" class="btn btn-accent">Save my states</button>' : ''}
      <p class="small acct-picks-status" role="status"></p>
    </form>`;

  const form = box.querySelector('form');
  const boxes = [...form.querySelectorAll('input[name="state"]')];
  const count = form.querySelector('.acct-picks-count');
  const update = () => {
    const n = boxes.filter((b) => b.checked).length;
    count.textContent = `${n} of ${p.allowed} chosen`;
    if (p.canChange) for (const b of boxes) b.disabled = !b.checked && n >= p.allowed;
  };
  form.addEventListener('change', update);
  update();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const states = boxes.filter((b) => b.checked).map((b) => b.value);
    const status = form.querySelector('.acct-picks-status');
    if (!states.length) {
      setStatus(status, 'Choose at least one state.', 'error');
      return;
    }
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    setStatus(status, 'Saving…');
    const r = await api('/api/picks', { method: 'PUT', body: { states } });
    btn.disabled = false;
    if (!r.ok) {
      setStatus(status, r.error || 'Your states could not be saved.', 'error');
      return;
    }
    toast('Your states are saved.');
    if (r.data.access && onAccess) onAccess(r.data.access);
    render(box, r.data, onAccess);
  });
}
