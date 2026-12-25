// "Try it" on /draw-systems/<slug>/: the state's own draw arithmetic, step by step. Not an odds prediction.
// The rules are in engine/draw-rules/<slug>.js, one module per state. src/draw-system-pages.mjs renders the first
// result with the same functions, so the page reads the same without JavaScript; the form appears once this runs.

const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const startValues = (calc) =>
  Object.fromEntries(calc.fields.map((f) => [f.key, f.type === 'members' ? [...f.start] : f.start]));

/** The start values in words, e.g. "Bonus points: 5 and 2 · Tags in the hunt: 50". */
export function valuesInWords(calc, values) {
  return calc.fields
    .map((f) => {
      const v = values[f.key];
      if (f.type === 'members') return `${f.label}: ${v.length > 1 ? `${v.slice(0, -1).join(', ')} and ${v[v.length - 1]}` : v[0]}`;
      if (f.type === 'select') return `${f.label.replace(/\?$/, '')}: ${(f.options.find(([o]) => o === v) || [v, v])[1]}`;
      return `${f.label}: ${Number(v).toLocaleString('en-US')}`;
    })
    .join(' · ');
}

export function resultHtml(result) {
  return `<p class="ds-big"><span>${escHtml(result.bigLabel)}</span> <strong>${escHtml(result.big)}</strong></p>
<ol class="ds-math">${result.steps.map(([label, value]) => `<li><span>${escHtml(label)}</span> <b>${escHtml(value)}</b></li>`).join('')}</ol>
${(result.notes || []).map((n) => `<p class="small">${escHtml(n)}</p>`).join('')}`;
}

const memberRow = (id, f, points, i, count) => `<div class="ds-member"><label for="${id}-${i}">Hunter ${i + 1}</label>
<input id="${id}-${i}" data-member type="number" inputmode="numeric" min="0" max="99" step="1" value="${escHtml(points)}">
${count > 1 ? `<button type="button" class="ds-remove" data-remove="${i}" aria-label="Remove hunter ${i + 1}">Remove</button>` : ''}</div>`;

export function formHtml(calc, values, prefix) {
  return calc.fields
    .map((f) => {
      const id = `${prefix}-${f.key}`;
      if (f.type === 'members') {
        const list = values[f.key];
        return `<fieldset class="ds-members" data-field="${escHtml(f.key)}"><legend>${escHtml(f.label)}</legend>
${list.map((p, i) => memberRow(id, f, p, i, list.length)).join('')}
<button type="button" class="btn btn-sm btn-ghost btn-ghost-dark" data-add>Add a hunter</button></fieldset>`;
      }
      if (f.type === 'select')
        return `<p class="ds-field"><label for="${id}">${escHtml(f.label)}</label><select id="${id}" data-field="${escHtml(f.key)}">${f.options
          .map(([v, l]) => `<option value="${escHtml(v)}"${v === values[f.key] ? ' selected' : ''}>${escHtml(l)}</option>`)
          .join('')}</select></p>`;
      return `<p class="ds-field"><label for="${id}">${escHtml(f.label)}</label><input id="${id}" data-field="${escHtml(f.key)}" type="number" inputmode="numeric" min="${f.min}" max="${f.max}" step="1" value="${escHtml(values[f.key])}"></p>`;
    })
    .join('\n');
}

/** Checked values → the result, or { error } with words for the reader. */
export function runCalc(calc, values) {
  try {
    for (const f of calc.fields) {
      const v = values[f.key];
      if (f.type === 'number' && !(Number.isInteger(v) && v >= f.min && v <= f.max))
        return { error: `${f.label}: type a whole number from ${f.min.toLocaleString('en-US')} to ${f.max.toLocaleString('en-US')}.` };
      if (f.type === 'members' && !v.every((p) => Number.isInteger(p) && p >= 0 && p <= 99)) return { error: 'Points must be whole numbers from 0 to 99.' };
    }
    return { result: calc.run(values) };
  } catch (err) {
    if (err instanceof RangeError) return { error: err.message };
    throw err;
  }
}

const toNumber = (el) => (el.value.trim() === '' ? NaN : Number(el.value));

function mount(box, calc) {
  const form = box.querySelector('form');
  const out = box.querySelector('[data-out]');
  const status = box.querySelector('[data-status]');
  const values = startValues(calc);
  const members = calc.fields.find((f) => f.type === 'members');

  const draw = () => { form.innerHTML = formHtml(calc, values, box.id); };
  const read = () => {
    for (const f of calc.fields) {
      const el = form.querySelector(`[data-field="${f.key}"]`);
      values[f.key] = f.type === 'members' ? [...el.querySelectorAll('[data-member]')].map(toNumber) : f.type === 'number' ? toNumber(el) : el.value;
    }
  };
  const update = () => {
    const { result, error } = runCalc(calc, values);
    out.innerHTML = error ? `<p class="ds-error">${escHtml(error)}</p>` : resultHtml(result);
    status.textContent = error || `${result.bigLabel} ${result.big}`;
  };

  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('input', () => { read(); update(); });
  form.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    const remove = e.target.closest('[data-remove]');
    if (!members || (!add && !remove)) return;
    read();
    const list = values[members.key];
    // One more than the state allows can be added, so the reader sees the state's own limit explained.
    if (add && list.length <= members.max) list.push(0);
    if (remove && list.length > 1) list.splice(Number(remove.dataset.remove), 1);
    draw();
    const inputs = form.querySelectorAll('[data-member]');
    (add ? inputs[inputs.length - 1] : form.querySelector('[data-add]')).focus();
    update();
  });
  draw();
  form.hidden = false;
  const example = box.querySelector('[data-example]');
  if (example) example.hidden = true;
}

if (typeof document !== 'undefined') {
  const boxes = [...document.querySelectorAll('[data-draw-sim]')];
  if (boxes.length)
    import(`/engine/draw-rules/${boxes[0].dataset.drawSim}.js`).then((rules) => {
      for (const box of boxes) {
        const calc = rules.calculators.find((c) => c.id === box.dataset.calc);
        if (calc) mount(box, calc);
      }
    });
}
