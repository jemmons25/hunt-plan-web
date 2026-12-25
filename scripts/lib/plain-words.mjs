// Developer words that must never reach a reader: raw field names (snake_case, "extra.prices"), "undefined", "null" and
// file names from our own build. Used by scripts/qa.mjs on every built page and by tests/plain-words.test.mjs.

const CODE_WORDS = [
  [/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/, 'a field name with underscores'],
  [/\bundefined\b/, 'undefined'],
  [/\bnull\b(?! and void)/, 'null'],
  [/\bNaN\b/, 'NaN'],
  [/\[object Object\]/, '[object Object]'],
  [/\b[\w/-]+\.(?:json|mjs|py)\b(?![\w/-])/, 'a file name from the build'],
  [/\bs3[.-][a-z0-9-]+\.amazonaws\.com\b/, 'a raw storage host name'],
];

const decode = (t) => t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ');

/** Text a reader sees: no scripts, styles, code samples, or agency text marked data-verbatim; addresses are not words. */
export function readerText(html) {
  return decode(html
    .replace(/<(script|style|template|code|pre)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<([a-z0-9]+)\b[^>]*\sdata-verbatim\b[^>]*>[^<]*<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
}

/** [{ what, text }] for each kind of developer word found, with the words around the first one. */
export function codeWordsIn(all) {
  const text = String(all).replace(/https?:\/\/\S+|\b(?:[\w-]+\.)+(?:gov|com|org|net|us)\/\S*/g, ' ').replace(/\S+@\S+/g, ' ');
  const out = [];
  for (const [re, what] of CODE_WORDS) {
    const m = re.exec(text);
    if (m) out.push({ what, word: m[0], text: text.slice(Math.max(0, m.index - 60), m.index + m[0].length + 60).trim() });
  }
  return out;
}
