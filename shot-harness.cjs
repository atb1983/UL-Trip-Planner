const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 560, height: 900 }, deviceScaleFactor: 2 });
  const errs = [];
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  await p.goto('http://localhost:5300/harness-pack.html', { waitUntil: 'networkidle' });
  await p.waitForTimeout(1200);
  await p.screenshot({ path: process.argv[2] || '/tmp/pack.png', fullPage: true });
  const info = await p.evaluate(() => {
    const att = document.querySelector('.glmpack-attfig');
    const stage = document.querySelector('.glmpack-stage');
    if (!att || !stage) return { err: 'no fig' };
    const sr = stage.getBoundingClientRect();
    const boxes = [...document.querySelectorAll('.glmpack-attfig-cl')].map((el) => {
      const r = el.getBoundingClientRect();
      return { zone: el.getAttribute('data-att'), edge: el.getAttribute('data-edge'),
        x: Math.round(r.left - sr.left), y: Math.round(r.top - sr.top),
        w: Math.round(r.width), h: Math.round(r.height) };
    });
    const shell = document.querySelector('.glmpack-shell').getBoundingClientRect();
    return { stage: { w: Math.round(sr.width), h: Math.round(sr.height) },
      shell: { x: Math.round(shell.left - sr.left), y: Math.round(shell.top - sr.top), w: Math.round(shell.width), h: Math.round(shell.height) },
      boxes };
  });
  console.log(JSON.stringify(info, null, 1));
  if (errs.length) console.log('ERRORS:', errs.slice(0, 5));
  await b.close();
})();
