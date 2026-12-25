// The rules that turn source records into registry entries (scripts/build-registry.mjs). Pure functions, no I/O.
//
// Entry: { id, title, url, type, feeds: [], regulation_year, year, cadence, cited, published, last_fetched, sha256,
//          bytes, last_modified, release_window, from: [], members?, prior? }
//   type            html | pdf | xlsx | csv | json | gis | other
//   feeds           what the source fills in on the site: FEEDS below; [] when its title does not say
//   regulation_year as printed in the title or file name ("2026-2027"); `year` is its first year as a number
//   cadence         weekly (checked every week) | archive (an older year's file; checked with --all)
//   cited           true when a hunt or draw record on the site names this file
//   members         a series: how many pages of one kind the entry stands for (one page per hunt or per unit)
//   prior           older copies of the same address we read: [{ last_fetched, sha256, published }]
//   release_window  only when the agency states one: { text, url }; otherwise null. Never worked out by us.

export const FEEDS = Object.freeze(['hunts', 'fees', 'deadlines', 'draw results', 'harvest', 'rules', 'maps']);

const FEED_RE = [
  ['maps', /\b(gis|shape ?files?|boundar(?:y|ies)|geojson|layer|maps?|atlas|elevation|census|tiger|ownership|surface management|wilderness|kml|kmz|pad-us|mvum|landfire|nlcd|access (?:area|map|data)|block management|walk-?in|hunter management areas?|trust land|open fields)\b/i],
  ['draw results', /\b(draw(?:ing)? (?:odds|results?|stat|recap|report|recaps)|drawing statistics|draw recap|drawn out at|odds|bonus[- ]point (?:report|and application|drawing|totals?|draw)|preference point (?:totals|statistics|report|draw)|point summary|demand report|applicants?|special hunts? (?:drawing )?stat\w*|permit hunt drawing|application (?:trend|comparison)|results by hunt)\b/i],
  ['harvest', /\b(harvest|survey summary|hunter success|hunt statistics|big ?game (?:annual )?report|big game hunting statistics|harvested|annual reports?|general reports?|age data|hunt forecast)\b/i],
  ['fees', /\b(fees?|prices?|cost of|license list|licen[cs]e and tag|price lock)\b/i],
  ['deadlines', /\b(deadlines?|application (?:period|dates?|drawing dates)|drawing dates|dates and deadlines|how to apply|apply|application information|calendar|important dates|draw (?:schedule|dates))\b/i],
  ['hunts', /\b(hunt (?:tables?|planner|numbers?|codes?|details?|information|list|descriptions?)|permit hunt information|supplement|seasons?|proclamation|digest|big game (?:brochure|regulations|booklet|hunting regulations)|hunting regulations|brochures?|hunting rules|guidebook|field regulations|quotas?|chapter \d+|season setting|hunt by species|commission regulation|leftover|over-the-counter|zone)\b/i],
  ['rules', /\b(regulations?|rules?|statutes?|rcw|wac|arm|nac|nrs|nmac|idapa|title 14|ccr|brochures?|digest|proclamation|guidebook|legal|hunter education|weapons?|bonus points?|preference points?|points?|draw works|faqs?|residency|chapter w?-?\d+|youth|mentor\w*|landowner|party|refund|surrender|eligib\w*|tagging|reporting|code of)\b/i],
];

/** What a source fills in, read from its title and file name only. An unnamed purpose stays []. */
export function feedsOf(title, file = '', url = '') {
  let path = '';
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch {
    path = '';
  }
  const words = `${title || ''} ${file} ${path}`.replace(/[_/.+-]+/g, ' ');
  const raw = `${title || ''} ${file}`;
  return FEEDS.filter((k) => {
    const re = FEED_RE.find((x) => x[0] === k)[1];
    return re.test(words) || re.test(raw);
  });
}

export function typeOf({ content_type: ct = '', url = '', file = '' } = {}) {
  const c = String(ct || '').toLowerCase();
  const name = `${file} ${url}`.toLowerCase();
  if (/geo\+json|shapefile|vnd\.google-earth/.test(c) || /\.(geojson|kml|kmz|shp|gdb)\b/.test(name)) return 'gis';
  if (/arcgis\/rest|\/mapserver|\/featureserver|\/imageserver/.test(name)) return 'gis';
  if (/pdf/.test(c) || /\.pdf\b/.test(name)) return 'pdf';
  if (/spreadsheet|ms-excel/.test(c) || /\.xlsx?\b/.test(name)) return 'xlsx';
  if (/csv/.test(c) || /\.csv\b/.test(name)) return 'csv';
  if (/zip/.test(c)) return /tiger|census|shape|gis|boundar|unit/.test(name) ? 'gis' : 'other';
  if (/json/.test(c)) return 'json';
  if (!c || /html|xml/.test(c)) return 'html';
  return 'other';
}

