// The rules of the source checker (scripts/check-sources.mjs). Pure functions, no network, no files.
//
// Classes: first (nothing to compare with yet) | unchanged | changed | moved | new-year | unreachable | blocked |
// skipped (not checked: robots.txt asks visitors not to read it, or this computer's own network does not allow it; it
// says nothing about the page and is never flagged).
// Nothing here touches hunt data: the checker only records what an agency's page or file looked like and says when a
// person should read it again.

import { createHash } from 'node:crypto';

export const FLAGGED = Object.freeze(['new-year', 'changed', 'moved', 'unreachable', 'blocked']);
export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/* ------------------------------------------------------------- web page text -- */

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', hellip: '...', copy: '©' };
export const decodeEntities = (s) =>
  String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' ';
    }
    return ENT[e.toLowerCase()] ?? m;
  });
const squash = (s) => decodeEntities(s).normalize('NFKC').replace(/[\u200b-\u200f\ufeff\u00ad]/g, '').replace(/[‐-―]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();

export const titleOf = (html) => {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return m ? squash(m[1]).slice(0, 200) : null;
};

/** The page without the parts that change on every visit: scripts, styles, hidden fields, header, menus, footer. */
export function mainHtml(html) {
  let h = String(html).replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|noscript|svg|template|iframe|head)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  const main = /<main\b[^>]*>([\s\S]*)<\/main>/i.exec(h);
  if (main && main[1].replace(/<[^>]+>/g, '').trim().length > 200) h = main[1];
  return h.replace(/<(nav|header|footer|form|select)\b[\s\S]*?<\/\1\s*>/gi, ' ');
}

// Text that differs from one visit to the next and says nothing about hunting.
const NOISE = [
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, // one-time ids
  /\b(?=[a-z0-9_-]*\d)(?=[a-z0-9_-]*[a-z])[a-z0-9_-]{24,}\b/gi, // nonces and tokens
  /\b\d{1,2}:\d{2}:\d{2}(?:\s?[ap]\.?m\.?)?/gi, // a clock with seconds
  /\b(?:page (?:generated|rendered|loaded)|generated on|current (?:date|time)|today is|printed on|server time)[^.|]{0,60}/gi,
  /©\s?(?:copyright\s?)?\d{4}(?:\s?-\s?\d{4})?|copyright\s?©?\s?\d{4}/gi,
  /\b[\d,]+ (?:views?|visits?|visitors?|downloads?|shares?|likes?|comments?)\b/gi,
  /\b(?:just now|\d+ (?:seconds?|minutes?|hours?|days?|weeks?) (?:ago|left|remaining))\b/gi,
];
/** The page's own words, ready to compare: no markup, no one-time ids, clocks, visit counts or copyright years. */
export function pageText(html) {
  let t = squash(mainHtml(html).replace(/<(br|\/p|\/div|\/li|\/tr|\/h\d|\/td|\/th)\b[^>]*>/gi, ' ').replace(/<[^>]+>/g, ' '));
  for (const re of NOISE) t = t.replace(re, ' ');
  return t.replace(/\s+/g, ' ').trim().toLowerCase();
}

