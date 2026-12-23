// HuntPlan app core helpers — app/src/core/format.js, copied verbatim (OR HuntPlan 2.1.5 build 159, branch multi-state).
// tests/tools.test.mjs checks every declaration below against the app's source text.
export function pointValue(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function formatPercent(value) {
  if (value === undefined || value === null || Number.isNaN(Number(value))) return 'N/A';
  const n = Number(value);
  if (n >= 99.95) return '100%';
  if (n <= 0) return '0%';
  if (n < 0.1) return `${n.toFixed(2)}%`;
  if (n < 1) return `${n.toFixed(1)}%`;
  if (n < 25 && Math.abs(n - Math.round(n)) > 0.05) return `${n.toFixed(1)}%`;
  return `${Math.round(n)}%`;
}

export function firstUsableMapUrl(...values) {
  return values
    .flat()
    .map((value) => String(value || '').trim())
    .find((value) => /^https?:\/\//i.test(value)) || null;
}

export function getSelectedHunterObjects(hunters, selectedNames) {
  const names = Array.isArray(selectedNames) ? selectedNames : [];
  const selected = hunters.filter((h) => names.includes(h.name));
  return selected.length ? selected : hunters.filter((h) => h.selected);
}

export function formatChance(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return 'N/A';
  return formatPercent(value);
}
