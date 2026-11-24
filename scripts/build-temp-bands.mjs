#!/usr/bin/env node
/**
 * build-temp-bands.mjs — distribute the ONE gear temperature-band table.
 *
 * `src/services/GearTempBands.mjs` is the source of truth. Several consumers
 * cannot import it: `GearKit.mjs` runs inside a stripped-ESM VM in its tests
 * (it is deliberately import-free), `gear-detection.mjs` is a classic include,
 * and the engine fixture is JSON5. Those files therefore carry a copy — and an
 * unchecked copy is how the ranges drifted into four vocabularies.
 *
 *   node scripts/build-temp-bands.mjs           write the copies
 *   node scripts/build-temp-bands.mjs --check   fail when a copy has drifted
 *
 * `npm run audit:temp-bands` runs `--check` in `check:gates`; the same script
 * runs in `prebuild`, so the served bundle cannot carry a stale table.
 *
 * The second half of the audit keeps it from coming back: a band LABEL written
 * in code anywhere outside these mirrors is a finding, because a label is the
 * user-visible claim about a window.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as B from '../src/services/GearTempBands.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const CHECK = process.argv.includes('--check');

const bands = B.BANDS;
const j = (s) => JSON.stringify(s);
const num = (n) => (n == null ? 'null' : String(n));

// ── Renderers ──────────────────────────────────────────────────────────────
const render = {
  kitTemps() {
    const lines = bands.map((b) =>
      `  { key: ${j(b.key)}, label: ${j(b.label)}, icon: ${j(b.icon)}, color: ${j(b.color)}, min: ${num(b.min)}, max: ${num(b.max)}, maxExclusive: ${b.maxExclusive === true} },`);
    return 'var TEMPS = [\n' + lines.join('\n') + '\n];';
  },

  // The resolver is the TABLE's, not a hand-written ladder: the ladder used to
  // disagree with the labels it printed at every shared boundary.
  kitBandForTemp() {
    return [
      'function bandForTemp(temp) {',
      '  var t = Number(temp);',
      '  // A BLANK temperature is missing data, not zero degrees: an empty form',
      '  // field used to fall through to the coldest band and demand full winter',
      '  // kit for a trip whose temperature nobody had entered.',
      "  if (temp == null || (typeof temp === 'string' && temp.trim() === '')) t = NaN;",
      "  if (isNaN(t)) return 'range5_8';",
      '  for (var i = 0; i < TEMPS.length; i++) {',
      '    var b = TEMPS[i];',
      '    var lo = b.min == null ? -Infinity : b.min;',
      '    var hi = b.max == null ? Infinity : b.max;',
      '    if (t < lo) continue;',
      '    if (b.maxExclusive ? t < hi : t <= hi) return b.key;',
      '  }',
      '  return TEMPS[TEMPS.length - 1].key;',
      '}'
    ].join('\n');
  },

  configBucketsAndThresholds() {
    const buckets = B.manualTempBuckets();
    const bucketLines = bands.slice().reverse().map((b) =>
      `    ${b.key}: { label: ${j(b.label)}, temp: ${buckets[b.key].temp} },`);
    const thresholdLines = B.thresholds().map((t) => `    { max: ${Number(t.max.toFixed(6))}, label: ${j(t.label)} }`);
    return '  MANUAL_TEMP_BUCKETS: {\n' + bucketLines.join('\n') + '\n  },\n'
      + '  THRESHOLDS: [\n' + thresholdLines.join(',\n') + '\n  ],';
  },

  configUnifiedTempRanges() {
    const rows = B.unifiedTempRanges().map((r) =>
      `  { val: ${j(r.val)}, label: ${j(r.label)}, i: ${j(r.i)}, enabled: ${r.enabled} }`);
    return 'export const UNIFIED_TEMP_RANGES = [\n' + rows.join(',\n') + '\n];';
  },

  weatherBuckets() {
    const buckets = B.manualTempBuckets();
    const lines = bands.slice().reverse().map((b) =>
      `  ${b.key}: { label: ${j(b.label)}, temp: ${buckets[b.key].temp} },`);
    return 'export const MANUAL_TEMP_BUCKETS = {\n' + lines.join('\n') + '\n};';
  },

  logicCoreFallback() {
    const rows = B.unifiedTempRanges().map((r) =>
      `    { val: ${j(r.val)}, label: ${j(r.label)}, i: ${j(r.i)}, enabled: ${r.enabled} }`);
    return 'globalThis.UNIFIED_TEMP_RANGES) || [\n' + rows.join(',\n') + '\n  ];';
  },

  closetRecoTemps() {
    const rows = bands.map((b) =>
      `    { key: ${j(b.key)}, label: ${j(b.label)}, icon: ${j(b.icon)} }`);
    return 'var RECO_TEMPS = [\n' + rows.join(',\n') + '\n  ];';
  },

  detectionFloors() {
    const rows = bands.map((b) =>
      `    { key: ${j(b.key)}, min: ${num(b.min)}, max: ${num(b.max)}, maxExclusive: ${b.maxExclusive === true} }`);
    return 'var TEMP_BAND_FLOORS = [\n' + rows.join(',\n') + '\n  ];';
  },

  fixtureBands() {
    const rows = bands.map((b) => [
      '    {',
      `      key: ${j(b.key)},`,
      `      label: ${j(b.label)},`,
      `      minTempC: ${num(b.min)},`,
      `      maxTempC: ${num(b.max)},`,
      `      maxExclusive: ${b.maxExclusive === true},`,
      `      icon: ${j(b.icon)},`,
      `      color: ${j(b.color)},`,
      `      tone: ${j(b.tone)},`,
      `      description: ${j(b.description)},`,
      '    },'
    ].join('\n'));
    return 'temperatureBands: [\n' + rows.join('\n') + '\n  ],';
  },

  // The browser bridge is generated whole: it is a second file only because a
  // classic include cannot `import`, so it must not carry a hand-edited table.
  jsBridge() {
    const table = bands.map((b) => '  ' + JSON.stringify({
      key: b.key, label: b.label, min: b.min, max: b.max, maxExclusive: b.maxExclusive === true, icon: b.icon, color: b.color
    })).join(',\n');
    const legacy = Object.keys(B.LEGACY_KEYS).map((k) => `  ${j(k)}: ${j(B.LEGACY_KEYS[k])}`).join(',\n');
    return `/**
 * gear-temp-bands.mjs — GENERATED browser bridge to the one band table.
 *
 * Edit \`src/services/GearTempBands.mjs\` (with \`scripts/build-temp-bands.mjs\`),
 * never this file. It exists because classic includes cannot \`import\`; the
 * table below is rendered from the canonical module.
 */
