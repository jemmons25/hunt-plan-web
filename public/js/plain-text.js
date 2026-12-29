// Notes kept with the hunt records sometimes name a field or a file of ours ("see buy_by", "null application_code").
// A reader never sees those: plainText() gives the same note in everyday words. No DOM and no imports: the planner uses it
// in the browser and the build uses it through src/source-names.mjs. Agency quotes never go through here.

const FIELD_NAMES = {
  apply_open: '“Applications open”', apply_close: '“Application deadline”', buy_by: '“Buy or pay by”', results: '“Results”',
  last_published: '“Last published”', steps_note: '“Steps note”', notes: '“Notes”', who_can_apply: '“Who can apply”', if_not_drawn: '“If not drawn”',
};
/** Whole phrases first, so the sentence still reads well. */
const PHRASES = [
  [/(:?)\s*\b[Tt]ags go [^.]*\b(?:undefined|null)\b[^.]*\.(?=\s|$)/g, (_, colon) => (colon ? '.' : '')], // a split whose shares we don't hold says nothing
  [/\b(?:a )?null application_code\b/g, 'no application code'],
  [/\bapplication_code on a hunt is\b/g, 'The code shown on a hunt is'],
  [/ in season_\d+_statewide where printed\b/g, ' below, where printed'],
  [/\bis listed in code_format\.examples\b/g, 'is listed in the code examples'],
  [/\bquoted on the hunts' steps_note\b/g, 'quoted on each hunt’s page'],
  [/, each with this draw_id\b/g, ''],
  [/\s*\(Joe['’]s decision J-\d+(?:, \d{4}-\d{2}-\d{2})?\)/g, ''],
  [/Joe['’]s decision J-\d+(?:, \d{4}-\d{2}-\d{2})?:\s*/g, ''],
  [/, as Joe decided(?: \([A-Z]-\d+\))?/g, ''],
  [/\s*\[none printed \(HuntPlan['’]s reading\)\]/g, ''],
  [/\bnull\b(?=\s+[a-z]+(?:_[a-z0-9]+)+)/g, 'no'],
  [/ in extra\.prices_as_printed\b/g, ''],
  [/: extra\.prices(?= \()/g, ''],
  [/\bon the date in read_utc\b/g, 'on the date shown with the price'],
  [/\bthe hunt-only conditions marked applies_only_to\b/g, 'the conditions that apply to only some hunts'],
  [/\bprints the amount in booklet_price\b/g, 'prints its own amount'],
  [/\s*\(see the draw['’]s requires\)/g, ''],
  [/WDFW draw results not yet saved/gi, 'HuntPlan does not have WDFW’s draw results yet'],
  [/\bits odds are on that hunt['’]s record\b/g, 'see that hunt’s page for its odds'],
  [/\(see tags_total and quota\)/g, '(the total is in the tags box at the top)'],
  [/,? ?apart from the lines in extra\.printed_lines/g, ''],
  [/\blimits are on the record \(bag_limit\)/g, 'limits are listed above'],
  [/\(see ([a-z]+(?:_[a-z0-9]+)+)\)/g, (_, k) => `(see ${word(k)})`],
  [/\s*\((?:[a-z]+\.)?[a-z][a-z0-9]*(?:_[a-z0-9]+)+\)/g, ''], // a bracket that holds only a field name
];
/** The groups New Mexico's steps apply to. */
const GROUPS = {
  youth_only: 'youth-only hunts', mi_only: 'MI-only hunts', veteran_oryx: 'veteran oryx hunts', fort_bliss: 'Fort Bliss hunts', wsmr_or_fort_bliss: 'WSMR or Fort Bliss hunts',
  military_or_veteran: 'military-only or veteran hunts', pvt_deer_draw: 'the private-land deer draw', outfitter_pool: 'the outfitter pool',
};
const FIELD = /\b(?:[a-z]+\.)?[a-z][a-z0-9]*(?:_[a-z0-9]+)+(?:\.[a-z][a-z0-9_]*)*\b/g;
const FILE = /(?:[\w-]+\/)*[\w-][\w.-]*\.(?:json|mjs|js|py|csv|pdf|html?)\b/g;

function word(k) {
  const last = String(k).split('.').pop();
  return GROUPS[k] || FIELD_NAMES[k] || FIELD_NAMES[last] || String(k).replace(/[._]+/g, ' ');
}

/** `fileName(file)` gives a document's title, or '' when it has none. */
export function plainText(text, fileName = () => '') {
  let t = String(text ?? '');
  // Web and mail addresses stay as they are.
  const kept = [];
  t = t.replace(/https?:\/\/\S+|\S+@\S+|\b(?:[\w-]+\.)+(?:gov|com|org|net|us)\/\S*/g, (m) => `\u0001${kept.push(m) - 1}\u0001`);
  for (const [re, to] of PHRASES) t = t.replace(re, to);
  t = t.replace(/\s*\(([^()]*)\)/g, (all, inside) => {
    const rest = inside.replace(FILE, (f) => (fileName(f) ? `“${fileName(f)}”` : '')).replace(/^[\s,;]+|[\s,;]+$/g, '');
    return rest === inside ? all : rest ? ` (${rest})` : '';
  });
  t = t.replace(FILE, (f) => (fileName(f) ? `“${fileName(f)}”` : /\.(?:pdf|html?)$/.test(f) ? 'the agency’s file' : 'our own records'));
  t = t.replace(FIELD, word);
  t = t.replace(/\b(?:undefined|null|NaN)\b(?! and void)/g, 'not given');
  return t.replace(/\u0001(\d+)\u0001/g, (_, i) => kept[Number(i)]);
}

const SAYS_MISSING = /\b(?:does not|do not|doesn’t|did not|publish(?:es)? no|print(?:s)? no|gives no|has no points|is not (?:printed|published)|are not (?:printed|published|out)|not (?:printed|published|out) yet|not out yet|have no|not split)\b/i;
const WORK_NOTE = /[\w-]+\/[\w.-]+\.\w+|\.json\b|[a-z]_[a-z]|\bJoe\b|\bengine\b|\bplanner\b|\bstate-data\b|\bHuntPlan(?!’s site)\b|\bloaded?\b|\bjoin(?:ed|s)?\b|\bmatch(?:ed|es)?\b|\bkept\b|\brecords?\b|\bfields?\b|\bround\b|\brefuses?\b|\bautomated\b|\bwas not (?:read|used|checked)\b|\bwere not (?:read|used|checked|found)\b|\bhistory\b|\bstored?\b|\bcells?\b|\bPDF\b|\bscans?\b|\bfor example\b|\bcolumns?\b|\brows?\b|\bcrosswalk\b|\blabelled\b|\bestimated? here\b/i;
/** Applicant, tag and percent figures are part of Pro and never go in a free note. */
const FIGURE = /\d[\d,.]*\s*(?:%|percent)|\d[\d,]*\s+(?:and\s+[\d,]+\s+)?(?:\w+[ -]){0,3}(?:applicants?|applications|drawn|hunters)\b/i;

/**
 * The agency's own gaps, for "What <agency> does not publish": only whole sentences that say something is not printed.
 * Notes about how our records were made (files, matching, open questions) and lines holding a draw figure are left out.
 */
export function plainGaps(gaps, fileName) {
  const out = [];
  for (const g of Array.isArray(gaps) ? gaps : []) {
    const text = String((g && typeof g === 'object' ? g.words || g.what || '' : g) || '');
    for (const s of text.split(/(?<=[.!?])\s+(?=[A-Z'"“])/)) {
      const t = s.trim();
      if (t.length > 20 && SAYS_MISSING.test(t) && !WORK_NOTE.test(t) && !FIGURE.test(t)) out.push(plainText(t, fileName));
    }
  }
  return [...new Set(out)];
}

/** A finished page without our own working references: who approved a wording, where we keep a copy of a booklet. */
export const withoutOurNotes = (html) => String(html)
  .replace(/\s*\(Joe(?:&#39;|['’])s decision J-\d+(?:, \d{4}-\d{2}-\d{2})?\)/g, '')
  .replace(/Joe(?:&#39;|['’])s decision J-\d+(?:, \d{4}-\d{2}-\d{2})?:\s*/g, '')
  .replace(/;? copy in the portal bucket/g, '');
