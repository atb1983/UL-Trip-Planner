// eslint.config.mjs
// -----------------
// Flat config for ESLint v10+.
//
// The project spans three execution environments, so we use per-file blocks:
//
//   - CommonJS Node: server/*.js, scripts/*.js (use require/module.exports)
//   - ESM Node:      scripts/*.mjs, eslint.config.mjs itself
//   - GAS / browser: root *.js (GAS HtmlService scripts — no module system,
//                    no Node globals) and public/js/*.js (browser)
//
// Each block sets the right sourceType + globals so cross-context symbols
// (`require` in browser, `window` in Node) don't false-positive on rules
// like `no-undef` once the user starts tightening them.
//
// Rules: empty by design. The recommended rule set surfaces ~1000 pre-existing
// issues that would make `npm run check:all` always-fail and useless as a
// gate. Add rules here as the codebase is audited (start with `no-undef`).
//
// LOC enforcement split (Phase 8e per ARCHITECTURE.md §9.4.B):
//   - ESLint `max-lines` covers .js / .mjs files (where espree parses
//     correctly). Per-env ceilings:
//       * server/**/*.js + scripts/**/*.js → 800 lines
//       * scripts/**/*.mjs + eslint.config.mjs → 1,000 lines
//       * root *.js (GAS) + public/js/*.js → 2,000 lines
//   - HTML LOC lives in `scripts/audit-god-files.mjs` (Phase 8f). ESLint
//     10.6.0's espree parser does NOT understand HTML — a previous run
//     with `max-lines` on `*.html` threw `Parsing error: Unexpected token
//     <` at line 1 of every HTML file before the rule could even fire.
//     audit-god-files.mjs uses `wc -l` + `grep -cE` so it works on HTML
//     WITHOUT a parser. The two runners cover different surface areas
//     intentionally — see ARCHITECTURE.md §9.4.B for the § 9.2 rule #1
//     lineage and §9.4.C for the audit-script role.
//   - Severity is `warn` so the existing god-tier files (server/server.js
//     ≈ 3,500 LOC, ~6 dead-mirror GAS .js files of 1,000-2,000 LOC) show
//     up as guidelines during extraction-in-progress, not hard-fails.

import js from '@eslint/js';
import globals from 'globals';

// Project-specific globals referenced across multiple files. Extend this
// list as new top-level identifiers are introduced in the GAS code.
const projectGlobals = {
  THEME: 'readonly',
  APP_CONSTANTS: 'readonly',
  App: 'readonly',
};

// Lint rule (§10.5 namespace-convention enforcement): every localStorage
// read/write/remove goes through `Storage.{get,set,remove}` or one of the
// `Storage.{agm,glm,emc,lastAdventure,mission,importState,flags,gear}`
// namespace shorthands. Bare `localStorage.foo(...)` calls are forbidden
// outside the Storage abstraction layer itself + a small allowlist of
// legacy shims. The rule is `error` severity so any caller-side bypass
// fails the lint gate immediately. Use `// eslint-disable-next-line
// no-restricted-globals` for legitimate one-off cases (e.g. migration
// scripts + the legacy `globalPreferenceManager` shim in
// `src/utils/GlobalPreferences.html`).
const BARE_LOCALSTORAGE_BAN_FILES = [
  'scripts/migrate-violators.mjs',          // one-shot migration script
  'scripts/audit-localstorage-namespace.mjs', // the audit reporter
  'src/utils/GlobalPreferences.html',               // legacy `globalPreferenceManager` shim (retiring in PR-N+1)
];

