// eslint.config.mjs
// -----------------
// Flat config for ESLint v10+.
//
// Design rationale: a `check:all` gate is only useful if it doesn't
// always-fail. The recommended rule set surfaces ~990 pre-existing issues
// in this codebase that would make the gate useless for catching *new*
// regressions. This config starts LOOSE: no rules beyond the defaults
// (which is just "must parse"), with all reasonable globals (node +
// browser) enabled so cross-context files don't false-positive on
// `process` or `window`.
//
// To tighten: add specific rules to the `rules` block below (e.g.
// `'no-undef': 'error'`). The first iteration should focus on `no-undef`
// for files where you've audited the global surface. Avoid turning on
// `no-unused-vars` until you've audited the existing dead code.
//
// Per-environment overrides (CommonJS vs ESM vs browser) are intentionally
// NOT used here: enabling both `globals.node` and `globals.browser` globally
// is the simplest path to a working gate, and per-file blocks add complexity
// without a clear win for a starter config.

import globals from 'globals';

export default [
  // 1. Global ignores
  {
    ignores: [
      'node_modules/**',
      'public/index.html',  // the bundle, not source
    ],
  },

  // 2. One block for all .js / .mjs files. All globals enabled, no rules
  //    beyond defaults. Tighten as the codebase is cleaned up.
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: {
        ...globals.node,
        ...globals.browser,
        // Project-specific globals used in the GAS / browser code. Extend
        // this list as new top-level identifiers are introduced.
        THEME: 'readonly',
        APP_CONSTANTS: 'readonly',
        App: 'readonly',
      },
    },
    rules: {
      // Intentionally empty. Add rules here as the project is audited.
    },
  },
];
