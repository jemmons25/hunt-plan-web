// Website-owned (not copied from the app repo): lets the app repo's planner/load.js run in the browser.
//
// load.js reads files with node:fs, node:path and node:url and reads process.env at module load. The website runs
// the planner engine in the browser on bundles it fetches (engine/western/adapter.js joinBundle), so load.js's
// file reading is never used there, but evaluate.js imports two pure helpers from it (drawSeries,
// drawsForResidency). scripts/sync-western-planner.mjs replaces load.js's three node imports with one import
// from this file; in Node the real modules come back unchanged, so the build, the sync and the tests run the
// app's code exactly as the app repo does.

const isNode = typeof globalThis.process !== 'undefined' && !!(globalThis.process.versions && globalThis.process.versions.node);

const browserFs = Object.freeze({
  existsSync: () => false,
  readFileSync: () => { throw new Error('planner files are not read in the browser'); },
  readdirSync: () => [],
});
const browserPath = Object.freeze({
  join: (...parts) => parts.filter((p) => p !== '').join('/').replace(/\/{2,}/g, '/'),
  dirname: (p) => String(p).replace(/\/[^/]*\/?$/, '') || '/',
  basename: (p) => String(p).replace(/\/+$/, '').split('/').pop(),
});

const node = isNode ? await Promise.all([import('node:fs'), import('node:path'), import('node:url')]) : null;

export const fs = node ? node[0].default : browserFs;
export const path = node ? node[1].default : browserPath;
export const fileURLToPath = node ? node[2].fileURLToPath : (u) => String(u).replace(/^[a-z]+:\/\/[^/]*/i, '');
export const process = isNode ? globalThis.process : Object.freeze({ env: Object.freeze({}) });