export default [
  // 1. Global ignores
  {
    ignores: [
      'node_modules/**',
      'public/index.html',  // the bundle, not source
      // HTML-hybrid include sources: these .mjs files open with an HTML
      // comment (`<!--`) because they are inlined into <script> blocks by
      // the GAS-style include pipeline (server/build-legacy-pipeline.js).
      // They are not standalone ES modules, so espree cannot parse them;
      // eslint only lints the real .mjs modules.
      'src/panels/_shared-panel.mjs',
      'src/widgets/ids.mjs',
      'src/widgets/widget-catalogue.mjs',
      'src/widgets/widget-persistence.mjs',
      'src/widgets/widget-renderer.mjs',
      // ActiveTripView.tests.js is a WIP suite with an in-progress
      // structural edit (not wired into `npm test`); it currently fails
      // espree parsing. Tracked under PR-R5.1 follow-up; excluded from
      // lint until the edit lands.
      'src/views/ActiveTripView.tests.js',
      ...BARE_LOCALSTORAGE_BAN_FILES, // exempted from the bare-localStorage ban (abstraction + scripts that OWN the rule)
    ],
  },

  // 2. CommonJS Node files
  //    `max-lines` ceiling: 800 LOC. Flags the god-tier
  //    `server/server.js` (~3,500 LOC per §9.1) as a guideline
  //    during Phase-8a decomposition; the smaller build/html/loader
  //    helpers stay well under it.
  //    Glob intentionally uses `*.{js,cjs}` so a future contributor
  //    writing `scripts/foo.cjs` doesn't bypass the lint block; Node
  //    treats `.cjs` as CommonJS regardless of package.json type.
  {
    files: [
      'server/**/*.{js,cjs}',
      'scripts/**/*.{js,cjs}',
    ],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: { ...globals.node, ...projectGlobals },
    },
    rules: {
      'max-lines': [
        'warn',
        { max: 800, skipComments: true, skipBlankLines: true },
      ],
    },
  },

  // 2b. ESM Node test files under scripts/ (they use `import`/`export`
  //     and must be parsed as modules, not CommonJS). A more specific
  //     glob beats the generic `scripts/**/*.{js,cjs}` block above.
  {
    files: ['scripts/**/*.tests.js', 'scripts/**/*.tests.mjs'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: { ...globals.node, ...projectGlobals },
    },
    rules: {},
  },

  // 3. ESM Node files
  //    `max-lines` ceiling: 1,000 LOC. All current mjs scripts
  //    (audit-god-files.mjs ≈ 150, check-mirror-pairs.mjs ≈ 120,
  //    eslint.config.mjs ≈ 110) are well under the ceiling.
  {
    files: [
      'scripts/**/*.mjs',
      'eslint.config.mjs',
    ],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: { ...globals.node, ...projectGlobals },
    },
    rules: {
      'max-lines': [
        'warn',
        { max: 1000, skipComments: true, skipBlankLines: true },
      ],
      // Ban !important in JS template literals (inline CSS in .mjs files).
      // CSS in <style> blocks is audited separately by scripts/audit-important.mjs.
      // If !important is genuinely needed, add an eslint-disable-next-line comment.
      'no-restricted-syntax': [
        'warn',
        {
          // Match !important inside template literal strings (CSS in .mjs JS code).
          // TemplateLiteral > TemplateElement selector is correct: TemplateLiteral
          // nodes have `quasis[]` (TemplateElement[]), not a direct `value.raw`.
          // The child combinator `>` targets the TemplateElement children.
          selector: 'TemplateLiteral > TemplateElement[value.raw=/!important/]',
          message: '!important should not be used in template literals. Use higher-specificity selectors (e.g., double-class, tag+class, ID). If genuinely needed, add a comment explaining why and an eslint-disable-next-line directive.',
        },
      ],
    },
  },

  // 4. GAS HtmlService scripts (root *.js) + browser code (public/js/*.js)
  //    — these use neither CommonJS nor ESM; sourceType is 'script'.
  //    `max-lines` ceiling: 2,000 LOC. The remaining dead-mirror    //    classic .js GAS files (src/legacy/Component_Inspiration.js, etc.) sit
  //    below this; new growth above it gets a warning.
  //    §10.5: `no-restricted-globals` rule bans bare `localStorage.foo(...)`
  //    calls. Exception list above exempts the Storage abstraction +
  //    the legacy shim + reporter scripts.
  {
    files: [
      '*.js',
      'public/js/**/*.js',
    ],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: { ...globals.browser, ...projectGlobals },
    },
    rules: {
      'max-lines': [
        'warn',
        { max: 2000, skipComments: true, skipBlankLines: true },
      ],
      'no-restricted-globals': [
        'error',
        {
          name: 'localStorage',
          message: 'Use Storage.{get,set,remove} or a Storage.{agm,glm,flags,gear,...} namespace shorthand. Bare localStorage access bypasses the §10.5 namespace convention. (Add an eslint-disable-next-line comment with justification if you must.)',
        },
      ],
    },
  },

  // 4c. Browser ESM source (src/**/*.mjs) — canonical app modules.
  //     PR-R5.8: ban bare console.log/debug/info calls. Browser logging must
  //     go through src/utils/Logger.mjs (redaction + env-aware levels) via
  //     `globalThis._Logger?.info/debug(...)`; console.warn/error remain the
  //     sanctioned operational channels (matching scripts/audit-console.mjs
  //     semantics). The HTML-hybrid include sources that open with `<!--`
  //     cannot be parsed by espree and are ignored above; they are covered
  //     by scripts/audit-console.mjs instead (including the `// console-seam`
  //     line-marker exception for the index-shell boot-log mirror).
  {
    files: ['src/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: { ...globals.browser, ...projectGlobals },
    },
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.object.name='console'][callee.property.name=/^(log|debug|info)$/]",
          message: 'Use globalThis._Logger?.info/debug(...) (src/utils/Logger.mjs) instead of bare console.log/debug/info. The Logger redacts sensitive values and suppresses debug/info in production. (Add an eslint-disable-next-line comment with justification if you must.)',
        },
      ],
    },
  },

  // 4d. The sanctioned logging seams themselves are allowed to call console.
  {
    files: ['src/utils/Logger.mjs', 'src/utils/BootLog.mjs'],
    rules: {
      'no-restricted-syntax': 'off',
    },
  },

  // 4b. ESLint cannot parse HTML, but inline `<script>` blocks in *.html
  //     still need the no-restricted-globals rule. We borrow the rule
  //     via a Vite plugin parser hook (out of scope for this PR) OR
  //     rely on scripts/audit-god-files.mjs to grep for raw calls —
  //     the simpler second path lands in PR-N+1.
  //
  // 5. (HTML LOC enforcement lives in scripts/audit-god-files.mjs (Phase 8f).
  //     See ARCHITECTURE.md §9.4.B for the rule split rationale and
  //     §9.4.C for the audit-script role. ESLint's espree parser
  //     cannot handle HTML — a previous attempt to gate `*.html`
  //     here threw `Parsing error: Unexpected token <` at line 1 of
  //     every HTML file, BEFORE the rule could even fire. The audit
  //     script uses `wc -l` + `grep` so it works on HTML directly
  //     without parsing. Two runners cover different surface areas
  //     intentionally: ESLint for JS SHAPE, audit-god-files.mjs for
  //     HTML SIZE. Wire into npm via `npm run audit:god-files`.)
];
