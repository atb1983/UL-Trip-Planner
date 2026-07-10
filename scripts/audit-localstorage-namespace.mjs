#!/usr/bin/env node
/**
 * scripts/audit-localstorage-namespace.mjs
 * -----------------------------------------
 * Pure reporter for ARCHITECTURE.md §9.5 row 8h (Phase 8h) / §10 row
 * 8h. Scans the project tree for `localStorage.{getItem,setItem,
 * removeItem}` calls; bucket-counts the distinct string-literal
 * keys by their first-`_` prefix; flags keys without an `_` as
 * implicit namespace-contract violators. Hard exits 0 — pure
 * reporter. Pipe output into §9.5 row 8h of ARCHITECTURE.md, or use
 * as a PR-time check that the bucket-distribution hasn't drifted.
 *
 * Heuristic filters (mirror scripts/audit-god-files.mjs §9.1 sweep):
 *   - Allow ext: .html, .js, .mjs
 *   - Skip dirs: node_modules, .git, .kilo, dist, scripts (audit
 *     script counts itself later), fixtures, public/fragments, .vscode
 *   - Built bundles (public/{index,landing,modals,environment,
 *     logic-tuner,import-dialog}.html) ARE scanned because they're
 *     true runtime sources after vite (`public/index.html` has 293
 *     localStorage refs — the largest slice of the project's storage
 *     state; the user-mode subjects spend ~80% of their session in
 *     those bundled pages).
 *
 * Bucket rule:
 *   - Prefix is computed as the substring BEFORE the first `_`.
 *     `journal_draft_v3` → prefix `journal`. `agm-filter-brand` →
 *     prefix `agm` (no underscore = single-key "bucket").
 *   - Keys WITHOUT any `_` are surfaced as a separate "violators"
 *     block; readers should rename them into a proper namespace
 *     (`trip_dialed_*` for user-scoped data is the §9.5 row 8h
 *     suggested prefix set).
 */
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();

const SKIP_DIRS = [
  'node_modules', '.git', '.kilo', 'dist',
  'scripts',           // the audit scripts themselves (avoid runaway counts)
  'fixtures',          // JSON5 fixtures don't actually run JS
  'public/fragments',  // lazy-loaded fragment bundles (built artifacts)
  '.vscode',
];

function grepAllKeys() {
  // Use `grep -rEho` to walk the tree, emit every match on its own line.
  // The PCRE alternation matches `getItem|setItem|removeItem`; the
  // outer character class `\\(\\s*['"]` requires the literal `(` then
  // optional whitespace + opening quote.
  //
  // BUILT BUNDLES (public/{index,landing,...}.html) are scanned on
  // purpose — vite inlines the project source there and `public/
  // index.html` alone carries 293 of the project's 950 localStorage
  // refs, so skipping them would skip the user-mode runtime reality.
  // No explicit allowlist: the `--include=*.html` flag naturally
  // matches any HTML under the cwd.
  const args = [
    '-rEho',
    String.raw`localStorage\.(getItem|setItem|removeItem)\(\s*['"]([^'"]+)['"]`,
    '--include=*.html', '--include=*.mjs', '--include=*.js',
    ...SKIP_DIRS.map(d => `--exclude-dir=${d}`),
    '--', '.',
  ];
  // grep --exclude-dir wants no-slash suffix; pass 'node_modules' (not './node_modules').
  // maxBuffer: 50 MB since HTML bundles have hundreds of refs.
  const out = execFileSync('grep', args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 50 * 1024 * 1024,
  });
  // Pull out the captured string between quotes. The regex on the
  // `out` string targets the trailing `'` or `"` quote then the key
  // itself then the matching quote. We use the simplified form below
  // because grep's PCRE already extracted the key into \(...\); we
  // re-extract via `[-a-zA-Z0-9_.-]+` to match keys that may include
  // dots (e.g. would-be namespaced like `trip.v2.foo` — defensive,
  // though no current key uses dots).
  const matches = out.matchAll(/['"]([a-zA-Z0-9_.-]+)['"]/g);
  return [...matches].map(m => m[1]);
}

function bucketize(keys) {
  const buckets = new Map();
  const violators = [];
  for (const k of keys) {
    if (!k.includes('_')) { violators.push(k); continue; }
    const prefix = k.split('_')[0];
    if (!buckets.has(prefix)) buckets.set(prefix, []);
    buckets.get(prefix).push(k);
  }
  return { buckets, violators };
}

function main() {
  try {
    const allKeys = grepAllKeys();
    const distinctKeys = [...new Set(allKeys)].sort();
    const { buckets, violators } = bucketize(distinctKeys);

    const sortedBuckets = [...buckets.entries()]
      .map(([prefix, ks]) => ({ prefix, keys: ks.sort(), count: ks.length }))
      .sort((a, b) => b.count - a.count || a.prefix.localeCompare(b.prefix));

    console.log(`| Namespace prefix | Distinct keys | Example key |`);
    console.log(`| --- | ---: | --- |`);
    for (const b of sortedBuckets) {
      console.log(`| \`${b.prefix}_*\` | ${b.count} | \`${b.keys[0]}\` |`);
    }

    if (violators.length > 0) {
      const violatorsSorted = [...new Set(violators)].sort();
      console.log('');
      console.log(`**⚠️ ${violatorsSorted.length} keys violate the implicit namespace contract (no \`_\` prefix):**`);
      console.log('');
      console.log('These should fold into a proper namespace — `trip_dialed_*` for user-scoped data, or a component-specific prefix (`agm_*` / `glm_*`) if the data is local to that view. Plain bare names risk collision under service-worker scope migration. Example distinct violators:');
      console.log('');
      for (const v of violatorsSorted.slice(0, 12)) {
        console.log(`- \`${v}\``);
      }
      if (violatorsSorted.length > 12) {
        console.log(`- _…and ${violatorsSorted.length - 12} more_`);
      }
    }

    console.log('');
    console.log(`_Total distinct keys: ${distinctKeys.length}. Total call sites: ${allKeys.length}. Generated by \`scripts/audit-localstorage-namespace.mjs\` on ${new Date().toISOString().slice(0, 10)}. Pipe into §9.5 row 8h of ARCHITECTURE.md._`);
  } catch (err) {
    console.error('audit-localstorage-namespace: unexpected error:', err.message);
    process.exit(0); // reporter must never break CI per audit-god-files.mjs precedent
  }
}

main();
