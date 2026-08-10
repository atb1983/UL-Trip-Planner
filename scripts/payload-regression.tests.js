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

  // ── Group 2: SituationReportView helpers + renderLocationCard ──────────
  await tester.group('2. SituationReportView — location-card sinks', async (t) => {
    const srv = await import(path.join(ROOT, 'src/views/SituationReportView.mjs'));
    const { _escHtml, _escJsAttr, _escJsonAttr, _isSafeHttpUrl, _isSafeImageUrl, _cssSafeUrl } = srv;

    // HTML text/attr context
    t.assert(!_escHtml(IMG_PAYLOAD).includes('<img'), 'SRV _escHtml neutralizes <img onerror>');
    t.assert(!_escHtml(ATTR_PAYLOAD).includes('"'), 'SRV _escHtml escapes double quotes');
    t.assert(!_escHtml(JS_PAYLOAD).includes("'"), 'SRV _escHtml escapes single quotes');
    t.assert(_escHtml(DOUBLE_DECODE).includes('&amp;quot;'), 'SRV _escHtml escapes & first');
    t.assert(_escHtml('<b>&"\'</b>') === '&lt;b&gt;&amp;&quot;&#39;&lt;/b&gt;',
      'SRV _escHtml full 5-char map exact');

    // JS-string-inside-attribute context
    t.assert(_escJsAttr("a'b") === "a\\'b", 'SRV _escJsAttr: single quote -> backslash-quote');
    t.assert(_escJsAttr('a\\b') === 'a\\\\b', 'SRV _escJsAttr: backslash doubled');
    t.assert(_escJsAttr("\\'") === "\\\\\\'", 'SRV _escJsAttr: backslash-first then quote order');
    t.assert(_escJsAttr('a"b') === 'a&quot;b', 'SRV _escJsAttr: double quote entity-escaped');
    t.assert(_escJsAttr('&quot;') === '&amp;quot;', 'SRV _escJsAttr: & escaped before quotes (double-decode guard)');

    // JSON.stringify() output in an attribute (pack-item / recent-chip sinks).
    // JSON already backslash-escapes inner quotes; _escJsonAttr must keep the
    // backslashes intact while entity-escaping the quote chars themselves.
    t.assert(_escJsonAttr('{"a":"b\\"c"}') === '{&quot;a&quot;:&quot;b\\&quot;c&quot;}',
      'SRV _escJsonAttr: quotes entity-escaped, backslashes preserved');
    t.assert(_escJsonAttr('&quot;') === '&amp;quot;', 'SRV _escJsonAttr: & escaped first');
    const jsonPayload = JSON.stringify({ name: 'x" onmouseover="alert(1)' });
    const escJson = _escJsonAttr(jsonPayload);
    t.assert(!escJson.includes('" onmouseover'), 'SRV _escJsonAttr: no raw attr-breakout sequence in JSON payload');

    // URL protocol boundaries
    t.assert(_isSafeHttpUrl('javascript:alert(1)') === false, 'SRV _isSafeHttpUrl rejects javascript:');
    t.assert(_isSafeHttpUrl('data:text/html,<script>') === false, 'SRV _isSafeHttpUrl rejects data:text/html');
    t.assert(_isSafeHttpUrl('vbscript:msgbox(1)') === false, 'SRV _isSafeHttpUrl rejects vbscript:');
    t.assert(_isSafeHttpUrl('file:///etc/passwd') === false, 'SRV _isSafeHttpUrl rejects file:');
    t.assert(_isSafeHttpUrl('http:javascript:alert(1)') === false, 'SRV _isSafeHttpUrl rejects scheme-in-scheme');
    t.assert(_isSafeHttpUrl('https://example.com/wiki/Ronda') === true, 'SRV _isSafeHttpUrl accepts https:');
    t.assert(_isSafeHttpUrl('http://example.com') === true, 'SRV _isSafeHttpUrl accepts http:');
    t.assert(_isSafeImageUrl('javascript:alert(1)') === false, 'SRV _isSafeImageUrl rejects javascript:');
    t.assert(_isSafeImageUrl('data:text/html,<svg onload=alert(1)>') === false, 'SRV _isSafeImageUrl rejects non-image data:');
    t.assert(_isSafeImageUrl('data:image/png;base64,AAAA') === true, 'SRV _isSafeImageUrl accepts raster data:image/png');
    t.assert(_isSafeImageUrl('data:image/webp;base64,AAAA') === true, 'SRV _isSafeImageUrl accepts raster data:image/webp');
    t.assert(_isSafeImageUrl('data:image/svg+xml,<svg onload=alert(1)>') === false,
      'SRV _isSafeImageUrl rejects script-capable data:image/svg+xml');

    // CSS url() quote hardening
    t.assert(_cssSafeUrl("x')/*") === 'x%27)/*', 'SRV _cssSafeUrl percent-encodes single quotes');
    t.assert(_cssSafeUrl('x"y') === 'x%22y', 'SRV _cssSafeUrl percent-encodes double quotes');

    // ── Behavioral: full renderLocationCard with a hostile loc ──────────
    if (!globalThis.APP_CONSTANTS) {
      globalThis.APP_CONSTANTS = { GEAR_CATEGORIES: { navigation: { color: '#4ade80' } } };
    }
    const hostile = {
      name: "<img src=x onerror=alert(1)>');alert(2)//\" onfocus=\"alert(3)",
      details: SCRIPT_PAYLOAD,
      category: "nature'><svg onload=alert(5)>",
      wiki: 'javascript:alert(6)',
      img: 'javascript:alert(7)',
      distance: 3.2,
      lat: 40.4,
      lon: -3.7,
    };
    const out = srv.SituationReportView.renderLocationCard(hostile, true);
    t.assert(!out.includes('javascript:'), 'renderLocationCard: no javascript: scheme survives');
    t.assert(out.includes('&lt;img src=x onerror=alert(1)&gt;'), 'renderLocationCard: name HTML-escaped (data-name + h4)');
    t.assert(out.includes('&lt;script&gt;alert(4)&lt;/script&gt;'), 'renderLocationCard: details HTML-escaped');
    t.assert(!out.includes('<script>alert(4)'), 'renderLocationCard: no raw <script> payload');
    t.assert(!out.includes('" onfocus='), 'renderLocationCard: no raw double-quote breakout in attributes');
    t.assert(out.includes("\\');alert(2)//&quot; onfocus=&quot;alert(3)"),
      'renderLocationCard: onclick name JS-string-escaped (quote escaped, quote-pair entity-escaped)');
    // All raw double quotes in the output must be paired attribute delimiters;
    // an escaped value leaking a raw `"` would unbalance them (odd total).
    t.assert(out.split('"').length % 2 === 1,
      'renderLocationCard: all raw double quotes are balanced attribute delimiters');
    t.assert(out.includes('nature&#39;&gt;'), 'renderLocationCard: category escaped in badge');
    t.assert(!out.includes("'><svg"), 'renderLocationCard: no raw category breakout');
    t.assert(!out.includes('Open Wiki'), 'renderLocationCard: javascript: wiki renders no wiki link');
    t.assert(out.includes('images.unsplash.com'), 'renderLocationCard: javascript: img falls back to safe default');

    const benign = srv.SituationReportView.renderLocationCard(
      { name: 'Ronda', details: 'x', wiki: 'https://en.wikipedia.org/wiki/Ronda', distance: 2, lat: 1, lon: 2 }, false);
    t.assert(benign.includes('href="https://en.wikipedia.org/wiki/Ronda"'),
      'renderLocationCard: benign https wiki renders as link');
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
    t.assert(ml.includes('function _escHtml(str)'), 'mapLeaflet: _escHtml helper present');
    t.assert(ml.includes('.bindTooltip(_escHtml(name)'), 'mapLeaflet: Overpass node name escaped in tooltip');
    t.assert(ml.includes('.bindTooltip(_escHtml(relName)'), 'mapLeaflet: Overpass relation name escaped in tooltip');
    t.assert(!ml.includes('.bindTooltip(name,'), 'mapLeaflet: no raw unescaped Overpass tooltip remains');
  });

  const ok = tester.report();
  process.exit(ok ? 0 : 1);
})().catch((err) => {
  console.error('payload-regression.tests.js crashed:', err);
  process.exit(2);
});
