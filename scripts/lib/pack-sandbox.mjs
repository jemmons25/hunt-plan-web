// Read a HuntPlan state pack's JavaScript modules (identity.js, content.js, text.js, species.js,
// regulations.js, recapKeys.js, plugins/nonResident) without giving the app code any access to the
// file system, the network, `process` or Node's own modules.
//
// How it stays contained:
//   - every module runs inside one node:vm context created with codeGeneration { strings: false, wasm: false },
//     so `eval`, `new Function(...)` and `x.constructor.constructor('...')` cannot compile code;
//   - the module's `require`/`import` is an in-context closure. The only host function it can reach is hidden
//     in that closure and only ever returns strings (JSON text or transformed module source), so no host
//     object, and therefore no host `Function`, ever enters the sandbox;
//   - modules are read only from inside the pack folder. JSON is parsed inside the sandbox. Images and other
//     assets become `{ __asset: '<path relative to the pack>' }`. Anything outside the pack (the app core,
//     npm packages) becomes an inert stub. `purchases*.json` (store SDK keys) is never read: it is stubbed to {}.
//   - every top-level run and every function call has a time limit.
// Results leave the sandbox as JSON text (functions are dropped), so nothing live from the sandbox reaches the
// caller either.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import vm from 'node:vm';

const ASSET_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.mp4', '.mov', '.mp3', '.ttf', '.otf', '.pdf']);
const TIMEOUT_MS = 5000;

