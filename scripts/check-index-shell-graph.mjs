'use strict';

/**
 * scripts/check-index-shell-graph.mjs — PR-A10 slice 1.
 *
 * Analyzes the GAS-style include graph rooted at `src/views/index-shell.html`.
 * Every `<?!= include('path') ?>` becomes a directed edge from the including
 * file to the included file. The goal is to keep `index-shell.html` a thin
 * entry-composition module rather than the application runtime linker:
 *
 *   1. No include cycles (a cycle turns the legacy bootstrap into an
 *      undefined-order mess and is a real boot risk).
 *   2. Every referenced include resolves to a real source file (using the
 *      same extension-fallback the build pipeline uses: exact → .html →
 *      .mjs → .js).
 *
 * This is a structural gate only — it never mutates files. The dependency
 * graph it prints is the canonical "current dependency graph" the PR-A10 task
 * asks to document.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Only match real GAS include *directives* (`<?!= include('x'); ?>`), never a
// `include('x')` call that happens to appear inside JS/CSS source. The trailing
// `;` before `?>` is optional across the codebase.
const INCLUDE_RE = /<\?!=\s*include\(\s*'([^']+)'\s*\)\s*;?\s*\?>/g;

function resolveInclude(rootDir, includePath) {
  const candidates = [
    includePath,
    `${includePath}.html`,
    `${includePath}.mjs`,
    `${includePath}.js`,
  ];
  for (const candidate of candidates) {
    const abs = path.resolve(rootDir, candidate);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return abs;
  }
  return null;
}

function extractIncludes(absFile) {
  let source = fs.readFileSync(absFile, 'utf8');
  // Strip HTML comments first: legacy files document their include relationship
  // inside `<!-- ... -->` blocks that contain literal `<?!= include('x') ?>` text.
  // Those are documentation, not directives, and must not be treated as edges.
  source = source.replace(/<!--[\s\S]*?-->/g, '');
  // Strip JS block comments too (defensive — some docs use `/* ... */`).
  source = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const found = [];
  const lines = source.split('\n');
  for (const line of lines) {
    // Skip whole-line JS comments (`// ...`) — a real GAS directive is never
    // a comment, but documentation sometimes shows one inside a comment.
    if (line.trimStart().startsWith('//')) continue;
    let m;
    INCLUDE_RE.lastIndex = 0;
    while ((m = INCLUDE_RE.exec(line)) !== null) {
      const before = line.slice(0, m.index);
      const backticks = (before.match(/`/g) || []).length;
      // Skip matches inside a template literal (e.g. `` `<?!= include('x') ?>` `` in docs).
      if (backticks % 2 === 1) continue;
      found.push(m[1]);
    }
  }
  return found;
}

/**
 * Walk the include graph starting at `entryRel` (relative to repo root).
 * Returns { includes, graph, cycles, unresolved, edges }.
 *   - includes: ordered top-level include list from the entry file
 *   - graph: Map<absFile, string[] (abs children)>
 *   - cycles: array of cycles (each an array of abs paths)
 *   - unresolved: include strings that resolved to no file
 */
function analyze(rootDir, entryRel) {
  const entryAbs = path.resolve(rootDir, entryRel);
  if (!fs.existsSync(entryAbs)) {
    throw new Error(`entry not found: ${entryRel}`);
  }

  const includes = extractIncludes(entryAbs);
  const graph = new Map();
  const unresolved = new Set();
  const edges = [];

  const visiting = new Set(); // nodes in the current DFS stack
  const visited = new Set();  // fully processed nodes
  const cycles = [];

  function walk(absFile, pathArr) {
    if (visited.has(absFile)) return;
    if (visiting.has(absFile)) {
      // Back-edge to an ancestor = real cycle. Record the full path.
      const idx = pathArr.indexOf(absFile);
      cycles.push([...pathArr.slice(idx), absFile]);
      return;
    }
    visiting.add(absFile);
    const childIncludes = extractIncludes(absFile);
    const children = [];
    for (const inc of childIncludes) {
      const childAbs = resolveInclude(rootDir, inc);
      if (!childAbs) {
        unresolved.add(inc);
        continue;
      }
      children.push(childAbs);
      edges.push([absFile, childAbs]);
      walk(childAbs, [...pathArr, absFile]);
    }
    graph.set(absFile, children);
    visiting.delete(absFile);
    visited.add(absFile);
  }

  walk(entryAbs, [entryAbs]);
  return { includes, graph, cycles, unresolved: [...unresolved], edges };
}

function formatCycles(cycles, rootDir) {
  return cycles.map((cycle) => cycle.map((abs) => path.relative(rootDir, abs)).join(' → '));
}

/**
 * Canonical signature for a cycle: relative paths joined by ' → ', rotated so
 * the lexicographically smallest node is first (cycles entered at different
 * points must compare equal).
 */
function canonicalCycle(cycle, rootDir) {
  const rel = cycle.map((abs) => path.relative(rootDir, abs));
  let minIdx = 0;
  for (let i = 1; i < rel.length; i += 1) {
    if (rel[i] < rel[minIdx]) minIdx = i;
  }
  const rotated = [...rel.slice(minIdx), ...rel.slice(0, minIdx)];
  return rotated.join(' → ');
}

function cycleSignatures(cycles, rootDir) {
  return cycles.map((c) => canonicalCycle(c, rootDir)).sort();
}

/**
 * Compare found cycles to a baseline file. Returns:
 *   { known, added, removed }
 *   - known: signatures present in both
 *   - added: new cycles not in baseline (regressions)
 *   - removed: baseline cycles no longer present (may indicate a legit fix)
 */
function diffBaseline(cycles, rootDir, baselineFile) {
  const current = new Set(cycleSignatures(cycles, rootDir));
  let baseline = [];
  if (fs.existsSync(baselineFile)) {
    try {
      baseline = JSON.parse(fs.readFileSync(baselineFile, 'utf8'));
    } catch {
      baseline = [];
    }
  }
  const baseSet = new Set(baseline);
  const added = [...current].filter((c) => !baseSet.has(c));
  const removed = baseline.filter((c) => !current.has(c));
  const known = [...current].filter((c) => baseSet.has(c));
  return { known, added, removed };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const baselineIdx = args.indexOf('--baseline');
  const baselineFile = baselineIdx !== -1 ? args[baselineIdx + 1] : null;
  const result = analyze(ROOT, 'src/views/index-shell.html');

  if (result.cycles.length > 0) {
    console.error('Include cycle(s) in index-shell.html:');
    for (const c of formatCycles(result.cycles, ROOT)) {
      console.error(`  cycle: ${c}`);
    }
  } else {
    console.log(`OK: no include cycles (${result.graph.size} files, ${result.edges.length} edges).`);
  }

  if (result.unresolved.length > 0) {
    console.warn(`WARN: ${result.unresolved.length} unresolved include(s) (ignored for cycle check):`);
    for (const u of result.unresolved) console.warn(`  - ${u}`);
  }

  if (baselineFile) {
    const { known, added, removed } = diffBaseline(result.cycles, ROOT, baselineFile);
    if (added.length > 0) {
      console.error(`FAIL: ${added.length} NEW include cycle(s) beyond baseline:`);
      for (const c of added) console.error(`  + ${c}`);
      process.exitCode = 1;
    } else {
      console.log(`OK: no new cycles (${known.length} known, ${removed.length} removed since baseline).`);
    }
    if (removed.length > 0) {
      console.log('INFO: baseline cycles no longer present (may be intentional fixes):');
      for (const c of removed) console.log(`  - ${c}`);
    }
  } else if (result.cycles.length > 0) {
    process.exitCode = 1;
  }
}

export {
  analyze,
  resolveInclude,
  extractIncludes,
  formatCycles,
  canonicalCycle,
  cycleSignatures,
  diffBaseline,
  ROOT,
};
