// Report incorrect data — enhances <form id="report-form" data-email="support@…">.
// POSTs /api/report-data; if the API can't be reached, falls back to a prefilled email.

import { api, esc, setStatus, focusEl, initHeader } from './lib.js';

const form = document.getElementById('report-form');
if (form) init(form);

function init(form) {
  initHeader();
  const email = form.getAttribute('data-email') || (form.getAttribute('action') || '').replace(/^mailto:/, '').split('?')[0] || '';

  // Optional reply email (not required; only used to follow up on this report).
  if (!form.elements.namedItem('email')) {
    const label = document.createElement('label');
    label.className = 'full';
    label.innerHTML = 'Your email (optional, so we can follow up)<input name="email" type="email" autocomplete="email">';
    const btn = form.querySelector('[type=submit]');
    form.insertBefore(label, btn);
  }
  const status = document.createElement('p');
  status.className = 'hp-status full';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.hidden = true;
  form.appendChild(status);

  // Prefill from links such as /report-data/?state=oregon&huntCode=XYZ&year=2025
  const q = new URLSearchParams(location.search);
  const codeField = form.elements.namedItem('hunt_code') || form.elements.namedItem('huntCode');
  const stateField = form.elements.namedItem('state');
  if (q.get('huntCode') && codeField) codeField.value = q.get('huntCode');
  if (q.get('year') && form.elements.namedItem('year')) form.elements.namedItem('year').value = q.get('year');
  if (q.get('state') && stateField) {
    const want = q.get('state').toLowerCase();
    const opt = [...stateField.options].find((o) => slug(o.value || o.textContent) === want || slug(o.textContent) === want);
    if (opt) stateField.value = opt.value || opt.textContent;
  }

  // Capture phase on document runs before any older inline submit handler on the form.
  document.addEventListener('submit', async (e) => {
    if (e.target !== form) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!form.checkValidity()) {
      form.reportValidity();
      const bad = form.querySelector(':invalid');
      if (bad) bad.focus();
      return;
    }
    const fd = new FormData(form);
    const body = {
      state: slug(String(fd.get('state') || '')),
      huntCode: String(fd.get('hunt_code') || fd.get('huntCode') || '').trim(),
      year: fd.get('year') ? Number(fd.get('year')) || String(fd.get('year')) : null,
      issue: String(fd.get('issue') || ''),
      explanation: String(fd.get('explanation') || '').trim(),
      source: String(fd.get('source') || '').trim(),
    };
    const reply = String(fd.get('email') || '').trim();
    if (reply) body.email = reply;

    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    setStatus(status, 'Sending your report…');
    const r = await api('/api/report-data', { method: 'POST', body });
    btn.disabled = false;

    if (r.ok) {
      const id = r.data && r.data.id;
      const box = document.createElement('div');
      box.className = 'empty-state hp-empty';
      box.setAttribute('role', 'status');
      box.innerHTML = `<h2 tabindex="-1">Thanks — your report was received</h2>
        <p>We’ll check it against the official agency source and correct the data if needed.${id ? ` Reference: <strong>${esc(id)}</strong>.` : ''}</p>
        <p><a class="btn btn-accent" href="/report-data/">Report another issue</a></p>`;
      form.replaceWith(box);
      focusEl(box.querySelector('h2'));
      return;
    }
    if (r.status === 400 || r.status === 422) {
      setStatus(status, r.error || 'Please check the form and try again.', 'error');
      return;
    }
    // API unavailable → email fallback so the report is never lost.
    if (!email) { setStatus(status, 'Data unavailable: the report could not be sent. Please try again later.', 'error'); return; }
    const lines = Object.entries({ State: fd.get('state'), 'Hunt code': body.huntCode, 'Data year': fd.get('year'), Issue: body.issue, 'What’s wrong': body.explanation, Source: body.source, 'Reply email': reply })
      .filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`);
    const href = `mailto:${email}?subject=${encodeURIComponent(`Data report: ${fd.get('state') || ''} ${body.huntCode}`.trim())}&body=${encodeURIComponent(lines.join('\n'))}`;
    setStatus(status, 'We couldn’t reach HuntPlan right now, so your email app is opening with the report filled in.', 'info');
    status.insertAdjacentHTML('beforeend', ` <a href="${esc(href)}">Open the email</a> or write to <a href="mailto:${esc(email)}">${esc(email)}</a>.`);
    location.href = href;
  }, true);
}

function slug(s) {
  return String(s || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
