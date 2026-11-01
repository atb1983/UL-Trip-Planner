const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  p.on('response', (r) => { if (r.status() >= 400) console.log(r.status(), r.url()); });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await p.goto('http://localhost:5300/harness-pack.html', { waitUntil: 'networkidle' });
  await b.close();
})();
