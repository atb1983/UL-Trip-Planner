/**
 * js/rainviewer.tests.js — RainViewer helpers (PR-TF.7).
 * Pure Node. Run: node js/rainviewer.tests.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'rainviewer.mjs'), 'utf8');

function load() {
  const sandbox = { window: {}, console };
  sandbox.module = { exports: {} };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'rainviewer.mjs' });
  return sandbox.module.exports;
}

let passed = 0;
let failed = 0;
function t(name, fn) {
  try {
    fn();
    passed++;
  } catch (e) {
    failed++;
    console.log(`  ✗ ${name} — ${e.message}`);
  }
}

const RV = load();

const MANIFEST = {
  version: '2.0',
  generated: 1787935800,
  host: 'https://tilecache.rainviewer.com',
  radar: {
    past: [
      { time: 1787935200, path: '/v2/radar/old' },
      { time: 1787935800, path: '/v2/radar/9a786e35bf4c' },
    ],
  },
};

t('parseManifest extracts host + frames sorted newest-first', () => {
  const p = RV.parseManifest(MANIFEST);
  assert.strictEqual(p.host, 'https://tilecache.rainviewer.com');
  assert.strictEqual(p.frames.length, 2);
  assert.strictEqual(p.frames[0].time, 1787935800);
  assert.strictEqual(p.frames[0].path, '/v2/radar/9a786e35bf4c');
});

t('parseManifest rejects malformed payloads', () => {
  assert.strictEqual(RV.parseManifest(null), null);
  assert.strictEqual(RV.parseManifest({}), null);
  assert.strictEqual(RV.parseManifest({ host: 'x', radar: { past: [] } }), null);
  assert.strictEqual(RV.parseManifest({ host: 'x', radar: { past: [{ time: 'bad' }] } }), null);
  assert.strictEqual(RV.parseManifest({ host: 'h', radar: { past: [{ time: 1, path: '' }] } }), null);
  assert.strictEqual(RV.parseManifest({ radar: { past: [{ time: 1, path: '/a' }] } }), null);
});

t('latestFrame picks the newest past frame', () => {
  const f = RV.latestFrame(MANIFEST);
  assert.strictEqual(f.time, 1787935800);
  assert.strictEqual(RV.latestFrame({}), null);
  assert.strictEqual(RV.latestFrame(null), null);
});

t('tileUrlTemplate builds the {z}/{x}/{y} URL', () => {
  const f = RV.latestFrame(MANIFEST);
  const url = RV.tileUrlTemplate({ host: MANIFEST.host, path: f.path });
  assert.strictEqual(
    url,
    'https://tilecache.rainviewer.com/v2/radar/9a786e35bf4c/256/{z}/{x}/{y}/2/1_1.png'
  );
  const url512 = RV.tileUrlTemplate({ host: MANIFEST.host, path: f.path }, 512);
  assert.ok(url512.includes('/512/{z}/{x}/{y}/2/1_1.png'));
  assert.strictEqual(RV.tileUrlTemplate(null), '');
  assert.strictEqual(RV.tileUrlTemplate({ path: '/v2/x' }), '');
  assert.strictEqual(RV.tileUrlTemplate({ host: 'h' }), '');
});

t('tileUrlTemplate falls back to the manifest host (latestFrame has no host)', () => {
  // Regression (user report: "Radar unavailable — check connection"): the
  // live RainViewer manifest keeps `host` at the TOP level while
  // latestFrame() returns { time, path } only. A bare frame passed to the
  // tile seam must still resolve via the explicit host argument — otherwise
  // the template returns '' and the radar overlay reports unavailable.
  const f = RV.latestFrame(MANIFEST);
  assert.strictEqual(f.host, undefined, 'latestFrame frame carries no host (by design)');
  const url = RV.tileUrlTemplate(f, undefined, MANIFEST.host);
  assert.strictEqual(
    url,
    'https://tilecache.rainviewer.com/v2/radar/9a786e35bf4c/256/{z}/{x}/{y}/2/1_1.png'
  );
  assert.strictEqual(RV.tileUrlTemplate({ path: '/v2/x' }, undefined, 'https://h'),
    'https://h/v2/x/256/{z}/{x}/{y}/2/1_1.png');
});

t('exposure: window.RainViewer bridge, GAS-include safe, max zoom 7', () => {
  assert.strictEqual(RV.MAX_ZOOM, 7);
  assert.ok(RV.MANIFEST_URL.indexOf('api.rainviewer.com') !== -1);
  assert.ok(/window\.RainViewer\s*=/.test(SRC));
  assert.ok(!/^\s*import\s+/m.test(SRC), 'no ESM imports');
  assert.ok(!/^\s*export\s+/m.test(SRC), 'no ESM exports');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
