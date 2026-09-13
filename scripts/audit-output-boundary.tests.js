#!/usr/bin/env node
/**
 * audit-output-boundary.tests.js — PR-A11 output-boundary/XSS gate.
 * =========================================================================
 *
 * Makes output safety a MEASURABLE, BLOCKING gate (the PR-A11 exit
 * criterion: "output safety is a measurable gate, not only a written
 * rule"). Proves that user-controlled values cannot re-enter dangerous
 * output contexts in the surfaces PR-A11 hardened:
 *
 *   1. URL scheme injection — `javascript:`, `vbscript:`, `file:`, and
 *      non-image `data:` must never reach `href`/`src`/CSS `url()` sinks.
 *   2. Raw attribute/text interpolation — a crafted `<img onerror>` /
 *      `"><script>` style payload must not land unescaped in HTML text or
 *      attributes.
 *   3. Inline-handler breakout — a name containing `'`, `\`, `"`, or a
 *      literal `&quot;` (HTML double-decode) must not be able to break
 *      out of a single-quoted JS string inside an `onclick` attribute.
 *
 * The gate scans the FIXED source files for the literal dangerous
 * patterns (the same payload shapes a real attacker would use) and fails
 * CI if any reappears. Comment mentions are tolerated only where they
 * document the hardening itself; runtime code must not contain them.
 *
 * Mirrors the repo's literal-token regression pattern
 * (scripts/audit-api-key-boundary.tests.js, scripts/audit-current-user-mirror.tests.js).
 *
 * Run:    node scripts/audit-output-boundary.tests.js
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

/**
 * Scan `src` line-by-line for `pattern`. Returns [{ rel, line, text }].
 * Comment lines (//, *, /*) are skipped unless `includeComments`.
 */
