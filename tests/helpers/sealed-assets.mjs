// Test env.ASSETS that serves fixtures the way a real build does: files on a sealed path
// (functions/_lib/sealed.js isSealedDataPath) are AES-GCM envelopes made with TEST_PAID_KEY, the public
// /_data files and everything else stay plain JSON. Put TEST_PAID_KEY in env.PAID_DATA_KEY.

import { isSealedDataPath, paidDataKey, sealBytes } from '../../functions/_lib/sealed.js';

/** A fixed test key (base64 of 32 bytes). Never a real key. */
export const TEST_PAID_KEY = Buffer.alloc(32, 7).toString('base64');

/** env.ASSETS for `files` ({ <path>: JSON value }); `key` is the base64 key the fixtures are sealed with. */
export function sealedAssets(files, { key = TEST_PAID_KEY } = {}) {
  let k = null;
  return {
    async fetch(req) {
      const path = new URL(req.url).pathname;
      if (!(path in files)) return new Response('<!doctype html><title>404</title>', { status: 404, headers: { 'content-type': 'text/html' } });
      const json = JSON.stringify(files[path]);
      if (!isSealedDataPath(path)) return new Response(json, { headers: { 'content-type': 'application/json' } });
      k = k || (await paidDataKey({ PAID_DATA_KEY: key }));
      return new Response(await sealBytes(k, path, new TextEncoder().encode(json)), { headers: { 'content-type': 'application/json' } });
    },
  };
}
