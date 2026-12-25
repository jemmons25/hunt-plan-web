// The rows of /data/quality/<state>.json (src/data-quality-pages.mjs recordsDoc) are lists, not named fields:
//   [web code, hunt number, animal, hunt name, gaps]     gaps = the places of the missing facts in `fields`, "038"
// so the usual check by field name can't read them. This one checks every value: the first four must be word for word
// what the state's public hunt list says of that same hunt, and the gaps can only be places in the list of facts. A Pro
// figure (odds, applicants, points, harvest) put anywhere in a row, or anywhere else in the file, fails.

/** Oregon and Idaho lists hold the hunt number; its page address is the number as a slug ("Panhandle A" → panhandle-a). */
const slug = (v) => String(v).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const oneLine = (v) => String(v || '').replace(/\s+/g, ' ').slice(0, 90);

/** The public hunt list of either kind (/data/w/<state>/index.json or /data/<state>/<year>.json) as code → hunts. */
export function publicHunts(list) {
  const out = new Map();
  for (const h of Array.isArray(list) ? list : []) {
    const code = String(h.code ?? slug(h.huntCode ?? '')).toLowerCase();
    const name = [oneLine(h.name), oneLine((Array.isArray(h.units) ? h.units : []).join(', '))];
    out.set(code, [...(out.get(code) || []), { id: String(h.hunt_id ?? h.huntCode ?? ''), species: String(h.species || ''), names: new Set(name) }]);
  }
  return out;
}

/** What is wrong with one quality file: [] when every value is public. `fields` is FIELDS as [[key, words]]. */
export function qualityProblems(doc, hunts, fields) {
  const bad = [];
  const extra = Object.keys(doc || {}).filter((k) => !['slug', 'state', 'fields', 'hunts'].includes(k));
  if (extra.length) bad.push(`unknown keys: ${extra.join(', ')}`);
  if (JSON.stringify(doc && doc.fields) !== JSON.stringify(Object.fromEntries(fields))) bad.push('the list of facts is not the page’s own');
  if (!Array.isArray(doc && doc.hunts)) return [...bad, 'no list of hunts'];
  for (const row of doc.hunts) {
    const at = `row ${JSON.stringify(row).slice(0, 80)}`;
    if (!Array.isArray(row) || row.length !== 5 || row.some((v) => typeof v !== 'string')) { bad.push(`${at}: not five texts`); continue; }
    const [code, id, species, name, gaps] = row;
    const same = hunts.get(code.toLowerCase()) || [];
    if (!same.length) bad.push(`${at}: not a hunt in the public list`);
    else if (!same.some((h) => h.id.toLowerCase() === id.toLowerCase() && h.species === species && h.names.has(name))) bad.push(`${at}: not what the public list says of this hunt`);
    const places = [...gaps].map(Number);
    if (!/^\d+$/.test(gaps) || places.some((n, i) => n >= fields.length || (i && n <= places[i - 1]))) bad.push(`${at}: the last value is not a list of missing facts`);
  }
  return bad;
}
