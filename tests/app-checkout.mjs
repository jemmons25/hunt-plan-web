// Finds the read-only app checkout the parity tests run against, and says whether it is the commit the website's
// data/app was synced from (data/app/manifest.json "commit"). A checkout at another commit runs the app's code on
// the app's own data from that commit, which can differ from the synced data: the parity tests then report
// differences that are not port bugs. Tests use `stale` to fail with a clear message instead.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

function headOf(dir) {
  try { return execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; }
}

export function findAppCheckout(testsDir, requiredFiles) {
  let synced = null;
  try { synced = JSON.parse(readFileSync(resolve(testsDir, '../data/app/manifest.json'), 'utf8')).commit || null; } catch { /* no manifest */ }
  const candidates = [process.env.APP_REPO_DIR, resolve(testsDir, '../../app-latest'), resolve(testsDir, '../../app-ms'), resolve(testsDir, '../../ORHUNTPLAN')]
    .filter(Boolean).filter((d) => requiredFiles.every((f) => existsSync(join(d, f))));
  // APP_REPO_DIR wins when set; otherwise prefer a checkout at the synced commit.
  const dir = process.env.APP_REPO_DIR && candidates[0] === process.env.APP_REPO_DIR
    ? candidates[0]
    : candidates.find((d) => synced && headOf(d) === synced) || candidates[0] || null;
  const head = dir ? headOf(dir) : null;
  const stale = !!(dir && synced && head && head !== synced);
  return { dir, head, synced, stale, message: stale ? `app checkout ${dir} is at ${head.slice(0, 7)}, but data/app was synced from ${synced.slice(0, 7)}: check out ${synced.slice(0, 7)} there or set APP_REPO_DIR to a checkout at that commit` : '' };
}