const YEAR = '(20[12]\\d)';
/** The regulation year in a title or file name: "2026-2027", "2026-27" → { text, year: 2026 }; "2026" → the same. */
export function yearIn(text) {
  const s = String(text || '').replace(/[_+]/g, ' ');
  const span = [...s.matchAll(new RegExp(`(?<!\\d)${YEAR}\\s?[-–/]\\s?(20[12]\\d|\\d{2})(?!\\d|[-–/]\\d)`, 'g'))]
    .map((m) => ({ text: m[0].replace(/\s/g, '').replace(/[–/]/, '-'), year: Number(m[1]), end: Number(m[2].length === 2 ? `20${m[2]}` : m[2]) }))
    .filter((x) => x.end - x.year >= 1 && x.end - x.year <= 2)
    .sort((a, b) => b.year - a.year)[0];
  const one = [...s.matchAll(new RegExp(`(?<!\\d)${YEAR}(?!\\d)`, 'g'))].map((m) => Number(m[1])).sort((a, b) => b - a)[0];
  if (span && (!one || span.year >= one - 2)) return { text: span.text, year: span.year };
  return one ? { text: String(one), year: one } : { text: null, year: null };
}

/** One address, whatever its scheme, "www.", letter case of the host, trailing slash or fragment. */
export function urlKey(url) {
  try {
    const u = new URL(url);
    return `${u.host.toLowerCase().replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${u.search}`;
  } catch {
    return String(url);
  }
}

/** Pages of one kind (one per hunt, unit or area) share this key; documents never do. */
export function seriesKey(url, type) {
  if (!['html', 'json', 'gis'].includes(type)) return null;
  try {
    const u = new URL(url);
    if (/(^|\.)(census\.gov|nationalmap\.gov|blm\.gov)$/.test(u.host)) return `${u.host}${u.pathname.split('/').slice(0, 4).join('/')}|${type}`;
    const q = [...u.searchParams].map(([k, v]) => `${k}=${/\d/.test(v) ? '#' : v}`).join('&');
    return `${u.host}${u.pathname.replace(/[A-Za-z]{0,3}\d[\w-]*/g, '#')}?${q}|${type}`;
  } catch {
    return null;
  }
}

export const SERIES_MIN = 5;

export const slugId = (s) =>
  String(s || '').normalize('NFKD').toLowerCase().replace(/\.(pdf|html?|xlsx?|json|geojson|zip|csv)\b/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70).replace(/-+$/, '') || 'source';

const dateOrNull = (v) => (/^\d{4}-\d{2}(-\d{2})?/.test(String(v || '')) ? String(v).slice(0, 10) : null);

/** One source_record.json file as a registry entry (no id yet). */
export function entryFromRecord(file, r, { cited = false, clean = (t) => t } = {}) {
  const type = typeOf({ content_type: r.content_type, url: r.url, file });
  const named = clean(r.title);
  const title = named && named.length > 3 ? named : file;
  const y = yearIn(title).year ? yearIn(title) : yearIn(file);
  return {
    file, title, url: r.url, type, feeds: feedsOf(title, file, r.url), regulation_year: y.text, year: y.year, cited,
    published: dateOrNull(r.published), last_fetched: r.retrieved_utc || r.retrieved || null, sha256: r.sha256 || null, bytes: r.bytes ?? null,
    last_modified: r.http_last_modified || null, release_window: null, from: ['source record'],
  };
}

/**
 * Entries → the registry list: one entry an address (newest copy, older copies on `prior`), pages of one kind folded
 * into a series, stable ids, `cadence`. `currentYear` is the newest regulation year; older dated files are archive.
 */
