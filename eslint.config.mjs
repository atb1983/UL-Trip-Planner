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

import js from '@eslint/js';
import globals from 'globals';

// Project-specific globals referenced across multiple files. Extend this
// list as new top-level identifiers are introduced in the GAS code.
const projectGlobals = {
  THEME: 'readonly',
  APP_CONSTANTS: 'readonly',
  App: 'readonly',
};

export default [
  // 1. Global ignores
  {
    ignores: [
      'node_modules/**',
      'public/index.html',  // the bundle, not source
    ],
  },

  // 2. CommonJS Node files
  {
    files: [
      'server/**/*.js',
      'scripts/**/*.js',
    ],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: { ...globals.node, ...projectGlobals },
    },
    rules: {},
  },

  // 3. ESM Node files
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
    rules: {},
  },

  // 4. GAS HtmlService scripts (root *.js) + browser code (public/js/*.js)
  //    — these use neither CommonJS nor ESM; sourceType is 'script'.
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
    rules: {},
  },
];