/** ESM → function-body transform for the subset of syntax the packs use. Exported for tests. */
export function transformModule(src) {
  const names = [];
  let code = src;
  const req = (spec) => `__req(${JSON.stringify(spec)})`;
  const named = (list) =>
    list
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => s.replace(/\s+as\s+/, ': '))
      .join(', ');

  // import ... from '...'
  code = code.replace(/^[ \t]*import\s+([\s\S]*?)\s+from\s+(['"])([^'"]+)\2\s*;?/gm, (m, what, q, spec) => {
    what = what.trim();
    const out = [];
    let def = null;
    let rest = what;
    const brace = what.indexOf('{');
    const star = what.match(/\*\s+as\s+([\w$]+)/);
    if (star) {
      const before = what.slice(0, what.indexOf('*')).replace(/,\s*$/, '').trim();
      if (before) def = before;
      out.push(`const ${star[1]} = ${req(spec)};`);
      rest = '';
    } else if (brace >= 0) {
      const before = what.slice(0, brace).replace(/,\s*$/, '').trim();
      if (before) def = before;
      rest = what.slice(brace + 1, what.lastIndexOf('}'));
      out.push(`const { ${named(rest)} } = ${req(spec)};`);
    } else {
      def = what;
    }
    if (def) out.unshift(`const ${def} = __default(${req(spec)});`);
    return out.join(' ');
  });
  // import '...'
  code = code.replace(/^[ \t]*import\s+(['"])([^'"]+)\1\s*;?/gm, (m, q, spec) => `${req(spec)};`);
  // export * from '...'
  code = code.replace(/^[ \t]*export\s+\*\s+from\s+(['"])([^'"]+)\1\s*;?/gm, (m, q, spec) => `__star(module.exports, ${req(spec)});`);
  // export { a, b as c } from '...'
  code = code.replace(/^[ \t]*export\s+\{([^}]*)\}\s+from\s+(['"])([^'"]+)\2\s*;?/gm, (m, list, q, spec) => {
    const parts = list.split(',').map((s) => s.trim()).filter(Boolean);
    return `{ const __m = ${req(spec)}; ${parts
      .map((p) => {
        const [a, b] = p.split(/\s+as\s+/);
        return `module.exports[${JSON.stringify(b || a)}] = __m[${JSON.stringify(a)}];`;
      })
      .join(' ')} }`;
  });
  // export { a, b as c }
  code = code.replace(/^[ \t]*export\s+\{([^}]*)\}\s*;?/gm, (m, list) => {
    for (const p of list.split(',').map((s) => s.trim()).filter(Boolean)) {
      const [a, b] = p.split(/\s+as\s+/);
      names.push([b || a, a]);
    }
    return '';
  });
  // export default
  code = code.replace(/^[ \t]*export\s+default\s+/gm, 'module.exports.default = ');
  // export const|let|var NAME / export function NAME / export class NAME
  code = code.replace(/^([ \t]*)export\s+(const|let|var)\s+([\w$]+)/gm, (m, ws, kind, name) => {
    names.push([name, name]);
    return `${ws}${kind} ${name}`;
  });
  code = code.replace(/^([ \t]*)export\s+((?:async\s+)?function\s*\*?\s*([\w$]+))/gm, (m, ws, decl, name) => {
    names.push([name, name]);
    return `${ws}${decl}`;
  });
  code = code.replace(/^([ \t]*)export\s+(class\s+([\w$]+))/gm, (m, ws, decl, name) => {
    names.push([name, name]);
    return `${ws}${decl}`;
  });
  const tail = names.map(([out, local]) => `module.exports[${JSON.stringify(out)}] = ${local};`).join('\n');
  return `${code}\n;${tail}\n`;
}

// Runs inside the sandbox. `host` is the only host function; it is kept in this closure.
const BOOTSTRAP = `
(function (host) {
  const cache = Object.create(null);
  const STUB = new Proxy(function () {}, {
    get(t, k) { if (k === Symbol.toPrimitive) return () => ''; if (k === '__esModule') return false; return STUB; },
    apply() { return undefined; },
    construct() { return {}; },
  });
  function ask(kind, a, b) {
    const r = host(kind, a, b);
    if (typeof r !== 'string') throw new Error('sandbox: bad host reply');
    const msg = JSON.parse(r);
    if (msg.error) throw new Error(msg.error);
    return msg;
  }
  function load(spec, from) {
    const msg = ask('resolve', spec, from);
    if (msg.kind === 'stub') return STUB;
    if (msg.kind === 'asset') return { __asset: msg.path };
    if (msg.kind === 'json') {
      if (!(msg.path in cache)) cache[msg.path] = JSON.parse(ask('read', msg.path).text);
      return cache[msg.path];
    }
    if (msg.path in cache) return cache[msg.path].exports;
    const module = { exports: {} };
    cache[msg.path] = module;
    const req = (s) => load(s, msg.path);
    ask('compile', msg.path, '');
    const compiled = globalThis.__compiled;
    globalThis.__compiled = undefined;
    compiled(module, module.exports, req, req, __default, __star);
    return module.exports;
  }
  function __default(m) { return m && typeof m === 'object' && 'default' in m ? m.default : m; }
  function __star(target, m) { for (const k of Object.keys(m || {})) if (k !== 'default') target[k] = m[k]; }
  globalThis.__load = (path) => load('./' + path, '');
  globalThis.__json = (v) => JSON.stringify(v, (k, x) => (typeof x === 'function' ? undefined : x));
  globalThis.__call = (fn, argsJson) => JSON.stringify(fn.apply(null, JSON.parse(argsJson)) ?? null);
})
`;

/**
 * Create a sandbox for one pack folder. Returns { loadModule(relPath) → exports JSON-safe copy,
 * call(relPath, exportName, args) → JSON-safe result, errors }.
 */
export function createPackSandbox(packDir) {
  const root = resolve(packDir);
  const ctx = vm.createContext(Object.create(null), { codeGeneration: { strings: false, wasm: false }, name: 'huntplan-pack' });
  const inside = (p) => p === root || p.startsWith(root + sep);
  const resolveFile = (p) => {
    const tries = [p, `${p}.js`, `${p}.mjs`, `${p}.json`, join(p, 'index.js')];
    return tries.find((t) => existsSync(t) && statSync(t).isFile()) || null;
  };
  const reply = (obj) => JSON.stringify(obj);

  function host(kind, a, b) {
    try {
      if (kind === 'resolve') {
        const spec = String(a);
        const from = String(b || '');
        if (!spec.startsWith('.') && !spec.startsWith('/')) return reply({ kind: 'stub' });
        const base = from ? dirname(join(root, from)) : root;
        const abs = resolve(base, spec);
        if (!inside(abs)) return reply({ kind: 'stub' });
        if (ASSET_EXT.has(extname(abs).toLowerCase())) return reply({ kind: 'asset', path: relative(root, abs).split(sep).join('/') });
        const file = resolveFile(abs);
        if (!file || !inside(file)) return reply({ error: `module not found: ${spec}` });
        const rel = relative(root, file).split(sep).join('/');
        if (file.endsWith('.json')) {
          if (/(^|\/)purchases[^/]*\.json$/i.test(rel)) return reply({ kind: 'json', path: '__stub_empty__' });
          return reply({ kind: 'json', path: rel });
        }
        return reply({ kind: 'module', path: rel });
      }
      if (kind === 'read') {
        if (a === '__stub_empty__') return reply({ text: '{}' });
        const abs = resolve(root, String(a));
        if (!inside(abs)) return reply({ error: 'outside pack' });
        return reply({ text: readFileSync(abs, 'utf8') });
      }
      if (kind === 'compile') {
        const abs = resolve(root, String(a));
        if (!inside(abs)) return reply({ error: 'outside pack' });
        const src = transformModule(readFileSync(abs, 'utf8'));
        const fn = vm.compileFunction(src, ['module', 'exports', 'require', '__req', '__default', '__star'], {
          parsingContext: ctx,
          filename: abs,
        });
        ctx.__compiled = fn;
        return reply({ ok: true });
      }
      return reply({ error: 'unknown request' });
    } catch (err) {
      return reply({ error: String(err && err.message ? err.message : err) });
    }
  }

  vm.runInContext(BOOTSTRAP, ctx, { timeout: TIMEOUT_MS })(host);

  const loaded = new Map();
  function exportsOf(relPath) {
    if (!loaded.has(relPath)) {
      ctx.__path = relPath;
      vm.runInContext('globalThis.__mod = __load(globalThis.__path)', ctx, { timeout: TIMEOUT_MS });
      loaded.set(relPath, true);
    }
    ctx.__path = relPath;
    return vm.runInContext('__load(globalThis.__path)', ctx, { timeout: TIMEOUT_MS });
  }

  return {
    /** JSON-safe copy of a module's exports (functions dropped). Throws if the module fails to run. */
    loadModule(relPath) {
      exportsOf(relPath);
      ctx.__path = relPath;
      return JSON.parse(vm.runInContext('__json(__load(globalThis.__path))', ctx, { timeout: TIMEOUT_MS }));
    },
    /** Names of the module's exports that are functions. */
    functionNames(relPath) {
      exportsOf(relPath);
      ctx.__path = relPath;
      return JSON.parse(
        vm.runInContext('JSON.stringify(Object.keys(__load(globalThis.__path)).filter((k) => typeof __load(globalThis.__path)[k] === "function"))', ctx, { timeout: TIMEOUT_MS })
      );
    },
    /** Call an exported function with JSON arguments; returns its JSON-safe result. */
    call(relPath, name, args = []) {
      exportsOf(relPath);
      ctx.__path = relPath;
      ctx.__name = String(name);
      ctx.__args = JSON.stringify(args);
      return JSON.parse(vm.runInContext('__call(__load(globalThis.__path)[globalThis.__name], globalThis.__args)', ctx, { timeout: TIMEOUT_MS }));
    },
  };
}
