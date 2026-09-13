'use strict';
// Test-only ESM bundler for js/views/trip-designer.
// Wraps each module in a function scope, wires imports via a registry, and
// re-exposes every top-level declaration onto globalThis/window so legacy
// vm-based tests (which call bare globals) keep working. PRODUCTION modules
// are untouched — this only affects the in-memory test bundle.
const fs = require('fs');
const path = require('path');

function findRepoRoot(start) {
  let dir = path.resolve(start);
  while (true) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(start);
    dir = parent;
  }
}

// Import statements are anchored to the start of a line and scanned with the
// `m` flag. Without the anchor these patterns match prose inside comments
// ("...this module's import graph..." + any later `from '...'` swallows the
// real import below it), which silently dropped the binding for the next
// import and crashed the bundle with a bare ReferenceError.
const IMPORT_FROM_RE = /^[ \t]*import\s+([\s\S]*?)\s+from\s*['"]([^'"]+)['"]\s*;?/gm;
const IMPORT_BARE_RE = /^[ \t]*import\s*['"]([^'"]+)['"]\s*;?/gm;

function parseImports(src) {
  const imports = [];
  let m;
  const re = new RegExp(IMPORT_FROM_RE.source, IMPORT_FROM_RE.flags);
  while ((m = re.exec(src)) !== null) {
    const clause = m[1].trim();
    const spec = m[2];
    if (clause.startsWith('* as ')) imports.push({ spec, ns: clause.slice(5).trim(), def: null, named: null });
    else if (/^\w+$/.test(clause)) imports.push({ spec, ns: null, def: clause, named: null });
    else if (clause.startsWith('{')) imports.push({ spec, ns: null, def: null, named: clause.replace(/[{}]/g, '') });
  }
  const re2 = new RegExp(IMPORT_BARE_RE.source, IMPORT_BARE_RE.flags);
  while ((m = re2.exec(src)) !== null) imports.push({ spec: m[1], ns: null, def: null, named: null });
  return imports;
}

function stripImports(src) {
  return src
    .replace(/^[ \t]*import\s+[^\n]*?\s+from\s*['"][^'"]+['"]\s*;?/gm, '')
    .replace(/^[ \t]*import\s*['"][^'"]+['"]\s*;?/gm, '');
}

function parseExports(src) {
  const exported = []; // {local, as}
  src.replace(/export\s+(?:async\s+)?(?:function|class|const|let|var)\s+(\w+)/g, (_, n) => { exported.push({ local: n, as: n }); return _; });
  src.replace(/export\s*\{([^}]*)\}(?!\s+from)\s*;?/g, (_, body) => {
    body.split(',').map(s => s.trim()).filter(Boolean).forEach(part => {
      const am = /^(\w+)\s+as\s+(\w+)$/.exec(part) || /^(\w+)$/.exec(part);
      if (am) exported.push({ local: am[1], as: am[2] || am[1] });
    });
    return _;
  });
  return exported;
}

function stripExports(src) {
  let s = src;
  s = s.replace(/export\s*\{[^}]*\}\s+from\s*['"][^'"]+['"]\s*;?/g, '');
  s = s.replace(/export\s+(default\s+)?/g, '');
  s = s.replace(/export\s*\{[^}]*\}\s*;?/g, '');
  return s;
}

function topLevelNames(src) {
  const names = new Set();
  const re = /^(?:function|class)\s+(\w+)|^(?:const|let|var)\s+(\w+)\s*=/gm;
  let m;
  while ((m = re.exec(src)) !== null) names.add(m[1] || m[2]);
  return [...names];
}

