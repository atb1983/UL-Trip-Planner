import { test } from '@playwright/test';

test('probe: click path trace', async ({ page }) => {
  page.on('console', (m) => { if (m.type() === 'error') console.log('PAGE-ERR:', m.text()); });

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-widget] .wam-trigger', { timeout: 20_000 });
  await page.waitForTimeout(3500);
  const strip = () => page.evaluate(() => {
    let n = 0;
    for (const s of ['.shared-modal-overlay', '.modal-overlay', '.cta-spotlight', '[data-modal-backdrop]']) {
      document.querySelectorAll(s).forEach((el) => { el.remove(); n++; });
    }
    return n;
  });
  await strip();

  await page.evaluate(() => {
    window.__trace = [];
    window.__panelSpy = [];
    const orig = window.globalOpenWidgetFullPanel;
    window.globalOpenWidgetFullPanel = function (name) {
      window.__panelSpy.push(name);
      return orig.apply(this, arguments);
    };
    // Record every click in capture phase with the full target path.
    document.addEventListener('click', (ev) => {
      const path = [];
      let el = ev.target;
      while (el && el !== document.body) {
        path.push(el.tagName + (el.id ? '#' + el.id : '') + (el.className ? '.' + String(el.className).trim().split(/\s+/).join('.') : ''));
        el = el.parentElement;
      }
      window.__trace.push({ phase: 'capture', target: path[0], path: path.slice(0, 6) });
    }, true);
    // Close the inspector automatically? no — just leave it.
  });

  const name = 'Forecast';
  const slot = page.locator(`[data-widget="${name}"]`).first();
  await slot.scrollIntoViewIfNeeded();
  await strip();

  const trigger = slot.locator('.wam-trigger').first();
  const item = slot.locator('.wam-menu').first().locator('[data-wam-action="toggle"]').first();

  await trigger.click({ timeout: 5000 });
  console.log('after trigger click, panelSpy =', await page.evaluate(() => window.__panelSpy));
  console.log('menu hidden =', await slot.locator('.wam-menu').first().evaluate((el) => el.hidden));

  const itemBox = await item.boundingBox();
  console.log('item box:', JSON.stringify(itemBox));
  const topAt = await page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y);
    return el ? `${el.tagName}.${el.className}` : 'null';
  }, { x: itemBox.x + itemBox.width / 2, y: itemBox.y + itemBox.height / 2 });
  console.log('elementFromPoint at item center:', topAt);

  await page.mouse.click(itemBox.x + itemBox.width / 2, itemBox.y + itemBox.height / 2);
  await page.waitForTimeout(400);

  console.log('\nTRACE after mouse click on item:');
  console.log(JSON.stringify(await page.evaluate(() => window.__trace), null, 1));
  console.log('panelSpy =', await page.evaluate(() => window.__panelSpy));
  console.log('slot state =', await slot.getAttribute('data-widget-state'));
  console.log('wrapper state =', await slot.evaluate((s) => {
    const w = s.querySelector(':scope > .widget');
    return w ? (w.getAttribute('data-widget-state') || '(none)') : '(no wrapper)';
  }));
  console.log('menu hidden =', await slot.locator('.wam-menu').first().evaluate((el) => el.hidden));
  console.log('inspector class =', await page.evaluate(() => document.getElementById('shell-inspector').className));
});
