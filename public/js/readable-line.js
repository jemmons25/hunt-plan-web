// Utah and Idaho answer with computer code ({"HUNT_NBR":"EB3009",…}) where other agencies print a line of a table.
// readableLine() gives such a line as labelled words from a fixed list, and leaves out the rest (who last edited the row,
// our own ids). A printed line comes back as it is. No imports, no DOM: the build and the browser both use it.

const has = (v) => v !== null && v !== undefined && String(v).trim() !== '';
const n = (v) => (typeof v === 'number' ? v.toLocaleString('en-US') : String(v));

/** Web markup as plain text: breaks become new lines, links keep their address, other tags go. Still escape the result. */
export function webText(t) {
  return String(t ?? '')
    .replace(/<\s*(?:br|\/p|\/li|\/div)\s*\/?>/gi, '\n')
    .replace(/<a\b[^>]*?href\s*=\s*["']?(https?:[^"'\s>]+)[^>]*>([\s\S]*?)<\/a>/gi, (_, url, words) => { const w = words.replace(/<[^>]*>/g, '').trim(); return !w || w === url ? url : `${w} (${url})`; })
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&#(\d+);/g, (_, c) => String.fromCodePoint(Number(c))).replace(/&#x([\da-f]+);/gi, (_, c) => String.fromCodePoint(parseInt(c, 16)))
    .replace(/&nbsp;/gi, ' ').replace(/&quot;/gi, '"').replace(/&(?:apos|rsquo);/gi, '’').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&amp;/gi, '&')
    .replace(/[ \t]+\n/g, '\n').replace(/\n\s*\n+/g, '\n').trim();
}

const LABELS = [
  ['HUNT_NBR', 'Hunt number'], ['HUNT_NAME', 'Hunt'], ['SEASON_DATE_TEXT', 'Season'], ['QUOTA', 'Permits'], ['QUOTA_RES', 'Resident permits'], ['QUOTA_NRES', 'Nonresident permits'],
  ['HARV_SURV_DUE', 'Harvest report due'],
];
/** One line of a results table as code, in words; null when it is another kind of row. */
function result(x) {
  if (has(x.Point) && has(x.ParticipantCount)) return `${x.IsYouth ? 'Youth, ' : ''}${n(x.Point)} ${x.Point === 1 ? 'point' : 'points'}: ${n(x.ParticipantCount)} applied, ${has(x.SuccessfulCount) ? n(x.SuccessfulCount) : 'not given how many'} drew${x.SuccessfulByLifetimeCount > 0 ? ` (${n(x.SuccessfulByLifetimeCount)} of them on a lifetime license)` : ''}`;
  if (has(x.CHunt) && has(x.ApplChoice1)) {
    return [has(x.PermitAvailable) ? `Tags: ${n(x.PermitAvailable)}` : '', `First choice: ${n(x.ApplChoice1)} applied, ${n(x.SuccChoice1)} drew`,
      has(x.ResApp) ? `Residents: ${n(x.ResApp)} applied, ${n(x.ResPermit)} drew` : '', has(x.NonResApp) ? `Nonresidents: ${n(x.NonResApp)} applied, ${n(x.NonResPermit)} drew` : ''].filter(Boolean).join('\n');
  }
  return null;
}

/** { text, reworded }: text null when the line is code we have no words for. */
export function readableLine(line) {
  if (!has(line)) return { text: null, reworded: false };
  const t = String(line).trim();
  if (!/^[{[]\s*["{]/.test(t)) return { text: t, reworded: false };
  let x = null;
  try { x = JSON.parse(t); } catch { return { text: null, reworded: true }; }
  if (Array.isArray(x)) x = x[0];
  if (!x || typeof x !== 'object') return { text: null, reworded: true };
  const rows = LABELS.filter(([k]) => has(x[k])).map(([k, label]) => `${label}: ${webText(n(x[k]))}`);
  if (has(x.SURRENDER_INFO)) { const d = /surrender this permit:\s*([A-Z][a-z]+ \d{1,2}, \d{4})/.exec(webText(x.SURRENDER_INFO)); if (d) rows.push(`Last day to give the permit back: ${d[1]}`); }
  return { text: result(x) || rows.join('\n') || null, reworded: true };
}