function build(entryAbs, root) {
  const ROOT = root || findRepoRoot(entryAbs);

  const fileIndex = new Map();
  (function walk(dir) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const e of entries) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) fileIndex.set(full.toLowerCase(), full);
    }
  })(ROOT);

  function caseLookup(p) {
    const key = p.toLowerCase();
    if (fileIndex.has(key)) return fileIndex.get(key);
    for (const ext of ['.mjs', '.js']) if (fileIndex.has(key + ext)) return fileIndex.get(key + ext);
    return null;
  }

  function resolve(spec, fromAbs) {
    let p = null;
    if (spec.startsWith('./') || spec.startsWith('../')) p = path.resolve(path.dirname(fromAbs), spec);
    else if (spec.startsWith('/js/')) {
      const rel = spec.slice('/js/'.length);
      p = caseLookup(path.join(ROOT, 'js', rel)) || caseLookup(path.join(ROOT, 'src', rel));
    }
    if (p && fs.existsSync(p)) return p;
    return null; // external / non-existent — skip (stubbed at import site)
  }

  const visited = new Map(); // abs -> {id, code}
  let nextId = 0;

  function process(abs) {
    if (visited.has(abs)) return visited.get(abs).id;
    const id = nextId++;
    visited.set(abs, { id, code: '' });
    const raw = fs.readFileSync(abs, 'utf8');
    const imports = parseImports(raw);
    const exported = parseExports(raw);
    // Modules that attach a top-level symbol to window (classic global
    // providers, e.g. `window.Foo = Foo`) must be initialised BEFORE any
    // consumer that references the bare global. The browser gets this via
    // HTML <script> load order; the test bundle replicates it by preloading.
    const isProvider = /window\s*\.\s*(\w+)\s*=\s*\1\b/.test(raw);
    let body = stripExports(stripImports(raw));
    const localNames = topLevelNames(body);

    const importLines = imports.map((imp, i) => {
      const target = resolve(imp.spec, abs);
      const key = target || imp.spec;
      const varName = `__m_${id}_${i}`;
      if (!target) {
        if (imp.ns) return `  const ${imp.ns} = {};`;
        if (imp.def) return `  const ${imp.def} = undefined;`;
        return `  const ${varName} = {};`;
      }
      // Execute the dependency first (registers its globals), then bind by
      // name from globalThis. This works uniformly for both ESM-exported
      // modules and classic modules that attach to window — every module's
      // top-level declarations are re-exposed onto globalThis by this
      // bundler, so `import { X }` resolves regardless of export style.
      process(target);
      const pre = `  __require(${JSON.stringify(key)});`;
      if (imp.ns) return `${pre}  const ${imp.ns} = globalThis[${JSON.stringify(imp.ns)}] || {};`;
      if (imp.def) return `${pre}  const ${imp.def} = globalThis[${JSON.stringify(imp.def)}];`;
      if (imp.named) {
        const parts = imp.named.split(',').map(s => s.trim()).filter(Boolean).map(s => {
          const am = /^(\w+)\s+as\s+(\w+)$/.exec(s) || /^(\w+)$/.exec(s);
          if (!am) return '';
          const orig = am[1], local = am[2] || am[1];
          return `  const ${local} = globalThis[${JSON.stringify(orig)}];`;
        }).filter(Boolean).join('\n');
        return `${pre}\n${parts}`;
      }
      return pre;
    }).filter(Boolean).join('\n  ');

    const exportLines = exported.map(e => `  __exp[${JSON.stringify(e.as)}] = ${e.local};`).join('\n  ');
    const exposeLines = localNames.map(n =>
      `  if (typeof ${n} !== 'undefined') { globalThis[${JSON.stringify(n)}] = ${n}; if (typeof window !== 'undefined' && window) window[${JSON.stringify(n)}] = ${n}; }`
    ).join('\n  ');

    const code = `
function __mod_${id}(__exp) {
  ${importLines}
  ${body}
  ${exposeLines}
  ${exportLines}
  return __exp;
}`;
    visited.get(abs).code = code;
    visited.get(abs).isProvider = isProvider;
    return id;
  }

  const entryId = process(entryAbs);
  const entryKey = JSON.stringify(entryAbs);

  const providers = [...visited.values()].filter(v => v.isProvider).map(v => JSON.stringify(v.abs));
  const defs = [...visited.values()].map(v => v.code).join('\n');
  const regLines = [...visited.entries()].map(([abs, v]) => `  __defs[${JSON.stringify(abs)}] = __mod_${v.id};`).join('\n');
  const bundle = `
(function () {
  const __mods = {};
  const __defs = {};
${regLines}
${defs}
  function __require(id) { if (__defs[id] === undefined) throw new Error('Unresolved module id: ' + id); if (__mods[id]) return __mods[id]; const __exp = {}; __mods[id] = __exp; __defs[id](__exp); return __exp; }
  // Preload global providers (classic window-attached modules) so bare
  // global references resolve in the same way the browser's <script> order does.
  [${providers.join(',')}].forEach(function (p) { __require(p); });
  __require(${entryKey});
})();
`;
  return bundle;
}

module.exports = { build, findRepoRoot };

if (require.main === module) {
  const entry = path.resolve(findRepoRoot(__dirname), 'js/views/trip-designer/mount.mjs');
  const out = build(entry);
  const target = process.argv[2] || '/tmp/td-test-bundle.cjs';
  fs.writeFileSync(target, out);
  console.log('Wrote test bundle ->', target, '(', out.length, 'bytes )');
}
