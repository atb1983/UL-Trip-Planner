#!/usr/bin/env node
/**
 * .freebuff/ab-route-details-browser.cjs — does the fix actually stop the
 * sideways scroll in a REAL browser? The panel suite only proves the CSS text
 * is present; this measures `.mp-route-page-body` (the page's scroll region)
 * with the pre-change CSS and with the current CSS, side by side.
 *
 * Each mutation restores MapPanel.css byte-for-byte.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const CSS = path.join(ROOT, 'src/panels/MapPanel.css');

// The four edits this change made, reverted to their pre-change form.
const REVERTS = [
  { label: 'scroll region -> overflow-y only', from: 'overflow-y: auto; overflow-x: hidden;', to: 'overflow-y: auto;' },
  { label: 'container query disabled', from: '@container mp-route-page (max-width: 272px) {', to: '@media (max-width: 0px) {' },
  { label: 'row min-width dropped', from: '  display: flex; align-items: center; gap: 8px;\n  min-width: 0;\n  padding: 6px 8px; border-radius: 6px;\n  background: rgba(255,255,255,0.02);', to: '  display: flex; align-items: center; gap: 8px;\n  padding: 6px 8px; border-radius: 6px;\n  background: rgba(255,255,255,0.02);' },
  { label: 'title ellipsis removed', from: '.mp-route-page-title > span {\n  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;\n}', to: '.mp-route-page-title > span { }' },
];

const original = fs.readFileSync(CSS);
const CRLF = original.toString('utf8').includes('\r\n');
const body = CRLF ? original.toString('utf8').replace(/\r\n/g, '\n') : original.toString('utf8');
const toDisk = (lf) => (CRLF ? lf.replace(/\n/g, '\r\n') : lf);

const measure = () => {
  const r = spawnSync(process.execPath, [path.join('.freebuff', 'route-details-overflow.cjs')], { cwd: ROOT, encoding: 'utf8' });
  const out = `${r.stdout}\n${r.stderr}`;
  const rows = [];
  const blocks = out.split(/── (\d+)px ─+/, 0);
  void blocks;
  const re = /── (\d+)px ─+\n([\s\S]*?)(?=\n── \d+px|$)/g;
  let m;
  while ((m = re.exec(out))) {
    const width = Number(m[1]);
    const chunk = m[2];
    const scroll = /\.mp-route-page-body: client=(\d+) scroll=(\d+)/.exec(chunk);
    // The harness's own offender lines carry `right=… bodyRight=…`; the
    // `step w=… scroll=…` identity lines do not.
    const offenders = (chunk.match(/right=\d+ bodyRight=/g) || []).length;
    rows.push({ width, client: scroll ? Number(scroll[1]) : -1, scroll: scroll ? Number(scroll[2]) : -1, offenders });
  }
  const clipped = /TEXT CLIPPED (\d+)>(\d+)/.exec(out);
  return { rows, tail: out.trim().split('\n').slice(-1)[0], clipped: clipped ? `${clipped[1]}>${clipped[2]}` : 'none' };
};

const show = (label, res) => {
  console.log(`\n${label}`);
  for (const r of res.rows) {
    const over = r.scroll > r.client ? `  ← SCROLLS SIDEWAYS by ${r.scroll - r.client}px` : '';
    console.log(`  ${String(r.width).padStart(4)}px  body ${r.client}/${r.scroll}  offenders:${r.offenders}${over}`);
  }
  console.log('  verdict: ' + res.tail);
};

let problems = 0;
const before = (() => {
  let lf = body;
  for (const rv of REVERTS) {
    if (!lf.includes(rv.from)) { console.log('  ? SKIP ' + rv.label + ' — anchor not found'); problems++; continue; }
    lf = lf.replace(rv.from, rv.to);
  }
  fs.writeFileSync(CSS, toDisk(lf));
  try { return measure(); } finally { fs.writeFileSync(CSS, original); }
})();
if (!fs.readFileSync(CSS).equals(original)) { console.log('!! FILE NOT RESTORED'); process.exit(1); }
show('BEFORE (pre-change CSS)', before);

const after = measure();
show('AFTER (working tree)', after);
if (!fs.readFileSync(CSS).equals(original)) { console.log('!! FILE NOT RESTORED'); process.exit(1); }

const phone = (r) => r.width <= 560;
const beforeOver = before.rows.filter((r) => phone(r) && r.scroll > r.client);
const afterOver = after.rows.filter((r) => phone(r) && r.scroll > r.client);
console.log('\nphone widths that scrolled sideways: before ' + beforeOver.length + ' → after ' + afterOver.length);
if (beforeOver.length === 0) problems++;
if (afterOver.length !== 0) problems++;
console.log(problems === 0 ? '\nPre-change CSS scrolls sideways; current CSS does not. File restored byte-for-byte.' : `\n${problems} problem(s).`);
process.exit(problems === 0 ? 0 : 1);
