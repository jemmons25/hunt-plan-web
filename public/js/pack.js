// A long list of alike objects, packed by column with every repeated value written once: the hunt lists a phone loads are
// a quarter of their size this way. packRows (build, src/list-emit.mjs) and unpackRows (browser, hunt-data.js) lose
// nothing: unpackRows(packRows(rows)) is the same rows, with the same keys in the same order.
//
//   { n: rows, k: [key], c: [column] }   column = [values] | { d: [distinct values], i: [index into d, -1 = no such key] }

export function packRows(rows) {
  const at = new Map();
  for (const r of rows) for (const k of Object.keys(r)) if (!at.has(k)) at.set(k, at.size);
  const k = [...at.keys()];
  const c = k.map((key) => {
    const text = rows.map((r) => (key in r && r[key] !== undefined ? JSON.stringify(r[key]) : null));
    const ids = new Map();
    for (const t of text) if (t !== null && !ids.has(t)) ids.set(t, ids.size);
    if (!text.includes(null) && ids.size * 2 > rows.length) return rows.map((r) => r[key]);
    return { d: [...ids.keys()].map((t) => JSON.parse(t)), i: text.map((t) => (t === null ? -1 : ids.get(t))) };
  });
  return { n: rows.length, k, c };
}

/** Rows that share a value share the object, so treat them as read-only. */
export function unpackRows(p) {
  const out = Array.from({ length: p.n }, () => ({}));
  p.k.forEach((key, j) => {
    const col = p.c[j];
    if (Array.isArray(col)) for (let r = 0; r < p.n; r++) out[r][key] = col[r];
    else for (let r = 0; r < p.n; r++) if (col.i[r] >= 0) out[r][key] = col.d[col.i[r]];
  });
  return out;
}