export var STORAGE_KEY = ${j(B.STORAGE_KEY)};

export var DEFAULT_BANDS = [
${table}
];

export var LEGACY_KEYS = {
${legacy}
};

export function bands() { return DEFAULT_BANDS.map(function (b) { return Object.assign({}, b); }); }

export function normalizeKey(key) {
  var k = String(key == null ? '' : key).trim().toLowerCase();
  if (LEGACY_KEYS[k]) return LEGACY_KEYS[k];
  for (var i = 0; i < DEFAULT_BANDS.length; i++) if (DEFAULT_BANDS[i].key === k) return k;
  return 'any';
}

export function bandForTemp(temp) {
  var t = Number(temp);
  if (temp == null || (typeof temp === 'string' && temp.trim() === '')) t = NaN;
  if (isNaN(t)) return 'range5_8';
  for (var i = 0; i < DEFAULT_BANDS.length; i++) {
    var b = DEFAULT_BANDS[i];
    var lo = b.min == null ? -Infinity : b.min;
    var hi = b.max == null ? Infinity : b.max;
    if (t < lo) continue;
    if (b.maxExclusive ? t < hi : t <= hi) return b.key;
  }
  return DEFAULT_BANDS[DEFAULT_BANDS.length - 1].key;
}

export function labelFor(key) {
  var k = normalizeKey(key);
  for (var i = 0; i < DEFAULT_BANDS.length; i++) if (DEFAULT_BANDS[i].key === k) return DEFAULT_BANDS[i].label;
  return '';
}

