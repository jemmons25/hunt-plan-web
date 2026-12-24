// Entry for `node --test planner/test`: Node 22 reads a directory argument as a module path, so this file
// loads every *.test.js beside it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
for (const f of fs.readdirSync(here).filter((n) => n.endsWith('.test.js')).sort()) {
  await import(pathToFileURL(path.join(here, f)).href);
}
