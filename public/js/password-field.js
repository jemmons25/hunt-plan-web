// A password box with a button that shows what was typed. The box goes back to hidden when the form is sent, so
// browsers and password managers still see a password field.
let n = 0;
const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/><path class="pw-off" d="M4 4l16 16"/></svg>';

/** Our own fixed text only: nothing here is escaped. `attrs`: more attributes for the input; `after`: a hint below it. */
export function passwordField(label, name, attrs, after = '') {
  const id = `pw-${n += 1}`;
  return `<div class="pw-field"><label for="${id}">${label}</label><div class="pw-box"><input id="${id}" type="password" name="${name}" ${attrs} required autocapitalize="none" spellcheck="false"><button type="button" class="pw-show" aria-label="Show ${label.toLowerCase()}" aria-pressed="false" aria-controls="${id}" title="Show">${EYE}</button></div>${after}</div>`;
}

const set = (b, on) => {
  const input = document.getElementById(b.getAttribute('aria-controls'));
  if (!input) return;
  input.type = on ? 'text' : 'password';
  b.setAttribute('aria-pressed', String(on));
  b.title = on ? 'Hide' : 'Show';
};

if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.pw-show');
    if (b) set(b, b.getAttribute('aria-pressed') !== 'true');
  });
  document.addEventListener('submit', (e) => { for (const b of e.target.querySelectorAll('.pw-show')) set(b, false); }, true);
}
