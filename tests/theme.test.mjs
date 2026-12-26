// Light and dark (public/theme.css, public/js/theme.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const css = readFileSync('public/theme.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const base = readFileSync('public/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const vars = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const blockAfter = (text, at) => { const i = text.indexOf('{', text.indexOf(at)); return text.slice(i + 1, text.indexOf('}', i)); };
const light = { ...vars(blockAfter(base, ':root')), ...vars(blockAfter(css, ':root {')) };
const system = vars(blockAfter(css, ':root:not([data-theme="light"])'));
const picked = vars(blockAfter(css, ':root[data-theme="dark"]'));
const dark = { ...light, ...picked };

const lum = (hex) => {
  const h = hex.replace('#', ''); const f = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('the system’s dark and the picked dark are the same colors', () => {
  assert.deepEqual(system, picked);
  assert.ok(Object.keys(picked).length > 25);
});

test('text tokens keep 4.5:1 on every surface they are used on, light and dark', () => {
  const pairs = [['ink', ['page', 'paper', 'sand', 'field', 'soft', 'track', 'good-soft', 'good-mid', 'warn-soft']], ['muted', ['page', 'paper', 'sand', 'field', 'soft']], ['link', ['page', 'paper', 'field', 'soft', 'good-soft', 'good-mid']],
    ['forest-ink', ['page', 'paper', 'sand', 'soft']], ['olive', ['page', 'paper', 'sand']], ['accent-dk', ['page', 'paper']], ['good-ink', ['good-mid']], ['warn-ink', ['warn-soft', 'warn-mid']], ['bad-ink', ['page', 'paper', 'bad-soft']],
    ['sale-ink', ['page', 'paper']], ['field-ink', ['page', 'paper']], ['on-light', ['cream', 'accent']], ['cream', ['forest', 'forest-2', 'charcoal']]];
  for (const [mode, t] of [['light', light], ['dark', dark]]) for (const [fg, list] of pairs) for (const bg of list) {
    const r = ratio(t[fg], t[bg]);
    assert.ok(r >= 4.5, `${mode}: --${fg} ${t[fg]} on --${bg} ${t[bg]} is ${r.toFixed(2)}`);
  }
});

test('dark surface colors are never text, and the light ones never carry the theme’s own text', () => {
  const bad = [];
  for (const f of readdirSync('public').filter((n) => n.endsWith('.css'))) {
    const t = readFileSync(`public/${f}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, sel, body] of t.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const says = (re) => re.test(body);
      // Forest and charcoal stay dark in dark mode: as text they need an accent fill (or cream) behind them in the same rule.
      if (says(/(?:^|[;\s])color:\s*var\(--(?:forest|forest-2|charcoal)\)/) && !says(/background(?:-color)?:\s*(?:var\(--(?:accent|cream|hot)\)|#)/)) bad.push(`${f}: ${sel.trim()} (dark text)`);
      if (says(/background(?:-color)?:\s*var\(--cream\)/) && !says(/(?:^|[;\s])color:/) && !/phone-screen|vid-play/.test(sel)) bad.push(`${f}: ${sel.trim()} (cream surface)`);
      if (says(/background(?:-color)?:\s*var\(--(?:page|paper|sand|soft|field)\)/) && says(/(?:^|[;\s])color:\s*(?:#|var\(--(?:on-light|cream)\))/)) bad.push(`${f}: ${sel.trim()} (fixed color on a theme surface)`);
    }
  }
  assert.deepEqual(bad, []);
});

test('every token a stylesheet uses for color exists', () => {
  const local = new Set();
  const used = new Map();
  // Some are numbers or colors a page or script sets in the element's own style (style="--m:5").
  for (const d of ['public/js', 'src']) for (const f of readdirSync(d).filter((n) => /\.m?js$/.test(n))) {
    for (const m of readFileSync(`${d}/${f}`, 'utf8').matchAll(/style="[^"]*?--([\w-]+):/g)) local.add(m[1]);
  }
  for (const f of readdirSync('public').filter((n) => n.endsWith('.css'))) {
    const t = readFileSync(`public/${f}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of t.matchAll(/--([\w-]+)\s*:/g)) local.add(m[1]);
    for (const m of t.matchAll(/(?:color|background|border[\w-]*|fill|stroke):[^;}]*var\(--([\w-]+)\)/g)) used.set(m[1], f);
  }
  for (const [name, f] of used) assert.ok(local.has(name) || name in light, `${f}: --${name}`);
});

function run(stored, blocked = false) {
  const attrs = {};
  const store = { ...stored };
  const window = {};
  runInNewContext(readFileSync('public/js/theme.js', 'utf8'), {
    window,
    document: { documentElement: { setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: (k) => { delete attrs[k]; } } },
    localStorage: { getItem: (k) => { if (blocked) throw new Error('blocked'); return store[k] ?? null; }, setItem: (k, v) => { if (blocked) throw new Error('blocked'); store[k] = v; }, removeItem: (k) => { delete store[k]; } },
  });
  return { attrs, store, theme: window.hpTheme };
}

test('theme.js: follows the system by default, keeps a choice, survives bad or blocked storage', () => {
  assert.deepEqual(run({}).attrs, {});
  assert.deepEqual(run({ hp_theme: 'purple' }).attrs, {});
  assert.deepEqual(run({ hp_theme: 'dark' }).attrs, { 'data-theme': 'dark' });
  const x = run({});
  x.theme.set('light');
  assert.equal(x.store.hp_theme, 'light');
  assert.deepEqual(x.attrs, { 'data-theme': 'light' });
  x.theme.set('system');
  assert.equal('hp_theme' in x.store, false);
  assert.deepEqual(x.attrs, {});
  const b = run({}, true);
  b.theme.set('dark');
  assert.deepEqual(b.attrs, { 'data-theme': 'dark' });
});
