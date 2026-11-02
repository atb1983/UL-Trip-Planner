/**
 * e2e/hydration-panel-layout.spec.mjs — the hero must be a BANNER, not a box
 * around the panel.
 * ===========================================================================
 *
 * WHY THIS LIVES IN THE BROWSER SUITE
 * -----------------------------------
 * `_heroHtml()` builds a string, and a single missing `</div>` is invisible to
 * every unit test in the repo: the markup still parses, the panel still wires
 * its handlers, and the audit gates still pass. In the served app it nested the
 * whole panel body INSIDE the flex hero — MEASURED at 1440px the banner was
 * 1424x588, the cards started 355px to its right, and every card became a flex
 * child of the banner. This spec measures the rendered box tree, which is the
 * only layer that can see it.
 *
 * It also pins the detail contract: a meal's recipe is NOT a third column in
 * the sheet. It opens in the right inspector as an overlay sub-panel — the
 * same `openSubPanel` doorway the Gear Closet uses for `gear-detail` — and the
 * pane's own buttons must work from there, because the overlay is a sibling of
 * the panel and the panel's delegated click handler cannot see it.
 *
 * It also pins the locale contract: the panel used to treat ANY value returned
 * by `globalT('panel.hydrationNutrition.title')` as Spanish. That held only
 * while the key was missing from both dictionaries; the moment the English key
 * landed, every English session rendered the bundled meals in Spanish. Both
 * directions are asserted here.
 */

import { test, expect } from '@playwright/test';

const TRIP = {
  created: true,
  createdAt: '2026-10-01T09:00:00Z',
  tripId: 'e2e-layout-trip',
  startDate: '2026-10-24T06:00',
  endDate: '2026-10-26T18:00',
  durationDays: 3,
  origin: 'Boulder, CO',
  destination: 'Indian Peaks, CO',
  tripType: 'overnight',
  durationSource: 'overnight',
  activity: 'hike',
  intensity: 'moderate',
  temperature: 'mild',
};

const USER_MEALS = [
  {
    id: 'u_layout_1', slot: 'breakfast', kind: 'cold', kcal: 620, grams: 240, icon: '🥣', userOwned: true,
    en: { name: 'Overnight oats with almonds', ingredients: ['Rolled oats', 'Almonds'], steps: ['Soak oats', 'Add nuts'] },
  },
  {
    id: 'u_layout_2', slot: 'trail', kind: 'cold', kcal: 480, grams: 180, icon: '🌯', userOwned: true,
    en: { name: 'Peanut butter wrap', ingredients: ['Tortilla', 'Peanut butter'], steps: ['Spread', 'Roll'] },
  },
];

function seed() {
  return ({ locale, trip, meals }) => {
    try {
      localStorage.setItem('td_locale', locale);
      // `trip: null` is the NO-TRIP state — the simulator's own test needs the
      // draft genuinely absent, not a trip the panel would happily plan for.
      if (trip) localStorage.setItem('td_shell_designer_draft', JSON.stringify(trip));
      else localStorage.removeItem('td_shell_designer_draft');
      localStorage.setItem('td_meal_library', JSON.stringify({
        version: 1,
        meals,
        favorites: {},
        // TWO buckets, because the two surfaces name different ones: a created
        // trip keeps its own id (`mealTripKey`), while the DASHBOARD is the
        // simulator and reads `DASHBOARD_TRIP_KEY` (`sim:current`). Seeding only
        // the trip's bucket left every dashboard test opening a planner with no
        // picks at all.
        selection: trip
          ? { 'id:e2e-layout-trip': { u_layout_1: 2 }, 'sim:current': { u_layout_1: 2 } }
          // With NO trip the sim's own scenario is the subject, and it has to
          // start empty — a seeded pick would be the sandbox opening with
          // someone else's list already in it.
          : {},
        pantry: {},
        shopping: {},
      }));
    } catch (_) { /* storage unavailable → the panel falls back to its own state */ }
  };
}

/** The harness's boot chrome (onboarding, RPC diagnostics) blocks pointer input. */
async function dismissOverlays(page) {
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay, .modal-overlay, .cta-spotlight')
      .forEach((el) => el.remove());
    const loader = document.getElementById('loader');
    if (loader) loader.classList.add('hidden');
  });
}

/**
 * Press the rail's Hydration tab and land on the PLANNER PANEL itself.
 *
 * The tab opens the pack's compact card in the inspector (its proactive state),
 * and that card's one door — "Open the meal planner" — is what mounts the panel.
 * Earlier shell behaviour opened the panel straight from the tab, so waiting on
 * `[data-hnp]` alone timed out on every test here; the card is the surface the
 * suite is modelling, so the door is part of "the user opened the planner".
 */
async function openPlanner(page) {
  await page.locator('.rail-tab', { hasText: 'Hydration' }).first().click();
  await page.waitForSelector('[data-hnp], [data-htfp-meals-panel]', { timeout: 15_000 });
  if (await page.locator('[data-hnp]').count() === 0) {
    await page.locator('[data-htfp-meals-panel]').first().click();
  }
  await page.waitForSelector('[data-hnp]', { timeout: 15_000 });
}

async function openPanel(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () => !!(window._sharedPanel && window.globalShellMode),
    null,
    { timeout: 20_000 },
  );
  await dismissOverlays(page);
  // The rail can finish its enter animation over the tab; a forced click would
  // hide a real regression, so wait for the tab itself to be actionable.
  await openPlanner(page);
  await page.waitForTimeout(600);
  // The dashboard rail mounts this panel in the RIGHT COLUMN (the Gear Closet
  // behaviour), so a suite about the full SHEET widens it with the shell\u2019s own
  // \u29c1 control — the same press a user makes. The Active Trip rail still opens
  // it wide on its own, so this is only the dashboard path.
  const wrapperClass = await page.evaluate(() => {
    const wrapper = document.querySelector('.rail-sheet-wrapper');
    return wrapper ? String(wrapper.className) : '';
  });
  if (wrapperClass.indexOf('fullscreen') === -1) {
    await page.locator('[data-sheet-fullscreen]').click();
    await page.waitForTimeout(400);
  }
}

/**
 * The same planner, opened on the ACTIVE TRIP.
 *
 * The dashboard is the planning sandbox and paints no pack at all (user request:
 * "hide anything to do with the gear manager if we are in the dashboard mode"):
 * its section, its AUTO/MANUAL chip, its row toggles and its bulk write belong
 * to a real trip, so the pack tests below open the surface that has one.
 */
async function openPanelOnTrip(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () => !!(window._sharedPanel && window.globalShellMode),
    null,
    { timeout: 20_000 },
  );
  await dismissOverlays(page);
  await page.evaluate(() => {
    localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({
      tripState: 'active', isLive: true, weatherConfirmed: true, packedComplete: true,
    }));
    window.globalShellMode.set('deployed');
  });
  await openPlanner(page);
  await page.waitForTimeout(600);
  const wrapperClass = await page.evaluate(() => {
    const wrapper = document.querySelector('.rail-sheet-wrapper');
    return wrapper ? String(wrapper.className) : '';
  });
  if (wrapperClass.indexOf('fullscreen') === -1) {
    await page.locator('[data-sheet-fullscreen]').click();
    await page.waitForTimeout(400);
  }
}

