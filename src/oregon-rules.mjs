// Oregon's regulations, ODFW's big game, game bird and furbearer booklets word for word (data/regulations/oregon.json, made by scripts/oregon-rules/).
//
// Oregon is the app's master state, not one of the imported cross-state slugs (src/western-slugs.mjs), so its rule
// text is kept in this repository. The records have the same shape as the imported states' regulations.json.
// Yearly refresh: docs/YEARLY-UPDATE.md "Oregon's rules".
import { existsSync, readFileSync } from 'node:fs';

const FILE = new URL('../data/regulations/oregon.json', import.meta.url);
let cached;

/** { state, agency, sources, record_count, records } or null when the file is missing. */
export function oregonRegulations() {
  if (cached === undefined) cached = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : null;
  return cached;
}
