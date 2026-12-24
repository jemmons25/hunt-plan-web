#!/usr/bin/env node
// Cloudflare Pages deploy limits, checked on a built dist/ before anything is uploaded.
//
//   node scripts/check-dist-limits.mjs [dist]      exits 1 and lists every problem when a limit is broken
//
// Cloudflare Pages takes at most 20,000 files per deploy and 25 MiB per file, 100 _headers rules,
// 2,000 static + 100 dynamic _redirects rules and 100 _routes.json include/exclude rules (≤ 100 characters
// each). The budgets below keep a margin so a data sync that adds a few hundred files can't break a deploy.
// Used by scripts/qa.mjs, build.mjs and both GitHub workflows (ci.yml, sync-and-deploy.yml).

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LIMITS = {
  files: 19000, // Cloudflare: 20,000
  fileBytes: 24 * 1024 * 1024, // Cloudflare: 25 MiB
  headersRules: 100,
  redirectsStatic: 2000,
  redirectsDynamic: 100,
  routesRules: 100,
  routeChars: 100,
};

/** Every file under dir: [{ path (relative, "/"-separated), size }]. */
export function listFiles(dir) {
  const out = [];
  const walk = (d, rel) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p, r);
      else out.push({ path: r, size: statSync(p).size });
    }
  };
  walk(dir, '');
  return out;
}

/** { files, bytes, largest: [{path,size}], problems: [string] } for a built site directory. */
export function checkDistLimits(dist, limits = LIMITS) {
  const problems = [];
  const files = listFiles(dist);
  const bytes = files.reduce((n, f) => n + f.size, 0);
  if (files.length > limits.files) problems.push(`${files.length} files, over the ${limits.files.toLocaleString('en-US')} budget (Cloudflare Pages allows 20,000 per deploy)`);
  const big = files.filter((f) => f.size > limits.fileBytes);
  for (const f of big) problems.push(`${f.path} is ${(f.size / 1048576).toFixed(1)} MiB, over ${limits.fileBytes / 1048576} MiB (Cloudflare Pages serves files up to 25 MiB)`);

  const text = (name) => (existsSync(join(dist, name)) ? readFileSync(join(dist, name), 'utf8') : null);
  const headers = text('_headers');
  if (headers !== null) {
    const rules = headers.split('\n').filter((l) => l.trim() && !l.trim().startsWith('#') && !/^\s/.test(l)).length;
    if (rules > limits.headersRules) problems.push(`_headers has ${rules} rules (Cloudflare Pages limit: ${limits.headersRules})`);
  }
  const redirects = text('_redirects');
  if (redirects !== null) {
    let stat = 0;
    let dyn = 0;
    for (const raw of redirects.split('\n')) {
      const line = raw.replace(/#.*$/, '').trim();
      if (!line) continue;
      if (/[*:]/.test(line.split(/\s+/)[0])) dyn++;
      else stat++;
    }
    if (stat > limits.redirectsStatic) problems.push(`_redirects has ${stat} static rules (limit ${limits.redirectsStatic})`);
    if (dyn > limits.redirectsDynamic) problems.push(`_redirects has ${dyn} dynamic rules (limit ${limits.redirectsDynamic})`);
  }
  const routes = text('_routes.json');
  if (routes !== null) {
    try {
      const r = JSON.parse(routes);
      const all = [...(r.include || []), ...(r.exclude || [])];
      if (!(r.include || []).length) problems.push('_routes.json has no include rule');
      if (all.length > limits.routesRules) problems.push(`_routes.json has ${all.length} include/exclude rules (limit ${limits.routesRules})`);
      for (const rule of all) if (String(rule).length > limits.routeChars) problems.push(`_routes.json rule longer than ${limits.routeChars} characters: ${String(rule).slice(0, 40)}…`);
    } catch (e) {
      problems.push(`_routes.json is not valid JSON (${e.message})`);
    }
  }
  const largest = [...files].sort((a, b) => b.size - a.size).slice(0, 3);
  return { files: files.length, bytes, largest, problems };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = resolve(process.argv[2] || 'dist');
  if (!existsSync(dist)) {
    console.error(`[limits] ${dist} does not exist — run node build.mjs first`);
    process.exit(1);
  }
  const r = checkDistLimits(dist);
  console.log(
    `[limits] ${r.files.toLocaleString('en-US')} files (budget ${LIMITS.files.toLocaleString('en-US')}), ${(r.bytes / 1048576).toFixed(0)} MiB in all; ` +
      `largest: ${r.largest.map((f) => `${f.path} ${(f.size / 1048576).toFixed(1)} MiB`).join(', ')}`,
  );
  if (r.problems.length) {
    console.error(`[limits] FAILED — ${r.problems.length} problem(s):`);
    for (const p of r.problems) console.error(`  ✗ ${p}`);
    process.exit(1);
  }
  console.log('[limits] within Cloudflare Pages limits');
}