test.describe('Hydration & Nutrition: panel layout', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('the hero is a banner and the body is its sibling', async ({ page }) => {
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    await openPanel(page);

    const layout = await page.evaluate(() => {
      const root = document.querySelector('[data-hnp]');
      const hero = root.querySelector(':scope > .hnp-hero');
      const body = root.querySelector(':scope > .hnp-body');
      const rect = (el) => { const b = el.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height) }; };
      return {
        heroIsDirectChild: !!hero,
        bodyIsDirectChild: !!body,
        heroCards: hero ? hero.querySelectorAll('.hnp-card').length : -1,
        // Every card in the body, not only its direct children: My meals is a
        // SECTION of the plan card, so the body is plan | (picks + resupply) —
        // one stack on the right, never a second library card.
        bodyCards: body ? body.querySelectorAll('.hnp-card').length : -1,
        bodyStacks: body ? body.querySelectorAll(':scope > .hnp-col').length : -1,
        hero: hero ? rect(hero) : null,
        body: body ? rect(body) : null,
        rootOverflow: root.scrollWidth - root.clientWidth,
        heroActionsRight: hero ? Math.round(hero.querySelector('.hnp-hero-actions').getBoundingClientRect().right) : null,
      };
    });

    expect(layout.heroIsDirectChild).toBe(true);
    expect(layout.bodyIsDirectChild).toBe(true);
    // If the hero is left unclosed, the cards become its flex children — the
    // assertion that actually fails on that bug.
    expect(layout.heroCards).toBe(0);
    expect(layout.bodyCards).toBeGreaterThanOrEqual(2);
    expect(layout.bodyStacks,
      'one right-hand stack (picks + resupply) — the library still lives in the plan card').toBe(1);
    // A banner is one title row plus a wrapped action row on a narrow surface;
    // 588px was the measured height of the broken flex container.
    expect(layout.hero.h).toBeLessThan(160);
    expect(layout.body.w).toBeGreaterThan(layout.hero.w * 0.9);
    expect(layout.rootOverflow).toBeLessThanOrEqual(1);
    // The actions sit inside the banner, not below the meal plan.
    expect(layout.heroActionsRight).toBeLessThanOrEqual(layout.hero.w + 20);
  });

  test('a picked row opens the meal in the RIGHT INSPECTOR sub-panel, not in the sheet', async ({ page }) => {
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    await openPanel(page);

    const before = await page.evaluate(() => ({
      inlineRecipes: document.querySelectorAll('.hnp-card--chosen details.hnp-recipe').length,
      detailsCards: document.querySelectorAll('.hnp-card--details').length,
      rows: document.querySelectorAll('.hnp-card--chosen [data-hnp-sel-key^="chosen:"]').length,
    }));
    expect(before.rows).toBeGreaterThan(0);
    expect(before.inlineRecipes, 'the chosen card is a list of items, not a stack of inline recipes').toBe(0);
    expect(before.detailsCards, 'the sheet has no details column — it opens in the inspector').toBe(0);

    await page.locator('.hnp-card--chosen [data-hnp-select]').first().click();
    const overlay = page.locator('#shell-inspector .insp-subpanel-overlay[data-subpanel="hnp-detail"]');
    await expect(overlay, 'the meal opens the inspector detail overlay a gear item opens').toBeVisible();

    const pane = await overlay.evaluate((el) => ({
      title: el.querySelector('.insp-subpanel-title').textContent,
      text: el.querySelector('.insp-subpanel-body').innerText,
      insideInspector: !!el.closest('#shell-inspector'),
      stats: el.querySelectorAll('.hnp-details-stat').length,
      ingredients: [...el.querySelectorAll('.hnp-details-block ul li')].map((n) => n.textContent),
      steps: [...el.querySelectorAll('.hnp-details-block ol li')].map((n) => n.textContent),
      pack: !!el.querySelector('[data-hnp-pack]'),
    }));
    expect(pane.insideInspector).toBe(true);
    expect(pane.title).toBe('Overnight oats with almonds');
    expect(pane.stats).toBeGreaterThanOrEqual(4);
    // innerText applies the label's text-transform, so compare case-insensitively.
    const paneText = pane.text.toLowerCase();
    // The dashboard has NO trip, so the pane states the recipe's own basis and
    // no trip column beside it (the trip block renders on the surfaces that
    // have one). The pick is still counted — "2 to buy" above.
    expect(paneText).not.toContain('on this trip');
    expect(paneText).toContain('per serving');
    // ONE basis statement, not one per number: the old grid repeated "per
    // serving" on the two per-serving tiles and put the trip numbers beside
    // them, so a reader could not tell which line had changed basis.
    expect((paneText.match(/per serving/g) || []).length, 'the basis is stated once').toBe(1);
    // Not a live region: every store write repaints the pane, and `aria-live`
    // on the container re-read the whole recipe each time.
    expect(await overlay.locator('.hnp-details').getAttribute('aria-live')).toBeNull();
    expect(pane.ingredients.length).toBeGreaterThan(0);
    expect(pane.steps.length).toBeGreaterThan(0);
    // No pack action here: this pane is on the DASHBOARD, and the pack is a
    // trip's surface (user request: "hide anything to do with the gear manager
    // if we are in the dashboard mode"). The rest of the pane is unchanged.
    expect(pane.pack, 'the dashboard pane offers no pack action').toBe(false);

    // The pane is styled for the OVERLAY, not for the panel root: these classes
    // live outside `.hnp`, so a missing rule would silently fall back to the
    // browser's defaults (a bulleted list in Times, flat grey boxes).
    const look = await overlay.evaluate((el) => {
      const cs = (node, pseudo) => getComputedStyle(node, pseudo || null);
      const stat = el.querySelector('.hnp-details-stat');
      const list = el.querySelector('.hnp-details-block ul');
      const step = el.querySelector('.hnp-details-block ol li');
      return {
        statBg: cs(stat).backgroundImage,
        statFont: parseFloat(cs(stat.querySelector('strong')).fontSize),
        listStyle: cs(list).listStyleType,
        ingDot: cs(list.querySelector('li'), '::before').width,
        stepNum: step ? cs(step, '::before').width : '',
      };
    });
    expect(look.statBg).toContain('gradient');
    expect(look.statFont).toBeGreaterThanOrEqual(14);
    expect(look.listStyle).toBe('none');
    expect(look.ingDot).toBe('6px');
    expect(look.stepNum).toBe('19px');

    // The overlay is a SIBLING of the panel, so its buttons never reach the
    // panel's delegated listener: the wired handler must forward them, and the
    // repaint must land back in the pane (this is the bug a unit test cannot
    // see, because the harness hands the overlay back on a plate).
    const pin = overlay.locator('[data-hnp-fav]').first();
    await expect(pin).toHaveAttribute('aria-pressed', 'false');
    await pin.click();
    await expect(overlay.locator('[data-hnp-fav]').first(),
      'Pin inside the pane writes through the panel and repaints the pane').toHaveAttribute('aria-pressed', 'true');

    // ✕ is the shell's own close: the pane goes and the list is still there.
    await overlay.locator('.insp-subpanel-close').click();
    await expect(overlay).toHaveCount(0);
    await expect(page.locator('[data-hnp]')).toBeVisible();
  });

  test('the journey holds the plan, the picks and the library; Shop is its other stage', async ({ page }) => {
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    await openPanel(page);

    // ONE navigation: the journey rail replaced the tab strip, which listed the
    // same destinations (user request: it "feels redundant" beside the rail).
    // The stage IS the switch now, and `aria-current` marks where the reader is.
    const rail = page.locator('[data-hnp] .hnp-journey');
    await expect(rail).toBeVisible();
    await expect(page.locator('[data-hnp] [role="tablist"]'), 'no tab strip beside the rail')
      .toHaveCount(0);
    await expect(page.locator('#hnp-tabbtn-plan')).toHaveAttribute('aria-current', 'step');
    await expect(page.locator('#hnp-tabbtn-plan')).toContainText('Meals');
    await expect(page.locator('#hnp-tabbtn-plan .hnp-jstep-meta'), 'the Meals stage counts the pick')
      .toHaveText('2 serving(s) picked');
    await expect(page.locator('#hnp-tabbtn-shop'), 'the Shop stage is there').toHaveCount(1);
    await expect(page.locator('#hnp-tabbtn-shop'), 'and it is not the current one')
      .not.toHaveAttribute('aria-current', 'step');
    await expect(page.locator('#hnp-tabbtn-library'), 'no separate My meals stage').toHaveCount(0);

    // ONE surface: plan, picks and the user's own library. Picking a meal and
    // writing one no longer pull the plan out from under you.
    await expect(page.locator('#hnp-tab-plan')).toBeVisible();
    await expect(page.locator('#hnp-tab-shop')).toBeHidden();
    await expect(page.locator('.hnp-card--plan')).toBeVisible();
    await expect(page.locator('.hnp-card--chosen')).toBeVisible();

    // ONE meal list: the user's meals are rows of the plan's own slot lists, so
    // there is no second "My meals" section — the duplication the merge removed.
    await expect(page.locator('#hnp-tab-plan .hnp-lib-section'), 'no separate My meals section').toHaveCount(0);
    await expect(page.locator('.hnp-card--library'), 'no library card').toHaveCount(0);
    await expect(page.locator('.hnp-col'), 'the picks ride one right-hand stack, not a second library')
      .toHaveCount(1);
    await expect(page.locator('.hnp-col > .hnp-card--chosen'),
      'and the On this trip card is in it').toHaveCount(1);
    await expect(page.locator('.hnp-card--plan [data-hnp-meal-row]').first()).toBeVisible();
    await expect(page.locator('.hnp-card--plan .hnp-idea-own').first(),
      'a user meal is marked as yours inside the plan list').toBeVisible();
    const cols = await page.evaluate(() => {
      const box = (sel) => {
        const el = document.querySelector(sel);
        const r = el && el.getBoundingClientRect();
        return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null;
      };
      const row = document.querySelector('.hnp-card--plan [data-hnp-meal-row]');
      const menu = row && row.querySelector('[data-hnp-more-list]');
      return {
        plan: box('.hnp-card--plan'), chosen: box('.hnp-card--chosen'),
        row: box('.hnp-card--plan [data-hnp-meal-row]'),
        rowInList: !!row && !!row.closest('[data-hnp-plan-body]'),
        menuHidden: !!menu && menu.hidden,
      };
    });
    expect(cols.chosen.x).toBeGreaterThan(cols.plan.x + cols.plan.w - 2);
    expect(Math.abs(cols.chosen.y - cols.plan.y), 'the picks card starts at the plan’s top edge')
      .toBeLessThanOrEqual(2);
    expect(cols.rowInList, 'the meal rows are inside the plan list it filters').toBe(true);
    expect(cols.row.y, 'rendered inside the plan card')
      .toBeGreaterThan(cols.plan.y);
    expect(cols.menuHidden, 'the row menu starts closed').toBe(true);

    // "On this trip" opens with a coverage bar, painted from --hnp-pct.
    const bar = page.locator('#hnp-tab-plan .hnp-coverage-block');
    await expect(bar).toBeVisible();
    const fill = await bar.evaluate((el) => {
      const track = el.getBoundingClientRect().width;
      const span = el.querySelector('.hnp-progress-fill').getBoundingClientRect().width;
      return { track, span, pct: el.querySelector('.hnp-progress-fill').style.getPropertyValue('--hnp-pct') };
    });
    expect(fill.track).toBeGreaterThan(0);
    expect(fill.span).toBeGreaterThan(0);
    expect(fill.span).toBeLessThanOrEqual(fill.track + 1);
    expect(fill.pct).toMatch(/%$/);

    // NO action strip under the filters (user request: "remove … Add meal"):
    // the HERO carries that primary action on every tab, so a second one one
    // line above the list was a duplicate.
    await expect(page.locator('.hnp-plan-acts'), 'the duplicate strip is gone').toHaveCount(0);
    await expect(page.locator('.hnp-hero-actions [data-hnp-add-meal]')).toBeVisible();
    await expect(page.locator('.hnp-card--chosen .hnp-plan-bar [data-hnp-autofill]'),
      'auto-fill is a quiet action on the list it fills').toHaveClass(/hnp-btn--quiet/);
    // Each filter control names itself with a glyph (search, sort, source), so
    // three grey chips are no longer interchangeable.
    await expect(page.locator('.hnp-plan-search-wrap .hnp-plan-field-ico svg.ul-ico-svg')).toBeVisible();
    await expect(page.locator('.hnp-plan-sort-wrap .hnp-plan-field-ico svg.ul-ico-svg')).toBeVisible();
    await expect(page.locator('.hnp-plan-mode-wrap .hnp-plan-field-ico svg.ul-ico-svg')).toBeVisible();
    // The ROW menus are expected (each meal owns hide/pin/save), so the claim is
    // about the card HEAD: no second toolbar ⋯ beside the hero's.
    await expect(page.locator('.hnp-card--plan .hnp-card-head [data-hnp-more-toggle]'),
      'the plan card HEAD carries no second ⋯').toHaveCount(0);
    // The PLAN hero's ⋯: the shop hero has one too now (the list's own door),
    // so the locator names the tab it means.
    const heroMenuToggle = page.locator('.hnp-hero[data-hnp-hero-tab="plan"] .hnp-hero-more [data-hnp-more-toggle]');
    await heroMenuToggle.click();
    const heroMenu = page.locator('.hnp-hero[data-hnp-hero-tab="plan"] .hnp-hero-more [data-hnp-more-list]');
    await expect(heroMenu).toBeVisible();
    await expect(heroMenu.locator('[data-hnp-export-meals]')).toBeVisible();
    await expect(heroMenu.locator('[data-hnp-import-meals]')).toBeVisible();
    // It opens DOWNWARD from the hero; a menu clipped inside the card would
    // still be "visible" to Playwright, so measure that it is on screen.
    const menuBox = await heroMenu.boundingBox();
    expect(menuBox.y + menuBox.height, 'the whole menu is inside the viewport')
      .toBeLessThanOrEqual(page.viewportSize().height + 1);
    await heroMenuToggle.click();
    await expect(heroMenu).toBeHidden();

    // The row menu opens IN the row, with the actions that belong to the meal.
    const firstRow = page.locator('.hnp-card--plan [data-hnp-meal-row]').first();
    await firstRow.locator('[data-hnp-more-toggle]').click();
    await expect(firstRow.locator('[data-hnp-more-list]')).toBeVisible();
    await firstRow.locator('[data-hnp-more-toggle]').click();
    await expect(firstRow.locator('[data-hnp-more-list]')).toBeHidden();

    // The shopping list is NOT below the plan: it is a hidden sibling panel.
    await expect(page.locator('.hnp-card--shop')).toBeHidden();
    await page.locator('#hnp-tabbtn-shop').click();
    await expect(page.locator('#hnp-tabbtn-shop')).toHaveAttribute('aria-current', 'step');
    await expect(page.locator('#hnp-tab-shop')).toBeVisible();
    await expect(page.locator('#hnp-tab-plan')).toBeHidden();
    await expect(page.locator('#hnp-tab-shop .hnp-card--shop')).toBeVisible();    // The stages are real buttons, so Enter/Space activation is the browser's
    // job: focus Meals, press Enter, and the panel comes back.
    await page.locator('#hnp-tabbtn-plan').press('Enter');
    await expect(page.locator('#hnp-tabbtn-plan')).toHaveAttribute('aria-current', 'step');
    await expect(page.locator('#hnp-tab-plan')).toBeVisible();

    // A 320px phone: the rail is the ONE thing allowed to be wider than the
    // screen — it scrolls inside itself (112px minimum per stage) — and that is
    // exactly what keeps the panel itself from overflowing.
    await page.setViewportSize({ width: 320, height: 720 });
    await page.waitForTimeout(300);
    const fit = await page.evaluate(() => {
      const strip = document.querySelector('.hnp-journey');
      const root = document.querySelector('[data-hnp]');
      // A meal row now carries name + meta + fit + ＋ + ⋯: the third control is
      // new, and at 320px it is the row (not the panel) that would blow out.
      let rowOverflow = 0;
      document.querySelectorAll('.hnp-card--plan [data-hnp-meal-row]').forEach((row) => {
        rowOverflow = Math.max(rowOverflow, row.scrollWidth - row.clientWidth);
      });
      return {
        railScrolls: getComputedStyle(strip).overflowX === 'auto',
        rootOverflow: root.scrollWidth - root.clientWidth,
        rowOverflow: rowOverflow,
      };
    });
    expect(fit.railScrolls, 'the stages scroll inside the rail at 320px').toBe(true);
    expect(fit.rootOverflow).toBeLessThanOrEqual(1);
    expect(fit.rowOverflow, 'a meal row fits a 320px phone').toBeLessThanOrEqual(1);
  });

  test('the clear action sits on the trip card, and the plan owns its view switch', async ({ page }) => {
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    await openPanel(page);

    // The banner is the CTA alone — no overflow button, and no Gear button.
    await expect(page.locator('.hnp-hero-actions [data-hnp-open-gear]')).toHaveCount(0);
    // The hero's ⋯ menu is GONE: its only item was the destructive clear,
    // which now lives on the card it clears.
    await expect(page.locator('[data-hnp-menu-toggle]')).toHaveCount(0);
    await expect(page.locator('[data-hnp-menu-list]')).toHaveCount(0);

    // The cards do not fold any more (the per-card toggle was removed, c61cc1a9):
    // every card's body is painted, so nothing on this surface is hidden behind
    // a disclosure the reader has to find first.
    await expect(page.locator('[data-hnp-card-toggle]'), 'no fold button is left')
      .toHaveCount(0);
    await expect(page.locator('.hnp-card-body').first()).toBeVisible();

    // Group by day: one section per trip day, each with the day's target and
    // its own assignment controls — a real per-day plan, not a rotation. The
    // view switch is a TRIP's control (a simulated day stores no assignment),
    // so this half opens the surface that has one.
    await openPanelOnTrip(page);
    const dayBtn = page.locator('.hnp-plan-tools [data-hnp-groupby="day"]');
    await expect(dayBtn).toHaveAttribute('aria-pressed', 'false');
    await dayBtn.click();
    await expect(dayBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.hnp-card--plan .hnp-day').first()).toBeVisible();
    expect(await page.locator('.hnp-card--plan .hnp-day').count()).toBeGreaterThan(1);
    await expect(page.locator('.hnp-card--plan .hnp-day-name').first()).toHaveText('Day 1');
    await expect(page.locator('.hnp-card--plan .hnp-day-fill').first()).toBeVisible();

    // Filling a day writes that day, so the trip total and the day view agree.
    const dayOne = page.locator('.hnp-card--plan .hnp-day').first();
    await dayOne.locator('[data-hnp-fill-day]').click();
    await expect(dayOne.locator('.hnp-day-row')).not.toHaveCount(0);
    await expect(dayOne.locator('.hnp-day-sum')).toBeVisible();

    // The clear action is at the BOTTOM of the "On this trip" card, under the
    // picks it empties — not a footer button beside the primary CTA and not
    // an item in a menu. Back on the dashboard, which owns no pack: the card is
    // the same card, and the clear is the card's own action there too.
    await openPanel(page);
    const chosen = page.locator('.hnp-card--chosen');
    const clearBtn = chosen.locator('[data-hnp-clear]');
    await expect(clearBtn).toBeVisible();
    await expect(chosen.locator('.hnp-chosen-foot')).toBeVisible();
    const footBox = await chosen.locator('.hnp-chosen-foot').boundingBox();
    const lastPick = await chosen.locator('.hnp-row--pick').last().boundingBox();
    expect(footBox.y).toBeGreaterThan(lastPick.y);

    // It ASKS first: the shared danger dialog, not a silent wipe.
    await clearBtn.click();
    await expect(page.locator('#gconfirm-overlay')).toBeVisible();
    await expect(page.locator('#gconfirm-title')).toHaveText('Reset?');
    await page.locator('#gconfirm-cancel-btn').click();
    await expect(page.locator('#gconfirm-overlay')).toHaveCount(0);
    await expect(chosen.locator('.hnp-row--pick')).not.toHaveCount(0);

    await clearBtn.click();
    await page.locator('#gconfirm-confirm-btn').click();
    await expect(chosen.locator('.hnp-row--pick')).toHaveCount(0);
    await expect(chosen).toContainText('No meals picked yet');

    // The empty state is a STEP below the coverage caption, not welded to it.
    // MEASURED before the fix: the box's top sat at 291.23px and the caption
    // above it ended at 291.23px — zero gap, so the dashed border touched the
    // line it belonged to.
    const capBox = await chosen.locator('.hnp-coverage-meta').boundingBox();
    const emptyBox = await chosen.locator('.hnp-empty').boundingBox();
    expect(emptyBox.y, 'the empty state clears the caption above it')
      .toBeGreaterThan(capBox.y + capBox.height);
  });

  test('with no trip, the simulator derives a live plan from its own scenario', async ({ page }) => {
    await page.addInitScript(seed(), { locale: 'en', trip: null, meals: USER_MEALS });
    await openPanel(page);

    const sim = page.locator('.hnp-card--sim');
    await expect(sim).toBeVisible();
    await expect(sim).toContainText('Try a scenario');
    // The hero's four targets are the SIMULATOR's numbers, not dashes: the
    // banner used to sit empty while the card below computed the same totals.
    const hero = page.locator('.hnp-hero-stat-val');
    await expect(hero).toHaveCount(4);
    const heroBefore = await hero.allTextContents();
    expect(heroBefore.every((v) => v.trim() !== '—'),
      `every hero target carries a number (got ${JSON.stringify(heroBefore)})`).toBe(true);
    expect(heroBefore[0]).toMatch(/^[\d.]+ L$/);
    // Turning a scenario dial moves those numbers: the hero is not a stale
    // snapshot of the defaults.
    await page.locator('[data-hnp-pill="people"]').click();
    await page.locator('[data-hnp-sim="people"][data-hnp-sim-value="3"]').click();
    await expect.poll(async () => (await hero.allTextContents())[0]).not.toBe(heroBefore[0]);
    // The card is the DIALS alone. It used to restate the plan's per-person,
    // per-day numbers under them; those now live in the hero above, so the card
    // states no figure of its own — one fact, one place.
    await expect(sim).not.toContainText('kcal a day, per person');
    await expect(sim).not.toContainText('L a day, per person');
    await expect(sim).not.toContainText('kg of food to carry');
    // The scenario dials are the ENGINE's whole vocabulary, not a subset: a walk
    // is a real trip, and so is the top effort band. Each pill is toggled shut
    // again so the popover cannot swallow the clicks below.
    await page.locator('[data-hnp-pill="activity"]').click();
    await expect(page.locator('[data-hnp-sim="activity"][data-hnp-sim-value="walk"]')).toBeVisible();
    await page.locator('[data-hnp-pill="activity"]').click();
    await expect(page.locator('#hnp-picker-activity')).not.toHaveClass(/open/);
    await page.locator('[data-hnp-pill="intensity"]').click();
    await expect(page.locator('[data-hnp-sim="intensity"][data-hnp-sim-value="veryHard"]')).toBeVisible();
    await page.locator('[data-hnp-pill="intensity"]').click();

    // A real plan with the SAME controls as a planned trip: its picks belong to
    // the draft bucket, so there is nothing read-only about it.
    const plan = page.locator('.hnp-card--plan');
    await expect(plan).toContainText('Meals for this scenario');
    await expect(plan.locator('.hnp-idea').first()).toBeVisible();
    await expect(plan.locator('.hnp-idea-add').first(), 'the ＋ is here too').toBeVisible();
    await expect(plan.locator('[data-hnp-edit]').first(), 'and the library actions').toBeAttached();
    await expect(page.locator('.hnp-hero-actions [data-hnp-add-meal]')).toBeVisible();    // PARITY: the same rail and the same picks card, so the no-trip state is the
    // panel with a different scenario — not a different panel.
    await expect(page.locator('[data-hnp] .hnp-journey'), 'the rail is the navigation')
      .toBeVisible();
    await expect(page.locator('#hnp-tabbtn-plan')).toHaveAttribute('aria-current', 'step');
    await expect(page.locator('#hnp-tabbtn-shop'), 'the shopping list exists').toHaveCount(1);
    await expect(page.locator('#hnp-tab-plan')).toBeVisible();
    await expect(page.locator('#hnp-tab-shop')).toBeHidden();
    await expect(page.locator('#hnp-tab-plan .hnp-card--chosen'), 'the picks card is real').toBeVisible();
    await expect(page.locator('.hnp-card--plan .hnp-lib-section'), 'no second list').toHaveCount(0);

    // Adding a meal builds the list for real: the pick, the count and the
    // shopping tab all move.
    await plan.locator('.hnp-idea-add').first().click();
    await expect(page.locator('#hnp-tabbtn-plan .hnp-jstep-meta'), 'the Meals stage counts the pick')
      .toHaveText('1 serving(s) picked');
    await expect(page.locator('#hnp-tab-plan .hnp-servings').first()).toHaveValue('1');
    // …and no pack, in this state or any other on this surface: the dashboard
    // paints what the scenario needs, not the checklist it would land in.
    await expect(page.locator('.hnp-card--chosen [data-hnp-pack]'),
      'the dashboard\u2019s picks carry no pack action').toHaveCount(0);
    await page.locator('#hnp-tabbtn-shop').click();
    await expect(page.locator('#hnp-tab-shop .hnp-card--shop'), 'a real shopping list').toBeVisible();
    await expect(page.locator('#hnp-tab-shop .hnp-shop-main').first()).toBeVisible();
    await page.locator('#hnp-tabbtn-plan').click();
    // Clearing it puts the state back where it started — through the shared
    // danger dialog, exactly as on a planned trip.
    await page.locator('[data-hnp-clear]').click();
    await expect(page.locator('#gconfirm-overlay')).toBeVisible();
    await page.locator('#gconfirm-confirm-btn').click();
    await expect(page.locator('#hnp-tabbtn-plan .hnp-jstep-meta'), 'the pick is gone')
      .toHaveText('Pick your meals');

    const simCols = await page.evaluate(() => {
      const box = (sel) => {
        const el = document.querySelector(sel);
        const r = el && el.getBoundingClientRect();
        return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null;
      };
      const rows = document.querySelectorAll('.hnp-card--plan [data-hnp-meal-row]');
      const body = document.querySelector('.hnp-card--plan [data-hnp-plan-body]');
      let inBody = 0;
      rows.forEach((r) => { if (body && body.contains(r)) inBody++; });
      return {
        plan: box('.hnp-card--plan'), chosen: box('.hnp-card--chosen'),
        rows: rows.length, inBody,
      };
    });
    expect(simCols.chosen.x).toBeGreaterThan(simCols.plan.x + simCols.plan.w - 2);
    expect(simCols.rows, 'the scenario lists meals').toBeGreaterThan(0);
    expect(simCols.inBody, 'every row lives in the list the search repaints')
      .toBe(simCols.rows);

    // The picks card is the TRIP's card, not a mock of one: it measures the
    // scenario's picks against the scenario's target, and its empty line points
    // at the ideas above — because they can be added. (The pick made above was
    // cleared, so it is empty here.)
    const chosen = page.locator('.hnp-card--chosen');
    await expect(chosen).toBeVisible();
    await expect(chosen).toContainText('On this trip');
    await expect(chosen).toContainText(/0 \/ [\d,]+ kcal · day/);
    await expect(chosen.locator('.hnp-coverage-pct')).toHaveText('0%');
    await expect(chosen).toContainText('tap one of the ideas above');
    // Reset stays on the card even with nothing picked: it is the trip's list
    // control, not a control about the picks (the panel suite pins the same
    // rule), and it names itself "Reset" rather than a second word for it.
    await expect(chosen.locator('[data-hnp-clear]')).toBeVisible();
    await expect(chosen.locator('[data-hnp-clear]')).toHaveText(/Reset/);

    // The preview is a real plan list, so it keeps the plan toolbar: search
    // narrows it without leaving the tab.
    const planSearch = page.locator('.hnp-plan-search');
    await expect(planSearch).toBeVisible();
    await planSearch.fill('zzzz');
    await expect(page.locator('.hnp-card--plan')).toContainText('No meals match this search.');
    await planSearch.fill('');
    await expect(page.locator('.hnp-card--plan .hnp-idea').first()).toBeVisible();

    // The user's own meal is a ROW of that same list, marked as theirs — not a
    // second list under it.
    const ownRow = page.locator('.hnp-card--plan [data-hnp-meal-row]', { hasText: 'Overnight oats with almonds' });
    await expect(ownRow).toBeVisible();
    await expect(ownRow.locator('.hnp-idea-own')).toHaveText('Mine');
    await expect(page.locator('.hnp-hero-actions [data-hnp-add-meal]')).toBeVisible();

    // Changing the length re-derives the scenario: the food to CARRY grows.
    // The figures are the HERO's pills ("Food to pack"); the sim card is the
    // dials only, so the same numbers are not printed twice.
    // The controls are the Gear Optimizer's pills: the pill OPENS the picker
    // that holds the choices, and the choice itself is an option card.
    const foodBefore = await hero.nth(3).textContent();
    await sim.locator('#hnp-pill-days').click();
    await expect(sim.locator('#hnp-picker-days')).toHaveClass(/open/);
    await expect(sim.locator('#hnp-pill-days')).toHaveAttribute('aria-expanded', 'true');
    await sim.locator('#hnp-picker-days [data-hnp-sim="days"][data-hnp-sim-value="5"]').click();
    await expect(sim.locator('#hnp-pill-days-val')).toHaveText('5 days');
    await expect(sim.locator('#hnp-picker-days [data-hnp-sim="days"][data-hnp-sim-value="5"]')).toHaveClass(/active/);
    await expect.poll(async () => hero.nth(3).textContent()).not.toBe(foodBefore);
    await expect(sim.locator('.hnp-sim-stats'), 'the sim card states no numbers of its own').toHaveCount(0);

    // Companions change the party totals.
    await sim.locator('#hnp-pill-people').click();
    await sim.locator('#hnp-picker-people [data-hnp-sim="people"][data-hnp-sim-value="3"]').click();
    await expect(sim.locator('#hnp-pill-people-val')).toHaveText('3 people');

    // No footer in this state: the panel's work (simulate, pick, shop) is all
    // here, so it does not end with a button that leaves the surface.
    await expect(page.locator('[data-hnp-plan-trip]')).toHaveCount(0);
    await expect(page.locator('.hnp-foot')).toHaveCount(0);
    await expect(page.locator('.hnp-foot .hnp-footnote')).toHaveCount(0);
  });

  test('Add to pack writes the pack\u2019s own checklist, ticked, through the published bridge', async ({ page }) => {
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    await openPanelOnTrip(page);

    // The panel is a CLASSIC include and cannot import GearPackCore, so this
    // bridge is its ONLY way into the pack. It used to read
    // `window.GearPackCore`, which nothing publishes (the module is ESM), so
    // the button was dead in the served app while every unit test passed.
    const bridge = await page.evaluate(() => ({
      present: !!window.gearPackChecklistProgress,
      canAdd: typeof (window.gearPackChecklistProgress || {}).addMealRow === 'function',
      canAsk: typeof (window.gearPackChecklistProgress || {}).hasRow === 'function',
      phantomCore: typeof window.GearPackCore,
    }));
    expect(bridge.present, 'the pack publishes its bridge on this page').toBe(true);
    expect(bridge.canAdd, 'including the meal seam').toBe(true);
    expect(bridge.canAsk, 'and the presence read the label needs').toBe(true);
    expect(bridge.phantomCore, 'no phantom Core global is involved').toBe('undefined');

    // AUTO owns the rows (its press is the plan's own), so the write the USER
    // makes is the MANUAL one: the chip is the switch between the two. It LEADS
    // the sheet footer's state line now (user request: "the pack sync … should
    // be the first one"), Meals tab only — it decides whether this tab's plan
    // writes the checklist, which is a meals question.
    const chip = page.locator('.hnp-gf-mode [data-hnp-pack-mode]');
    await chip.click();
    await expect(chip, 'the switch is in MANUAL, so the rows are the user’s').toHaveText('MANUAL');

    const row = page.locator('.hnp-card--chosen .hnp-row--pick').first();
    // The pack key is the meal's own text: the row's name CONTAINS its weight
    // (`Overnight oats with almonds480 g`), so the label to read is the title.
    const name = (await row.locator('.hnp-row-main').getAttribute('title')).trim();
    await row.locator('[data-hnp-pack]').click();

    // The write reached the pack's ONE key as a TICKED row, with the
    // placeholder a ticked unowned row is drawn from: the explicit press is the
    // user saying "this goes in my bag" (user request), so it must count
    // towards "n of m packed" AND be drawable — a meal is not in the closet,
    // so the tick registers the ghost the checklist reads its category, weight
    // and glyph from, exactly as ticking a row by hand does.
    const pack = await page.evaluate(() => ({
      checklist: JSON.parse(localStorage.getItem('td_gear_checklist') || '{}'),
      ghosts: JSON.parse(localStorage.getItem('td_gear_packed_missing') || '{}'),
    }));
    expect(pack.checklist[name], 'the meal is in the checklist, packed').toBe(true);
    expect(pack.ghosts[name], 'and carried by a placeholder, so the ticked row is drawn')
      .toBeTruthy();
    expect(pack.ghosts[name] && pack.ghosts[name].src,
      'the placeholder still names the plan as its author').toBe('plan');

    // The row states the fact now, as a PRESSED toggle — not a dead disabled
    // button: a mis-tap must be one click back (user request), and the 🎒 names
    // the surface it writes.
    const packBtn = row.locator('[data-hnp-pack]');
    await expect(packBtn).toHaveText(/In pack/);
    await expect(packBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(packBtn).not.toBeDisabled();
    await expect(packBtn).toHaveClass(/is-packed/);
    await expect(packBtn).toContainText('🎒');

    // …and the second click takes the row back out through the same bridge.
    await packBtn.click();
    const afterRemove = await page.evaluate(() => JSON.parse(localStorage.getItem('td_gear_checklist') || '{}'));
    expect(afterRemove[name], 'the second click removes the row from the checklist').toBeUndefined();
    await expect(packBtn).toHaveText(/Add to pack/);
    await expect(packBtn).not.toHaveClass(/is-packed/);

    // …and the ROW is the only way a meal reaches the checklist by hand now: the
    // footer's bulk "Add to gear list" was removed (user request: "remove the
    // Add to gear list button as we already have the mark all packed"), so this
    // press is the whole journey back in.
    await packBtn.click();
    const afterReAdd = await page.evaluate(() => JSON.parse(localStorage.getItem('td_gear_checklist') || '{}'));
    expect(afterReAdd[name], 'the row puts the picked meal back, packed again').toBe(true);
    await expect(packBtn).toHaveText(/In pack/);
  });

  test('Mark all packed puts the day\u2019s picks on the list, ticked, as complete rows', async ({ page }) => {
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    await openPanelOnTrip(page);

    // The footer's bulk press is the drawn version of ticking every row (user
    // request: "same with this button"). Two defects lived here, and both are
    // only visible in STORAGE — a panel that paints "packed" over an empty
    // checklist looks identical to one that packed it: the press ticked only
    // what was already listed (a pick nobody had synchronised stayed out), and
    // the placeholder it stored for a plan meal weighed 0 g, was filed under
    // Essentials and wore the category glyph, while the row's own 🎒 stored the
    // meal's weight, filing and emoji.
    const names = await page.evaluate(() => {
      // Empty the pack: the picks are then NOT on the list, which is the state
      // the bulk press has to fix. AUTO keeps the derived consumable rows in its
      // subject, so the press stays enabled with nothing on the checklist.
      ['td_gear_checklist', 'td_gear_plan_rows', 'td_gear_packed_missing']
        .forEach((k) => localStorage.removeItem(k));
      window.dispatchEvent(new CustomEvent('td:gear-closet-changed'));
      // The names the checklist is keyed by: the meal's own title (the row's
      // text carries its weight too), not the ids the selection map holds.
      return Array.from(document.querySelectorAll('.hnp-row--pick'))
        .map((el) => {
          const main = el.querySelector('.hnp-row-main');
          return main ? String(main.getAttribute('title') || '').trim() : '';
        })
        .filter(Boolean);
    });
    expect(names.length, 'the trip has a picked meal to hand over').toBeGreaterThan(0);

    const packAll = page.locator('[data-hnp-gear-pack-all]');
    await expect(packAll, 'the bulk press is offered with the derived rows to pack')
      .toBeEnabled();
    await packAll.click();

    const written = await page.evaluate(() => ({
      checklist: JSON.parse(localStorage.getItem('td_gear_checklist') || '{}'),
      ghosts: JSON.parse(localStorage.getItem('td_gear_packed_missing') || '{}'),
    }));
    for (const name of names) {
      expect(written.checklist[name], 'the press lists and ticks ' + name).toBe(true);
      const ghost = written.ghosts[name];
      expect(ghost, 'and stores the row the checked item is drawn from: ' + name).toBeTruthy();
      expect(Number(ghost && ghost.wt), 'which weighs the meal, not 0 g: ' + name)
        .toBeGreaterThan(0);
      expect(ghost && ghost.cat, 'and is filed where the meal belongs: ' + name)
        .not.toBe('Essentials');
      expect(ghost && ghost.icon, 'wearing the meal\u2019s own glyph: ' + name).toBeTruthy();
      expect(ghost && ghost.src, 'and naming the plan as its author: ' + name).toBe('plan');
    }
    // The row states the fact afterwards, so the press is visible without
    // reopening the list.
    await expect(page.locator('[data-hnp-gear-pack-all]'), 'and there is nothing left to pack')
      .toBeDisabled();
  });

  test('the pack verdict for the plan’s derived rows paints, and its chip flips the mode', async ({ page }) => {
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    await openPanelOnTrip(page);

    // The second SECTION of the picks card states the pack's verdict for Water
    // Carry / Food Rations / Electrolyte Tabs — one card, two sections (user:
    // consolidate the sync with "On this trip" and treat the rows uniformly),
    // so every consumable is an `.hnp-row--pack` like the meal rows above it.
    // The verdict used to read `window.GearPackCore` — a global nothing
    // publishes — so it never painted; this is the surface that proves the
    // bridge reaches it.
    const strip = page.locator('.hnp-card--chosen [data-hnp-sec="pack"]');
    await expect(strip, 'the verdict is on the picks card').toBeVisible();
    await expect(strip).toContainText('Carried with the pack');
    await expect(strip.locator('.hnp-row--pack').first()).toContainText('Water Carry');
    // The switch is NOT in the section, and no longer on the picks card either:
    // it leads the sheet footer's state line (user request: "the pack sync …
    // should be the first one"), where it governs the footer's counts as well as
    // the rows above it. One copy, in the one place that answers for the strip.
    const chip = page.locator('.rail-sheet-foot .hnp-gf-mode [data-hnp-pack-mode]');
    await expect(chip, 'the switch leads the footer’s state line').toHaveText('AUTO');
    await expect(strip.locator('.hnp-pack-chip'), 'with no second copy in the section').toHaveCount(0);
    await expect(page.locator('.hnp-card--chosen [data-hnp-pack-mode]'),
      'and none on the picks card it governs').toHaveCount(0);
    // Each row states its own place in the pack (the pack's answer per row),
    // and AUTO keeps the steppers: the mode decides who writes the checklist,
    // not who decides how much water to carry (user request: "even pack sync
    // AUTO allow the user to increase or decrease").
    await expect(strip.locator('.hnp-row--pack [data-hnp-pack-row]').first(),
      'every carried row states whether it is in the pack').toHaveCount(1);
    await expect(strip.locator('.hnp-row--pack [data-hnp-adj-dir]').first(),
      'AUTO hands the rows their steppers too').toBeVisible();

    // It is a CONTROL (user request: it was a label that could not switch
    // anything). It flips the mode through the pack's own seam and persists the
    // choice on the owner's key — not a second copy of the state.
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    await chip.click();
    await expect(chip).toHaveText('MANUAL');
    await expect(chip).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => localStorage.getItem('htfp_pack_mode')),
      'the choice is persisted on GearPackCore\u2019s own key').toBe('MANUAL');
    // …and the rows follow it: MANUAL is the user's own list, so they gain the
    // −/+ the plan's amounts do not need.
    await expect(strip.locator('[data-hnp-adj]').first(), 'MANUAL hands the rows their steppers').toBeVisible();

    // …and AUTO covers the MEALS too (user: "if AUTO we add them to the gear
    // pack automatically as well"): switching it back on writes the picks.
    await chip.click();
    await expect(chip).toHaveText('AUTO');
    const packedNames = await page.evaluate(() =>
      Object.keys(JSON.parse(localStorage.getItem('td_gear_checklist') || '{}')));
    expect(packedNames.some((n) => /Overnight oats/.test(n)),
      'the meal picked for this trip is in the checklist (got ' + JSON.stringify(packedNames) + ')').toBe(true);
  });

  test('the plan scopes to cold-soak or hot, and each row says which', async ({ page }) => {
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    await openPanel(page);

    const fuel = page.locator('.hnp-seg--fuel');
    await expect(fuel).toBeVisible();
    await expect(fuel.locator('[data-hnp-fuel="any"]')).toHaveAttribute('aria-pressed', 'true');

    // The row chip is the fact the filter filters on, so it is on every row and
    // says the mode in words (not a tint alone).
    const chipTexts = await page.locator('.hnp-card--plan .hnp-idea-cook').allTextContents();
    expect(chipTexts.length).toBeGreaterThan(0);
    // The row states the MEAL's kind (Hot / Cold); the filter above states the
    // trip's scope (Stove / No stove). Two facts, two words.
    for (const txt of chipTexts) expect(txt).toMatch(/Cold|Hot/);

    await fuel.locator('[data-hnp-fuel="cold"]').click();
    await expect(fuel.locator('[data-hnp-fuel="cold"]')).toHaveAttribute('aria-pressed', 'true');
    // A cold-soak trip can carry no stove, so no hot row may survive the scope.
    await expect(page.locator('.hnp-card--plan .hnp-idea-cook.is-hot')).toHaveCount(0);
    const coldRows = await page.locator('.hnp-card--plan .hnp-idea[data-hnp-meal-row]').count();
    expect(coldRows).toBe(await page.locator('.hnp-card--plan .hnp-idea-cook.is-cold').count());

    await fuel.locator('[data-hnp-fuel="hot"]').click();
    await expect(page.locator('.hnp-card--plan .hnp-idea-cook.is-cold')).toHaveCount(0);

    await fuel.locator('[data-hnp-fuel="any"]').click();
    const allRows = await page.locator('.hnp-card--plan .hnp-idea[data-hnp-meal-row]').count();
    expect(allRows, 'Any brings the other mode back').toBeGreaterThanOrEqual(coldRows);
  });

  test('Auto-fill adds the best meal for every meal time, once', async ({ page }) => {
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    await openPanel(page);

    const fill = page.locator('.hnp-card--chosen .hnp-plan-bar [data-hnp-autofill]');
    await expect(fill).toBeVisible();
    await expect(fill).toBeEnabled();
    const picks = page.locator('.hnp-card--chosen .hnp-row--pick');
    const before = await picks.count();

    await fill.click();
    await expect.poll(async () => picks.count(), { timeout: 5000 }).toBeGreaterThan(before);
    const after = await picks.count();
    // Every added row is a real pick, so the Meals stage counts them.
    await expect(page.locator('#hnp-tabbtn-plan .hnp-jstep-meta')).toBeVisible();

    // A second tap must not double the trip something it already has.
    await page.waitForTimeout(500);
    await fill.click();
    await expect(picks).toHaveCount(after);
  });

  test('the plan can be searched and sorted without leaving the tab', async ({ page }) => {
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    await openPanel(page);

    const search = page.locator('.hnp-plan-search');
    await expect(search).toBeVisible();
    await search.fill('zzzz');
    await expect(page.locator('.hnp-card--plan')).toContainText('No meals match this search.');
    await search.fill('');
    await expect(page.locator('.hnp-card--plan .hnp-idea').first()).toBeVisible();

    // The tag-filter chips are GONE: the toolbar offers the search and the
    // sort, and no row of quality filters above them. The traits ride on each
    // ROW instead (`data-hnp-meal-trait`), which is why this selector can stay
    // empty while the facts are still on screen.
    await expect(page.locator('.hnp-plan-tags')).toHaveCount(0);
    await expect(page.locator('[data-hnp-plan-tag]')).toHaveCount(0);

    // …and the one box matches them: every row left after searching a tag is a
    // row that carries it. The traits are NOT on the row any more (their pills
    // were retired); the pane is the one surface that lists them, so the check
    // opens the first result and reads its chip there.
    await search.fill('freeze-dried');
    const rows = page.locator('.hnp-card--plan .hnp-idea');
    await expect(rows.first()).toBeVisible();
    const rowCount = await rows.count();
    expect(rowCount, 'the query narrows the plan to the tagged meals').toBeGreaterThan(0);
    await expect(page.locator('.hnp-card--plan [data-hnp-meal-trait="freeze-dried"]'),
      'and no row repeats the trait as a pill').toHaveCount(0);
    await rows.first().locator('[data-hnp-select]').click();
    const traitChip = page.locator('#shell-inspector [data-hnp-meal-trait="freeze-dried"]');
    await expect(traitChip, 'the pane the row opens names the trait it matched').toBeVisible();
    await page.locator('#shell-inspector .insp-subpanel-close').click();
    await search.fill('');

    await page.locator('.hnp-plan-sort').selectOption('name');
    await expect(page.locator('.hnp-plan-sort')).toHaveValue('name');
    // The weight axis lives where a packer looks for it: a sort option.
    await page.locator('.hnp-plan-sort').selectOption('lightest');
    await expect(page.locator('.hnp-plan-sort')).toHaveValue('lightest');
    // "Add best" stays the planner's recommendation, not the alphabetical first.
    await expect(page.locator('.hnp-slot-add').first()).toBeVisible();

    // On a phone the three controls WRAP; the query never becomes a sliver.
    // The glyph lives inside the field's own box, so it costs the input a few
    // pixels of width — measure that it still has room to be typed into.
    await page.setViewportSize({ width: 375, height: 800 });
    await page.waitForTimeout(300);
    const row = await page.evaluate(() => {
      const el = document.querySelector('.hnp-plan-row');
      const field = document.querySelector('.hnp-plan-search-wrap');
      const input = document.querySelector('.hnp-plan-search');
      return {
        overflow: el.scrollWidth - el.clientWidth,
        fieldW: Math.round(field.getBoundingClientRect().width),
        inputW: Math.round(input.getBoundingClientRect().width),
      };
    });
    expect(row.overflow, 'nothing runs off the card').toBeLessThanOrEqual(1);
    expect(row.inputW, 'the query keeps a usable width').toBeGreaterThanOrEqual(100);
  });

  test('the plan mode filters the offered meals, and its empty state offers the way back', async ({ page }) => {
    // An EMPTY own-library: "My meals only" then admits nothing, which is the
    // state the control used to hide behind a live search query.
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: [] });
    await openPanel(page);

    const plan = page.locator('.hnp-card--plan');
    const mode = page.locator('.hnp-plan-mode');
    await expect(plan.locator('.hnp-idea').first()).toBeVisible();

    await mode.selectOption('myMealsOnly');
    await expect(plan.locator('.hnp-idea')).toHaveCount(0);
    // Scoped to the plan LIST: the library section below is a different empty
    // state (this seed has no meals of its own at all).
    await expect(plan.locator('[data-hnp-plan-body] .hnp-empty--cta'))
      .toContainText('None of your own meals are in this plan yet');
    // The control wears its own state, so a filter left on is visible without
    // opening the select: lit dot + accent border on the wrapper.
    await expect(page.locator('.hnp-plan-mode-wrap')).toHaveClass(/is-filtered/);

    // One tap out of the filter, and the toolbar stops claiming the old mode.
    await plan.locator('[data-hnp-mode-reset]').click();
    await expect(plan.locator('.hnp-idea').first()).toBeVisible();
    await expect(mode).toHaveValue('blend');
    await expect(page.locator('.hnp-plan-mode-wrap')).not.toHaveClass(/is-filtered/);

    // Recommendations-only still offers the bundled ideas, with no search typed.
    await mode.selectOption('recommendations');
    await expect(plan.locator('.hnp-idea').first()).toBeVisible();
  });

  test('a planner that fails leaves the trip\u2019s meals and the clear action reachable', async ({ page }) => {
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => !!(window._sharedPanel && window.globalShellMode && window.MealPlanner),
      null,
      { timeout: 20_000 },
    );
    // The planner is here but THROWS on this trip's inputs — the case where
    // the engine's output is missing while the user's own picks are not.
    await page.evaluate(() => {
      const real = window.MealPlanner;
      window.MealPlanner = {
        deriveMealPlan() { throw new Error('e2e: planner exploded'); },
        mealText(meal, locale, kind) { return real.mealText(meal, locale, kind); },
      };
    });
    await dismissOverlays(page);
    // Same door the rail offers: the tab lands on the pack's compact card, and
    // the card's "Open the meal planner" mounts the panel that must survive the
    // thrown planner.
    await openPlanner(page);
    await page.waitForTimeout(600);

    // The failure is stated once, in the plan tab. The sentence names what could
    // not be built (a preview of this scenario) rather than the plan, because
    // the picks below it ARE the plan's list.
    await expect(page.locator('#hnp-tab-plan')).toContainText(/Could not build/);

    // The trip's PICKS are the user's own state: the card is still there with
    // the pick, and the action that clears it.
    const chosen = page.locator('.hnp-card--chosen');
    await expect(chosen).toBeVisible();
    await expect(chosen.locator('.hnp-row--pick')).toHaveCount(1);
    await expect(chosen.locator('[data-hnp-clear]')).toBeVisible();
    // Without a plan there is no target, so no coverage bar and no "covers
    // the day" claim.
    await expect(chosen.locator('.hnp-coverage-block')).toHaveCount(0);
    await expect(chosen).not.toContainText('covers the day');

    // And it still works: ask first, then clear.
    await chosen.locator('[data-hnp-clear]').click();
    await expect(page.locator('#gconfirm-overlay')).toBeVisible();
    await page.locator('#gconfirm-cancel-btn').click();
    await expect(page.locator('#gconfirm-overlay')).toHaveCount(0);
    await expect(chosen.locator('.hnp-row--pick')).toHaveCount(1);

    await chosen.locator('[data-hnp-clear]').click();
    await page.locator('#gconfirm-confirm-btn').click();
    await expect(chosen.locator('.hnp-row--pick')).toHaveCount(0);
  });

  test('the Add meal dialog is a labelled form, not a stack of boxes', async ({ page }) => {
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    await openPanel(page);
    await page.locator('.hnp-hero-actions [data-hnp-add-meal]').click();
    const form = page.locator('form.hnp-form');
    await expect(form).toBeVisible();
    const look = await form.evaluate((el) => {
      const cs = (node) => getComputedStyle(node);
      const label = el.querySelector('.hnp-field > span');
      const input = el.querySelector('.hnp-field input');
      const row = el.querySelector('.hnp-field-row');
      const acts = el.querySelector('.hnp-form-acts');
      return {
        labelTransform: cs(label).textTransform,
        labelSize: parseFloat(cs(label).fontSize),
        inputPadding: cs(input).paddingTop,
        rowBg: cs(row).backgroundColor,
        actsBorder: cs(acts).borderTopWidth,
      };
    });
    expect(look.labelTransform).toBe('uppercase');
    expect(look.labelSize).toBeLessThanOrEqual(10);
    expect(look.inputPadding).toBe('9px');
    expect(look.rowBg).not.toBe('rgba(0, 0, 0, 0)');
    expect(look.actsBorder).toBe('1px');

    // The preview follows the typed meal, and an icon shortcut fills the field.
    await expect(page.locator('#hnp-m-preview-name')).toHaveText('Untitled meal');
    await page.fill('#hnp-m-name', 'Chia pudding');
    await page.fill('#hnp-m-kcal', '380');
    await expect(page.locator('#hnp-m-preview-name')).toHaveText('Chia pudding');
    await expect(page.locator('#hnp-m-preview-kcal')).toHaveText('380 kcal');
    // Both per-serving numbers in the one chip, so the preview answers "how big"
    // without looking back at the fields.
    await page.fill('#hnp-m-grams', '120');
    await expect(page.locator('#hnp-m-preview-kcal')).toHaveText('380 kcal · 120 g');
    // The icon is a picker, not a text box: six 40px quick tiles plus ONE
    // disclosure for the wall, and the value rides in a hidden field the tiles
    // drive (user request: a popover instead of a wall of tiles in the form).
    await expect(page.locator('.hnp-icon-quick .hnp-icon-pick')).toHaveCount(6);
    await expect(page.locator('[data-hnp-icon-pop]'), 'the wall starts closed').toBeHidden();
    const tile = await page.locator('.hnp-icon-quick .hnp-icon-pick').first().boundingBox();
    expect(Math.round(tile.width)).toBe(40);
    expect(Math.round(tile.height)).toBe(40);
    const tileRows = await page.evaluate(() => new Set([...document.querySelectorAll('.hnp-icon-quick .hnp-icon-pick')]
      .map((n) => Math.round(n.getBoundingClientRect().top))).size);
    expect(tileRows, 'the six quick tiles share one row at desktop width').toBe(1);
    // The wall is one press away and holds the rest of the catalogue.
    await page.locator('[data-hnp-icon-open]').click();
    await expect(page.locator('[data-hnp-icon-pop]')).toBeVisible();
    await expect(page.locator('[data-hnp-icon-open]')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('[data-hnp-icon-pop] .hnp-icon-pick'),
      'the popover carries a real choice of glyphs').toHaveCount(58);
    await page.locator('[data-hnp-icon-pop] [data-hnp-icon-pick="🥑"]').click();
    await expect(page.locator('#hnp-m-icon'), 'a pick from the wall lands in the field').toHaveValue('🥑');
    await expect(page.locator('[data-hnp-icon-pop]'), 'and closes the wall').toBeHidden();
    await page.locator('[data-hnp-icon-open]').click();
    await page.locator('[data-hnp-icon-open]').click();
    await expect(page.locator('[data-hnp-icon-pop]'), 'the button toggles it shut again').toBeHidden();
    await expect(page.locator('#hnp-m-icon')).toHaveAttribute('type', 'hidden');
    await expect(page.locator('.hnp-field--icon')).toHaveCount(0);
    // The pills carry their glyph: When and Type are read at a glance.
    await expect(page.locator('label[for="hnp-m-slot-dinner"]')).toContainText('🍲');
    await expect(page.locator('label[for="hnp-m-kind-hot"]')).toContainText('🔥');
    await page.locator('[data-hnp-icon-pick="🥣"]').click();
    await expect(page.locator('#hnp-m-icon')).toHaveValue('🥣');
    await expect(page.locator('#hnp-m-preview')).toHaveText('🥣');
    await expect(page.locator('[data-hnp-icon-pick="🥣"]')).toHaveAttribute('aria-pressed', 'true');
    // Slot and kind are PILL PICKERS over real radios: a three-way choice you
    // can see, not a select that hides its options behind a platform menu.
    await expect(page.locator('.hnp-pick input[name="hnp-m-slot"]')).toHaveCount(3);
    await expect(page.locator('.hnp-pick input[name="hnp-m-kind"]')).toHaveCount(2);
    await page.locator('label[for="hnp-m-slot-dinner"]').click();
    await expect(page.locator('#hnp-m-slot-dinner')).toBeChecked();
    await expect(page.locator('#hnp-m-preview-meta')).toContainText('Dinner');
    // The radio behind the pill is CLIPPED to a 1px box, not a 100%-wide input
    // (the shared `.hnp-field input` rule would do that at equal specificity).
    const radioBox = await page.locator('#hnp-m-slot-dinner').boundingBox();
    expect(Math.round(radioBox.width)).toBeLessThanOrEqual(1);
    // The recipe is optional depth: collapsed while creating…
    await expect(page.locator('details.hnp-recipe')).toHaveJSProperty('open', false);
    await page.locator('details.hnp-recipe > summary').click();
    await expect(page.locator('details.hnp-recipe')).toHaveJSProperty('open', true);
    await expect(page.locator('#hnp-m-ing')).toBeVisible();
    // The number fields state their unit, and the preview is tinted like the
    // hero (a plain box would mean the overlay missed these rules).
    const units = await page.evaluate(() => ({
      unit: document.querySelector('.hnp-input-unit').textContent,
      previewBg: getComputedStyle(document.querySelector('.hnp-meal-head')).backgroundImage,
    }));
    expect(units.unit.toLowerCase()).toBe('kcal');
    expect(units.previewBg).toContain('gradient');

    // The eight 40px tiles must WRAP on a phone, not run off the dialog.
    await page.setViewportSize({ width: 320, height: 800 });
    const fit = await page.evaluate(() => {
      const form = document.querySelector('form.hnp-form');
      const picks = document.querySelector('.hnp-icon-quick');
      return {
        form: form.scrollWidth - form.clientWidth,
        picks: picks.scrollWidth - picks.clientWidth,
      };
    });
    expect(fit.form, 'the form fits 320px').toBeLessThanOrEqual(1);
    expect(fit.picks, 'the icon grid wraps instead of overflowing').toBeLessThanOrEqual(1);
  });

  test('a meal with no recipe says so and offers the edit that fixes it', async ({ page }) => {
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    await openPanel(page);

    // A meal typed into the Add dialog has no ingredients or method. That used
    // to be a sentence and nothing else — the only route to fixing it was the
    // ⋯ menu of the list row behind the overlay.
    await page.locator('.hnp-hero-actions [data-hnp-add-meal]').click();
    await page.fill('#hnp-m-name', 'Chia pudding');
    await page.fill('#hnp-m-kcal', '380');
    await page.fill('#hnp-m-grams', '120');
    await page.locator('form.hnp-form .hnp-form-acts button[type="submit"]').click();
    await expect(page.locator('form.hnp-form')).toHaveCount(0);

    const row = page.locator('.hnp-card--plan [data-hnp-meal-row]', { hasText: 'Chia pudding' }).first();
    await expect(row).toBeVisible();
    await row.locator('[data-hnp-select]').click();
    const overlay = page.locator('#shell-inspector .insp-subpanel-overlay[data-subpanel="hnp-detail"]');
    await expect(overlay).toBeVisible();
    const empty = overlay.locator('.hnp-details-block--empty');
    await expect(empty).toContainText('No ingredients or method yet');
    const fix = empty.locator('[data-hnp-edit]');
    await expect(fix).toHaveText(/Add ingredients & method/);

    // The button is wired through the shell overlay's forwarding listener, so a
    // click here must reach the panel's own edit action (a dead overlay button
    // is exactly what the forwarding exists to prevent).
    await fix.click();
    await expect(page.locator('#hnp-m-name')).toBeVisible();
    await expect(page.locator('#hnp-m-name')).toHaveValue('Chia pudding');
    await page.locator('[data-hnp-form-cancel="1"]').click();
  });

  test('the meal pane keeps three controls and the shopping list ticks off from the row', async ({ page }) => {
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    await openPanel(page);

    // ── The meal pane: the secondary actions live in ONE ⋯ menu ──────────
    await page.locator('.hnp-card--chosen [data-hnp-select]').first().click();
    const overlay = page.locator('#shell-inspector .insp-subpanel-overlay[data-subpanel="hnp-detail"]');
    await expect(overlay).toBeVisible();

    const footer = await overlay.evaluate((el) => {
      // The footer is ONE row now (`.hnp-details-acts-row--main`); its parent
      // only wraps it, so the controls are the row's children.
      const acts = el.querySelector('.hnp-details-acts-row--main') || el.querySelector('.hnp-details-acts');
      const visible = acts ? [...acts.children].filter((n) => n.offsetParent !== null) : [];
      const boxes = visible.map((n) => n.getBoundingClientRect());
      return {
        buttons: acts ? acts.querySelectorAll('button').length : 0,
        // The VISIBLE controls: Pin, the primary action and the ⋯ toggle. The
        // menu items exist in the DOM but live inside a hidden list.
        visible: visible.length,
        // Their tops: ONE row means the three controls share a line.
        topSpread: visible.length
          ? Math.max(...boxes.map((b) => b.top)) - Math.min(...boxes.map((b) => b.top))
          : -1,
        // Their lefts: the row reads left-to-right in the order the buttons
        // act — pin, the forward action, then the disclosure LAST. The ⋯
        // button lives inside a wrapper span, so the wrapper is what carries
        // the mark.
        order: visible.map((n) => (
          (n.hasAttribute('data-hnp-more-toggle') || n.querySelector('[data-hnp-more-toggle]')) ? 'more'
            : n.hasAttribute('data-hnp-add') ? 'add'
              : n.hasAttribute('data-hnp-fav') ? 'fav' : 'other'
        )),
        menuHidden: !!(el.querySelector('[data-hnp-more-list]') || {}).hidden,
        expanded: el.querySelector('[data-hnp-more-toggle]').getAttribute('aria-expanded'),
      };
    });
    expect(footer.buttons, 'the footer holds the visible controls plus the menu').toBeGreaterThan(3);
    expect(footer.visible, 'only three controls are on screen at once').toBe(3);
    expect(footer.topSpread, 'the three controls share ONE row').toBeLessThanOrEqual(2);
    expect(footer.order, 'the disclosure is LAST: pin, forward action, then ⋯')
      .toEqual(['fav', 'add', 'more']);
    expect(footer.menuHidden, 'the menu starts closed').toBe(true);
    expect(footer.expanded).toBe('false');

    await overlay.locator('[data-hnp-more-toggle]').click();
    await expect(overlay.locator('[data-hnp-more-list]'), '⋯ opens the menu').toBeVisible();
    await expect(overlay.locator('[data-hnp-more-toggle]')).toHaveAttribute('aria-expanded', 'true');
    const items = await overlay.locator('[data-hnp-more-list] .hnp-menu-item').allTextContents();
    // The library's own actions, and NO pack row: this pane is on the DASHBOARD,
    // and the pack is a trip's surface (user request: "hide anything to do with
    // the gear manager if we are in the dashboard mode").
    expect(items.map((s) => s.trim())).toEqual(['⧉ Duplicate', '✏️ Edit', '🗑️ Delete']);

    // A menu item acts and the menu closes behind it.
    await overlay.locator('[data-hnp-dup]').click();
    await expect(overlay.locator('[data-hnp-more-list]'), 'the menu closes after an action').toBeHidden();
    await expect(overlay.locator('[data-hnp-more-toggle]')).toHaveAttribute('aria-expanded', 'false');
    // The overlay's backdrop owns the pointer until the pane is closed.
    await overlay.locator('.insp-subpanel-close').click();
    await expect(overlay).toHaveCount(0);
    // The copy joined the plan's own list — the one place meals live now.
    const ownRows = page.locator('#hnp-tab-plan [data-hnp-meal-row] .hnp-idea-own');
    expect(await ownRows.count(), 'the duplicate is a third row of your own meals').toBe(3);

    // ── The shopping list: the ITEM is the tick target ────────────────────
    await page.locator('#hnp-tabbtn-shop').click();
    await expect(page.locator('#hnp-tab-shop .hnp-card--shop')).toBeVisible();
    // The list's measure is the SHOP HERO's line now (user request: the card's
    // progress row moved up), and the hero is a sibling of the tabpanel.
    await expect(page.locator('.hnp [data-hnp-hero-tab="shop"] .hnp-shop-cart'),
      'the list states its progress').toBeVisible();

    const shop = page.locator('#hnp-tab-shop .hnp-card--shop');
    const first = shop.locator('[data-hnp-shop-col="buy"] .hnp-shop-main').first();
    await expect(first).toHaveAttribute('aria-pressed', 'false');
    const name = (await first.locator('.hnp-row-name').innerText()).split('\n')[0].trim();
    // Both columns are open beside each other: the tick moves the row across
    // instead of switching which half of the list is on screen.
    await expect(shop.locator('[data-hnp-shop-col="buy"]')).toBeVisible();
    await expect(shop.locator('[data-hnp-shop-col="have"]')).toBeVisible();
    await first.click();
    // Ticking a row IS owning it: there is no separate bought state, so the row
    // leaves "To buy" and joins "I have it" — one row, one home.
    await expect(shop.locator('[data-hnp-shop-col="buy"] .hnp-row', { hasText: name }),
      'the ticked item leaves the buy column').toHaveCount(0);
    await expect(shop.locator('[data-hnp-shop-col="have"] .hnp-shop-col-n'),
      'the shelf column counts it').toHaveText('1');
    // The hero states the basket ONCE: the bar, with the sentence above it. No
    // "1 / 2 in your basket" figure beside the track (user request: it repeated
    // the sub-line), so the bar's own value is what reports the ratio — and the
    // ratio is read from its own sentence, not hard-coded: the list's length is
    // whatever the meals in it need (this test has duplicated one).
    const track = page.locator('.hnp [data-hnp-hero-tab="shop"] .hnp-hero-track');
    const basket = await track.getAttribute('aria-label');
    const parts = /(\d+) of (\d+)/.exec(basket || '');
    expect(parts, 'the bar states the basket as a sentence (got "' + basket + '")').toBeTruthy();
    expect(Number(parts[1]), 'the tick is counted').toBe(1);
    await expect(track).toHaveAttribute('aria-valuenow',
      String(Math.round((Number(parts[1]) / Number(parts[2])) * 100)));
    await expect(shop.locator('[data-hnp-shop-col="have"] .hnp-row', { hasText: name }),
      'and it is on the “I have it” list').toHaveCount(1);
  });

  test('the pantry answers “can I make this?” on the plan row', async ({ page }) => {
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    await openPanel(page);

    // The own breakfast has two ingredient lines (oats, almonds) and an empty
    // shelf, so the row asks for both — before opening any other tab. The count
    // rides the 🛒 badge (`title`) and the row button's accessible name; the chip
    // that used to repeat it on the facts line was removed (user request).
    const row = page.locator('#hnp-tab-plan [data-hnp-meal-row="u_layout_1"]');
    await expect(row).toBeVisible();
    const cart = row.locator('.hnp-idea-cart');
    await expect(cart).toHaveAttribute('title', '2 to buy');
    await expect(row.locator('[data-hnp-select]')).toHaveAttribute('aria-label', /2 to buy/);

    // Mark one line as already owned in the Shopping tab…
    await page.locator('#hnp-tabbtn-shop').click();
    const oats = page.locator('#hnp-tab-shop .hnp-row', { hasText: 'Rolled oats' }).first();
    // The row itself is also a tick target, so aim at the labelled pill.
    await oats.locator('.hnp-row-acts [data-hnp-own]').click();
    await expect(page.locator('#hnp-tab-shop [data-hnp-shop-col="have"] .hnp-shop-col-n'),
      'the item moves to “I have it”').toHaveText('1');

    // …and the plan row counts one fewer, without a reload: the badge and the
    // list are the same arithmetic.
    await page.locator('#hnp-tabbtn-plan').click();
    await expect(cart).toHaveAttribute('title', '1 to buy');

    // The count is a FACT, not a door: it is stated by the badge's tooltip and
    // the row's accessible name, so there is no control on the row to press and
    // no jump into the Shopping tab.
    await expect(row.locator('.hnp-idea-pantry'), 'no chip on the row').toHaveCount(0);

    // Owning the last line RETIRES the count. A ready row has nothing left to
    // buy, so readiness is the row's own 🛒 badge, and the words survive in the
    // row's accessible name.
    await page.locator('#hnp-tabbtn-shop').click();
    const almonds = page.locator('#hnp-tab-shop .hnp-row', { hasText: 'Almonds' }).first();
    await almonds.locator('.hnp-row-acts [data-hnp-own]').click();
    await page.locator('#hnp-tabbtn-plan').click();
    await expect(cart).toHaveClass(/is-ready/);
    await expect(row.locator('[data-hnp-select]')).toHaveAttribute('aria-label', /All in your cupboard/);

    // The state is the trip's, so it survives a repaint of the list (search).
    await page.locator('.hnp-plan-search').fill('overnight');
    await expect(page.locator('#hnp-tab-plan [data-hnp-meal-row="u_layout_1"] .hnp-idea-cart'))
      .toHaveClass(/is-ready/);
    await page.locator('.hnp-plan-search').fill('');
  });

  test('the hero ⋯ is the way back from a hidden meal, and the door to the files', async ({ page }) => {
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    await openPanel(page);
    const hero = page.locator('.hnp-hero[data-hnp-hero-tab="plan"] .hnp-hero-actions');

    // Hide one RECOMMENDATION from its row menu — that is the one-way door the
    // hero's reset exists to open (an owned meal has Duplicate/Edit instead).
    const row = page.locator('#hnp-tab-plan [data-hnp-meal-row]')
      .filter({ has: page.locator('.hnp-row-wand') }).first();
    await row.locator('.hnp-more-toggle').click();
    await row.locator('[data-hnp-dismiss]').click();
    await expect(page.locator('.hnp-hidden-note')).toBeVisible();

    await hero.locator('.hnp-more-toggle').click();
    const reset = page.locator('.hnp-hero-actions [data-hnp-restore-hidden]');
    await expect(reset).toHaveText(/Reset hidden recommendations \(1\)/);
    await reset.click();
    await expect(page.locator('.hnp-hidden-note')).toHaveCount(0);

    // Import goes through the ONE file input at the panel root — outside both
    // tabpanels — and it really opens the chooser from a hero menu whose card
    // is not the card the input used to live in.
    await hero.locator('.hnp-more-toggle').click();
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.locator('.hnp-hero-actions [data-hnp-import-meals]').click(),
    ]);
    expect(chooser).toBeTruthy();

    // The printable list is a print window (no PDF library): grouped by aisle,
    // a box per line, and the browser's own print dialog is what turns it into
    // a PDF. Print is the SHOPPING hero's own action — the shopping list is the
    // file it writes, and the CSV export stayed behind the list's ⋯ — so the
    // door is the tab that owns it. (The hero's button used to run the CSV
    // export under the print label, which is why this only ever worked from the
    // card's menu.)
    // The print door is the PLAN hero's ⋯ item now — "Print this trip's list
    // (carried + to buy)": one sheet for both halves of the trip, behind the
    // menu beside the surface it belongs to (it needs a pack to print, so the
    // dashboard never offers it).
    // It needs a pack, so it renders only on a TRIP surface (the dashboard menu
    // stops at the exports) — this half opens the surface that has one.
    await openPanelOnTrip(page);
    const planHero = page.locator('.hnp-hero[data-hnp-hero-tab="plan"]');
    await planHero.locator('.hnp-more-toggle').click();
    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      planHero.locator('[data-hnp-export-trip-list-pdf]').click(),
    ]);
    await popup.waitForLoadState('domcontentloaded');
    // ONE sheet for both halves of the trip: the meals it carries first, then
    // the list still to buy — so the h1 names the trip, not just the shop.
    await expect(popup.locator('h1')).toHaveText('This trip’s list');
    await expect(popup.locator('h2').first()).toHaveText('Meals carried');
    const printed = await popup.evaluate(() => ({
      items: [...document.querySelectorAll('li .item')].map((n) => n.textContent.trim()),
      boxes: [...document.querySelectorAll('li .box')].map((n) => n.textContent.trim()),
      sections: [...document.querySelectorAll('h2')].map((n) => n.textContent.trim()),
    }));
    // The two picked lines are both dry goods and appear under their aisle…
    expect(printed.sections).toContain('Dry goods');
    expect(printed.items).toEqual(expect.arrayContaining(['Rolled oats', 'Almonds']));
    // …and every line is a box to tick on paper, packed rows included.
    expect(printed.boxes.length).toBe(printed.items.length);
    expect(printed.boxes.every((b) => b === '☐' || b === '☑')).toBe(true);
  });

  test('an English session renders English meal names (and Spanish stays Spanish)', async ({ page }) => {
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    await openPanel(page);

    // The name element also carries the row's origin marker — the ✨ wand for a
    // suggestion, the word "Mine" for your own — so read the meal's own text and
    // not the whole element's string.
    const en = await page.evaluate(() => ({
      title: document.querySelector('.hnp-hero-title').textContent,
      ideas: [...document.querySelectorAll('.hnp-idea-name')].map(
        (el) => el.textContent.replace(/✨|Recommended|Mine/g, '').trim()),
    }));
    expect(en.title).toBe('Hydration & Nutrition');
    expect(en.ideas).toContain('Noodle soup, miso style');
    expect(en.ideas.join(' ')).not.toContain('Sopa de fideos al estilo miso');

    // A FRESH context: localStorage is shared per origin inside one context,
    // so the English page would race the Spanish init script and could write
    // `en` back mid-boot. Separate storage is what a separate session is.
    const esCtx = await page.context().browser().newContext({ viewport: { width: 1280, height: 900 } });
    await esCtx.addInitScript(seed(), { locale: 'es', trip: TRIP, meals: USER_MEALS });
    const esPage = await esCtx.newPage();
    await openPanel(esPage);
    const es = await esPage.evaluate(() => ({
      title: document.querySelector('.hnp-hero-title').textContent,
      // The same origin marker the English pass strips: a suggestion's name
      // carries the ✨ wand inside the element's text.
      ideas: [...document.querySelectorAll('.hnp-idea-name')].map(
        (el) => el.textContent.replace(/✨|Sugerida|Mía/g, '').trim()),
    }));
    expect(es.title).toBe('Hidratación y nutrición');
    expect(es.ideas).toContain('Sopa de fideos al estilo miso');
    await esCtx.close();
  });

  test('the Shopping tab is ONE card, and its columns fit a phone', async ({ page }) => {
    // It used to be two cards — the list and a Pantry card of the same items,
    // which read as two lists that disagreed. One card now, with To buy | I
    // have it as two columns of the same rows; only a browser can measure that
    // they sit side by side on a wide sheet, stack on a phone, and that the
    // progress bar and its caption fit one line.
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    await openPanel(page);
    await page.locator('[data-hnp-tab="shop"]').click();
    await page.waitForSelector('[data-hnp-tabpanel="shop"] .hnp-card--shop');

    const measure = async () => page.evaluate(() => {
      const panel = document.querySelector('[data-hnp-tabpanel="shop"]');
      const shop = panel.querySelector('.hnp-card--shop');
      // The list's measure and its ⋯ are the HERO's now (user request: "move [the
      // progress row] to the hero"), and the hero is a sibling of the tabpanel.
      const hero = document.querySelector('[data-hnp-hero-tab="shop"]');
      const r = (el) => { const b = el.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right), w: Math.round(b.width), h: Math.round(b.height) }; };
      return {
        cards: panel.querySelectorAll('.hnp-card').length,
        pantry: !!panel.querySelector('.hnp-card--pantry'),
        shop: r(shop), panel: r(panel),
        bar: r(hero.querySelector('.hnp-hero-track')),
        sub: r(hero.querySelector('.hnp-hero-sub')),
        figure: !!hero.querySelector('.hnp-shop-cart-fig'),
        cardBar: !!shop.querySelector('.hnp-coverage-block'),
        cols: [...shop.querySelectorAll('.hnp-shop-col')].map(r),
        more: r(hero.querySelector('[data-hnp-more-toggle]')),
        overflow: panel.scrollWidth - panel.clientWidth,
      };
    });

    const wide = await measure();
    expect(wide.cards, 'one card, not two').toBe(1);
    expect(wide.pantry, 'and no Pantry card').toBe(false);
    expect(wide.shop.w, 'the card fills the sheet instead of leaving a column empty')
      .toBeGreaterThan(wide.panel.w - 40);
    expect(wide.cols.length, 'To buy and I have it are both open').toBe(2);
    expect(wide.cols[0].right, 'side by side, not stacked')
      .toBeLessThanOrEqual(wide.cols[1].left);
    expect(Math.abs(wide.cols[0].top - wide.cols[1].top), 'tops aligned').toBeLessThanOrEqual(2);
    expect(wide.more.top, 'the ⋯ sits in the hero, above the columns')
      .toBeLessThan(wide.cols[0].top);
    expect(wide.cardBar, 'and the card states no second measure of the same list').toBe(false);
    expect(wide.figure, 'the hero states the basket once — no figure beside the bar').toBe(false);
    expect(wide.bar.top, 'the bar sits under the sentence that counts it')
      .toBeGreaterThanOrEqual(wide.sub.bottom - 2);
    expect(wide.bar.w, 'and the bar takes the hero\u2019s width instead of a caption\u2019s share')
      .toBeGreaterThan(120);
    expect(wide.overflow).toBeLessThanOrEqual(1);

    await page.setViewportSize({ width: 375, height: 800 });
    await page.waitForTimeout(400);
    const narrow = await measure();
    expect(narrow.cols.length, 'both columns still render').toBe(2);
    expect(narrow.cols[1].top, 'a phone stacks them instead of squeezing')
      .toBeGreaterThanOrEqual(narrow.cols[0].bottom);
    expect(narrow.more.top).toBeLessThan(narrow.cols[0].top);
    expect(narrow.bar.w, 'the track is still a readable length').toBeGreaterThan(80);
    expect(narrow.overflow, 'nothing runs off a phone').toBeLessThanOrEqual(1);
  });

  test('the list’s ⋯ orders by meal and lays the list out as tiles', async ({ page }) => {
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    await openPanel(page);
    await page.locator('[data-hnp-tab="shop"]').click();
    // The list's one ⋯ lives in the SHOP HERO (its own sibling of the tabpanel).
    const shop = page.locator('.hnp [data-hnp-hero-tab="shop"]');
    const toggle = shop.locator('[data-hnp-more-toggle]');
    await toggle.click();
    const menu = shop.locator('[data-hnp-more-list]');
    await expect(menu, '⋯ opens the menu').toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(menu.locator('[data-hnp-copy-list]')).toBeVisible();
    await expect(menu.locator('[data-hnp-export-list]')).toBeVisible();
    // The list is exported, not imported: the card's own door is the shopping
    // surface's only import control (user request).
    await expect(menu.locator('[data-hnp-shop-import]'), 'no second import in the ⋯')
      .toHaveCount(0);

    await menu.locator('[data-hnp-shop-groupby="meal"]').click();
    await expect(menu, 'the menu closes on the choice').toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    // The headings are the CARD's (the hero is the strip above it), and they
    // name the meal that owns each group once the list is ordered that way.
    await expect(page.locator('#hnp-tab-shop .hnp-shop-group-name').first(),
      'the headings name meals now').not.toHaveText(/Dry goods|Produce|Other/);

    await toggle.click();
    await menu.locator('[data-hnp-view="grid"]').click();
    // The tiles are the CARD's (the hero is the strip above it).
    const shopCard = page.locator('#hnp-tab-shop');
    await expect(shopCard.locator('.hnp-shop-grid').first()).toBeVisible();
    await expect(shopCard.locator('.hnp-shop-tile').first(), 'the same items, as tiles').toBeVisible();
    await expect(shopCard.locator('.hnp-row--shop'), 'and not printed twice').toHaveCount(0);
  });

  test('meal rows can be selected and added or removed as a batch', async ({ page }) => {
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    await openPanel(page);

    // The box is a real checkbox and the selection is the DOM's: ticking two
    // rows must not repaint the card (that would steal focus from the box).
    const bar = page.locator('[data-hnp-pick-bar]');
    await expect(bar, 'the bar is hidden until something is ticked').toBeHidden();
    const boxes = page.locator('.hnp-idea-pick input[data-hnp-pick]');
    await expect(boxes.first()).toBeVisible();
    const ids = await page.evaluate(() => Array.from(document.querySelectorAll('.hnp-idea-pick input[data-hnp-pick]'))
      .slice(0, 2).map((el) => el.getAttribute('data-hnp-pick')));
    expect(ids.length).toBe(2);
    await page.locator('[data-hnp-pick="' + ids[0] + '"]').check();
    await page.locator('[data-hnp-pick="' + ids[1] + '"]').check();
    await expect(bar).toBeVisible();
    await expect(bar.locator('[data-hnp-pick-count]')).toHaveText('2 selected');
    // The row reads as selected, not only its 18px box.
    await expect(page.locator('.hnp-idea-row:has([data-hnp-pick="' + ids[0] + '"])').locator('..'))
      .toHaveClass(/is-pick-checked/);

    const countsOf = (wanted) => page.evaluate((w) => {
      const doc = JSON.parse(localStorage.getItem('td_meal_library') || '{}');
      const key = window.MealLibrary.surfaceTripKey(window.tdReadCreatedDraft());
      const sel = (doc.selection || {})[key] || {};
      return w.map((id) => Number(sel[id]) || 0);
    }, wanted);
    const before = await countsOf(ids);

    await bar.locator('[data-hnp-pick-add]').click();
    await expect.poll(() => countsOf(ids)).toEqual(before.map((n) => n + 1));

    // Remove is the same per-row write with a zero: tick the same two again and
    // they leave the plan (the card repaints, so the boxes are fresh nodes).
    await page.locator('[data-hnp-pick="' + ids[0] + '"]').check();
    await page.locator('[data-hnp-pick="' + ids[1] + '"]').check();
    await expect(bar.locator('[data-hnp-pick-remove]')).toBeEnabled();
    await bar.locator('[data-hnp-pick-remove]').click();
    await expect.poll(() => countsOf(ids)).toEqual([0, 0]);
  });

  test('a thumb gets the 44px floor on the plan and shop actions', async ({ browser }) => {
    // The panel's desktop rhythm is 24–36px, which is a mouse rhythm. A phone
    // gets the `(pointer: coarse)` floor (AGENTS.md §5.2); this measures the
    // controls a thumb actually aims at — the row's "＋ Add N servings", the
    // shopping row itself (its checkbox lives inside it) and the list's ⋯.
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
    });
    await ctx.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    const tp = await ctx.newPage();
    // Opened through the ONE doorway rather than the rail tab: on a phone the
    // rail is a scrolling bottom bar, and this test measures the panel's
    // controls, not the bar's own hit area (mobile.spec.mjs owns that).
    await tp.goto('/', { waitUntil: 'domcontentloaded' });
    await tp.waitForFunction(() => !!(window._sharedPanel && window.globalShellMode),
      null, { timeout: 20_000 });
    await dismissOverlays(tp);
    await tp.evaluate(() => { window.globalShowPanel('hydration-and-nutrition'); });
    await tp.waitForSelector('[data-hnp]', { timeout: 15_000 });
    await tp.waitForTimeout(600);
    expect(await tp.evaluate(() => window.matchMedia('(pointer: coarse)').matches),
      'the emulated phone reports a coarse pointer').toBe(true);

    const heightOf = (sel) => tp.evaluate((s) => {
      const el = document.querySelector(s);
      return el ? el.getBoundingClientRect().height : null;
    }, sel);

    const add = await heightOf('.hnp-slot-add');
    expect(add, 'the plan row offers its ＋ Add servings control').not.toBeNull();
    expect(add, 'the add control takes the thumb floor').toBeGreaterThanOrEqual(43.5);

    await tp.locator('#hnp-tabbtn-shop').click();
    await tp.waitForSelector('#hnp-tab-shop .hnp-card--shop');
    for (const sel of ['#hnp-tab-shop .hnp-shop-main', '.hnp [data-hnp-hero-tab="shop"] [data-hnp-more-toggle]']) {
      const h = await heightOf(sel);
      expect(h, sel + ' exists').not.toBeNull();
      expect(h, sel + ' takes the thumb floor').toBeGreaterThanOrEqual(43.5);
    }
    await ctx.close();
  });

  test('the compact widget states the same meal progress as the panel', async ({ page }) => {
    // The food half used to be invisible outside the panel: the card named water
    // and a fuel target, never the meals the user had picked. It now reads the
    // SAME summary (planner over the store's picks), so the seeded selection
    // (two servings of one breakfast) has to show up on the dashboard card and
    // open the panel from there.
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => !!(window.MealLibrary && window.MealPlanner && window.HydrationScenarioCalculator
        && document.querySelector('.hydration-tracker-widget [data-ht-meals]')),
      null,
      { timeout: 20_000 },
    );
    await dismissOverlays(page);

    // The card is in the dashboard's collapsed "Everything else" section and
    // its product default is the mini (body-hidden) state — the meal line is in
    // the DOM either way, so a test that read it there would be asserting on a
    // hidden node. Open the section and the card first, as a user does.
    await page.click('#dw-secondary-head');
    await page.waitForFunction(() => {
      const wrap = document.getElementById('dw-secondary-wrap');
      return !!wrap && !wrap.classList.contains('collapsed');
    }, null, { timeout: 10_000 });
    await page.evaluate(() => {
      const slot = document.getElementById('slot-hydration');
      if (window.WidgetRegistry && slot) window.WidgetRegistry.setWidgetState(slot, 'expanded');
    });

    // Retrying assertion: the card is painted by the widget registry after the
    // shell boot, so a one-shot read can catch the frame before `brief` lands.
    const cardLine = page.locator('.hydration-tracker-widget [data-ht-meals]').first();
    await expect(cardLine).toBeVisible();
    await expect(cardLine).toContainText(/2 servings/);
    const cardText = await cardLine.textContent();
    const cardPct = (cardText.match(/(\d+)% of the day/) || [])[1];
    expect(cardPct, `the card states a coverage (got "${cardText}")`).toBeTruthy();

    // …and the panel's own coverage headline is that same number.
    await openPanel(page);
    const panelPct = await page.evaluate(() => {
      const el = document.querySelector('[data-hnp] .hnp-coverage-pct');
      return el ? el.textContent.trim() : '';
    });
    expect(panelPct).toContain(cardPct + '%');
  });

  test('the gear foot is the SHEET footer: outside the scroller, on every tab, one row', async ({ page }) => {
    // User request: "this should be pinned to the bottom of the modal panel not
    // inside the tabs. the whole outer container (full modal panel) so it is
    // always visible. also try to make all the components in 1 row." A unit
    // test can only prove the markup lands somewhere; the pin and the row are
    // geometry, so they are measured on the rendered sheet.
    await page.addInitScript(seed(), { locale: 'en', trip: TRIP, meals: USER_MEALS });
    await openPanelOnTrip(page);

    const foot = page.locator('.rail-sheet-foot');
    await expect(foot, 'the sheet grows a footer strip for this panel').toBeVisible();
    await expect(foot.locator('.hnp-gear-foot'), 'and the panel paints the pack into it').toHaveCount(1);
    await expect(page.locator('.rail-sheet-body .hnp-gear-foot'),
      'the foot is NOT inside the scroller (nothing scrolls under it, and no tab owns it)').toHaveCount(0);
    await expect(page.locator('[data-hnp-tabpanel] .hnp-gear-foot'),
      'and no tabpanel contains a copy').toHaveCount(0);

    // TWO LINES, each with one job (user request: "add separation between line
    // if you need 2 and use the 2 lines correctly"): the state line holds the
    // sync switch (Meals only), the sentence and the bar; the actions line holds
    // every control. Items share a centre WITHIN their own line, the actions
    // line sits BELOW the state line, and the rule between them is painted.
    const geometry = await page.evaluate(() => {
      const strip = document.querySelector('.rail-sheet-foot');
      const footEl = strip.querySelector('.hnp-gear-foot');
      const line = (sel) => {
        const el = footEl.querySelector(sel);
        if (!el) return null;
        const items = [];
        el.querySelectorAll(':scope > *').forEach((node) => {
          const b = node.getBoundingClientRect();
          if (b.height > 0 && b.width > 0) {
            items.push({ top: Math.round(b.top), centre: Math.round(b.top + b.height / 2), h: Math.round(b.height), w: Math.round(b.width) });
          }
        });
        return {
          items,
          top: Math.round(el.getBoundingClientRect().top),
          borderTop: parseFloat(getComputedStyle(el).borderTopWidth) || 0,
        };
      };
      const panel = document.querySelector('.rail-sheet-panel');
      return {
        state: line('.hnp-gf-line--state'),
        acts: line('.hnp-gf-line--acts'),
        strip: strip.getBoundingClientRect ? (() => { const b = strip.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height), w: Math.round(b.width) }; })() : null,
        panel: panel ? (() => { const b = panel.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), w: Math.round(b.width) }; })() : null,
        overflow: strip.scrollWidth - strip.clientWidth,
        bodyScrolls: (() => { const b = document.querySelector('.rail-sheet-body'); return !!b && b.scrollHeight > b.clientHeight + 20; })(),
      };
    });
    expect(geometry.state && geometry.acts, 'the foot paints a state line and an actions line').toBeTruthy();
    const spread = (items) => {
      const centres = items.map((i) => i.centre);
      return Math.max.apply(null, centres) - Math.min.apply(null, centres);
    };
    expect(geometry.state.items.length, 'the state line holds the switch / sentence / bar').toBeGreaterThanOrEqual(2);
    expect(spread(geometry.state.items),
      'and they share one centre line (' + JSON.stringify(geometry.state.items) + ')').toBeLessThanOrEqual(4);
    expect(geometry.acts.items.length, 'the actions line holds every control').toBeGreaterThanOrEqual(3);
    expect(spread(geometry.acts.items),
      'and they share their own centre line (' + JSON.stringify(geometry.acts.items) + ')').toBeLessThanOrEqual(4);
    expect(geometry.acts.top, 'the actions line sits BELOW the state line').toBeGreaterThan(geometry.state.top);
    expect(geometry.acts.borderTop, 'and carries the rule that separates the two lines').toBeGreaterThanOrEqual(1);
    // The TARGET is what a thumb can hit, not what the paint happens to cover:
    // the sync chip keeps its small pill and grows a transparent ::after that
    // reaches past it (the panel's own documented 44px technique), so the box
    // measured here is the element plus that overlay. A chip whose hit area was
    // genuinely short still fails — the floor is on the reachable height.
    const buttonFloor = await page.evaluate(() => Array.from(
      document.querySelectorAll('.rail-sheet-foot .hnp-gear-foot button'))
      .map((b) => {
        const own = b.getBoundingClientRect().height;
        let reach = 0;
        const after = getComputedStyle(b, '::after');
        if (after && after.content && after.content !== 'none') {
          const over = (v) => (v && v !== 'auto' ? Math.max(0, -parseFloat(v) || 0) : 0);
          reach = over(after.top) + over(after.bottom);
        }
        return Math.round(own + reach);
      }));
    expect(buttonFloor.length, 'the lines hold the pack\u2019s buttons').toBeGreaterThanOrEqual(3);
    expect(Math.min.apply(null, buttonFloor), 'and every one of them keeps the 44px floor (got '
      + JSON.stringify(buttonFloor) + ')').toBeGreaterThanOrEqual(43.5);
    expect(geometry.overflow, 'and the two lines fit the strip (no sideways scroll)').toBeLessThanOrEqual(1);
    // It is the BOTTOM of the outer panel, not of the scroll area: the strip's
    // bottom edge is the panel's, less only the plugin credit line under it
    // (one small line, 48px with its padding).
    expect(geometry.panel.bottom - geometry.strip.bottom,
      'the strip sits at the panel\u2019s bottom edge').toBeLessThanOrEqual(70);
    expect(geometry.strip.bottom, 'and under the sheet body, not inside it').toBeGreaterThan(
      await page.evaluate(() => Math.round(document.querySelector('.rail-sheet-body').getBoundingClientRect().bottom)));

    // Always visible: scrolling the cards to the end does not move it.
    if (geometry.bodyScrolls) {
      const before = geometry.strip.top;
      await page.evaluate(() => {
        const b = document.querySelector('.rail-sheet-body');
        b.scrollTop = b.scrollHeight;
      });
      await page.waitForTimeout(150);
      const after = await page.evaluate(() => Math.round(document.querySelector('.rail-sheet-foot').getBoundingClientRect().top));
      expect(after, 'the strip does not scroll with the body').toBe(before);
    }

    // The TAB changes its contents, never its presence or its place.
    const shopTab = page.locator('[data-hnp-tab="shop"]').first();
    if (await shopTab.count()) {
      await shopTab.click();
      await page.waitForTimeout(250);
      await expect(foot, 'the strip is still there on Shopping').toBeVisible();
      await expect(foot.locator('.hnp-gf-line--state'), 'and measures this tab').toContainText('in the basket');
      await expect(foot.locator('.hnp-gf-summary'),
        'with no second sentence the basket line already states').toHaveCount(0);
      await expect(foot.locator('.hnp-gf-mode'),
        'and the pack-sync switch is a Meals-tab control, not a Shopping one').toHaveCount(0);
      await page.locator('[data-hnp-tab="plan"]').first().click();
      await page.waitForTimeout(250);
      await expect(foot.locator('.hnp-gf-mode'), 'back on Meals the switch returns').toHaveCount(1);
    }

    // Closing the panel takes its strip with it: a live button for a surface
    // that is gone is worse than no button.
    await page.locator('.rail-sheet-close').click();
    await page.waitForTimeout(500);
    const left = await page.evaluate(() => {
      const strip = document.querySelector('.rail-sheet-foot');
      return strip ? { hidden: strip.hasAttribute('hidden'), empty: !strip.querySelector('.hnp-gear-foot') } : null;
    });
    expect(left && (left.hidden || left.empty), 'the strip is emptied and hidden with the panel (got '
      + JSON.stringify(left) + ')').toBe(true);
  });
});
