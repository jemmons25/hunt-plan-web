#!/usr/bin/env node
// Sync the HuntPlan mobile apps' data into the website (docs/APP-DATA.md describes every output).
//
//   node scripts/sync-app-data.mjs [--app-dir <path>] [--ref <git ref>] [--data-dir <path>] [--check] [--quiet]
//
// The app repository (jemmons25/ORHUNTPLAN) is the single source of truth. This script only reads it and
// rewrites the website's copies; it never edits the app repository and never invents a value:
// every number and text comes from an app data file verbatim (only renamed or unit-converted, as listed in
// docs/APP-DATA.md). A value the app does not hold stays null.
//
// Where the app repo comes from:
//   --app-dir <path> or APP_REPO_DIR      use that checkout as it is
//   otherwise                              shallow clone of https://github.com/jemmons25/ORHUNTPLAN at APP_REPO_REF
//                                          (default "multi-state") into .cache/app-repo; GITHUB_TOKEN is used for a
//                                          private repo and is never printed.
//
// What it writes (all JSON, minified except manifest/registry/changelog):
//   data/states/<slug>/<year>.json   HuntYear files (status "verified", origin block, per-hunt `details`)
//   data/app/<slug>/*.json           everything else the app holds (units, land, guide, videos, sources, ...)
//   data/app/manifest.json           what was synced, from which commit, with content hashes
//   data/sources/<slug>.json         app-derived source records ("<slug>-app-*") merged into the registry
//   data/CHANGELOG.json              one entry per state whose content changed
//
// --check: exit 1 when the files on disk differ from what the app repo would produce (CI). Writes nothing.

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { createPackSandbox } from './lib/pack-sandbox.mjs';
import { STATES } from '../src/states.mjs';
import { POINT_STATES, huntId, huntKeyFor } from '../src/data.mjs';
import { WESTERN_SLUGS } from '../src/western-slugs.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_REPO = 'jemmons25/ORHUNTPLAN';
export const DEFAULT_REF = 'multi-state';
const VOLATILE = ['repo', 'repoUrl', 'ref', 'commit', 'syncedAt'];

/** Put the real origin values where buildPack left `__vol_<name>__` placeholders. */
function fillVolatile(value, vol) {
  if (typeof value === 'string') {
    if (!value.includes('__vol_')) return value;
    const whole = value.match(/^__vol_(\w+)__$/);
    if (whole) return vol[whole[1]] ?? null;
    return value.replace(/__vol_(\w+)__/g, (m, k) => String(vol[k] ?? ''));
  }
  if (Array.isArray(value)) return value.map((v) => fillVolatile(v, vol));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = fillVolatile(v, vol);
    return out;
  }
  return value;
}

// Two-letter pack code → website slug. src/states.mjs wins; this list covers every other state so a new
// pack appears without a code change.
const US_STATES = {
  al: 'alabama', ak: 'alaska', az: 'arizona', ar: 'arkansas', ca: 'california', co: 'colorado', ct: 'connecticut',
  de: 'delaware', fl: 'florida', ga: 'georgia', hi: 'hawaii', id: 'idaho', il: 'illinois', in: 'indiana', ia: 'iowa',
  ks: 'kansas', ky: 'kentucky', la: 'louisiana', me: 'maine', md: 'maryland', ma: 'massachusetts', mi: 'michigan',
  mn: 'minnesota', ms: 'mississippi', mo: 'missouri', mt: 'montana', ne: 'nebraska', nv: 'nevada',
  nh: 'new-hampshire', nj: 'new-jersey', nm: 'new-mexico', ny: 'new-york', nc: 'north-carolina', nd: 'north-dakota',
  oh: 'ohio', ok: 'oklahoma', or: 'oregon', pa: 'pennsylvania', ri: 'rhode-island', sc: 'south-carolina',
  sd: 'south-dakota', tn: 'tennessee', tx: 'texas', ut: 'utah', vt: 'vermont', va: 'virginia', wa: 'washington',
  wv: 'west-virginia', wi: 'wisconsin', wy: 'wyoming',
};

export function slugForCode(code) {
  const c = String(code || '').toLowerCase();
  const known = STATES.find((s) => String(s.abbr || '').toLowerCase() === c);
  return known ? known.slug : US_STATES[c] || null;
}

// ---------------------------------------------------------------------------
// Small helpers

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const toPosix = (p) => p.split(sep).join('/');
const sha256 = (s) => createHash('sha256').update(s).digest('hex');

/** The app's own "no value" markers. Only used for fields mapped into the HuntYear schema. */
export function isMissing(v) {
  return v === undefined || v === null || (typeof v === 'string' && /^\s*(n\/a|na|)\s*$/i.test(v));
}
const intOrNull = (v) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);
const strOrNull = (v) => (isMissing(v) ? null : String(v));
const isoOrNull = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

export function normalizeUnitCode(v) {
  const s = String(v).trim();
  return /^\d+$/.test(s) ? String(Number(s)) : s.toUpperCase();
}

function stableStringify(v) {
  return JSON.stringify(v);
}

function deepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// Never let an API key, token or secret into the website, even a public SDK key.
const SECRET_KEY = /(api[_-]?key|secret|token|password|passwd|private[_-]?key|credential)/i;
const SECRET_VALUE = /\b(appl|goog|amzn|strp|rcb|sk_live|sk_test|pk_live|pk_test|ghp|gho|github_pat)_[A-Za-z0-9_]{10,}\b/;
const DROP_KEYS = new Set(['saved_copy']); // local paths on Joe's PC, not useful to the website
export function scrub(value) {
  if (Array.isArray(value)) return value.map(scrub).filter((v) => v !== undefined);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEY.test(k) || DROP_KEYS.has(k)) continue;
      const s = scrub(v);
      if (s !== undefined) out[k] = s;
    }
    return out;
  }
  if (typeof value === 'string' && SECRET_VALUE.test(value)) return undefined;
  return value;
}