function scanLines(src, pattern, includeComments = false) {
  const hits = [];
  const lines = src.split('\n');
  lines.forEach((line, i) => {
    const trimmed = line.trim();
    if (!includeComments && (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*'))) return;
    if (pattern.test(line)) hits.push({ line: i + 1, text: trimmed });
  });
  return hits;
}

(async () => {
  const tester = new SimpleTester();

  // ── Group 1: URL scheme injection ─────────────────────────────────────
  await tester.group('1. No dangerous URL schemes in href/src/CSS url() sinks', async (t) => {
    const files = [
      'src/legacy/AllGearManagerComponent.mjs',
      'src/panels/GearClosetPanel.mjs',
      'src/components/gearClosetDialogs.mjs',
      'src/panels/LunarForecastPanel.mjs',
      'src/components/MapView.html',
      'src/components/mapLeaflet.js',
    ];
    const schemeRe = /(?:href|src|url\(['"]?|background-image)[^>]*?(javascript:|vbscript:|file:|data:text\/html)/i;
    let total = 0;
    for (const rel of files) {
      const src = readSource(rel);
      const hits = scanLines(src, schemeRe);
      total += hits.length;
      t.assert(hits.length === 0,
        `${rel} has no javascript:/vbscript:/file:/data:text/html scheme sinks (hits: ${hits.map(h => h.line + ':' + h.text).join(' | ') || 'none'})`);
    }
    t.assert(total === 0, 'no dangerous URL schemes reach sinks across the hardened files');
  });

  // ── Group 2: AllGearManagerComponent href/src protocol guards ─────────
  await tester.group('2. AllGearManagerComponent validates + escapes item.url/item.imgUrl', async (t) => {
    const src = readSource('src/legacy/AllGearManagerComponent.mjs');
    // The raw interpolations are gone (crafted payload would break href/src).
    const rawHref = scanLines(src, /href="\$\{item\.url\}/);
    const rawImgSrc = scanLines(src, /src="\$\{item\.imgUrl\}/);
    t.assert(rawHref.length === 0, 'no raw ${item.url} in href (use safeHrefAttr)');
    t.assert(rawImgSrc.length === 0, 'no raw ${item.imgUrl} in img src (use safeImgSrcAttr)');
    // The protocol guards exist and are applied.
    t.assert(/isSafeHttpUrl/.test(src) && /isSafeImageUrl/.test(src),
      'protocol validation helpers exist');
    t.assert(/safeHrefAttr\(item\.url\)/.test(src), 'item.url flows through safeHrefAttr');
    t.assert(/safeImgSrcAttr\(item\.imgUrl\)/.test(src), 'item.imgUrl flows through safeImgSrcAttr');
    // The link condition keys off the VALIDATED url (rejected schemes fall back).
    t.assert(/const linkHtml = safeUrl/.test(src), 'link renders only when the URL is safe');
  });

  // ── Group 3: gearLogicActions inline-handler breakout ─────────────────
  await tester.group('3. gearLogicActions escapes gear names in onclick + display', async (t) => {
    const src = readSource('src/components/gearLogicActions.mjs');
    // The old backslash-bypassable escape is gone.
    t.assert(!/name\.replace\(\/'\/g/.test(src),
      'no single-quote-only name escaping (backslash bypass)');
    // Display text is HTML-escaped, and the onclick uses the JS-attr escaper.
    t.assert(/nameHtml = _escHtmlText\(name\)/.test(src),
      'display text is HTML-escaped');
    t.assert(/nameJs = _escJsAttr\(name\)/.test(src),
      'onclick value uses _escJsAttr (JS-string-in-attribute escape)');
    t.assert(/globalDeleteGearItemFromRule/.test(src) && src.includes("_escJsAttr(key)"),
      'delete onclick escapes key with _escJsAttr');
    t.assert(/_escJsAttr\(layerKey\)/.test(src),
      'delete onclick escapes layerKey with _escJsAttr');
  });

  // ── Group 5: StatsPanel tooltip + chart labels ────────────────────────
  await tester.group('5. StatsPanel escapes tooltip interpolation', async (t) => {
    const src = readSource('src/panels/StatsPanel.mjs');
    const hits = scanLines(src, /tooltip\.innerHTML = '<div class="tt-label">' \+ label/);
    t.assert(hits.length === 0, 'no unescaped label in tooltip innerHTML');
    t.assert(/tooltip\.innerHTML = '<div class="tt-label">' \+ _esc\(label\)/.test(src),
      'tooltip label is escaped');
    t.assert(/_esc\(value\)/.test(src) && /_esc\(unit\)/.test(src),
      'tooltip value and unit are escaped');
  });

  // ── Group 6: LunarForecastPanel inline handlers ───────────────────────
  await tester.group('6. LunarForecastPanel escapes JS-string onclick values', async (t) => {
    const src = readSource('src/panels/LunarForecastPanel.mjs');
    const old = scanLines(src, /\\' \+ phase \+ ' \\u00B7 ' \+ dateStr \+ '\\'/);
    t.assert(old.length === 0, 'no raw phase/dateStr in the export onclick (use _escJsAttr)');
    t.assert(/_escJsAttr\(phase \+ ' · ' \+ dateStr\)/.test(src),
      'export onclick escapes phase + dateStr');
    t.assert(/_escJsAttr\(hint\)/.test(src), 'export onclick escapes hint (JS-string context)');
    // hint is now localized, so the escapers wrap the translated copy — the
    // invariant is that both hint text sinks pass through _esc(...).
    t.assert(/_esc\(_lunarT\('lunar\.hint\.'/.test(src),
      'hint is HTML-escaped in text contexts (via _esc around the localized copy)');
  });

  // ── Group 7: map tooltips + raster-only data:image allowlist ───────────
  await tester.group('7. Map tooltips escaped; data:image allowlist is raster-only', async (t) => {
    const mv = readSource('src/components/MapView.html');
    const ml = readSource('src/components/mapLeaflet.js');
    // Leaflet renders string tooltips/popups as HTML — user content must be escaped.
    t.assert(mv.includes('.bindTooltip(_escHtml(name)'), 'MapView: single-marker name escaped');
    t.assert(mv.includes('.bindTooltip(_escHtml(p.name)'), 'MapView: POI point name escaped');
    t.assert(mv.includes("_escHtml(origin.name || 'Base')"), 'MapView: route origin name escaped');
    t.assert(mv.includes("_escHtml(destination.name || 'Destination')"), 'MapView: route destination name escaped');
    t.assert(!mv.includes('.bindTooltip(name,'), 'MapView: no raw unescaped tooltip name');
    // Overpass POI tooltips are gone; the surviving user-controlled sinks that
    // reach marker tooltip markup are the captioned waypoint values.
    t.assert(ml.includes('function waypointTooltipHtml(values)'),
      'mapLeaflet: captioned waypoint tooltip builder present');
    t.assert(ml.includes('esc(values.name)') && ml.includes('esc(values.type)'),
      'mapLeaflet: waypoint tooltip escapes name + type');
    t.assert(!ml.includes('.bindTooltip(name,'), 'mapLeaflet: no raw unescaped tooltip name');
    // data:image allowlists must stay raster-only — svg+xml can carry scripts.
    const srg = readSource('src/legacy/AllGearManagerComponent.mjs');
    t.assert(srg.includes(String.raw`data:image\/(?:png|jpe?g|gif|webp|avif)`),
      'AllGearManagerComponent: data:image allowlist is raster-only');
    t.assert(!srg.includes("data:image/svg+xml'"), 'AllGearManagerComponent: no broadened svg+xml allowlist');
  });

  const ok = tester.report();
  process.exit(ok ? 0 : 1);
})().catch((err) => {
  console.error('audit-output-boundary.tests.js crashed:', err);
  process.exit(2);
});
