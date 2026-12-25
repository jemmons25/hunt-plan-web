// The record list on /data-quality/, without the page: public/js/quality.js shows it, tests/data-quality.test.mjs checks it.
// A file (dist/data/quality/<slug>.json) is { slug, state, fields: { key: words }, hunts: [[code, number, species, name, gaps]] };
// `gaps` is one digit per missing field, its place in `fields`.

export const PAGE = 25;
// The last two fields are agency reports, not required facts.
const REPORTS = new Set(['draw', 'harvest']);

/** The hunts of `docs` that miss `field` ("any" = any required fact): [{ slug, state, code, id, species, name, missing: [words] }]. */
export function pick(docs, field) {
  const out = [];
  for (const d of docs) {
    const keys = Object.keys(d.fields);
    for (const [code, id, species, name, gaps] of d.hunts) {
      const miss = [...gaps].map((i) => keys[Number(i)]);
      if (!(field === 'any' ? miss.some((k) => !REPORTS.has(k)) : miss.includes(field))) continue;
      out.push({ slug: d.slug, state: d.state, code, id, species, name, missing: miss.map((k) => d.fields[k]) });
    }
  }
  return out;
}

/** One page of a list: { rows, page, pages, from, to, total }; a page number out of range is brought back in. */
export function pageOf(rows, page, size = PAGE) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(Math.max(1, Math.trunc(Number(page)) || 1), pages);
  return { rows: rows.slice((p - 1) * size, p * size), page: p, pages, from: rows.length ? (p - 1) * size + 1 : 0, to: Math.min(p * size, rows.length), total: rows.length };
}
