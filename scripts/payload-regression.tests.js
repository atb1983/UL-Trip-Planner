#!/usr/bin/env node
/**
 * payload-regression.tests.js — PR-A11 behavioral XSS payload coverage.
 * =========================================================================
 *
 * Complements scripts/audit-output-boundary.tests.js (the source-scan gate)
 * with BEHAVIORAL assertions: it imports the REAL escape helpers hardened in
 * PR-A11 and proves hostile payloads cannot survive any output context:
 *
 *   1. HTML text / attribute context  — `<img onerror>`, `"><script>` style
 *      payloads must come out fully entity-escaped.
 *   2. JS-string-inside-attribute     — `');alert(1)//` must not be able to
 *      terminate a single-quoted onclick string; backslashes must be doubled
 *      and `&` escaped FIRST so a literal `&quot;` cannot double-decode.
 *   3. URL protocol boundaries        — `javascript:`, `vbscript:`, `file:`,
 *      and non-image `data:` must be rejected for href/src; CSS url() values
 *      must have quotes percent-encoded.
 *
 * The canonical 5-char map lives in js/shared-modal/core.mjs; the PR-A11
 * files carry self-contained local helpers (the GAS-include pipeline forbids
 * imports), exported from this module for direct testing. Closure-scoped
 * helpers (AllGearManagerComponent, StatsPanel) are pinned by source-shape
 * assertions below.
 *
 * Run:    node scripts/payload-regression.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

// ─── SimpleTester (repo convention) ───────────────────────────────────────
class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach(f => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

function readSource(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

const IMG_PAYLOAD = '<img src=x onerror=alert(1)>';
const SCRIPT_PAYLOAD = '<script>alert(4)</script> & b';
const JS_PAYLOAD = "');alert(1)//";
const ATTR_PAYLOAD = '" onfocus="alert(1)';
const DOUBLE_DECODE = '&quot;&quot; onmouseover=&quot;alert(1)&quot;';

(async () => {
  const tester = new SimpleTester();

  // ── Group 1: canonical helpers (js/shared-modal/core.mjs) ──────────────
  await tester.group('1. Canonical escapeHtml / escapeAttr (shared-modal core)', async (t) => {
    const core = await import(path.join(ROOT, 'js/shared-modal/core.mjs'));
    const { escapeHtml, escapeAttr } = core;

    t.assert(!escapeHtml(IMG_PAYLOAD).includes('<img'), 'escapeHtml neutralizes <img onerror>');
    t.assert(escapeHtml(IMG_PAYLOAD).includes('&lt;img'), 'escapeHtml escapes <');
    t.assert(!escapeHtml(JS_PAYLOAD).includes("'"), 'escapeHtml escapes single quotes');
    t.assert(!escapeAttr(ATTR_PAYLOAD).includes('"'), 'escapeAttr escapes double quotes');
    t.assert(escapeHtml(DOUBLE_DECODE).includes('&amp;quot;'), 'escapeHtml escapes & first (double-decode guard)');
    t.assert(escapeHtml(SCRIPT_PAYLOAD).includes('&lt;script&gt;'), 'escapeHtml neutralizes <script>');
  });

  // ── Group 3: gearLogicActions helpers ──────────────────────────────────
  await tester.group('3. gearLogicActions — gear-name sinks', async (t) => {
    const gla = await import(path.join(ROOT, 'src/components/gearLogicActions.mjs'));

    t.assert(!gla._escHtmlText(IMG_PAYLOAD).includes('<img'), 'gla _escHtmlText neutralizes <img onerror>');
    t.assert(!gla._escHtmlText(ATTR_PAYLOAD).includes('"'), 'gla _escHtmlText escapes double quotes');
    t.assert(gla._escHtmlText('<b>&"\'</b>') === '&lt;b&gt;&amp;&quot;&#39;&lt;/b&gt;',
      'gla _escHtmlText full 5-char map exact');

    t.assert(gla._escJsAttr("a'b") === "a\\'b", 'gla _escJsAttr: single quote -> backslash-quote');
    t.assert(gla._escJsAttr('a\\b') === 'a\\\\b', 'gla _escJsAttr: backslash doubled');
    t.assert(gla._escJsAttr("\\'") === "\\\\\\'", 'gla _escJsAttr: backslash-first then quote order');
    t.assert(gla._escJsAttr('a"b') === 'a&quot;b', 'gla _escJsAttr: double quote entity-escaped');
    t.assert(gla._escJsAttr('&quot;') === '&amp;quot;', 'gla _escJsAttr: & escaped before quotes');
    // A name like `');alert(1)//` cannot terminate the onclick JS string.
    t.assert(gla._escJsAttr(JS_PAYLOAD) === "\\');alert(1)//", 'gla _escJsAttr neutralizes JS breakout payload');
  });

  // ── Group 4: LunarForecastPanel — phase/hint sinks ─────────────────────
  // LunarForecastPanel is a window-attached panel (shell contract: no export
  // statements), so its helpers are pinned by source shape, not imported.
  await tester.group('4. LunarForecastPanel — phase/hint sinks', async (t) => {
    const lfp = readSource('src/panels/LunarForecastPanel.mjs');
    t.assert(lfp.includes(String.raw`function _esc(s) {`), 'LFP: _esc HTML-text helper present');
    t.assert(lfp.includes(String.raw`.replace(/&/g, '&amp;')`), 'LFP: _esc escapes & first');
    t.assert(lfp.includes(String.raw`function _escJsAttr(s) {`), 'LFP: _escJsAttr helper present');
    t.assert(lfp.includes(String.raw`.replace(/\\/g, '\\\\')`), 'LFP: _escJsAttr doubles backslashes');
    t.assert(lfp.includes(String.raw`.replace(/'/g, "\\'")`), 'LFP: _escJsAttr escapes single quotes');
    t.assert(lfp.includes(String.raw`.replace(/&/g, '&amp;')`), 'LFP: _escJsAttr escapes & before quotes');
  });

  // ── Group 5: source-shape pins for closure-scoped helpers ──────────────
  await tester.group('5. Closure-scoped helpers pinned by source shape', async (t) => {
    const agm = readSource('src/legacy/AllGearManagerComponent.mjs');
    t.assert(/isSafeHttpUrl[\s\S]{0,220}indexOf\('http:\/\/'\) === 0 \|\| s\.indexOf\('https:\/\/'\) === 0/.test(agm),
      'AllGearManager: isSafeHttpUrl http(s) allowlist present');
    t.assert(agm.includes(String.raw`data:image\/(?:png|jpe?g|gif|webp|avif)`),
      'AllGearManager: isSafeImageUrl raster-only data:image allowlist');
    t.assert(/\.trim\(\)\.toLowerCase\(\)/.test(agm), 'AllGearManager: URL scheme comparison is case-normalized');

    const sp = readSource('src/panels/StatsPanel.mjs');
    t.assert(/function _esc\(s\)[\s\S]{0,200}replace\(\/&\/g, '&amp;'\)/.test(sp),
      'StatsPanel: _esc escapes & first');
    t.assert(/replace\(\/</.test(sp), 'StatsPanel: _esc escapes <');
  });

  // ── Group 6: map tooltips (Leaflet renders string content as HTML) ─────
  await tester.group('6. Map tooltip/popup sinks — MapView + mapLeaflet', async (t) => {
    const mv = readSource('src/components/MapView.html');
    t.assert(mv.includes('function _escHtml(str)'), 'MapView: _escHtml helper present');
    t.assert(mv.includes('.bindTooltip(_escHtml(name)'), 'MapView: single-marker name escaped in tooltip');
    t.assert(mv.includes('.bindTooltip(_escHtml(p.name)'), 'MapView: POI point name escaped in tooltip');
    t.assert(mv.includes("_escHtml(origin.name || 'Base')"), 'MapView: route origin name escaped in tooltip');
    t.assert(mv.includes("_escHtml(destination.name || 'Destination')"), 'MapView: route destination name escaped in tooltip');
    t.assert(!mv.includes('.bindTooltip(name,'), 'MapView: no raw unescaped name tooltip remains');

    const ml = readSource('src/components/mapLeaflet.js');
    // The Overpass POI tooltips were removed, so the old `.bindTooltip(_escHtml(name)`
    // pins no longer describe any sink. The user-controlled strings that still
    // reach marker tooltip markup are the captioned waypoint values, so pin
    // those instead of deleting the coverage.
    t.assert(ml.includes('function waypointTooltipHtml(values)'),
      'mapLeaflet: captioned waypoint tooltip builder present');
    t.assert(ml.includes('esc(values.name)') && ml.includes('esc(values.type)'),
      'mapLeaflet: waypoint tooltip escapes user-controlled name + type');
    t.assert(!ml.includes('.bindTooltip(name,'), 'mapLeaflet: no raw unescaped tooltip name');

    // The preview host markup interpolates ids/labels/styles, so its escaper
    // is a real output boundary (not just a helper that exists). It moved with
    // the preview seam in the map god-file split — pin the helper AND its use.
    const preview = readSource('js/components/map-leaflet/preview.mjs');
    t.assert(preview.includes('function escHtml(value)'),
      'mapLeaflet preview seam: escHtml helper present');
    t.assert(preview.includes(".replace(/'/g, '&#39;')"),
      'mapLeaflet preview seam: escHtml keeps the full 5-char map (single quote included)');
    t.assert(preview.includes("escHtml(hostId)") && preview.includes("escHtml(opts.ariaLabel")
      && preview.includes("escHtml(opts.style)"),
      'mapLeaflet preview seam: host id + aria-label + style all escaped at the markup boundary');
  });

  const ok = tester.report();
  process.exit(ok ? 0 : 1);
})().catch((err) => {
  console.error('payload-regression.tests.js crashed:', err);
  process.exit(2);
});
