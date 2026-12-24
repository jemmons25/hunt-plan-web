// Paid data at rest: AES-256-GCM envelopes for the files under dist/_data/ (docs/ARCHITECTURE.md "Paid data").
//
// Why: every static file in a Pages deployment can be fetched by someone who finds the right spelling of its
// path (`wrangler pages dev` served "/oregon/..%2F_data/w/index.json" with 200 before any Function ran), so the
// middleware's /_data block is a second line, not the lock. The build (scripts/seal-data.mjs) encrypts every
// file under dist/_data/ that is not on the public list below with PAID_DATA_KEY, and the Functions decrypt
// them here after the access check. A copied file is ciphertext without the key.
//
// Envelope (binary, the file keeps its .json name):
//   bytes 0..2  "HPD" (0x48 0x50 0x44)        bytes 3     version (1)
//   bytes 4..15 random 12-byte IV             bytes 16.. AES-256-GCM ciphertext followed by the 16-byte tag
// Additional data = "HPD1:" + the file's path from the site root ("/_data/w/nevada/paid/000.json"), so a file
// moved to another path (one state's paid shard swapped for another's) fails to decrypt.
//
// PAID_DATA_KEY: 32 random bytes, base64. Same value at build time (GitHub secret) and in the Functions
// (Cloudflare Pages secret, set by .github/workflows/set-pages-secrets.yml). docs/INSTALL.md says how to make it.
//
// Runs in Workers and in Node 20+ (globalThis.crypto.subtle); scripts/seal-data.mjs writes the same format with
// node:crypto, and tests/sealed.test.mjs checks the two agree.

export const SEAL_MAGIC = [0x48, 0x50, 0x44];
export const SEAL_VERSION = 1;
export const SEAL_HEADER = 4;
export const SEAL_IV = 12;
export const SEAL_TAG = 16;

/**
 * Files under /_data that hold only public facts and stay plain JSON (they are the same facts the free pages
 * print; scripts/check-sealed.mjs checks they carry no paid key). Everything else under /_data is sealed.
 *   /_data/index.json               { states: { <slug>: [years] } }
 *   /_data/w/index.json             { states: { <slug>: { count, shards, commit } } }
 *   /_data/w/site.json              the page shell for Function-rendered hunt pages
 *   /_data/w/<slug>/pub/*.json      public hunt shards, shard index, draws, page facts
 */
const PLAIN_RE = /^\/_data\/(?:index\.json|w\/index\.json|w\/site\.json|w\/[a-z0-9-]+\/pub\/[a-z0-9._-]+\.json)$/;

/** True for a path under /_data/ that the build encrypts (and the Functions must decrypt). */
export function isSealedDataPath(path) {
  const p = String(path || '');
  return p.startsWith('/_data/') && !PLAIN_RE.test(p);
}

/** True when the bytes start with the envelope header (any version). */
export function hasSealHeader(bytes) {
  return !!bytes && bytes.length >= SEAL_HEADER + SEAL_IV + SEAL_TAG && bytes[0] === SEAL_MAGIC[0] && bytes[1] === SEAL_MAGIC[1] && bytes[2] === SEAL_MAGIC[2];
}

export const sealAad = (path) => new TextEncoder().encode(`HPD${SEAL_VERSION}:${path}`);

/** The raw 32 key bytes from a base64 string, or null when it is not exactly 32 bytes of base64. */
export function decodeKey(b64) {
  if (typeof b64 !== 'string') return null;
  const s = b64.trim();
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(s)) return null;
  let bin;
  try {
    bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  } catch {
    return null;
  }
  if (bin.length !== 32) return null;
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// One imported CryptoKey per isolate (per key value), so a warm isolate imports it once.
let keyCache = { raw: null, key: null };

/** The CryptoKey for env.PAID_DATA_KEY, or null when it is missing or malformed. */
export async function paidDataKey(env) {
  const raw = env && env.PAID_DATA_KEY;
  if (!raw) return null;
  if (keyCache.raw === raw) return keyCache.key;
  const bytes = decodeKey(raw);
  const key = bytes ? await crypto.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']) : null;
  keyCache = { raw, key };
  return key;
}

/** Encrypt `plain` (Uint8Array) for `path` with a CryptoKey. Used by tests; the build uses node:crypto. */
export async function sealBytes(key, path, plain) {
  const iv = crypto.getRandomValues(new Uint8Array(SEAL_IV));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: sealAad(path), tagLength: 128 }, key, plain));
  const out = new Uint8Array(SEAL_HEADER + SEAL_IV + ct.length);
  out.set(SEAL_MAGIC, 0);
  out[3] = SEAL_VERSION;
  out.set(iv, SEAL_HEADER);
  out.set(ct, SEAL_HEADER + SEAL_IV);
  return out;
}

/** Decrypt an envelope for `path`. Throws when the header, version, key, path or bytes do not match. */
export async function openBytes(key, path, sealed) {
  if (!hasSealHeader(sealed)) throw new Error('not a sealed file');
  if (sealed[3] !== SEAL_VERSION) throw new Error(`unknown envelope version ${sealed[3]}`);
  const iv = sealed.subarray(SEAL_HEADER, SEAL_HEADER + SEAL_IV);
  const body = sealed.subarray(SEAL_HEADER + SEAL_IV);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: sealAad(path), tagLength: 128 }, key, body));
}

let warnedNoKey = false;

/**
 * The text of one /_data asset as the Functions may use it, or null (missing file, HTML fallback page, missing
 * key, wrong key, tampered or moved file). Sealed paths are decrypted and a plain file found at a sealed path
 * is refused, so a build that skipped the encryption fails closed instead of serving it.
 */
export async function readDataText(context, path) {
  const { env, request } = context;
  if (!env || !env.ASSETS || typeof env.ASSETS.fetch !== 'function') {
    console.warn('[data] env.ASSETS is not available');
    return null;
  }
  const res = await env.ASSETS.fetch(new Request(new URL(path, request.url).toString()));
  if (!res.ok) return null;
  if (!isSealedDataPath(path)) {
    const type = res.headers.get('content-type') || '';
    if (type && !type.includes('json')) return null; // an HTML 404 / fallback page is not data
    return res.text();
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!hasSealHeader(bytes)) {
    // A missing file can come back as an HTML page; a plain JSON file here means the build did not encrypt it.
    if (bytes[0] === 0x7b || bytes[0] === 0x5b) console.error(`[data] ${path} is not encrypted; refusing it (rebuild with PAID_DATA_KEY)`);
    return null;
  }
  const key = await paidDataKey(env);
  if (!key) {
    if (!warnedNoKey) console.error('[data] PAID_DATA_KEY is missing or not 32 bytes of base64; paid data is unavailable');
    warnedNoKey = true;
    return null;
  }
  try {
    return new TextDecoder().decode(await openBytes(key, path, bytes));
  } catch {
    console.error(`[data] could not decrypt ${path} (PAID_DATA_KEY differs from the build's, or the file was changed)`);
    return null;
  }
}

/** Parsed JSON of one /_data asset (see readDataText), or null. */
export async function readDataJson(context, path) {
  const text = await readDataText(context, path);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