const DOC_EXT = /\.(pdf|xlsx?|csv|docx?|zip|kmz|kml)(?:$|[?#])/i;
const HAS_YEAR = /(?<!\d)20[12]\d(?!\d)/;
/** The page's links to files, and links whose words name a year: ["words → address"], sorted, no tracking or one-time parts. */
export function docLinks(html, base) {
  const out = new Set();
  for (const m of mainHtml(html).matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = decodeEntities(m[1] ?? m[2] ?? '').trim();
    const words = squash(m[3].replace(/<[^>]+>/g, ' ')).slice(0, 140);
    if (!href || /^(#|mailto:|tel:|javascript:)/i.test(href)) continue;
    if (!DOC_EXT.test(href) && !HAS_YEAR.test(words)) continue;
    let u;
    try {
      u = new URL(href, base);
    } catch {
      continue;
    }
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|itok|_|v$|ver$|t$|ts$|token|nonce|refresh|ind$|filename)/i.test(k)) u.searchParams.delete(k);
    out.add(`${words || '(no words)'} → ${u.host.replace(/^www\./, '')}${u.pathname}${u.search}`);
  }
  return [...out].sort();
}

/* ------------------------------------------------------- new regulation year -- */

const REG_WORDS = /\b(regulations?|rule ?books?|rules (?:and|&) info\w*|brochures?|booklets?|digest|proclamation|guide ?books?|supplement|field regs?|regs|season(?:s| dates)|application (?:dates|period|deadline)s?|draw (?:results?|odds|dates|schedule)|drawing (?:results?|statistics|odds)|license fees?|hunt (?:tables?|codes|numbers))\b/i;
const NOT_REG = /\b(fish(?:ing|eries)?|angl\w+|trout|salmon|halibut|crab|shellfish|boat\w*|propos\w*|draft|comments?|meetings?|agenda|minutes|exhibit|hearing|budget|strategic|plan\b|newsletter|amendment|calendar contest|photo)\b/i;
/** The newest hunting year named in link words such as "2027 Big Game Regulations": { year, link } or null. */
export function newestRegYear(links, { max = Infinity } = {}) {
  let best = null;
  for (const l of links || []) {
    // "2026-2027" is the 2026 regulation year, not news of 2027.
    const words = l.split(' → ')[0].replace(/_/g, ' ').replace(/(?<!\d)(20[12]\d)\s?[-/]\s?(?:20)?[12]\d(?!\d|[-/]\d)/g, '$1');
    const hunting = /\b(hunt\w*|big game|deer|elk|turkey|bear|game bird|waterfowl|moose|sheep|pronghorn|antelope)\b/i.test(words);
    if (!REG_WORDS.test(words) || (NOT_REG.test(words) && !(hunting && !/propos|draft|comment|meeting|agenda|minutes|exhibit|hearing|amendment/i.test(words)))) continue;
    for (const m of words.matchAll(/(?<!\d)(20[12]\d)(?!\d)/g)) {
      const y = Number(m[1]);
      if (y <= max && (!best || y > best.year)) best = { year: y, link: l };
    }
  }
  return best;
}

/* -------------------------------------------------------------------- answer -- */

const BOT_TEXT = /(cf-chl|challenge-platform|just a moment\.\.\.|verify (?:that )?you are (?:a )?human|are you a robot|captcha|_incapsula_|incapsula incident|request unsuccessful|access denied|pardon our interruption|enable javascript and cookies to continue|px-captcha|datadome)/i;
/** A bot check, login wall or refusal: never worked around, only recorded. null when the answer is a normal page. */
export function blockedBy({ status, headers = {}, text = '' }) {
  if (headers['cf-mitigated']) return 'bot check';
  if (status === 401 || status === 407) return 'login needed';
  if (status === 403) return BOT_TEXT.test(text) ? 'bot check' : 'refused (HTTP 403)';
  if (status === 429) return 'asked us to slow down (HTTP 429)';
  // A real page can carry a bot-check script or a captcha on a form; a check page is small and has next to nothing else.
  if (text.length < 20000 && BOT_TEXT.test(text) && pageText(text).length < 600) return 'bot check';
  return null;
}

const sameAddress = (a, b) => {
  const k = (u) => {
    try {
      const x = new URL(u);
      return `${x.host.replace(/^www\./, '')}${decodeURIComponent(x.pathname).replace(/\/+$/, '')}${x.search}`.toLowerCase();
    } catch {
      return String(u);
    }
  };
  return k(a) === k(b);
};

const short = (list, n = 8) => (list.length > n ? [...list.slice(0, n), `and ${list.length - n} more`] : list);

/**
 * What a check found. `prev` = the newest version on file (null on the first check), `known` = the registry entry,
 * `now` = { ok, http, final_url, error, blocked, not_modified, sha256, text_sha, title, links, bytes }.
 * → { class, note, added?, removed?, year? }
 */
export function classify({ now, prev, known = {}, heldYear = null, prevYear = null, maxYear = Infinity }) {
  if (now.robots) return { class: 'skipped', note: 'robots.txt asks visitors not to read this address: open it yourself' };
  if (now.not_allowed_here) return { class: 'skipped', note: 'This computer’s network does not allow the address, so it was not checked' };
  if (now.blocked) return { class: 'blocked', note: now.blocked };
  if (!now.ok) return { class: 'unreachable', note: now.error || (now.http === 404 || now.http === 410 ? `The page is gone (HTTP ${now.http})` : `HTTP ${now.http}`) };
  // One page standing for a whole series may redirect to its newest member; that is not a move.
  const movedNow = now.final_url && !known.members && !sameAddress(now.final_url, prev?.final_url || known.url);
  // A year already seen on this page, or already loaded, is not news.
  const year = newestRegYear(now.links, { max: maxYear });
  const seenYear = prev ? prevYear ?? 0 : heldYear ?? Infinity;
  if (year && year.year > Math.max(seenYear, prev ? 0 : heldYear ?? 0)) return { class: 'new-year', year: year.year, note: `Links to ${year.year}: “${year.link.split(' → ')[0]}”`, link: year.link, ...(movedNow ? { moved_to: now.final_url } : {}) };
  if (movedNow) return { class: 'moved', note: `Now at ${now.final_url}`, moved_to: now.final_url };
  if (now.not_modified) return { class: 'unchanged' };
  if (!prev) {
    if (known.sha256 && known.type !== 'json' && !now.text_sha && now.sha256) return known.sha256 === now.sha256 ? { class: 'unchanged', note: 'Same file we read' } : { class: 'changed', note: `The file is not the one we read${known.last_fetched ? ` on ${String(known.last_fetched).slice(0, 10)}` : ''}` };
    return { class: 'first' };
  }
  if (now.text_sha) {
    const was = new Set(prev.links || []);
    const is = new Set(now.links || []);
    const added = [...is].filter((x) => !was.has(x));
    const removed = [...was].filter((x) => !is.has(x));
    if (prev.text_sha === now.text_sha && !added.length && !removed.length) return { class: 'unchanged' };
    const why = [prev.text_sha !== now.text_sha ? 'the words on the page changed' : '', added.length ? `${added.length} new link(s)` : '', removed.length ? `${removed.length} link(s) gone` : ''].filter(Boolean).join(', ');
    return { class: 'changed', note: why.replace(/^./, (c) => c.toUpperCase()), added: short(added), removed: short(removed) };
  }
  return prev.sha256 === now.sha256 ? { class: 'unchanged' } : { class: 'changed', note: 'The file was replaced' };
}

/* ------------------------------------------------------------------ snapshot -- */

export const KEEP_CHECKS = 30;

/**
 * The source's snapshot record after a check. Versions are only ever added; an earlier one is never edited or dropped.
 * A flag stays until a person accepts it (acceptReview), except "unreachable" / "blocked", which end when the page
 * answers normally again.
 */
export function applyCheck(rec, known, now, found, at) {
  const r = rec ? { ...rec, versions: [...rec.versions], checks: [...rec.checks] } : { url: known.url, versions: [], checks: [], review: null };
  r.url = known.url;
  const okNow = !['unreachable', 'blocked', 'skipped'].includes(found.class);
  r.last_checked = at;
  if (okNow) r.last_ok = at;
  r.status = found.class;
  r.http = now.http ?? null;
  r.checks = [...r.checks, { at, class: found.class, http: now.http ?? null }].slice(-KEEP_CHECKS);
  if (okNow) {
    if (now.etag !== undefined) r.etag = now.etag;
    if (now.last_modified !== undefined) r.last_modified = now.last_modified;
    const last = r.versions[r.versions.length - 1];
    const differs = !last || (!now.not_modified && (now.text_sha ? last.text_sha !== now.text_sha || JSON.stringify(last.links) !== JSON.stringify(now.links) : last.sha256 !== now.sha256)) || (found.moved_to && last.final_url !== found.moved_to);
    if (differs) {
      const v = { n: r.versions.length + 1, seen: at, final_url: now.final_url || known.url, sha256: now.sha256 ?? last?.sha256 ?? null, bytes: now.bytes ?? null, last_modified: now.last_modified ?? null };
      if (now.text_sha) Object.assign(v, { text_sha: now.text_sha, title: now.title ?? null, links: now.links || [], year: newestRegYear(now.links)?.year ?? null });
      r.versions.push(v);
    }
  }
  if (FLAGGED.includes(found.class)) {
    const keep = r.review && !(['unreachable', 'blocked'].includes(r.review.class) && okNow) ? r.review : null;
    const rank = (c) => FLAGGED.indexOf(c);
    // The first date the flag went up stays; a more important reason takes the place of a lesser one.
    if (!keep || rank(found.class) < rank(keep.class) || found.class === keep.class) {
      const { class: c, ...detail } = found;
      r.review = { class: c, since: keep && keep.class === c ? keep.since : at, latest: at, ...detail };
    }
  } else if (okNow && r.review && ['unreachable', 'blocked'].includes(r.review.class)) r.review = null;
  return r;
}

/** A person has read the change: the flag comes off, and who/when/what is kept. */
export function acceptReview(rec, { at, note = '' }) {
  if (!rec || !rec.review) return rec;
  return { ...rec, review: null, reviewed: [...(rec.reviewed || []), { at, class: rec.review.class, since: rec.review.since, note }] };
}

/** Two copies of one source's record (the committed one and the one the weekly run kept): every version of both. */
export function mergeRecord(a, b) {
  if (!a || !b) return a || b;
  const [old, fresh] = String(a.last_checked || '') <= String(b.last_checked || '') ? [a, b] : [b, a];
  const seen = new Set();
  const versions = [...old.versions, ...fresh.versions]
    .sort((x, y) => String(x.seen).localeCompare(String(y.seen)))
    .filter((v) => {
      const k = `${v.seen}|${v.sha256}|${v.text_sha || ''}`;
      return seen.has(k) ? false : seen.add(k);
    })
    .map((v, i) => ({ ...v, n: i + 1 }));
  const uniq = (list, key) => [...new Map(list.map((x) => [key(x), x])).values()].sort((x, y) => String(x.at).localeCompare(String(y.at)));
  const reviewed = uniq([...(old.reviewed || []), ...(fresh.reviewed || [])], (x) => `${x.at}|${x.class}`);
  const lastReview = reviewed.length ? reviewed[reviewed.length - 1].at : '';
  // A flag is open unless a review newer than the last time it was seen closed it.
  const open = fresh.review && String(fresh.review.latest) > lastReview ? fresh.review : null;
  return { ...fresh, versions, checks: uniq([...old.checks, ...fresh.checks], (x) => x.at).slice(-KEEP_CHECKS), review: open, ...(reviewed.length ? { reviewed } : {}) };
}

/* -------------------------------------------------------------------- robots -- */

/** The rules robots.txt gives every visitor ("User-agent: *"): { allow(path), delay (seconds or null) }. */
export function robotsRules(txt) {
  const rules = [];
  let delay = null;
  let forAll = false;
  let inAgents = false;
  for (const raw of String(txt || '').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z-]+)\s*:\s*(.*?)\s*(?:#.*)?$/.exec(raw);
    if (!m) continue;
    const k = m[1].toLowerCase();
    if (k === 'user-agent') {
      if (!inAgents) forAll = false;
      inAgents = true;
      if (m[2] === '*') forAll = true;
      continue;
    }
    inAgents = false;
    if (!forAll) continue;
    if (k === 'crawl-delay' && Number(m[2]) > 0) delay = Number(m[2]);
    if ((k === 'allow' || k === 'disallow') && m[2]) {
      const re = new RegExp(`^${m[2].replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\$(?!$)/g, '\\$')}`);
      rules.push({ ok: k === 'allow', len: m[2].length, re });
    }
  }
  return {
    delay,
    allow(path) {
      const hit = rules.filter((r) => r.re.test(path)).sort((a, b) => b.len - a.len || Number(b.ok) - Number(a.ok))[0];
      return !hit || hit.ok;
    },
  };
}

/* -------------------------------------------------------------------- report -- */

const WORDS = { 'new-year': 'New hunting year found', changed: 'Changed', moved: 'Moved to a new address', unreachable: 'Could not be reached', blocked: 'Refused or behind a bot check', first: 'First check (saved to compare with next time)', unchanged: 'Unchanged', skipped: 'Not checked' };
export const classWords = (c) => WORDS[c] || c;
const md = (s) => String(s ?? '').replace(/([\\`*_[\]<>|])/g, '\\$1').replace(/@/g, '@\u200b').replace(/\s+/g, ' ').slice(0, 300);
const mdUrl = (u) => (/^https?:\/\/[^\s()<>]+$/.test(u) ? u : encodeURI(String(u)).replace(/\(/g, '%28').replace(/\)/g, '%29'));

/** Everything waiting for a person, as Markdown. `states` = [{ slug, name, sources, snap }]. */
export function reportMarkdown({ states, at, counts, title = 'Agency source check', max = 400 }) {
  const lines = [`# ${title}`, '', `Checked ${at.slice(0, 16).replace('T', ' ')} UTC. This check never changes hunt data: a person reads the agency’s page, updates the app data, then marks the source as read (docs/YEARLY-UPDATE.md).`, ''];
  if (counts) lines.push('| Result | Sources |', '|---|---|', ...Object.entries(counts).map(([k, n]) => `| ${classWords(k)} | ${n} |`), '');
  let shown = 0;
  let total = 0;
  for (const cls of FLAGGED) {
    const rows = [];
    for (const s of states) {
      const byId = new Map(s.sources.map((x) => [x.id, x]));
      for (const [id, r] of Object.entries(s.snap.sources || {})) if (r.review && r.review.class === cls && byId.has(id)) rows.push({ s, id, r, e: byId.get(id) });
    }
    total += rows.length;
    if (!rows.length) continue;
    lines.push(`## ${WORDS[cls]} (${rows.length})`, '');
    for (const { s, id, r, e } of rows) {
      if (shown >= max) break;
      shown += 1;
      lines.push(`- **${md(s.name)}**: [${md(e.title)}](${mdUrl(e.url)}) · ${md(r.review.note || '')} · since ${r.review.since.slice(0, 10)}${e.feeds.length ? ` · feeds ${e.feeds.join(', ')}` : ''} · \`${s.slug}:${id}\``);
      for (const l of (r.review.added || []).slice(0, 4)) lines.push(`  - new: ${md(l)}`);
    }
    lines.push('');
  }
  if (total > shown) lines.push(`${total - shown} more are in the full report file.`, '');
  if (!total) lines.push('Nothing is waiting for review.', '');
  return { text: `${lines.join('\n').trim()}\n`, waiting: total };
}
