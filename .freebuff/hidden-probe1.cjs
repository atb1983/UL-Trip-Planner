'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');

(async () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/panels/SavedRoutesPanel.css'), 'utf8');
  const rule = /\.sr-title-rename[^{]*\{[^}]*\}/.exec(css);
  console.log('rule in CSS:', rule && rule[0].slice(0, 120));
  let browser;
  for (const a of [{ channel: 'msedge' }, { channel: 'chrome' }, {}]) {
    try { browser = await chromium.launch(Object.assign({ headless: true }, a)); break; } catch (_) {}
  }
  const page = await browser.newPage();
  await page.setContent('<!doctype html><html><head></head><body></body></html>');
  await page.evaluate((c) => {
    const s = document.createElement('style');
    s.textContent = c;
    document.head.appendChild(s);
  }, css);
  const out = await page.evaluate(() => {
    const host = document.createElement('div');
    host.innerHTML = '<div class="sr-title-rename" hidden></div>';
    document.body.appendChild(host);
    const t = host.querySelector('[hidden]');
    const before = getComputedStyle(t).display;
    const st = document.createElement('style');
    st.textContent = '[hidden] { display: none !important; }';
    document.head.appendChild(st);
    const after = getComputedStyle(t).display;
    return { before, after };
  });
  console.log('computed display while hidden — without baseline:', out.before, '| with baseline:', out.after);
  await browser.close();
})();