function _store() {
  try { return (typeof localStorage !== 'undefined') ? localStorage : null; } catch (_) { return null; }
}

function _disabled() {
  var s = _store();
  if (!s) return {};
  var raw = null;
  try { raw = s.getItem(STORAGE_KEY); } catch (_) { return {}; }
  if (!raw) return {};
  var parsed = null;
  try { parsed = JSON.parse(raw); } catch (_) { return {}; }
  var out = {};
  if (Array.isArray(parsed)) for (var i = 0; i < parsed.length; i++) {
    var k = normalizeKey(parsed[i]);
    if (k !== 'any') out[k] = true;
  }
  return out;
}

export function isEnabled(key) { return !_disabled()[normalizeKey(key)]; }

export function setEnabled(key, enabled) {
  var k = normalizeKey(key);
  var s = _store();
  if (!s) return k;
  var off = _disabled();
  if (enabled === false) off[k] = true; else delete off[k];
  var keys = Object.keys(off);
  try {
    if (keys.length) s.setItem(STORAGE_KEY, JSON.stringify(keys));
    else s.removeItem(STORAGE_KEY);
  } catch (_) {}
  return k;
}

export function bandList() {
  var off = _disabled();
  return bands().map(function (b) { b.enabled = !off[b.key]; return b; });
}

export function enabledBands() { return bandList().filter(function (b) { return b.enabled; }); }

