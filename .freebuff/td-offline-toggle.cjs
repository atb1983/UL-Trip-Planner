'use strict';
/**
 * .freebuff/td-offline-toggle.cjs — the Offline & freshness card's canonical
 * collapse/expand toggle, measured in the REAL built app (public/, headless
 * Chromium).
 *
 * User request: "id='td-canvas-offline' we need our canonical toggle for
 * collapsing and expanding. we need to persist it too".
 *
 * What a mock cannot tell us, and this does: that the CSS rule the collapsed
 * class depends on actually MATCHES the real DOM (the body really hides), that
 * the header is reachable and operable as a disclosure, and that the persisted
 * key survives a mount (the designer rebuilds its canvas per step).
 *
 * Run: node .freebuff/td-offline-toggle.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4941;

async function launchAny() {
  const tries = [{}, { channel: 'msedge' }, { channel: 'chrome' }];
  let last = null;
  for (const a of tries) {
    try { return await chromium.launch(Object.assign({ headless: true }, a)); }
    catch (e) { last = e; }
  }
  throw last;
}

function startHarness() {
  const child = spawn(process.execPath, [path.join(ROOT, 'e2e/harness.mjs')], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { E2E_PORT: String(PORT) }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('harness did not start')), 20000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

/** The card as the browser sees it: computed styles, not attributes. */
const READ = (hostId) => {
  const host = document.getElementById(hostId);
  const card = host ? host.querySelector('#td-canvas-offline') : null;
  if (!card) return { found: false };
  const head = card.querySelector('#td-off-head-toggle');
  const body = card.querySelector('#td-off-body');
  const verdict = card.querySelector('[data-bind="td-off-verdict"]');
  const headBox = head.getBoundingClientRect();
  const bodyBox = body.getBoundingClientRect();
  return {
    found: true,
    collapsed: card.classList.contains('collapsed'),
    role: head.getAttribute('role'),
    tabindex: head.getAttribute('tabindex'),
    ariaExpanded: head.getAttribute('aria-expanded'),
    ariaControls: head.getAttribute('aria-controls'),
    bodyDisplay: getComputedStyle(body).display,
    bodyH: Math.round(bodyBox.height),
    headH: Math.round(headBox.height),
    headW: Math.round(headBox.width),
    // A collapsed card must still state its answer.
    verdictVisible: !!verdict && verdict.getBoundingClientRect().height > 0,
    verdictText: verdict ? String(verdict.textContent || '') : null,
    chevron: (function () {
      const c = card.querySelector('.td-sec-chevron');
      return c ? getComputedStyle(c).transform : null;
    })(),
    persisted: (function () { try { return localStorage.getItem('td_offline_collapsed'); } catch (e) { return 'ERR'; } })(),
  };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.globalMountTripDesignerView, null, { timeout: 40000 });

  const mount = async (hostId) => {
    await page.evaluate((id) => {
      let host = document.getElementById(id);
      if (!host) {
        host = document.createElement('div');
        host.id = id;
        host.style.cssText = 'position:fixed;left:0;top:0;width:1280px;z-index:99999;background:#0b1220';
        document.body.appendChild(host);
      }
      try { localStorage.removeItem('td_offline_collapsed'); } catch (e) {}
      window.globalMountTripDesignerView(host, {});
    }, hostId);
    await page.waitForTimeout(1200);
  };

  await mount('probe-td');
  const expanded = await page.evaluate(READ, 'probe-td');

  await page.evaluate(() => {
    document.querySelector('#probe-td #td-off-head-toggle')
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(400);
  const collapsed = await page.evaluate(READ, 'probe-td');

  // Remount (a step switch rebuilds the canvas): the choice must survive.
  await page.evaluate(() => {
    const host = document.getElementById('probe-td');
    host.innerHTML = '';
    window.globalMountTripDesignerView(host, {});
  });
  await page.waitForTimeout(1200);
  const afterRemount = await page.evaluate(READ, 'probe-td');

  // …and expanding must work again (the restore's other direction).
  await page.evaluate(() => {
    document.querySelector('#probe-td #td-off-head-toggle')
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(400);
  const reExpanded = await page.evaluate(READ, 'probe-td');

  console.log('EXPANDED    ' + JSON.stringify(expanded, null, 1));
  console.log('COLLAPSED   ' + JSON.stringify(collapsed));
  console.log('AFTER REMOUNT ' + JSON.stringify(afterRemount));
  console.log('RE-EXPANDED ' + JSON.stringify(reExpanded));

  const checks = [];
  const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });
  ok('the card mounts expanded', expanded.found && !expanded.collapsed && expanded.ariaExpanded === 'true');
  ok('the body is really visible when expanded',
    expanded.bodyDisplay !== 'none' && expanded.bodyH > 0, expanded.bodyDisplay + ' h=' + expanded.bodyH);
  ok('the header is a real disclosure control',
    expanded.role === 'button' && expanded.tabindex === '0' && expanded.ariaControls === 'td-off-body',
    'role=' + expanded.role + ' tabindex=' + expanded.tabindex + ' controls=' + expanded.ariaControls);
  ok('the header is big enough to hit', expanded.headH >= 28 && expanded.headW > 200,
    expanded.headW + 'x' + expanded.headH);
  ok('a click collapses: class + aria-expanded + the body hides',
    collapsed.collapsed && collapsed.ariaExpanded === 'false'
      && collapsed.bodyDisplay === 'none' && collapsed.bodyH === 0,
    'display=' + collapsed.bodyDisplay);
  ok('the collapsed card still states its verdict',
    collapsed.verdictVisible && !!collapsed.verdictText, collapsed.verdictText);
  ok('the collapsed chevron rotates', collapsed.chevron !== expanded.chevron,
    collapsed.chevron + ' vs ' + expanded.chevron);
  ok('the choice is persisted', collapsed.persisted === 'true', collapsed.persisted);
  ok('a remount restores the collapse',
    afterRemount.collapsed && afterRemount.ariaExpanded === 'false'
      && afterRemount.bodyDisplay === 'none' && afterRemount.persisted === 'true');
  ok('expanding works again after the restore',
    !reExpanded.collapsed && reExpanded.ariaExpanded === 'true'
      && reExpanded.bodyDisplay !== 'none' && reExpanded.persisted === '',
    'persisted=' + reExpanded.persisted);
  ok('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));

  const failed = checks.filter((c) => !c.p);
  checks.forEach((c) => console.log((c.p ? '  ✓ ' : '  ✗ ') + c.n + (c.d ? '  [' + c.d + ']' : '')));
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' checks passed'
    + (failed.length ? ' — FAILED: ' + failed.map((f) => f.n).join('; ') : ''));
  await page.screenshot({ path: path.join(ROOT, '.freebuff/td-offline-toggle.png') });
  await browser.close();
  harness.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
