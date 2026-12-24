// Encrypts the paid files under dist/_data/ (format and public list: functions/_lib/sealed.js).
//
//   node scripts/seal-data.mjs [dist]     (build.mjs runs sealDataDir() itself as its last data step)
//
// Key: PAID_DATA_KEY (base64 of 32 random bytes). Make one with
//   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
// When it is not set, a local build uses .cache/paid-data-key (made on first use, gitignored) and says so; a
// deploy build (REQUIRE_PAID_DATA_KEY=1, or a Cloudflare Pages git build, CF_PAGES=1) stops with an error.
// The Functions need the same value: put the line from .cache/paid-data-key in .dev.vars for
// `wrangler pages dev`, and the GitHub secret on Cloudflare with .github/workflows/set-pages-secrets.yml.

import { createCipheriv, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SEAL_IV, SEAL_MAGIC, SEAL_VERSION, decodeKey, hasSealHeader, isSealedDataPath, sealAad } from '../functions/_lib/sealed.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEV_KEY_FILE = join(ROOT, '.cache', 'paid-data-key');

/**
 * The build's key: { key: Buffer(32), source: 'env' | 'dev-file' | 'dev-new' }. Throws when PAID_DATA_KEY is set
 * but malformed, or missing on a deploy build.
 */
export function resolveBuildKey({ env = process.env, devFile = DEV_KEY_FILE } = {}) {
  if (env.PAID_DATA_KEY) {
    const k = decodeKey(env.PAID_DATA_KEY);
    if (!k) throw new Error('PAID_DATA_KEY must be base64 of exactly 32 bytes (see docs/INSTALL.md "Paid data key")');
    return { key: Buffer.from(k), source: 'env' };
  }
  if (env.REQUIRE_PAID_DATA_KEY === '1' || env.CF_PAGES === '1') {
    throw new Error('PAID_DATA_KEY is not set. A deploy build must encrypt the paid data with the real key (docs/INSTALL.md "Paid data key").');
  }
  if (existsSync(devFile)) {
    const m = readFileSync(devFile, 'utf8').match(/^PAID_DATA_KEY=(\S+)/m);
    const k = m && decodeKey(m[1]);
    if (k) return { key: Buffer.from(k), source: 'dev-file' };
  }
  const k = randomBytes(32);
  mkdirSync(dirname(devFile), { recursive: true });
  writeFileSync(devFile, `PAID_DATA_KEY=${k.toString('base64')}\n`, { mode: 0o600 });
  try { chmodSync(devFile, 0o600); } catch { /* not on every file system */ }
  return { key: k, source: 'dev-new' };
}

/** One envelope (same bytes layout as functions/_lib/sealed.js sealBytes). */
export function sealBuffer(key, path, plain) {
  const iv = randomBytes(SEAL_IV);
  const c = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  c.setAAD(Buffer.from(sealAad(path)));
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([Buffer.from([...SEAL_MAGIC, SEAL_VERSION]), iv, body, c.getAuthTag()]);
}

function* walk(dir) {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

/** Encrypt every sealed path under <out>/_data. Returns { sealed, plain, bytesIn, bytesOut, plainFiles }. */
export function sealDataDir(out, key) {
  const base = join(out, '_data');
  const r = { sealed: 0, plain: 0, bytesIn: 0, bytesOut: 0, plainFiles: [] };
  if (!existsSync(base)) return r;
  for (const f of walk(base)) {
    const rel = '/' + f.slice(out.length).replace(/\\/g, '/').replace(/^\/+/, '');
    if (!isSealedDataPath(rel)) {
      r.plain += 1;
      r.plainFiles.push(rel);
      continue;
    }
    const plain = readFileSync(f);
    if (hasSealHeader(plain)) throw new Error(`${rel} is already sealed (build into a clean dist/)`);
    const sealed = sealBuffer(key, rel, plain);
    writeFileSync(f, sealed);
    r.sealed += 1;
    r.bytesIn += plain.length;
    r.bytesOut += sealed.length;
  }
  return r;
}

/** build.mjs step: resolve the key, seal, print one line (and the local-key notice). */
export function sealBuild(out, { log = console.log, warn = console.warn } = {}) {
  const { key, source } = resolveBuildKey();
  if (source !== 'env') {
    warn(
      `notice: PAID_DATA_KEY is not set, so the paid data is encrypted with the local key in .cache/paid-data-key` +
        `${source === 'dev-new' ? ' (just made)' : ''}. For \`wrangler pages dev\`, copy that line into .dev.vars. ` +
        'A deploy needs the real key (docs/INSTALL.md "Paid data key").'
    );
  }
  const r = sealDataDir(out, key);
  const mb = (n) => (n / 1048576).toFixed(1);
  log(`paid data sealed: ${r.sealed} file(s), ${mb(r.bytesIn)} MB → ${mb(r.bytesOut)} MB (+${r.bytesOut - r.bytesIn} bytes); ${r.plain} public file(s) under _data left plain`);
  return { ...r, source };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  sealBuild(resolve(process.argv[2] || 'dist'));
}