export function assemble(entries, { currentYear }) {
  const byUrl = new Map();
  for (const e of entries) {
    const k = urlKey(e.url);
    if (!byUrl.has(k)) byUrl.set(k, []);
    byUrl.get(k).push(e);
  }
  const singles = [];
  const groups = new Map();
  for (const list of byUrl.values()) {
    const type = list[0].type;
    const s = seriesKey(list[0].url, type);
    const hand = list.find((e) => e.from.includes('hand list'));
    if (s && !hand) {
      if (!groups.has(s)) groups.set(s, []);
      groups.get(s).push(...list);
    } else singles.push(list);
  }
  const series = [];
  for (const list of groups.values()) {
    if (list.length >= SERIES_MIN) series.push(list);
    else for (const l of new Map(list.map((e) => [urlKey(e.url), list.filter((x) => urlKey(x.url) === urlKey(e.url))])).values()) singles.push(l);
  }
  const newest = (l) => [...l].sort((a, b) => String(b.last_fetched || '').localeCompare(String(a.last_fetched || '')));
  const out = [];
  for (const list of singles) {
    const hand = list.find((e) => e.from.includes('hand list'));
    const read = newest(list.filter((e) => e !== hand));
    const base = { ...(read[0] || {}), ...(hand ? { title: hand.title, url: hand.url } : {}) };
    const e = { ...(hand || {}), ...base };
    e.feeds = FEEDS.filter((f) => list.some((x) => x.feeds.includes(f)));
    if (hand && hand.feeds_only) e.feeds = hand.feeds;
    e.cited = list.some((x) => x.cited);
    e.from = [...new Set(list.flatMap((x) => x.from))];
    e.release_window = (hand && hand.release_window) || null;
    if (read.length > 1) e.prior = read.slice(1).map((x) => ({ last_fetched: x.last_fetched, sha256: x.sha256, published: x.published }));
    e.cadence = hand && !/archive/.test(hand.status || '') ? 'weekly' : e.cited || !e.year || e.year >= currentYear ? 'weekly' : 'archive';
    out.push(e);
  }
  for (const list of series) {
    const [first] = [...list].sort((a, b) => String(a.file).localeCompare(String(b.file), 'en', { numeric: true }));
    const e = { ...first, title: `${first.title} (one of ${list.length} pages of this kind)`, members: list.length, sha256: null, bytes: null };
    e.cited = list.some((x) => x.cited);
    e.feeds = FEEDS.filter((f) => list.some((x) => x.feeds.includes(f)));
    e.last_fetched = newest(list)[0].last_fetched;
    e.regulation_year = null;
    e.year = null;
    // Base maps and elevation (federal) do not follow the hunting year.
    e.cadence = /(nationalmap|census|blm)\.gov/.test(first.url) ? 'archive' : 'weekly';
    out.push(e);
  }
  const used = new Map();
  return out
    .sort((a, b) => urlKey(a.url).localeCompare(urlKey(b.url)))
    .map((e) => {
      const base = slugId(e.id || (e.from.includes('hand list') ? e.title : e.file) || e.title);
      const n = (used.get(base) || 0) + 1;
      used.set(base, n);
      const { file, id: _i, feeds_only: _f, status: _s, ...rest } = e;
      return { id: n > 1 ? `${base}-${n}` : base, ...order(rest), ...(file && !e.members ? { file } : {}) };
    });
}

const order = ({ title, url, type, feeds, regulation_year, year, cadence, cited, published, last_fetched, sha256, bytes, last_modified, release_window, from, ...rest }) => ({
  title, url, type, feeds, regulation_year: regulation_year ?? null, year: year ?? null, cadence, cited: !!cited, published: published ?? null,
  last_fetched: last_fetched ?? null, sha256: sha256 ?? null, bytes: bytes ?? null, last_modified: last_modified ?? null, release_window: release_window ?? null, from, ...rest,
});

const URL_RE = /https?:\/\/[^\s)>\]|`"'<]+/g;
/** Agency pages named in a SOURCE_INVENTORY.md: [{ title, url }]; the title is the table row's first cell, else null. */
export function inventoryUrls(md) {
  const out = new Map();
  for (const line of String(md).split('\n')) {
    const cell = /^\|\s*([^|]+?)\s*\|/.exec(line);
    for (const m of line.match(URL_RE) || []) {
      const url = m.replace(/[.,;:*]+$/, '');
      const k = urlKey(url);
      if (/[{}…]|\.\.\./.test(url) || out.has(k)) continue;
      const t = cell && !/^https?:|^-+$/.test(cell[1]) ? cell[1].replace(/[*`]/g, '').replace(/\s*\(added by [^)]*\)/gi, '').trim() : null;
      out.set(k, { title: t && t.length <= 140 ? t : null, url });
    }
  }
  return [...out.values()];
}

/** Addresses an inventory names that are no page or file: folders, search forms, cut-off links, upload roots. */
export function notASource(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return true;
  }
  const p = u.pathname;
  if (/=$/.test(url) || /sessionInfo$|sitemap\.xml$|robots\.txt$/i.test(p)) return true;
  if (/FileHandler\.ashx$/i.test(p) && !/DocumentID=\d+/i.test(u.search)) return true;
  if (/\/(media|files|download|uploads|content|s|asset|dates|library)\/?$/i.test(p) && !u.search) return true;
  if (/\/\d{4}(-\d{2})?\/?$|\/uploads\/\d{4}\/\d{2}\/?$/.test(p)) return true;
  return /[?&]s=/.test(u.search);
}

/** A table row often names several files at once; each then says which file it is. */
export function tellApart(entries) {
  const n = new Map();
  for (const e of entries) if (e.title) n.set(e.title, (n.get(e.title) || 0) + 1);
  return entries.map((e) => {
    if (!e.title || n.get(e.title) < 2) return e;
    const u = new URL(e.url);
    const tail = decodeURIComponent((u.pathname.replace(/\/+$/, '').split('/').pop() || u.host).replace(/\.\w{2,5}$/, '')).replace(/[-_+]+/g, ' ').trim();
    return { ...e, title: `${e.title}: ${tail}` };
  });
}