function git(dir, args) {
  try {
    return execFileSync('git', ['-C', dir, ...args], { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
      .toString()
      .trim();
  } catch {
    return null;
  }
}

/** https://github.com/owner/name (no credentials, no .git), or null. */
export function sanitizeRemote(url) {
  if (!url) return null;
  let u = String(url).trim().replace(/\.git$/, '');
  const ssh = u.match(/^git@([^:]+):(.+)$/);
  if (ssh) u = `https://${ssh[1]}/${ssh[2]}`;
  try {
    const parsed = new URL(u);
    parsed.username = '';
    parsed.password = '';
    return parsed.toString().replace(/\/$/, '');
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Locate the app repo

export function locateAppRepo(opts = {}) {
  const dir = opts.appDir || process.env.APP_REPO_DIR;
  if (dir) {
    if (!existsSync(dir)) throw new Error(`app repo not found at ${dir}`);
    return { dir: resolve(dir), cloned: false };
  }
  const ref = opts.ref || process.env.APP_REPO_REF || DEFAULT_REF;
  const target = join(ROOT, '.cache', 'app-repo');
  const token = process.env.GITHUB_TOKEN;
  const url = token
    ? `https://x-access-token:${token}@github.com/${DEFAULT_REPO}.git`
    : `https://github.com/${DEFAULT_REPO}.git`;
  const hide = (s) => (token ? String(s).split(token).join('***') : String(s));
  const run = (args, cwd) => {
    try {
      execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    } catch (err) {
      throw new Error(`git ${hide(args.join(' '))} failed: ${hide(err.stderr || err.message)}`);
    }
  };
  if (existsSync(join(target, '.git'))) {
    run(['remote', 'set-url', 'origin', url], target);
    run(['fetch', '--depth', '1', 'origin', ref], target);
    run(['checkout', '--force', '--detach', 'FETCH_HEAD'], target);
    run(['remote', 'set-url', 'origin', `https://github.com/${DEFAULT_REPO}.git`], target); // never leave the token on disk
  } else {
    mkdirSync(dirname(target), { recursive: true });
    rmSync(target, { recursive: true, force: true });
    run(['clone', '--depth', '1', '--branch', ref, url, target], ROOT);
    run(['remote', 'set-url', 'origin', `https://github.com/${DEFAULT_REPO}.git`], target);
  }
  return { dir: target, cloned: true, ref };
}

// ---------------------------------------------------------------------------
// Discover state packs

/** [{ code, slug, dir, rel, layout: "pack"|"legacy" }] sorted by slug. */
export function discoverPacks(appDir) {
  const packs = [];
  const statesDir = join(appDir, 'states');
  if (existsSync(statesDir)) {
    for (const e of readdirSync(statesDir, { withFileTypes: true })) {
      if (!e.isDirectory() || !/^[a-z]{2}$/.test(e.name)) continue;
      if (!existsSync(join(statesDir, e.name, 'data', 'hunts.json'))) continue;
      const slug = slugForCode(e.name);
      if (!slug) continue;
      packs.push({ code: e.name, slug, dir: join(statesDir, e.name), rel: `states/${e.name}`, layout: 'pack' });
    }
  }
  // main-branch layout: oregon/ is the Oregon pack (only when there is no states/or).
  if (!packs.some((p) => p.code === 'or') && existsSync(join(appDir, 'oregon', 'data', 'hunts.json'))) {
    packs.push({ code: 'or', slug: 'oregon', dir: join(appDir, 'oregon'), rel: 'oregon', layout: 'legacy' });
  }
  return packs.sort((a, b) => a.slug.localeCompare(b.slug));
}

// ---------------------------------------------------------------------------
// Read the pack's JavaScript (sandboxed)

function literalConstants(src) {
  const out = {};
  const re = /^export\s+const\s+([A-Z][A-Z0-9_]*)\s*=\s*('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|-?\d+(?:\.\d+)?)\s*;/gm;
  for (const m of src.matchAll(re)) {
    try {
      out[m[1]] = vm.runInNewContext(m[2], Object.create(null), { timeout: 100 });
    } catch {
      /* not a plain literal */
    }
  }
  return out;
}

function packModules(pack) {
  // Find modules from index.js (`export * from './src/pack/identity'`, `require('./plugins/nonResident')`).
  const roles = {};
  const index = join(pack.dir, 'index.js');
  const add = (role, rel) => {
    const base = rel.replace(/^\.\//, '');
    for (const cand of [base, `${base}.js`, `${base}/index.js`]) {
      if (existsSync(join(pack.dir, cand)) && statSync(join(pack.dir, cand)).isFile()) {
        roles[role] ||= cand;
        return;
      }
    }
  };
  if (existsSync(index)) {
    const src = readFileSync(index, 'utf8');
    for (const m of src.matchAll(/(?:from|require\()\s*['"](\.[^'"]+)['"]/g)) {
      const name = basename(m[1]).replace(/\.js$/, '');
      const role = { identity: 'identity', content: 'guide', text: 'text', species: 'species', rules: 'rules', recapKeys: 'recapKeys', nonResident: 'nonResident', data: 'data' }[name];
      if (role) add(role, m[1]);
    }
  }
  // Fallbacks (main-branch oregon/ layout and packs without these lines).
  add('guide', './src/guide/content');
  add('nonResident', './plugins/nonResident');
  if (existsSync(join(pack.dir, 'data', 'regulations.js'))) roles.regulations = 'data/regulations.js';
  return roles;
}

function readPackCode(pack, warnings) {
  const sandbox = createPackSandbox(pack.dir);
  const roles = packModules(pack);
  const out = { roles, modules: {} };
  const tryLoad = (role) => {
    if (!roles[role]) return null;
    try {
      const exp = sandbox.loadModule(roles[role]);
      out.modules[role] = roles[role];
      return exp;
    } catch (err) {
      warnings.push(`${pack.rel}/${roles[role]}: could not be read (${err.message})`);
      return null;
    }
  };
  out.identity = tryLoad('identity');
  out.guide = tryLoad('guide');
  out.text = tryLoad('text');
  out.species = tryLoad('species');
  out.regulations = tryLoad('regulations');
  out.nonResident = tryLoad('nonResident');
  if (roles.recapKeys) {
    try {
      sandbox.loadModule(roles.recapKeys);
      out.recapKeyForHunt = (hunt) => sandbox.call(roles.recapKeys, 'recapKeyForHunt', [hunt]);
      out.modules.recapKeys = roles.recapKeys;
    } catch (err) {
      warnings.push(`${pack.rel}/${roles.recapKeys}: could not be read (${err.message})`);
    }
  }
  if (out.guide && roles.guide) {
    try {
      const fns = sandbox.functionNames(roles.guide);
      if (fns.includes('weaponNeedLines') && out.guide.WEAPON_GUIDE) {
        const species = [null, ...((out.species && out.species.SPECIES) || [])];
        const lines = {};
        for (const key of Object.keys(out.guide.WEAPON_GUIDE)) {
          lines[key] = {};
          for (const sp of species) lines[key][sp ?? 'any'] = sandbox.call(roles.guide, 'weaponNeedLines', [key, sp]);
        }
        out.guide.weaponNeedLines = lines;
      }
    } catch (err) {
      warnings.push(`weaponNeedLines could not be evaluated (${err.message})`);
    }
  }
  if (out.nonResident && roles.nonResident) {
    for (const fn of ['nonResidentFeeRows', 'nonResidentStateInfoBullets']) {
      try {
        out.nonResident[fn] = sandbox.call(roles.nonResident, fn, []);
      } catch (err) {
        warnings.push(`${fn}() could not be evaluated (${err.message})`);
      }
    }
  }
  if (roles.rules) out.ruleConstants = literalConstants(readFileSync(join(pack.dir, roles.rules), 'utf8'));
  // Which species the app shows (states/id/src/pack/data.js filters the hunt list).
  if (roles.data) {
    const m = readFileSync(join(pack.dir, roles.data), 'utf8').match(/SHOWN_SPECIES\s*=\s*new Set\((\[[^\]]*\])\)/);
    if (m) {
      try {
        out.shownSpecies = vm.runInNewContext(m[1], Object.create(null), { timeout: 100 });
      } catch {
        /* ignore */
      }
    }
  }
  if (pack.layout === 'legacy' && !out.identity && existsSync(join(pack.dir, 'App.js'))) {
    // oregon/App.js keeps identity as plain constants; read only string literals and plain objects of strings.
    const src = readFileSync(join(pack.dir, 'App.js'), 'utf8');
    const id = {};
    for (const name of ['APP_NAME', 'APP_NAME_SPACED', 'STATE_NAME', 'AGENCY', 'REVENUECAT_ENTITLEMENT']) {
      const m = src.match(new RegExp(`^const ${name} = ('(?:[^'\\\\\\n]|\\\\.)*'|"(?:[^"\\\\\\n]|\\\\.)*");`, 'm'));
      if (m) id[name] = vm.runInNewContext(m[1], Object.create(null), { timeout: 100 });
    }
    for (const name of ['REVENUECAT_ENTITLEMENT_ALIASES', 'REVENUECAT_PRODUCT_IDS']) {
      const m = src.match(new RegExp(`^const ${name} = (\\[[^\\n]*?\\]|\\{[^\\n]*?\\});`, 'm'));
      if (m && !/[()`]/.test(m[1])) id[name] = vm.runInNewContext(`(${m[1]})`, Object.create(null), { timeout: 100 });
    }
    out.identity = id;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Data files

function listDataFiles(pack) {
  const dir = join(pack.dir, 'data');
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort();
}

/** Which website output a data/<file>.json goes to. */
export function classifyDataFile(name) {
  const stem = name.replace(/\.json$/, '');
  if (stem === 'hunts') return 'hunts';
  if (/^purchases/i.test(stem)) return 'secret';
  if (/^remoteConfig$/i.test(stem)) return 'remoteConfig';
  if (/^recapVideos$/i.test(stem)) return 'recapVideos';
  if (/^recapConfig$/i.test(stem)) return 'recapConfig';
  if (/projected/i.test(stem)) return 'projected';
  if (/odds|super_hunt/i.test(stem)) return 'drawOdds';
  if (/harvest/i.test(stem)) return 'harvest';
  if (/^land_ownership/i.test(stem)) return 'land';
  if (/officialHuntDescriptions/i.test(stem)) return 'officialDescriptions';
  if (/wilderness/i.test(stem)) return 'wilderness';
  if (/^tmaAreas$/i.test(stem)) return 'tma';
  if (/unitAccessDetails/i.test(stem)) return 'unitAccess';
  if (/UnitMapLinks$/i.test(stem)) return 'unitMapLinks';
  if (/Manifest$/i.test(stem)) return 'mapManifest';
  if (/^premium_hunts/i.test(stem)) return 'premiumHunts';
  return 'extra';
}

const KEY_FIELDS = ['huntNumber', 'hunt_number', 'huntCode', 'hunt_id', 'officialCode'];
const recordKey = (r) => {
  if (!r || typeof r !== 'object') return null;
  for (const k of KEY_FIELDS) if (r[k] != null && r[k] !== '') return String(r[k]).trim();
  return null;
};

/** Split an odds-like file into { meta, collections: { name: [records] } }. */
function splitCollections(doc) {
  if (Array.isArray(doc)) return { meta: {}, collections: { rows: doc } };
  const meta = {};
  const collections = {};
  for (const [k, v] of Object.entries(doc)) {
    if (Array.isArray(v) && v.length && v.every((r) => r && typeof r === 'object' && !Array.isArray(r))) collections[k] = v;
    else if (Array.isArray(v) && !v.length) collections[k] = v;
    else if (v && typeof v === 'object' && !Array.isArray(v)) {
      const vals = Object.values(v);
      if (vals.length && vals.every((r) => r && typeof r === 'object' && recordKey(r))) collections[k] = vals;
      else meta[k] = v;
    } else meta[k] = v;
  }
  return { meta, collections };
}

/** The draw year an odds file states about itself, or null. */
function fileYear(doc, records) {
  const m = doc && !Array.isArray(doc) ? doc.meta || doc.metadata || {} : {};
  const y = m.year ?? m.season ?? m.drawYear ?? records?.[0]?.drawYear ?? records?.[0]?.year ?? null;
  return Number.isInteger(Number(y)) && y !== null ? Number(y) : null;
}

// HuntYear count fields taken from an odds record when the hunt record has none (exact hunt number match and
// the file's own year == the HuntYear year). Names are the app files' own.
const COUNT_MAPS = [
  {
    applicants: ['resident_first_choice_apps', 'nonresident_first_choice_apps', 'first_choice_apps'],
    successful: ['resident_first_choice_selected', 'nonresident_first_choice_selected', 'first_choice_selected'],
  },
  {
    applicants: ['residentFirstChoiceApplicants', 'nonResidentFirstChoiceApplicants', 'firstChoiceApplicants'],
    successful: ['residentFirstChoiceDrawn', 'nonResidentFirstChoiceDrawn', 'firstChoiceDrawn'],
  },
  {
    applicants: ['residentApplicants', 'nonresidentApplicants', 'totalApplicants'],
    successful: ['residentDrawn', 'nonresidentDrawn', 'totalDrawn'],
  },
];

// Dropped from hunt details: lowercase search indexes rebuilt from the other fields (the website has its own search).
export const DROPPED_HUNT_FIELDS = ['searchBlob', 'legacySearchText'];
const SYNC_DETAIL_FIELDS = ['drawOddsFiles', 'recapVideoKey', 'shownInApp', 'countsFrom'];

// ---------------------------------------------------------------------------
// Build one pack

function packIdentity(pack, code, appJson, remoteConfig) {
  const id = code.identity || {};
  const expo = (appJson && appJson.expo) || {};
  const urls = id.HUNT_PLAN_URLS || null;
  const redeem = (urls && urls.appStoreRedeem) || (remoteConfig && remoteConfig.appStorePromoRedeemUrl) || '';
  const storeId = String(redeem).match(/[?&]id=(\d+)/);
  return scrub({
    appName: id.APP_NAME ?? null,
    appNameSpaced: id.APP_NAME_SPACED ?? null,
    stateName: id.STATE_NAME ?? null,
    agency: id.AGENCY ?? null,
    expoName: expo.name ?? null,
    expoSlug: expo.slug ?? null,
    appVersion: expo.version ?? null,
    iosBuildNumber: expo.ios?.buildNumber ?? null,
    iosBundleIdentifier: expo.ios?.bundleIdentifier ?? null,
    androidPackage: expo.android?.package ?? null,
    androidVersionCode: expo.android?.versionCode ?? null,
    dataVersion: expo.extra?.dataVersion ?? remoteConfig?.dataVersion ?? remoteConfig?.currentDataVersion ?? null,
    appStoreId: storeId ? storeId[1] : null,
    entitlement: id.REVENUECAT_ENTITLEMENT ?? null,
    entitlementAliases: id.REVENUECAT_ENTITLEMENT_ALIASES ?? null,
    productIds: id.REVENUECAT_PRODUCT_IDS ?? null,
    urls,
    pointsShareType: id.POINTS_SHARE_TYPE ?? null,
    assets: {
      icon: expo.icon ?? null,
      splash: expo.splash?.image ?? null,
      adaptiveIcon: expo.android?.adaptiveIcon?.foregroundImage ?? null,
      appIconModule: id.APP_ICON ?? null,
      appSplashModule: id.APP_SPLASH ?? null,
    },
    remoteConfig: remoteConfig || null,
  });
}

function huntDrawType(h, slug, randomSpecies) {
  if (h.isGeneral === true) return 'other';
  const species = String(h.species || '').toLowerCase();
  const weapon = String(h.weaponType || '').toLowerCase();
  const code = String(h.huntNumber || '').toLowerCase();
  if (h._isPremiumHunt || species.includes('premium') || weapon === 'premium' || code.includes('premium')) return 'premium-random';
  if (randomSpecies.includes(h.species) || String(h.targetPointsLabel || '').toLowerCase() === 'random') return 'random';
  return POINT_STATES.includes(slug) ? 'preference-point' : 'other';
}

function seasonRange(h) {
  const start = isoOrNull(h.seasonStart);
  const end = isoOrNull(h.seasonEnd);
  if (start || end) return [start, end];
  // One published season only: a hunt with several separate seasons keeps them in details.seasonDates and gets
  // null here, so no page shows an open-to-close span the agency never printed.
  const list = Array.isArray(h.seasonDates) ? h.seasonDates : [];
  if (list.length !== 1) return [null, null];
  return [isoOrNull(list[0] && list[0].open), isoOrNull(list[0] && list[0].close)];
}

function dataYearOf(hunts) {
  const counts = new Map();
  for (const h of hunts) {
    for (const k of Object.keys(h)) {
      const m = k.match(/^tagsAuthorized(\d{4})$/);
      if (m) counts.set(Number(m[1]), (counts.get(Number(m[1])) || 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? null;
}

function readTextIf(path) {
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

/**
 * Build every output for one pack. `vol` = { repoUrl, repo, ref, commit, syncedAt } (placeholders allowed).
 * Returns { slug, files: Map(path → value), summary, appSources }.
 */
export function buildPack(pack, appDir, vol, warnings = []) {
  const slug = pack.slug;
  const rel = (p) => `${pack.rel}/${p}`;
  const dataDir = join(pack.dir, 'data');
  const code = readPackCode(pack, warnings);
  const appJson = existsSync(join(pack.dir, 'app.json')) ? readJson(join(pack.dir, 'app.json')) : null;
  const files = new Map();
  const appFile = (name, payload, from) => files.set(`app/${slug}/${name}`, scrub({ state: slug, pack: pack.rel, from, ...payload }));

  // ---- Raw data files, grouped
  const groups = {};
  for (const name of listDataFiles(pack)) {
    const kind = classifyDataFile(name);
    if (kind === 'secret') continue; // purchasesAndroid.json holds a store SDK key slot: never read
    (groups[kind] ||= []).push(name);
  }
  const load = (name) => readJson(join(dataDir, name));
  const remoteConfig = groups.remoteConfig ? scrub(load(groups.remoteConfig[0])) : null;
  const identity = packIdentity(pack, code, appJson, remoteConfig);

  const huntsPayload = load('hunts.json');
  const appHunts = Array.isArray(huntsPayload.hunts) ? huntsPayload.hunts : [];
  const year = dataYearOf(appHunts);
  if (!year) throw new Error(`${rel('data/hunts.json')}: no tagsAuthorized<year> field — cannot tell the data year`);

  // verifiedAt: date of the last app commit that touched the pack's data; else the newest generatedAt date.
  const dataCommitDate = git(appDir, ['log', '-1', '--format=%cs', '--', toPosix(relative(appDir, dataDir))]);
  const metaDates = [huntsPayload.meta?.generatedAt, huntsPayload.metadata?.generatedAt]
    .filter((d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d))
    .map((d) => d.slice(0, 10))
    .sort();
  const verifiedAt = isoOrNull(dataCommitDate) || metaDates[metaDates.length - 1] || null;

  // ---- Draw odds files: attach matching records to hunts, keep the rest in draw-odds.json / projected-odds.json
  const byCode = new Map(appHunts.map((h) => [String(h.huntNumber).trim(), h]));
  const attach = new Map(); // huntCode → { stem: { collection: [records] } }
  const oddsOut = { drawOdds: {}, projected: {} };
  const countSource = new Map(); // huntCode → { file, record }
  for (const kind of ['drawOdds', 'projected']) {
    for (const name of groups[kind] || []) {
      const stem = name.replace(/\.json$/, '');
      const doc = load(name);
      const { meta, collections } = splitCollections(doc);
      const fy = fileYear(doc, Object.values(collections)[0]);
      const entry = { meta, year: fy, matchedHunts: 0, alreadyInHunts: 0, unmatched: {} };
      const matched = new Set();
      for (const [cname, records] of Object.entries(collections)) {
        for (const r of records) {
          const key = recordKey(r);
          const hunt = key != null ? byCode.get(key) : null;
          if (!hunt) {
            (entry.unmatched[cname] ||= []).push(r);
            continue;
          }
          matched.add(key);
          if (r.residency && hunt.projected2027ByResidency && deepEqual(hunt.projected2027ByResidency[r.residency], r)) {
            entry.alreadyInHunts++;
            continue;
          }
          const slot = (attach.get(key) || attach.set(key, {}).get(key));
          ((slot[stem] ||= {})[cname] ||= []).push(r);
          if (kind === 'drawOdds' && fy === year && !countSource.has(key)) {
            // The field set the record has most of (the elk file also has a bare firstChoiceApplicants).
            const score = (m) => [...m.applicants, ...m.successful].filter((f) => f in r).length;
            const map = COUNT_MAPS.reduce((best, m) => (score(m) > (best ? score(best) : 0) ? m : best), null);
            if (map) countSource.set(key, { file: rel(`data/${name}`), collection: cname, map, record: r });
          }
        }
      }
      entry.matchedHunts = matched.size;
      oddsOut[kind][stem] = { file: rel(`data/${name}`), ...entry };
    }
  }

  // ---- Videos
  const recapConfig = groups.recapConfig ? load(groups.recapConfig[0]) : null;
  const recapVideos = groups.recapVideos ? load(groups.recapVideos[0]) : null;
  const baseUrl = recapConfig && typeof recapConfig.baseUrl === 'string' && recapConfig.baseUrl.trim() ? recapConfig.baseUrl.trim() : null;
  const fullUrl = (key) => (baseUrl && key ? `${baseUrl}${baseUrl.endsWith('/') ? '' : '/'}${String(key).replace(/^\//, '')}` : null);
  const videoUnits = recapVideos && recapVideos.units && typeof recapVideos.units === 'object' ? recapVideos.units : {};
  const videos = Object.entries(videoUnits).map(([key, v]) => ({
    key,
    species: v.species ?? key.split(':')[0] ?? null,
    unit: key.includes(':') ? key.slice(key.indexOf(':') + 1) : null,
    title: v.title ?? null,
    poster: v.poster ?? null,
    posterUrl: fullUrl(v.poster),
    ...Object.fromEntries(Object.entries(v).filter(([k]) => !['title', 'species', 'poster', 'parts'].includes(k))),
    parts: (Array.isArray(v.parts) ? v.parts : []).map((p) => ({ ...p, url: fullUrl(p.key) })),
  }));

  // ---- Source records for the registry (data/sources/<slug>.json)
  const repoBlob = (p) => `${vol.repoUrl}/blob/${vol.commit}/${p}`;
  const agencyName =
    huntsPayload.meta?.agency ||
    existingPublisher(slug) ||
    identity.agency ||
    slug;
  const officialLinks = (code.guide && code.guide.OFFICIAL_LINKS) || {};
  const registry = [];
  const reg = (suffix, category, title, url) => {
    const id = `${slug}-app-${suffix}`;
    registry.push({ id, state: slug, title, publisher: agencyName, url, category, year, retrievedAt: verifiedAt });
    return id;
  };
  const appLabel = identity.appName || `${slug} app`;
  const idHunts = reg('hunts', 'hunt-codes', `${appLabel} hunt list (data version ${identity.dataVersion ?? 'not recorded'})`, repoBlob(rel('data/hunts.json')));
  const regsUrl = typeof officialLinks.regs === 'string' && /^https:\/\//.test(officialLinks.regs) ? officialLinks.regs : null;
  const idRegs = regsUrl ? reg('regulations', 'regulations', `${agencyName} regulations (official link in ${appLabel})`, regsUrl) : null;
  const oddsStems = Object.keys(oddsOut.drawOdds);
  const oddsUrls = [...new Set(oddsStems.map((s) => oddsOut.drawOdds[s].meta?.meta?.source_url || oddsOut.drawOdds[s].meta?.metadata?.sourceUrl).filter((u) => /^https:\/\//.test(u || '')))];
  const idOdds = oddsStems.length
    ? reg(
        'draw-results',
        'draw-results',
        `${agencyName} ${year} draw results as loaded in ${appLabel}`,
        oddsUrls.length === 1 ? oddsUrls[0] : repoBlob(rel('data'))
      )
    : null;
  const harvestDoc = groups.harvest ? load(groups.harvest[0]) : null;
  const idHarvest = harvestDoc
    ? reg(
        'harvest',
        'harvest',
        String(harvestDoc.source || `${agencyName} harvest statistics as loaded in ${appLabel}`),
        /^https:\/\//.test(harvestDoc.url || '') ? harvestDoc.url : repoBlob(rel(`data/${groups.harvest[0]}`))
      )
    : null;

  // ---- Hunts → HuntYear
  const randomSpecies = (code.species && code.species.RANDOM_DRAW_SPECIES) || [];
  const shown = code.shownSpecies ? new Set(code.shownSpecies) : null;
  const seenIds = new Set();
  const hunts = [];
  const unitHunts = new Map();
  for (const h of appHunts) {
    const huntCode = String(h.huntNumber ?? '').trim();
    if (!huntCode) {
      warnings.push(`${rel('data/hunts.json')}: a hunt without huntNumber was skipped`);
      continue;
    }
    const id = huntId(slug, year, huntCode);
    if (seenIds.has(id)) throw new Error(`${rel('data/hunts.json')}: two hunts map to id ${id}`);
    seenIds.add(id);

    const units = Array.isArray(h.unitCodes) && h.unitCodes.length
      ? h.unitCodes.map(normalizeUnitCode)
      : !isMissing(h.unitNumber)
        ? [normalizeUnitCode(h.unitNumber)]
        : !isMissing(h.unitName)
          ? [String(h.unitName).trim()]
          : [];
    for (const u of units) (unitHunts.get(u) || unitHunts.set(u, []).get(u)).push(huntCode);
    const [seasonStart, seasonEnd] = seasonRange(h);

    const counts = { applicants: {}, successful: {} };
    const own = {
      applicants: [`residentFirstChoiceApplicants${year}`, `nonResidentFirstChoiceApplicants${year}`, `firstChoiceApplicants${year}`],
      successful: [`residentFirstChoiceDrawn${year}`, `nonResidentFirstChoiceDrawn${year}`, `firstChoiceDrawn${year}`],
    };
    let countsFrom = null;
    const hasOwn = [...own.applicants, ...own.successful].some((k) => intOrNull(h[k]) !== null);
    const fromFile = !hasOwn ? countSource.get(huntCode) : null;
    for (const group of ['applicants', 'successful']) {
      const fields = fromFile ? fromFile.map[group] : own[group];
      const rec = fromFile ? fromFile.record : h;
      counts[group] = { resident: intOrNull(rec[fields[0]]), nonresident: intOrNull(rec[fields[1]]), total: intOrNull(rec[fields[2]]) };
    }
    if (hasOwn) countsFrom = { file: rel('data/hunts.json'), fields: own };
    else if (fromFile) countsFrom = { file: fromFile.file, collection: fromFile.collection, fields: fromFile.map };

    const details = {};
    for (const [k, v] of Object.entries(h)) {
      if (DROPPED_HUNT_FIELDS.includes(k)) continue;
      if (SYNC_DETAIL_FIELDS.includes(k)) throw new Error(`hunt ${huntCode}: app field "${k}" clashes with a sync field`);
      details[k] = v;
    }
    if (attach.has(huntCode)) details.drawOddsFiles = attach.get(huntCode);
    if (countsFrom) details.countsFrom = countsFrom;
    let videoKey = null;
    if (code.recapKeyForHunt) {
      try {
        const k = code.recapKeyForHunt(h);
        if (typeof k === 'string' && videoUnits[k]) videoKey = k;
      } catch (err) {
        warnings.push(`recapKeyForHunt(${huntCode}) failed: ${err.message}`);
      }
    }
    details.recapVideoKey = videoKey;
    details.shownInApp = shown ? shown.has(h.species) : true;

    const sourceIds = [idHunts];
    if (idRegs) sourceIds.push(idRegs);
    if (idOdds && (attach.has(huntCode) || hasOwn)) sourceIds.push(idOdds);
    if (idHarvest && Array.isArray(h.successRateRows) && h.successRateRows.length) sourceIds.push(idHarvest);

    const success = typeof h.successRate === 'number' && h.successRate >= 0 && h.successRate <= 1 ? h.successRate : null;
    hunts.push(scrub({
      id,
      huntKey: huntKeyFor(slug, huntCode),
      state: slug,
      year,
      huntCode,
      name: strOrNull(h.huntName) ?? huntCode,
      species: strOrNull(h.species) ?? 'Unknown',
      weapon: strOrNull(h.agencyWeapon ?? h.weaponType),
      residency: h.closedToNonresidents === true ? 'resident' : 'both',
      units,
      seasonStart,
      seasonEnd,
      bagLimit: strOrNull(h.bagLimit),
      tags: intOrNull(h[`tagsAuthorized${year}`]),
      drawType: huntDrawType(h, slug, randomSpecies),
      applicants: counts.applicants,
      successful: counts.successful,
      pointsDrawn: null,
      harvestSuccess: success,
      notes: null,
      sourceIds,
      conflicts: [],
      details,
    }));
  }

  const origin = {
    repo: vol.repo,
    ref: vol.ref,
    commit: vol.commit,
    pack: pack.rel,
    dataVersion: identity.dataVersion,
    appVersion: identity.appVersion,
    build: identity.iosBuildNumber,
    syncedAt: vol.syncedAt,
  };
  files.set(`states/${slug}/${year}.json`, {
    state: slug,
    year,
    status: verifiedAt ? 'verified' : 'unverified',
    verifiedAt,
    origin,
    hunts,
  });

  // ---- data/app/<slug>/*
  const { hunts: _h, tmaAreas: huntsTma, ...huntsMeta } = huntsPayload;
  appFile('hunts-meta.json', { year, huntCount: hunts.length, ...huntsMeta, tmaAreas: huntsTma ?? null }, [rel('data/hunts.json')]);
  appFile('identity.json', { identity }, [rel('app.json'), code.modules.identity && rel(code.modules.identity), groups.remoteConfig && rel(`data/${groups.remoteConfig[0]}`)].filter(Boolean));

  const pickExports = (obj) => (obj ? Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) : null);
  appFile('guide.json', { guide: pickExports(code.guide) }, code.modules.guide ? [rel(code.modules.guide)] : []);
  appFile('text.json', { text: pickExports(code.text) }, code.modules.text ? [rel(code.modules.text)] : []);
  appFile('species.json', { species: pickExports(code.species) }, code.modules.species ? [rel(code.modules.species)] : []);
  appFile('regulations.json', { regulations: pickExports(code.regulations) }, code.roles.regulations ? [rel(code.roles.regulations)] : []);
  appFile(
    'rules.json',
    {
      constants: code.ruleConstants || null,
      nonResident: pickExports(code.nonResident),
      rulesMarkdown: readTextIf(join(pack.dir, 'RULES.md')),
    },
    [code.roles.rules && rel(code.roles.rules), code.modules.nonResident && rel(code.modules.nonResident), existsSync(join(pack.dir, 'RULES.md')) && rel('RULES.md')].filter(Boolean)
  );
  appFile('draw-odds.json', { files: oddsOut.drawOdds }, (groups.drawOdds || []).map((n) => rel(`data/${n}`)));
  appFile('projected-odds.json', { files: oddsOut.projected }, (groups.projected || []).map((n) => rel(`data/${n}`)));
  const fileSet = (kind) => Object.fromEntries((groups[kind] || []).map((n) => [n.replace(/\.json$/, ''), load(n)]));
  appFile('harvest.json', { files: fileSet('harvest') }, (groups.harvest || []).map((n) => rel(`data/${n}`)));
  appFile('official-descriptions.json', { files: fileSet('officialDescriptions') }, (groups.officialDescriptions || []).map((n) => rel(`data/${n}`)));
  appFile('premium-hunts.json', { files: fileSet('premiumHunts') }, (groups.premiumHunts || []).map((n) => rel(`data/${n}`)));
  appFile('wilderness.json', { files: fileSet('wilderness') }, (groups.wilderness || []).map((n) => rel(`data/${n}`)));
  appFile('tma.json', { files: fileSet('tma') }, (groups.tma || []).map((n) => rel(`data/${n}`)));
  appFile('unit-map-links.json', { files: fileSet('unitMapLinks') }, (groups.unitMapLinks || []).map((n) => rel(`data/${n}`)));
  const mapSources = existsSync(join(dataDir, 'map', 'map_sources.json')) ? readJson(join(dataDir, 'map', 'map_sources.json')) : null;
  appFile(
    'maps.json',
    { manifests: fileSet('mapManifest'), mapSources, note: 'Asset paths are relative to the pack folder in the app repo; images are not copied. Link the agency map URLs instead (unit-map-links.json, hunt details mapSourceUrl/tmaMapUrl).' },
    [...(groups.mapManifest || []).map((n) => rel(`data/${n}`)), ...(mapSources ? [rel('data/map/map_sources.json')] : [])]
  );

  // Land ownership: unit rows and hunt-area rows, as the app files have them.
  const landFiles = fileSet('land');
  const landUnits = [];
  const landAreas = [];
  for (const [stem, rows] of Object.entries(landFiles)) {
    for (const r of Array.isArray(rows) ? rows : []) {
      const isUnit = /(^|_)(WMU|GMU)$/i.test(String(r.unit_type || '')) || /_wmu_/i.test(stem);
      (isUnit ? landUnits : landAreas).push({ ...r, sourceFile: stem });
    }
  }
  appFile('land-ownership.json', { units: landUnits, huntAreas: landAreas }, (groups.land || []).map((n) => rel(`data/${n}`)));

  const access = fileSet('unitAccess');
  appFile('unit-access.json', { files: access }, (groups.unitAccess || []).map((n) => rel(`data/${n}`)));

  // Per-unit index (grouping only: every value is copied from the files above).
  const units = new Map();
  const unit = (c) => {
    const k = normalizeUnitCode(c);
    if (!units.has(k)) units.set(k, { code: k, names: [], access: [], landOwnership: [], wilderness: [], mapLinks: [], videoKeys: [], hunts: [] });
    return units.get(k);
  };
  const addName = (u, n) => {
    if (!isMissing(n) && !u.names.includes(n)) u.names.push(n);
  };
  for (const fileData of Object.values(access)) {
    for (const [c, rows] of Object.entries(fileData || {})) {
      const u = unit(c);
      for (const r of Array.isArray(rows) ? rows : [rows]) {
        u.access.push(r);
        addName(u, r.unit_name);
      }
    }
  }
  for (const r of landUnits) {
    const u = unit(r.unit_id_display ?? r.unit_id_normalized);
    u.landOwnership.push(r);
    addName(u, r.unit_name);
  }
  for (const fileData of Object.values(fileSet('wilderness'))) {
    for (const w of Array.isArray(fileData?.units) ? fileData.units : []) {
      const c = w.unitCode ?? w.unitNumber;
      if (isMissing(c)) continue;
      const u = unit(c);
      u.wilderness.push(w);
      addName(u, w.unitName);
    }
  }
  for (const fileData of Object.values(fileSet('unitMapLinks'))) {
    for (const [c, link] of Object.entries(fileData || {})) {
      const u = unit(c);
      u.mapLinks.push(link);
      addName(u, link.unitName);
    }
  }
  for (const v of videos) if (v.unit && units.has(normalizeUnitCode(v.unit))) units.get(normalizeUnitCode(v.unit)).videoKeys.push(v.key);
  for (const [c, list] of unitHunts) if (units.has(c)) units.get(c).hunts.push(...list);
  const unitList = [...units.values()].sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
  appFile('units.json', { units: unitList }, ['unit-access.json', 'land-ownership.json', 'wilderness.json', 'unit-map-links.json', 'videos.json'].map((f) => `data/app/${slug}/${f}`));

  appFile('videos.json', { baseUrl, config: recapConfig, version: recapVideos?.version ?? null, updated: recapVideos?.updated ?? null, videos }, [groups.recapConfig && rel(`data/${groups.recapConfig[0]}`), groups.recapVideos && rel(`data/${groups.recapVideos[0]}`)].filter(Boolean));

  for (const name of groups.extra || []) appFile(`extra/${name}`, { data: load(name) }, [rel(`data/${name}`)]);

  // Sources: documents and every file's own source metadata.
  const docs = [];
  for (const p of ['SOURCES.md', 'RULES.md', 'data/FILE_MAP.md', 'data/map/SOURCES.md']) {
    const t = readTextIf(join(pack.dir, p));
    if (t != null) docs.push({ path: rel(p), text: t });
  }
  const sourceRecord = existsSync(join(pack.dir, 'sources', 'source_record.json')) ? readJson(join(pack.dir, 'sources', 'source_record.json')) : null;
  const fileMeta = {};
  const META_KEYS = /^(meta|metadata|source|sources|sourceFiles|source_files|sourceUrl|source_url|url|published|generated|generatedAt|method|note|notes|matchRule|readOn|updated|version)$/;
  for (const name of listDataFiles(pack)) {
    if (classifyDataFile(name) === 'secret' || name === 'hunts.json') continue;
    const doc = load(name);
    if (!doc || Array.isArray(doc) || typeof doc !== 'object') continue;
    const m = Object.fromEntries(Object.entries(doc).filter(([k]) => META_KEYS.test(k)));
    if (Object.keys(m).length) fileMeta[rel(`data/${name}`)] = m;
  }
  fileMeta[rel('data/hunts.json')] = { meta: huntsPayload.meta ?? null, metadata: huntsPayload.metadata ?? null };
  const sourceRecordCount = sourceRecord && sourceRecord.files ? Object.keys(sourceRecord.files).length : 0;
  appFile(
    'sources.json',
    {
      registry,
      sourceRecord,
      regulationSources: code.regulations?.REGULATION_SOURCES ?? null,
      officialLinks: code.guide?.OFFICIAL_LINKS ?? null,
      dataHonesty: code.guide?.DATA_HONESTY ?? null,
      fileMetadata: fileMeta,
      documents: docs,
    },
    [sourceRecord && rel('sources/source_record.json'), ...docs.map((d) => d.path)].filter(Boolean)
  );

  const summary = {
    slug,
    code: pack.code,
    pack: pack.rel,
    layout: pack.layout,
    appName: identity.appName,
    stateName: identity.stateName,
    agency: identity.agency,
    appVersion: identity.appVersion,
    build: identity.iosBuildNumber,
    dataVersion: identity.dataVersion,
    verifiedAt,
    huntCount: hunts.length,
    huntsShownInApp: hunts.filter((h) => h.details.shownInApp).length,
    years: [year],
    unitCount: unitList.length,
    videoCount: videos.length,
    videoPartCount: videos.reduce((n, v) => n + v.parts.length, 0),
    sourceCount: registry.length + sourceRecordCount + docs.length,
  };
  return { slug, files, summary, registry };
}

let curatedRegistryCache = null;
function existingPublisher(slug) {
  const list = (curatedRegistryCache && curatedRegistryCache[slug]) || [];
  const hit = list.find((s) => !String(s.id).startsWith(`${slug}-app-`) && s.publisher);
  return hit ? hit.publisher : null;
}

// ---------------------------------------------------------------------------
// Sync

function serialize(path, value) {
  // Boundary files are copied byte for byte: maps.json carries their checksums.
  if (path.endsWith('.txt') && typeof value === 'string') return value;
  if (path === 'app/manifest.json' || path.startsWith('sources/') || path === 'CHANGELOG.json') return `${JSON.stringify(value, null, 2)}\n`;
  return `${stableStringify(value)}\n`;
}

function hashFiles(files) {
  const h = createHash('sha256');
  for (const path of [...files.keys()].sort()) {
    h.update(path);
    h.update('\0');
    h.update(serialize(path, files.get(path)));
    h.update('\0');
  }
  return h.digest('hex');
}

function listFilesRecursive(dir, base = dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...listFilesRecursive(p, base));
    else out.push(toPosix(relative(base, p)));
  }
  return out;
}

/**
 * Run the sync. Returns { ok, changed: [slug], outdated: [path], manifest, warnings }.
 * opts: { appDir, ref, dataDir, check, now (Date), log }
 */
export function syncAppData(opts = {}) {
  const log = opts.log || (() => {});
  const dataDir = resolve(opts.dataDir || join(ROOT, 'data'));
  const located = locateAppRepo(opts);
  const appDir = located.dir;
  const now = opts.now || new Date();
  const warnings = [];

  const commit = git(appDir, ['rev-parse', 'HEAD']);
  const branch = git(appDir, ['rev-parse', '--abbrev-ref', 'HEAD']);
  // A detached checkout (as CI and `git checkout origin/<branch>` leave it): use the one remote branch at HEAD.
  const remoteRefs = (git(appDir, ['for-each-ref', '--points-at', 'HEAD', '--format=%(refname:lstrip=3)', 'refs/remotes/origin']) || '')
    .split('\n')
    .filter((r) => r && r !== 'HEAD');
  const ref =
    opts.ref || process.env.APP_REPO_REF || located.ref || (branch && branch !== 'HEAD' ? branch : remoteRefs.length === 1 ? remoteRefs[0] : null);
  let repoUrl = sanitizeRemote(git(appDir, ['remote', 'get-url', 'origin'])) || `https://github.com/${DEFAULT_REPO}`;
  let repo = repoUrl.replace(/^https:\/\/github\.com\//, '');
  if (repo.toLowerCase() === DEFAULT_REPO.toLowerCase()) {
    repo = DEFAULT_REPO; // GitHub names are case-insensitive
    repoUrl = `https://github.com/${DEFAULT_REPO}`;
  }

  // The ten western states are read from state-data/ by scripts/sync-western-data.mjs, which holds every hunt and
  // keeps the paid figures out of this repository. Their app packs (states/<code>/) are a smaller copy of the same
  // hunts with the paid figures in plain text, so they are never written here.
  const skip = new Set(WESTERN_SLUGS);
  const found = discoverPacks(appDir);
  const packs = found.filter((p) => !skip.has(p.slug));
  const skipped = found.filter((p) => skip.has(p.slug));
  if (skipped.length) log(`not read here (scripts/sync-western-data.mjs imports them): ${skipped.map((p) => p.rel).join(', ')}`);
  if (!packs.length) throw new Error(`no state packs found in ${appDir} (expected states/<code>/data/hunts.json or oregon/data/hunts.json)`);

  // Curated registry entries (everything not "<slug>-app-*") are kept as they are.
  curatedRegistryCache = {};
  for (const p of packs) {
    const path = join(dataDir, 'sources', `${p.slug}.json`);
    curatedRegistryCache[p.slug] = existsSync(path) ? readJson(path) : [];
  }

  const manifestPath = join(dataDir, 'app', 'manifest.json');
  const previous = existsSync(manifestPath) ? readJson(manifestPath) : null;
  const prevState = (slug) => (previous && Array.isArray(previous.states) ? previous.states.find((s) => s.slug === slug) : null);

  const syncedAt = now.toISOString();
  const placeholder = Object.fromEntries(VOLATILE.map((k) => [k, `__vol_${k}__`]));
  const results = [];
  for (const pack of packs) {
    log(`reading ${pack.rel} → ${pack.slug}`);
    const draft = buildPack(pack, appDir, placeholder, warnings);
    // The app's simplified unit boundaries (data/map/*.txt), verbatim, for the website's unit maps.
    const mapDir = join(pack.dir, 'data', 'map');
    if (existsSync(mapDir)) {
      for (const f of readdirSync(mapDir).filter((n) => n.endsWith('.txt')).sort()) {
        draft.files.set(`app/${pack.slug}/map/${f}`, readFileSync(join(mapDir, f), 'latin1'));
      }
    }
    const registryPath = `sources/${pack.slug}.json`;
    draft.files.set(registryPath, mergeRegistry(curatedRegistryCache[pack.slug], draft.registry, pack.slug));
    const contentHash = hashFiles(draft.files);
    const prev = prevState(pack.slug);
    const unchanged = !!(prev && prev.contentHash === contentHash && prev.origin);
    const vol = unchanged ? prev.origin : { repo, repoUrl, ref, commit, syncedAt };
    const files = new Map([...draft.files].map(([p, v]) => [p, fillVolatile(v, vol)]));
    results.push({ pack, contentHash, changed: !unchanged, vol, files, summary: draft.summary });
  }

  const anyChanged = results.some((r) => r.changed) || !previous || previous.states?.length !== results.length;
  const manifest = {
    repo,
    repoUrl,
    ref: anyChanged ? ref : previous.ref,
    commit: anyChanged ? commit : previous.commit,
    syncedAt: anyChanged ? syncedAt : previous.syncedAt,
    contentHash: sha256(results.map((r) => `${r.pack.slug}:${r.contentHash}`).join('\n')),
    states: results.map((r) => ({
      ...r.summary,
      files: [...r.files.keys()].sort(),
      contentHash: r.contentHash,
      origin: { repo: r.vol.repo, repoUrl: r.vol.repoUrl, ref: r.vol.ref, commit: r.vol.commit, syncedAt: r.vol.syncedAt },
    })),
  };
  if (!anyChanged) {
    manifest.repo = previous.repo;
    manifest.repoUrl = previous.repoUrl;
  }

  // Everything that should be on disk.
  const expected = new Map();
  for (const r of results) for (const [p, v] of r.files) expected.set(p, v);
  expected.set('app/manifest.json', manifest);

  const changelogPath = join(dataDir, 'CHANGELOG.json');
  const changelog = existsSync(changelogPath) ? readJson(changelogPath) : [];
  const newEntries = results
    .filter((r) => r.changed)
    .map((r) => ({
      date: syncedAt.slice(0, 10),
      state: r.pack.slug,
      year: Math.max(...r.summary.years),
      summary: `Synced from ${r.summary.appName || r.pack.rel} ${r.summary.appVersion ?? ''} (build ${r.summary.build ?? '?'}), data ${r.summary.dataVersion ?? 'version not recorded'}: ${r.summary.huntCount} hunts, app commit ${String(commit || '').slice(0, 12)}.`.replace(/\s+/g, ' '),
    }));

  // Stale files: anything under data/app/<slug>/ not produced now, and synced year files no longer produced.
  const stale = [];
  for (const r of results) {
    for (const f of listFilesRecursive(join(dataDir, 'app', r.pack.slug))) {
      const p = `app/${r.pack.slug}/${f}`;
      if (!expected.has(p)) stale.push(p);
    }
    const sdir = join(dataDir, 'states', r.pack.slug);
    for (const f of existsSync(sdir) ? readdirSync(sdir) : []) {
      const p = `states/${r.pack.slug}/${f}`;
      if (expected.has(p) || !/^\d{4}\.json$/.test(f)) continue;
      try {
        if (readJson(join(sdir, f)).origin) stale.push(p);
      } catch {
        /* not ours */
      }
    }
  }

  const outdated = [];
  for (const [p, v] of expected) {
    const abs = join(dataDir, p);
    const text = serialize(p, v);
    if (!existsSync(abs) || readFileSync(abs, 'utf8') !== text) outdated.push(p);
  }
  outdated.push(...stale);

  if (opts.check) {
    return { ok: outdated.length === 0, changed: results.filter((r) => r.changed).map((r) => r.pack.slug), outdated, manifest, warnings };
  }

  for (const [p, v] of expected) {
    const abs = join(dataDir, p);
    const text = serialize(p, v);
    if (existsSync(abs) && readFileSync(abs, 'utf8') === text) continue;
    if (p.startsWith('states/') && existsSync(abs)) {
      try {
        if (!readJson(abs).origin) log(`note: replacing ${p} (it was not made by this sync)`);
      } catch {
        /* ignore */
      }
    }
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text);
  }
  for (const p of stale) rmSync(join(dataDir, p), { force: true });
  if (newEntries.length) writeFileSync(changelogPath, `${JSON.stringify([...changelog, ...newEntries], null, 2)}\n`);

  return { ok: true, changed: newEntries.map((e) => e.state), outdated, manifest, warnings };
}

function mergeRegistry(existing, generated, slug) {
  const keep = (Array.isArray(existing) ? existing : []).filter((s) => !String(s.id || '').startsWith(`${slug}-app-`));
  return [...keep, ...generated];
}

// ---------------------------------------------------------------------------
// CLI

export function parseCliArgs(argv) {
  const opts = { check: false, quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--app-dir') opts.appDir = argv[++i];
    else if (a === '--ref') opts.ref = argv[++i];
    else if (a === '--data-dir') opts.dataDir = argv[++i];
    else if (a === '--check') opts.check = true;
    else if (a === '--quiet') opts.quiet = true;
    else throw new Error(`unknown argument ${a}`);
  }
  return opts;
}

function main(argv) {
  let opts;
  try {
    opts = parseCliArgs(argv);
  } catch (err) {
    console.error(`sync-app-data: ${err.message}`);
    return 2;
  }
  const log = opts.quiet ? () => {} : (m) => console.log(m);
  let result;
  try {
    result = syncAppData({ ...opts, log });
  } catch (err) {
    console.error(`sync-app-data: ${err.message}`);
    return 1;
  }
  for (const w of result.warnings) console.warn(`warning: ${w}`);
  for (const s of result.manifest.states) {
    log(`${s.slug}: ${s.huntCount} hunts (${s.huntsShownInApp} shown in app), years ${s.years.join(', ')}, ${s.unitCount} units, ${s.videoCount} videos, data ${s.dataVersion}`);
  }
  if (opts.check) {
    if (result.ok) {
      log('sync-app-data --check: website data is up to date with the app repo');
      return 0;
    }
    console.error(`sync-app-data --check: ${result.outdated.length} file(s) out of date:\n  ${result.outdated.slice(0, 30).join('\n  ')}`);
    return 1;
  }
  log(result.changed.length ? `updated: ${result.changed.join(', ')}` : 'no content changes');
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  process.exitCode = main(process.argv.slice(2));
}
