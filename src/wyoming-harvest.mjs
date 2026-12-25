// Wyoming's harvest figures, one per hunt.
//
// WGFD's harvest report prints a line for each hunt area, license type and, for deer, each kind of deer: mule deer in
// one table and white-tailed deer in another. A hunt that covers several areas has several lines, and the app data
// carries only the last of them as the hunt's success. All the lines are in `trophy_indicators`, so the hunt's own
// figure is taken from them here:
//   - one line (one area, one kind of deer): its percent as printed (`harvest_success_published`);
//   - several areas, or residents and nonresidents on separate lines: animals taken over hunters, added up over the
//     lines (`harvest_success_worked_out`), and nothing under `harvest_success_published`;
//   - a deer hunt in both tables: the mule deer figure, with the white-tailed figure named in the note. The two are
//     never added, because the same hunter is counted in both;
//   - no hunter on any line: no figure, with the reason.
// `harvest_lines` keeps every line used, `harvest_total` their sums.

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const r1 = (n) => Math.round(n * 10) / 10;
const WHITETAIL_FROM = 23; // wgfd_harvest_2025_deer_m33467.pdf: table 8, white-tailed deer, starts on this page
const DEER_FILE = 'wgfd_harvest_2025_deer_m33467.pdf';

const kindOf = (t) => (t.source.file === DEER_FILE ? (t.source.page >= WHITETAIL_FROM ? 'White-tailed deer' : 'Mule deer') : null);

/** "77 National Elk Refuge" → the line belongs to another license when it starts "(Other)". */
const otherLicense = (t) => /^\(Other\)/i.test(String(t.source.line || '').trim());

function total(lines) {
  const add = (k) => lines.reduce((s, t) => s + (t[k] || 0), 0);
  const classes = {};
  for (const t of lines) for (const [k, n] of Object.entries(t.antler_classes_published || {})) if (isNum(n)) classes[k] = (classes[k] || 0) + n;
  const hunters = add('hunters_published');
  const taken = add('harvest_published');
  return { hunters, taken, days: add('hunter_days_published'), classes, pct: hunters ? r1((taken / hunters) * 100) : null };
}

/** The features of one Wyoming hunt with its harvest figure put right (a copy; the lines stay as they are). */
export function wyomingHarvest(f) {
  const all = (f && Array.isArray(f.trophy_indicators) ? f.trophy_indicators : []).filter((t) => t && t.source && isNum(t.hunters_published));
  if (!all.length) return f;
  const own = all.some((t) => !otherLicense(t)) ? all.filter((t) => !otherLicense(t)) : all;
  const groups = new Map();
  for (const t of own) { const k = kindOf(t); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); }
  const withHunters = [...groups].map(([kind, lines]) => ({ kind, lines, ...total(lines) })).filter((g) => g.hunters > 0);
  const main = withHunters.find((g) => g.kind === 'Mule deer') || withHunters[0] || null;
  const { harvest_success_published: _p, harvest_success_source: _s, ...rest } = f;
  const year = all[0].year;
  const lines = own.map((t) => ({
    kind: kindOf(t), area: t.source.unit_header_line || null, residency: t.residency, hunters: t.hunters_published, taken: t.harvest_published,
    days: t.hunter_days_published ?? null, success_pct: t.success_pct_published ?? null,
  }));
  const out = { ...rest, harvest_year: year, harvest_lines: lines };
  if (!main) {
    return { ...out, harvest_success_published: null, harvest_success_published_reason: `WGFD’s ${year} harvest report shows no hunters for this hunt, so there is no success rate.` };
  }
  const others = withHunters.filter((g) => g !== main);
  const res = new Set(main.lines.map((t) => t.residency));
  const areas = new Set(main.lines.map((t) => t.source.unit_header_line));
  const notes = [];
  if (main.kind && groups.size > 1) notes.push(`This is the ${main.kind.toLowerCase()} figure.${others.map((g) => ` ${g.kind}: ${g.pct}%${g.lines.length > 1 ? ', worked out' : ''}, from ${g.hunters.toLocaleString('en-US')} hunters.`).join('')} WGFD prints the two in separate tables.`);
  const used = main.lines.length;
  if (used > 1) {
    const what = [areas.size > 1 ? 'a line for each hunt area' : '', res.size > 1 ? 'residents and nonresidents on separate lines' : ''].filter(Boolean).join(', with ');
    notes.push(`WGFD prints ${what || `${used} lines`}. The rate is worked out from the ${used} lines: ${main.taken.toLocaleString('en-US')} taken by ${main.hunters.toLocaleString('en-US')} hunters.${areas.size > 1 ? ' Someone who hunted in two areas is counted in both.' : ''}`);
  } else if (res.has('R')) notes.push('WGFD’s line is for residents. It prints none for nonresidents.');
  out.harvest_total = { hunters: main.hunters, taken: main.taken, days: main.days, classes: main.classes, kind: main.kind };
  if (notes.length) out.harvest_success_note = notes.join(' ');
  const single = used === 1 && isNum(main.lines[0].success_pct_published);
  if (single) return { ...out, harvest_success_published: main.lines[0].success_pct_published, harvest_success_source: main.lines[0].source };
  return {
    ...out,
    harvest_success_published: null,
    harvest_success_published_reason: `WGFD prints several lines for this hunt and no single success rate. Worked out from them: ${main.pct}%.`,
    harvest_success_worked_out: main.pct,
  };
}
