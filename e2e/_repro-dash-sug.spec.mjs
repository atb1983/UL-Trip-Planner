import { test } from '@playwright/test';

test('dashboard dialer shows all_set_ready card on a fully-configured dashboard', async ({ page }) => {
  await page.addInitScript(() => {
    try {
      // Fully-configured dashboard: home set, gear present, routes + favourites
      // saved, tips viewed. No draft, all plugins on.
      localStorage.setItem('user_location_name', 'Chamonix, FR');
      localStorage.setItem('td_gear_closet', JSON.stringify([{ name: 'Pack' }, { name: 'Tent' }]));
      localStorage.setItem('td_saved_routes', JSON.stringify([{ name: 'Loop', distance: 46 }]));
      localStorage.setItem('td_favourite_places', JSON.stringify([{ name: 'Aiguille Ridge' }]));
      localStorage.setItem('td_tips_viewed', JSON.stringify(['tip1']));
    } catch (e) { console.error('seed failed', e); }
  });

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4500);

  const info = await page.evaluate(() => {
    const out = { widgetText: '', hasReady: false, hasPlanTrip: false, hasAllSetHint: false, widgetFound: false };
    const el = document.querySelector('#slot-trip-dialer, [data-widget="TripDialer"]');
    if (!el) return out;
    out.widgetFound = true;
    const txt = (el.innerText || '');
    out.widgetText = txt.slice(0, 700);
    out.hasReady = txt.indexOf('Plan New Trip') !== -1;
    out.hasAllSetHint = txt.indexOf('All set on the dashboard') !== -1;
    out.hasReadyCard = !!el.querySelector('#tp-dash-sug-ready');
    out.hasPlanBtn = !!el.querySelector('#tp-dash-act-plan-trip');
    return out;
  });
  console.log('DIAG', JSON.stringify(info, null, 2));
});