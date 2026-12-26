// Names for the agency files the records cite. The records keep our saved file name ("wgfd_media_34444.pdf"); a page shows
// the document's title instead. Titles come from the source records (data/western/sources, data/western/draw-sources.json)
// and from the booklet names the regulations give. A file with no title is called what it is: a web page or a document.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { plainText } from '../public/js/plain-text.js';
import { westernState } from './western-data.mjs';
import { CROSS_STATE } from './western-slugs.mjs';

const DATA = join(resolve(fileURLToPath(new URL('..', import.meta.url))), 'data', 'western');
let titles;
function index() {
  if (titles) return titles;
  titles = new Map();
  const put = (file, title) => { if (file && title && title !== file && !titles.has(file)) titles.set(file, String(title)); };
  const read = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null);
  const dir = join(DATA, 'sources');
  for (const f of existsSync(dir) ? readdirSync(dir).filter((x) => x.endsWith('.json')) : []) for (const [k, v] of Object.entries((read(join(dir, f)) || {}).files || {})) put(k, v.title);
  for (const st of Object.values((read(join(DATA, 'draw-sources.json')) || {}).states || {})) for (const [k, v] of Object.entries(st.files || {})) put(k, v.title);
  for (const e of CROSS_STATE) for (const r of (westernState(e.slug) || {}).regulations || []) {
    const s = r.source || {};
    put(s.file, s.booklet || s.title || (r.extra && r.extra.booklet));
  }
  return titles;
}

const base = (file) => String(file || '').split('/').pop();
/** A cited file's title, or '' when no source record gives one. */
export const fileTitle = (file) => index().get(String(file)) || index().get(base(file)) || '';
/** What to call a cited file on a page. */
export const sourceLabel = (file) => fileTitle(file) || (/\.(?:html?|json)$/i.test(String(file)) ? 'agency web page' : 'agency document');
/** One of our own notes in everyday words. */
export const plainNote = (text) => plainText(text, fileTitle);