export default { STORAGE_KEY: STORAGE_KEY, bands: bands, bandForTemp: bandForTemp, labelFor: labelFor, isEnabled: isEnabled, setEnabled: setEnabled, bandList: bandList, enabledBands: enabledBands, LEGACY_KEYS: LEGACY_KEYS };
`;
  }
};

// ── Targets ────────────────────────────────────────────────────────────────
// A miss is a failure, not a silent no-op: that is how a mirror stops mirroring.
const TARGETS = [
  { file: 'src/services/GearKit.mjs', name: 'GearKit.TEMPS', find: /var TEMPS = \[[\s\S]*?\n\];/, render: () => render.kitTemps() },
  { file: 'src/services/GearKit.mjs', name: 'GearKit.bandForTemp', find: /function bandForTemp\(temp\) \{[\s\S]*?\n\}\n/, render: () => render.kitBandForTemp() + '\n' },
  { file: 'src/utils/Config.mjs', name: 'Config bucket/threshold tables', find: /  MANUAL_TEMP_BUCKETS: \{[\s\S]*?\n  \},\n  THRESHOLDS: \[[\s\S]*?\n  \],/, render: () => render.configBucketsAndThresholds() },
  { file: 'src/utils/Config.mjs', name: 'Config UNIFIED_TEMP_RANGES', find: /export const UNIFIED_TEMP_RANGES = \[[\s\S]*?\n\];/, render: () => render.configUnifiedTempRanges() },
  { file: 'src/services/WeatherService.mjs', name: 'WeatherService MANUAL_TEMP_BUCKETS', find: /export const MANUAL_TEMP_BUCKETS = \{[\s\S]*?\n\};/, render: () => render.weatherBuckets() },
  { file: 'src/services/GearLogicCore.mjs', name: 'GearLogicCore temp-range fallback', find: /globalThis\.UNIFIED_TEMP_RANGES\) \|\| \[[\s\S]*?\n  \];/, render: () => render.logicCoreFallback() },
  { file: 'src/panels/GearClosetPanel.mjs', name: 'GearClosetPanel RECO_TEMPS', find: /var RECO_TEMPS = \[[\s\S]*?\n  \];/, render: () => render.closetRecoTemps() },
  { file: 'src/components/gear-detection.mjs', name: 'gear-detection band floors', find: /var TEMP_BAND_FLOORS = \[[\s\S]*?\n  \];/, render: () => render.detectionFloors() },
  { file: 'fixtures/gear-optimizer-engine.json5', name: 'engine fixture temperatureBands', find: /temperatureBands: \[[\s\S]*?\n  \],/, render: () => render.fixtureBands() },
  { file: 'js/gear-temp-bands.mjs', name: 'js/gear-temp-bands bridge', find: /^[\s\S]*$/, render: () => render.jsBridge() }
];

// ── Hardcoded-label scan ───────────────────────────────────────────────────
// A window written in code ('5-8°C', '>20°C', '>18º') must be a canonical
// label. Comments and tests are records of behaviour, not tables.
const CANONICAL_LABELS = new Set(bands.map((b) => b.label));
// Only the BAND vocabulary is graded: a two-sided window, the cold edge, and
// the hot band's two historical spellings. A weather threshold such as
// ">45°C" is a different claim and has no business here.
const LABEL_RE = /(?:<0°C|\d+(?:\.\d+)?\s*[–-]\s*\d+(?:\.\d+)?\s*°C|>1[89]\s*[°º]C?|>20\s*[°º]C?)/g;

const SCAN_DIRS = ['src', 'js', 'fixtures'];
const MIRROR_FILES = new Set(TARGETS.map((t) => t.file).concat('src/services/GearTempBands.mjs'));
const SCAN_EXT = /\.(mjs|js|json5)$/;
const isTest = (rel) => /\.tests?\.(mjs|js)$/.test(rel);

function walk(dir, acc) {
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) { if (entry.name !== 'node_modules') walk(rel, acc); }
    else if (SCAN_EXT.test(entry.name)) acc.push(rel);
  }
  return acc;
}

function staleLabelFindings() {
  const findings = [];
  for (const rel of SCAN_DIRS.flatMap((d) => walk(d, []))) {
    if (MIRROR_FILES.has(rel) || isTest(rel)) continue;
    const lines = fs.readFileSync(path.join(ROOT, rel), 'utf8').split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) continue;
      const code = line.replace(/\/\/.*$/, '');
      for (const match of code.match(LABEL_RE) || []) {
        const normalized = match.replace(/\s+/g, '');
        if (!CANONICAL_LABELS.has(normalized)) {
          findings.push(rel + ':' + (i + 1) + '  ' + normalized + ' (not a band label)');
        }
      }
    }
  }
  return findings;
}

// ── Run ────────────────────────────────────────────────────────────────────
let drift = 0;
// Targets for ONE file are applied in order to the accumulating content: two
// replacements that each start from disk would let the second undo the first
// (GearKit holds two blocks).
const byFile = new Map();
for (const t of TARGETS) {
  const abs = path.join(ROOT, t.file);
  const before = byFile.has(abs) ? byFile.get(abs) : fs.readFileSync(abs, 'utf8');
  if (!t.find.test(before)) {
    console.error(`✗ ${t.file}: could not find the ${t.name} block to regenerate`);
    drift++;
    continue;
  }
  const after = before.replace(t.find, () => t.render());
  if (before !== after) {
    drift++;
    if (CHECK) console.error(`✗ ${t.file}: ${t.name} is stale`);
    else console.log(`↻ ${t.file}: ${t.name}`);
    byFile.set(abs, after);
  }
}
if (!CHECK) for (const [abs, content] of byFile) fs.writeFileSync(abs, content);

const stale = staleLabelFindings();
for (const s of stale) console.error('✗ band label written by hand — read the table instead: ' + s);

if (stale.length || (CHECK && drift)) {
  if (CHECK) console.error(`\n[temp-bands] ${drift} stale mirror(s), ${stale.length} hardcoded label(s). Run: node scripts/build-temp-bands.mjs`);
  else console.error(`\n[temp-bands] ${stale.length} hardcoded label(s)`);
  process.exit(1);
}
console.log(`[temp-bands] OK — ${bands.length} bands, ${TARGETS.length} mirrors in sync${CHECK ? '' : ' (written)'}`);
