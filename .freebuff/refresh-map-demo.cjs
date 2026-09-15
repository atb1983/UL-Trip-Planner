#!/usr/bin/env node
/**
 * refresh-map-demo.mjs — rebuild the self-contained Map panel demo page from
 * the CURRENT MapPanel.css + MapPanel.mjs, reusing the demo's own scaffold
 * (tokens, Leaflet, helper stubs, body markup, boot script).
 *
 *   node .freebuff/refresh-map-demo.mjs [outPath]
 *
 * The demo is a local scratch artifact (gitignored .freebuff/). It exists so
 * the panel's real markup + real stylesheet can be driven in a real browser.
 */
'use strict';
const fs = require('fs');
const path = require('path');

// RETIRED: this generator inlines src/panels/MapPanel.mjs into a CLASSIC
// `<script>`, which the panel no longer parses — it is a real ES module now and
// imports the global POI store (`/js/services/PoiStore.mjs`). A file-path demo
// cannot resolve that specifier either, so use the served demo instead:
//
//   node .freebuff/poi-demo.cjs 41781
//
// Assertions for the same surface: `.freebuff/poi-e2e.cjs`.
if (!process.env.TD_ALLOW_STALE_MAP_DEMO) {
  console.error('refresh-map-demo.cjs is retired — use `.freebuff/poi-demo.cjs` (served, ESM-correct).');
  console.error('Set TD_ALLOW_STALE_MAP_DEMO=1 to run it anyway (it will produce a broken page).');
  process.exit(1);
}

const root = path.resolve(__dirname, '..');
const TEMPLATE = path.join(__dirname, 'wp-tip-demo.html');
const outPath = path.resolve(process.argv[2] || TEMPLATE);

const tpl = fs.readFileSync(TEMPLATE, 'utf8').split(/\r?\n/);
const css = fs.readFileSync(path.join(root, 'src/panels/MapPanel.css'), 'utf8');
const js = fs.readFileSync(path.join(root, 'src/panels/MapPanel.mjs'), 'utf8');

// Template landmarks (1-indexed, verified against the generated file):
//   689        last scaffold CSS line
//   690..2566  inlined MapPanel.css
//   2567..3647 </style></head><body> … Leaflet … helper stubs
//   3648       "<script>/**" + inlined MapPanel.mjs …
//   8951       "})();"
//   8952..end  "</script>" + the boot script that mounts the panel
const sl = (a, b) => tpl.slice(a - 1, b).join('\n');

const cssStart = tpl.findIndex(l => /MapPanel — canonical CSS classes/.test(l));
const cssEnd = tpl.findIndex((l, i) => i > cssStart && /^<\/style><\/head>/.test(l));
const jsStart = tpl.findIndex((l, i) => l.startsWith('<script>/**') && /MapPanel/.test(tpl[i + 1] || ''));
const jsEnd = tpl.findIndex((l, i) => i > jsStart && l === '</script>');
if (cssStart < 0 || cssEnd < 0 || jsStart < 0 || jsEnd < 0) {
  console.error('landmarks not found', { cssStart, cssEnd, jsStart, jsEnd });
  process.exit(1);
}

const out = [
  sl(1, cssStart - 1),                       // scaffold head (tokens, Leaflet CSS, mock chrome)
  css.trimEnd(),                             // live MapPanel.css
  '',                                        // blank before </style>
  tpl[cssEnd],                               // </style></head>
  sl(cssEnd + 2, jsStart),                   // body markup + Leaflet + helper stubs (incl. the </script> that closes them)
  '<script>' + js.trimEnd(),                 // live MapPanel.mjs
  '</script>',
  sl(jsEnd + 2, tpl.length),                 // boot script (past the template module's own </script>)
].join('\n');

fs.writeFileSync(outPath, out);
console.log('wrote ' + path.relative(root, outPath) + ' (' + out.split('\n').length + ' lines)');
console.log('  css lines: ' + css.split('\n').length + '  js lines: ' + js.split('\n').length);
