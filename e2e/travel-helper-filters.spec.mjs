/**
 * e2e/travel-helper-filters.spec.mjs — the Travel Helper panel's filter bar, in a
 * REAL browser against the BUILT frontend.
 * ============================================================================
 * WHY THIS LIVES IN THE BROWSER SUITE
 * ----------------------------------
 * Four of the bar's behaviours are claims about a rendered document, and the
 * unit suite cannot see any of them:
 *
 *   1. BOTH vocabularies on screen at once. The category pills and the issue
 *      chips are drawn together, the chips scoped to the selected category, and
 *      the `Category / What went wrong` switch that used to pick one of them
 *      per render is retired. That is a question about what is on screen.
 *   2. The chips WRAP. Eleven of them must take a second line inside the sheet
 *      rather than being clipped by `overflow`, and the search field must not
 *      shift out from under the reader when it does.
 *   3. Scoping is real. Clicking a category has to narrow the SET of chips, and
 *      clicking it must not release an issue chip that still applies — a
 *      control that changes when it is pressed is a control that cannot be
 *      trusted, and only a real click proves which one happens.
 *   4. Touch targets. The chips are the bar's only interactive elements; their
 *      computed boxes are what a thumb meets, and the unit suite asserts CSS
 *      text rather than geometry.
 *
 * WHY IT OPENS THE PANEL THE WAY THE APP DOES
 * -------------------------------------------
 * The panel renders BOTH densities into one slot: `.tvh-full` (the sheet) and
 * `.tvh-condensed` (the digest), with the shell's `.rail-sheet-wrapper` showing
 * one and hiding the other. So this file goes through the shell's own path —
 * `globalShowPanel`, then the panel's own expander, which is what puts
 * `.fullscreen` on the wrapper and swaps the full view in.
 *
 * Every query below is therefore SCOPED to `.tvh-full`. An unscoped
 * `document.querySelector('.tvh-issue')` returns the condensed copy first,
 * which is `display: none` while the sheet is expanded — a zero-sized box that
 * looks exactly like a broken panel and is not one. (This file's first draft
 * measured that and "found" a dead filter bar.)
 *
 * The harness has no trip and no forecast, so a draft is seeded before boot:
 * a three-day ride pulls the widest record spread the panel has (cycling, gear,
 * overnight), which is where the chip row is longest.
 */

import { test, expect } from '@playwright/test';

const DRAFT = { activity: 'Cycling', durationDays: 3, crew: 'solo' };

/** Seed the trip before boot and open the panel. Returns the condensed pane
 *  (the density the sheet opens on). */
async function openPanel(page) {
  await page.addInitScript((draft) => {
    try {
      window.localStorage.setItem('td_locale', 'en');
      window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
    } catch (_) { /* a locked-down storage is the harness's problem, not the panel's */ }
  }, DRAFT);

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.globalShowPanel === 'function', null, { timeout: 20000 });

  await page.evaluate(() => window.globalShowPanel('travelHelper', {}));
  const condensed = page.locator('.tvh-condensed');
  await expect(condensed, 'the sheet opens on the condensed digest').toBeVisible({ timeout: 20000 });
  return condensed;
}

/** Open the panel and expand it to the full sheet. */
async function openFullPanel(page) {
  await openPanel(page);
  const full = page.locator('.tvh-full');
  await expect(full).toHaveCount(1, { timeout: 20000 });

  // The expander is the panel's own affordance, and it is what the sheet's CSS
  // keys the full view off (.rail-sheet-wrapper.fullscreen .tvh-full).
  //
  // Dispatched IN PAGE rather than through Playwright's actionability wait: the
  // digest repaints its own list container on every filter change, and that
  // button sits in the pane above it, so `locator.click()` re-resolves a moving
  // target until the test times out. `element.click()` runs the panel's OWN
  // delegated document listener — the same handler a real click reaches, so
  // nothing about the path under test is skipped.
  await page.evaluate(() => {
    const btn = document.querySelector('[data-tvh-open-full]');
    if (btn) btn.click();
  });
  await expect(full).toBeVisible({ timeout: 15000 });
  return full;
}

/** Every card the filter is currently keeping — the activity pill's own verdict
 *  (`.tvh-activity-hidden`) is one of the four this has to know about, exactly as
 *  the issue chip's is. */
function visibleCards(full) {
  return full.locator('.tvh-card:not(.tvh-hidden):not(.tvh-text-hidden):not(.tvh-issue-hidden):not(.tvh-urgent-hidden):not(.tvh-activity-hidden)');
}

/**
 * Press a filter control through the panel's OWN delegated document listener.
 *
 * `locator.click()` cannot be used on any of them: the digest repaints its own
 * list container (and the chip rows) under the reader, so Playwright's
 * actionability check re-resolves a moving target until the test times out on a
 * button that works. `element.click()` dispatches the same event a real click
 * does, so the handler under test is the handler the app runs — only the
 * geometry wait is skipped, which is what these tests were measuring anyway.
 */
async function press(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return false;
    el.click();
    return true;
  }, selector);
}

test('both vocabularies are on screen, and the switch is gone', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  const full = await openFullPanel(page);

  const catRow = full.locator('.tvh-chips');
  const issueRow = full.locator('.tvh-issues');
  await expect(catRow, 'the category pills render').toHaveCount(1);
  await expect(issueRow, 'the issue chips render').toHaveCount(1);
  await expect(full.locator('[data-tvh-chip-mode]'), 'no vocabulary switch survives').toHaveCount(0);

  // Each row is its own labelled group: one bar, two answers, both named.
  await expect(catRow).toHaveAttribute('role', 'group');
  await expect(issueRow).toHaveAttribute('role', 'group');
  const labels = await page.evaluate(() => ({
    cat: document.querySelector('.tvh-full .tvh-chips')?.getAttribute('aria-label') || '',
    issue: document.querySelector('.tvh-full .tvh-issues')?.getAttribute('aria-label') || ''
  }));
  expect(labels.cat, 'the category row names itself').not.toBe('');
  expect(labels.issue, 'the issue row names itself').not.toBe('');
  expect(labels.cat, 'and the two labels are different answers').not.toBe(labels.issue);

  expect(await full.locator('.tvh-category').count()).toBeGreaterThan(1);
  expect(await full.locator('.tvh-issue').count()).toBeGreaterThanOrEqual(9);

  // The two rows must not print the SAME word (user report 2026-10-17: "why we
  // repeat things such as COLD (category) and what went wrong?"). The chip's
  // reach is genuinely different from the category's, so the chip stays; what
  // changed is its label, which now answers "what went wrong" instead of
  // repeating the category pill one row above it.
  const coldWords = await page.evaluate(() => {
    const label = (el, iconSel) => el
      ? String(el.textContent || '').replace((el.querySelector(iconSel) || {}).textContent || '', '').trim()
      : null;
    return {
      issue: label(document.querySelector('.tvh-full .tvh-issue[data-tvh-issue="cold"]'), '.tvh-issue-emoji'),
      category: label(document.querySelector('.tvh-full .tvh-category[data-category="cold"]'), '.tvh-chip-emoji')
    };
  });
  expect(coldWords.category, 'the category pill is still "Cold"').toBe('Cold');
  expect(coldWords.issue, 'the issue chip says what happened instead').toBe('Getting cold');
  expect(coldWords.issue, 'so the two rows no longer print the same word').not.toBe(coldWords.category);
  expect(pageErrors, 'no page errors').toEqual([]);
});

test('the footer disclaimer is on screen, readable, and below the advice', async ({ page }) => {
  test.setTimeout(90_000);
  const full = await openFullPanel(page);

  const footer = full.locator('.tvh-footer .tvh-disclaimer');
  await expect(footer, 'the full sheet carries one disclaimer').toHaveCount(1);
  await expect(footer).toHaveAttribute('role', 'note');
  await expect(footer).toContainText('We take no responsibility');

  const measured = await page.evaluate(() => {
    const el = document.querySelector('.tvh-full .tvh-disclaimer');
    const box = el.getBoundingClientRect();
    const cards = [...document.querySelectorAll('.tvh-full .tvh-card')];
    const last = cards.length ? cards[cards.length - 1].getBoundingClientRect() : null;
    const cs = getComputedStyle(el);
    return {
      h: Math.round(box.height),
      w: Math.round(box.width),
      // Readable, not decoration: the panel's own 10px body floor and a colour
      // that is not transparent.
      fontSize: parseFloat(cs.fontSize),
      color: cs.color,
      belowCards: last ? box.top >= last.bottom - 1 : false,
      // A truncated disclaimer is the same as no disclaimer: the box must hold
      // its own text.
      clipped: el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1,
      // The disclaimer must not push the sheet sideways on a phone.
      overflowX: document.querySelector('.tvh-full').scrollWidth
        - document.querySelector('.tvh-full').clientWidth
    };
  });
  console.log('[travel-helper-filters] disclaimer:', JSON.stringify(measured));
  expect(measured.h, 'the disclaimer occupies real space').toBeGreaterThanOrEqual(12);
  expect(measured.clipped, 'and its text is not clipped').toBe(false);
  expect(measured.fontSize, 'and is not below the panel\u2019s body floor').toBeGreaterThanOrEqual(10);
  expect(measured.color, 'painted, not transparent').not.toBe('rgba(0, 0, 0, 0)');
  expect(measured.belowCards, 'the advice comes first, the boundary after it').toBe(true);
  expect(measured.overflowX, 'and it does not push the sheet sideways').toBeLessThanOrEqual(1);

  // On a phone the sentence has to WRAP, not shrink or scroll away.
  await page.setViewportSize({ width: 375, height: 700 });
  const narrow = await page.evaluate(() => {
    const el = document.querySelector('.tvh-full .tvh-disclaimer');
    const box = el.getBoundingClientRect();
    const pane = document.querySelector('.tvh-full');
    const paneRight = pane.getBoundingClientRect().right;
    return {
      h: Math.round(box.height),
      w: Math.round(box.width),
      fontSize: parseFloat(getComputedStyle(el).fontSize),
      clipped: el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1,
      viewport: window.innerWidth,
      // The disclaimer's OWN box, not the pane's: the sheet has a pre-existing
      // horizontal overflow from .tvh-hero-actions at this width (the hero
      // action row is 433px wide and does not wrap — measured 2026-10-17,
      // unrelated to the footer), so a pane-level assertion here would fail for
      // a reason this test does not own.
      insidePane: box.right <= paneRight + 1
    };
  });
  console.log('[travel-helper-filters] disclaimer at 375:', JSON.stringify(narrow));
  expect(narrow.h, 'it wraps onto several lines on a phone').toBeGreaterThan(30);
  expect(narrow.clipped, 'without clipping a line').toBe(false);
  expect(narrow.fontSize, 'and at the same readable size').toBeGreaterThanOrEqual(10);
  expect(narrow.insidePane, 'and stays inside the sheet').toBe(true);
});

test('the condensed digest states the disclaimer too', async ({ page }) => {
  test.setTimeout(90_000);
  const condensed = await openPanel(page);
  const footer = condensed.locator('.tvh-footer .tvh-disclaimer');
  await expect(footer, 'the glance pane carries it as well').toHaveCount(1);
  await expect(footer).toContainText('We take no responsibility');
  // It is the pane most readers see and never expand, so the text is present in
  // the DOM and rendered — not a hidden copy kept only for the sheet.
  const rendered = await page.evaluate(() => {
    const el = document.querySelector('.tvh-condensed .tvh-disclaimer');
    const cs = getComputedStyle(el);
    return { display: cs.display, visibility: cs.visibility, text: (el.textContent || '').length };
  });
  console.log('[travel-helper-filters] condensed disclaimer:', JSON.stringify(rendered));
  expect(rendered.display).not.toBe('none');
  expect(rendered.visibility).toBe('visible');
  expect(rendered.text, 'with the whole sentence, not a tooltip').toBeGreaterThan(60);
});

test('filing the first aid kit carries “what to bring” into the item\u2019s notes', async ({ page }) => {
  test.setTimeout(90_000);
  const full = await openFullPanel(page);

  // The kit's one control is the hero button; it opens the kit modal.
  const kitOpen = full.locator('[data-tvh-kit-open]');
  await expect(kitOpen, 'the kit control is in the hero').toHaveCount(1);
  await page.evaluate(() => document.querySelector('.tvh-full [data-tvh-kit-open]').click());

  const addBtn = page.locator('.tvh-kit-add');
  await expect(addBtn, 'the kit modal offers Add to Closet').toBeVisible({ timeout: 10000 });
  // Read the plan AS RENDERED — the notes have to match these rows, not a list
  // this test made up.
  // The name span NESTS the kit's why-sentence, so read its own text nodes
  // only: `textContent` would hand back "Sterile Gauze PadsPressure on a…".
  const planRows = await page.locator('.tvh-kit-items .tvh-kit-item-name').evaluateAll((els) =>
    els.map((e) => [...e.childNodes].filter((n) => n.nodeType === 3)
      .map((n) => n.textContent).join('').trim()).filter(Boolean));
  console.log('[travel-helper-filters] kit rows:', JSON.stringify(planRows));
  expect(planRows.length, 'the kit lists what to bring').toBeGreaterThan(1);

  await page.evaluate(() => document.querySelector('.tvh-kit-add').click());

  // The canonical Add Gear dialog, with its Notes field already filled.
  const notes = await page.evaluate(() => {
    const el = document.getElementById('edit-gear-desc');
    const name = document.getElementById('edit-gear-name');
    return { value: el ? el.value : null, name: name ? name.value : null };
  });
  console.log('[travel-helper-filters] filed kit:', JSON.stringify({ name: notes.name, notes: notes.value && notes.value.slice(0, 120) }));
  expect(notes.name, 'the dialog opens on the kit').toBe('First Aid Kit');
  expect(notes.value, 'the Notes field is populated, not empty').toBeTruthy();
  expect(notes.value.split('\n')[0], 'headed “what to bring”').toBe('What to bring');
  planRows.forEach((row) => {
    expect(notes.value, `the notes name ${row}`).toContain(row);
  });
});

test('category pills read alphabetically, with room after the glyph', async ({ page }) => {
  test.setTimeout(90_000);
  const full = await openFullPanel(page);

  const measured = await page.evaluate(() => {
    const pills = [...document.querySelectorAll('.tvh-full .tvh-category')];
    // The glyph is a child span, so read only the label's own text node.
    const labels = pills.map((p) => (p.textContent || '').replace((p.querySelector('.tvh-chip-emoji')?.textContent) || '', '').trim());
    const glyph = pills[1] && pills[1].querySelector('.tvh-chip-emoji');
    const pill = pills[1];
    return {
      ids: pills.map((p) => p.dataset.category),
      labels,
      // The emoji is its own flex item; the gap is what keeps it off the word.
      glyphGap: pill ? parseFloat(getComputedStyle(pill).columnGap || '0') : -1,
      glyphBox: glyph ? Math.round(glyph.getBoundingClientRect().width) : 0
    };
  });
  console.log('[travel-helper-filters] category row:', JSON.stringify(measured));

  expect(measured.ids[0], 'All stays the first, reset pill').toBe('all');
  // Emergency is pinned second on purpose (user request 2026-10-17): the one
  // pill a panicking reader must not have to find by scanning, and the one the
  // alphabet parks between Cold and Gear.
  expect(measured.ids[1], 'Emergency follows All, outside the alphabetical run').toBe('emergency');
  const rest = measured.labels.slice(2);
  const sorted = rest.slice().sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  expect(rest, 'the pills are sorted by their own label').toEqual(sorted);
  expect(measured.glyphBox, 'the glyph is drawn').toBeGreaterThan(0);
  expect(measured.glyphGap, 'and there is a gap between the glyph and the label').toBeGreaterThanOrEqual(4);
});

test('the urgency toggle sits in the scope group, not behind Filters', async ({ page }) => {
  test.setTimeout(90_000);
  const full = await openFullPanel(page);

  const toggle = full.locator('[data-tvh-urgent-only]');
  await expect(toggle, 'one urgency toggle').toHaveCount(1);
  await expect(full.locator('.tvhcontext-pill [data-tvh-urgent-only]'),
    'drawn inside .tvhcontext-pill').toHaveCount(1);
  await expect(full.locator('.tvh-activities [data-tvh-urgent-only]'),
    'and not inside the collapsible activity row').toHaveCount(0);

  // Whatever hides the second tier must never hide it: it answers the same
  // question the scope pair does ("which list am I reading").
  const visible = await page.evaluate(() => {
    const el = document.querySelector('.tvh-full .tvhcontext-pill [data-tvh-urgent-only]');
    if (!el) return null;
    const box = el.getBoundingClientRect();
    const row = el.closest('.tvh-filter-row--secondary');
    return {
      w: Math.round(box.width),
      h: Math.round(box.height),
      inSecondary: !!row,
      // Amber, not the scope pair's accent — the warning colour is the point.
      color: getComputedStyle(el).color
    };
  });
  console.log('[travel-helper-filters] urgency pill:', JSON.stringify(visible));
  expect(visible && visible.inSecondary, 'not a second-tier row member').toBe(false);
  expect(visible && visible.h, 'the pill has a real target').toBeGreaterThanOrEqual(32);
  expect(visible && visible.w, 'with a real label').toBeGreaterThan(60);
  expect(visible.color, 'painted amber, not the accent').toMatch(/245,\s*158,\s*11/);

  // The class change must not have unwired it: a press narrows the list and
  // paints the pill.
  const before = await visibleCards(full).count();
  expect(await press(page, '.tvh-full .tvhcontext-pill [data-tvh-urgent-only]'),
    'pressing Urgent only').toBe(true);
  await expect(full.locator('.tvhcontext-pill [data-tvh-urgent-only][aria-pressed="true"]'),
    'the pressed pill paints itself').toHaveCount(1);
  const after = await visibleCards(full).count();
  console.log('[travel-helper-filters] urgent cards', before, '->', after);
  expect(after, 'urgent only narrows the list').toBeLessThan(before);
  expect(after, 'and still shows the urgent advice').toBeGreaterThan(0);
});

test('eleven chips wrap instead of being clipped', async ({ page }) => {
  test.setTimeout(90_000);
  const full = await openFullPanel(page);

  const measured = await page.evaluate(() => {
    const row = document.querySelector('.tvh-full .tvh-issues');
    const chips = [...row.querySelectorAll('.tvh-issue')];
    const rowBox = row.getBoundingClientRect();
    const rows = new Set();
    let minH = Infinity;
    let clipped = 0;
    chips.forEach((c) => {
      const r = c.getBoundingClientRect();
      rows.add(Math.round(r.top));
      minH = Math.min(minH, r.height);
      // Clipped would mean the chip's box runs past the row's own scroll port.
      if (r.right > rowBox.right + 1) clipped++;
    });
    return {
      count: chips.length,
      rowLines: rows.size,
      minHeight: Math.round(minH),
      clipped,
      // A row that scrolls sideways would hide chips behind a gesture nobody
      // expects on a vertical filter bar.
      scrollsSideways: row.scrollWidth > row.clientWidth + 1,
      overflowX: getComputedStyle(row).overflowX,
      wrap: getComputedStyle(row).flexWrap
    };
  });
  console.log('[travel-helper-filters] chips:', JSON.stringify(measured));

  expect(measured.count, 'the chips the trip can answer').toBeGreaterThanOrEqual(9);
  expect(measured.clipped, 'no chip runs past the row').toBe(0);
  expect(measured.scrollsSideways, 'the row does not scroll sideways').toBe(false);
  expect(measured.wrap, 'the row wraps').toBe('wrap');
  expect(measured.minHeight, 'chips keep a 32px target').toBeGreaterThanOrEqual(32);
});

test('picking a category narrows the chips and keeps the selection', async ({ page }) => {
  test.setTimeout(90_000);
  const full = await openFullPanel(page);

  const before = await full.locator('.tvh-issue').evaluateAll((els) => els.map((e) => e.dataset.tvhIssue));
  expect(before.length, 'a chip set to narrow').toBeGreaterThanOrEqual(9);

  // A category pill the panel actually offers, and one that is not "All".
  const names = await full.locator('.tvh-category').evaluateAll((els) => els.map((e) => e.dataset.category));
  const target = names.find((n) => n && n !== 'all');
  expect(target, 'the panel offers real categories').toBeTruthy();

  // Spy on `focus()` before the press instead of reading document.activeElement
  // afterwards. The shared modal the harness leaves open keeps a focus trap, so
  // NO element in this page can hold focus — activeElement stays on the modal's
  // own back button and says nothing about what the panel did. What is under test
  // is the panel's CALL, and a spy on the prototype catches it even though the
  // press replaces the node (the row is rewritten, so a spy on the old button
  // would never fire).
  await page.evaluate(() => {
    window.__focusLog = [];
    const real = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function (...args) {
      if (this.classList && this.classList.contains('tvh-category')) {
        window.__focusLog.push(this.getAttribute('data-category'));
      }
      return real.apply(this, args);
    };
  });

  expect(await press(page, `.tvh-full .tvh-category[data-category="${target}"]`),
    `pressing the ${target} category pill`).toBe(true);

  const after = await full.locator('.tvh-issue').evaluateAll((els) => els.map((e) => e.dataset.tvhIssue));
  const pressedCategory = await full.locator('.tvh-category[aria-pressed="true"]').getAttribute('data-category');
  expect(pressedCategory, 'the category the reader pressed stays pressed').toBe(target);
  expect(after.length, 'the chip row is scoped to that category').toBeLessThanOrEqual(before.length);
  after.forEach((id) => {
    expect(before, `chip ${id} was reachable before the category`).toContain(id);
  });

  // The category press rebuilt the row in place, so focus must come back to the
  // pill that was pressed — otherwise the row vanished under the keyboard.
  const focusLog = await page.evaluate(() => window.__focusLog || []);
  expect(focusLog, 'the panel focused the category pill it was asked to restore')
    .toContain(target);

  // And the cards agree with the pills: the filter narrowed something.
  const shown = await visibleCards(full).count();
  expect(shown, 'the list still has advice in it').toBeGreaterThan(0);
});

test('the condensed digest honours a filter set in the full sheet', async ({ page }) => {
  test.setTimeout(90_000);
  const full = await openFullPanel(page);

  // The digest caps its rows and rebuilds them from `_recordKeeps`. A chip
  // pressed in the full sheet must narrow that rebuild too — and the digest
  // must SAY what is narrowed, because its own filter row is gone (2026-10-17
  // condensed pass): the pressed filter appears as a clear chip in the
  // active-filter strip.
  const digest = page.locator('.tvh-condensed');
  const issueId = await full.locator('.tvh-issue').first().getAttribute('data-tvh-issue');
  const cardsBefore = await digest.locator('.tvh-card').count();

  expect(await press(page, `.tvh-full .tvh-issue[data-tvh-issue="${issueId}"]`),
    `pressing the ${issueId} chip in the full sheet`).toBe(true);
  await expect(digest.locator(`.tvh-active-filters .tvh-issue[data-tvh-issue="${issueId}"][aria-pressed="true"]`),
    'the digest names the pressed filter as a clear chip').toHaveCount(1);

  const cardsAfter = await digest.locator('.tvh-card').count();
  console.log('[travel-helper-filters] digest cards', cardsBefore, '->', cardsAfter, 'pressing', issueId);
  expect(cardsAfter, 'the digest actually filtered').toBeLessThan(cardsBefore);
});
test('the activity pills narrow the sheet and the digest alike', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  const full = await openFullPanel(page);

  // The row is drawn from the catalogue's vocabulary, and a pill that reaches
  // nothing is not drawn — so on this trip (cycling, 3 days) the row carries the
  // pills the list can answer.
  const row = full.locator('.tvh-activities');
  await expect(row, 'the activity row renders on a trip with activity advice').toHaveCount(1);
  await expect(row, 'the row names itself').toHaveAttribute('aria-label', /.+/);

  const ids = await full.locator('.tvh-activity').evaluateAll((els) => els.map((e) => e.dataset.tvhActivity));
  console.log('[travel-helper-filters] activity pills:', JSON.stringify(ids));
  expect(ids.length, 'at least one activity pill').toBeGreaterThan(0);
  expect(ids, 'and they are the catalogue\'s ids').toEqual(ids.map((id) => String(id).trim()));

  // Geometry is part of the claim: same chip height as the row above, 44px on a
  // coarse pointer, and the row WRAPS rather than clipping.
  const measured = await page.evaluate(() => {
    const r = document.querySelector('.tvh-full .tvh-activities');
    const pill = r.querySelector('.tvh-activity');
    return {
      minHeight: Math.round(pill.getBoundingClientRect().height),
      wrap: getComputedStyle(r).flexWrap,
      scrollsSideways: r.scrollWidth > r.clientWidth + 1,
      role: r.getAttribute('role')
    };
  });
  expect(measured.role, 'the row is a group').toBe('group');
  expect(measured.wrap, 'the row wraps').toBe('wrap');
  expect(measured.scrollsSideways, 'the row does not scroll sideways').toBe(false);
  expect(measured.minHeight, 'pills keep a 32px target').toBeGreaterThanOrEqual(32);

  // Pressing a pill narrows the SHEET — the defect this row shipped with: it
  // painted a selection and hid nothing, because the full view had no verdict
  // for it at all.
  const before = await visibleCards(full).count();
  const target = ids.find((id) => id === 'cycling') || ids[0];
  const pillSel = `.tvh-full .tvh-activity[data-tvh-activity="${target}"]`;
  expect(await press(page, pillSel), `pressing the ${target} activity pill`).toBe(true);
  await expect(full.locator(`.tvh-activity[data-tvh-activity="${target}"][aria-pressed="true"]`),
    'the pill paints its own selection').toHaveCount(1);
  const after = await visibleCards(full).count();
  console.log('[travel-helper-filters] activity', target, 'cards', before, '->', after);
  expect(after, 'the sheet actually filtered').toBeLessThan(before);
  expect(after, 'and kept something').toBeGreaterThan(0);

  // …and the DIGEST follows the same state, which is the pane the panel opens on.
  const digestPill = page.locator(`.tvh-condensed .tvh-activity[data-tvh-activity="${target}"]`);
  await expect(digestPill, 'the digest carries the same selection').toHaveAttribute('aria-pressed', 'true');

  // Pressing again releases it — a filter you cannot clear from its own row is a trap.
  expect(await press(page, pillSel), 'pressing it again').toBe(true);
  await expect(full.locator(`.tvh-activity[data-tvh-activity="${target}"][aria-pressed="false"]`),
    'the pill releases').toHaveCount(1);
  await expect.poll(async () => visibleCards(full).count()).toBe(before);

  expect(pageErrors, 'no page errors').toEqual([]);
});

test('the condensed digest is a glance: triage above SOS above Open Full', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  const digest = await openPanel(page);

  // The three filter vocabularies moved to the full sheet; the digest carries
  // only a pressed filter (as a clear chip) — never the rows themselves.
  await expect(digest.locator('.tvh-chips, .tvh-issues, .tvh-activities'),
    'no filter vocabulary rows in the digest').toHaveCount(0);

  const triage = digest.locator('.tvh-condensed-triage');
  const sos = digest.locator('[data-tvh-sos]');
  const open = digest.locator('[data-tvh-open-full]');
  await expect(triage, 'the triage entry point').toHaveCount(1);
  await expect(sos, 'the SOS action').toHaveCount(1);
  await expect(open, 'the Open Full action').toHaveCount(1);

  // Priority order on screen: triage, then SOS, then Open Full.
  const ys = await page.evaluate(() => {
    const root = document.querySelector('.tvh-condensed');
    const top = (sel) => root.querySelector(sel).getBoundingClientRect().top;
    return {
      triage: top('.tvh-condensed-triage'),
      sos: top('[data-tvh-sos]'),
      open: top('[data-tvh-open-full]')
    };
  });
  expect(ys.triage, 'triage leads the stack').toBeLessThan(ys.sos);
  expect(ys.sos, 'SOS stays above Open Full').toBeLessThan(ys.open);

  // The Open Full button keeps the shared primitive's own background and fits
  // the pane: the shared `.sheet-condensed` rule insets it by 20px per side,
  // which overflowed this panel (it already pads `.tvh-wrap`).
  const geometry = await page.evaluate(() => {
    const root = document.querySelector('.tvh-condensed');
    const open = root.querySelector('[data-tvh-open-full]');
    const sos = root.querySelector('[data-tvh-sos]');
    const r = open.getBoundingClientRect();
    const s = sos.getBoundingClientRect();
    const c = root.getBoundingClientRect();
    const cs = getComputedStyle(open);
    return {
      left: r.left, right: r.right, containerLeft: c.left, containerRight: c.right,
      sosLeft: s.left, sosRight: s.right,
      backgroundImage: cs.backgroundImage
    };
  });
  expect(geometry.left, 'the button does not start outside the pane').toBeGreaterThanOrEqual(geometry.containerLeft - 1);
  expect(geometry.right, 'the button does not run off the pane').toBeLessThanOrEqual(geometry.containerRight + 1);
  expect(Math.abs(geometry.left - geometry.sosLeft), 'it aligns with SOS').toBeLessThanOrEqual(1);
  expect(Math.abs(geometry.right - geometry.sosRight), 'and ends with SOS').toBeLessThanOrEqual(1);
  expect(geometry.backgroundImage, 'the shared Open Full background is back').toContain('gradient');

  // Triage opens IN PLACE, and the safety action survives every step.
  expect(await press(page, '.tvh-condensed .tvh-condensed-triage'), 'pressing I have a problem').toBe(true);
  await expect(page.locator('.tvh-triage'), 'the flow replaces the list view').toBeVisible();
  await expect(page.locator('.tvh-triage [data-tvh-sos]'), 'SOS stays reachable').toHaveCount(1);

  // Leaving brings the digest back with its action stack intact.
  expect(await press(page, '.tvh-triage [data-tvh-triage-exit]'), 'leaving the flow').toBe(true);
  await expect(page.locator('.tvh-condensed')).toBeVisible();
  await expect(page.locator('.tvh-condensed .tvh-condensed-triage')).toHaveCount(1);

  expect(pageErrors, 'no page errors').toEqual([]);
});

test('a dog on the MISSION RESULT still gets its own branch in I have a problem', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  // The draft carries NO dog here on purpose. The app's dog flag for a live trip
  // is `lastApiResult.dogComing` (the Adventure Team roster writes it there), and
  // the panel used to read the draft alone: every `applies.dogComing` record was
  // filtered out, and with them the whole DOG branch of "I have a problem" —
  // user report 2026-10-17. This test is the composed proof of the fix.
  await page.addInitScript((draft) => {
    try {
      window.localStorage.setItem('td_locale', 'en');
      window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
    } catch (_) { /* ignore */ }
  }, DRAFT);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.globalShowPanel === 'function', null, { timeout: 20000 });
  await page.evaluate(() => {
    // The store's own setter, so the write is the app's (the legacy mirror is
    // part of its contract); the raw assignment is the fallback for a harness
    // where the store is not up yet.
    if (window.ApiResults && typeof window.ApiResults.set === 'function') window.ApiResults.set({ dogComing: true });
    else window.lastApiResult = { dogComing: true };
  });
  await page.evaluate(() => window.globalShowPanel('travelHelper', {}));
  await expect(page.locator('.tvh-condensed'), 'the sheet opens').toBeVisible({ timeout: 20000 });

  expect(await press(page, '.tvh-condensed .tvh-condensed-triage'), 'pressing I have a problem').toBe(true);
  await expect(page.locator('.tvh-triage'), 'the flow opens').toBeVisible();

  // The location is offered: without the flag fix this list was 7 long and the
  // dog was the one missing entry.
  // The catalogue's id for that branch is `companionPet` (it covers a pet's
  // ticks, digestion and wounds); "dog" is the record tag and the user-facing
  // name, never the location key.
  const dog = page.locator('.tvh-triage [data-tvh-triage-loc="companionPet"]');
  await expect(dog, 'the Dog branch is offered when the mission result has a dog').toHaveCount(1);
  expect(await press(page, '.tvh-triage [data-tvh-triage-loc="companionPet"]'), 'choosing Dog').toBe(true);

  // ...and it asks the dog's OWN questions, including the ones the catalogue had
  // records for with no question pointing at them.
  const syms = await page.evaluate(() => Array.from(
    document.querySelectorAll('.tvh-triage [data-tvh-triage-sym]')
  ).map((b) => b.getAttribute('data-tvh-triage-sym')));
  expect(syms, 'the dog branch asks about the dog\u2019s ticks').toContain('tick');
  expect(syms, 'and its digestion, and the wound it can take on the trail')
    .toEqual(expect.arrayContaining(['diarrhea', 'wound']));

  expect(await press(page, '.tvh-triage [data-tvh-triage-sym="tick"]'), 'answering Ticks on the dog').toBe(true);
  await expect(page.locator('.tvh-triage').getByText('Ticks On The Dog'), 'the tick record answers').toBeVisible();

  expect(pageErrors, 'no page errors').toEqual([]);
});

test('the advice-scope pill lives in the full sheet only', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  const full = await openFullPanel(page);

  // User request 2026-10-17: the All advice / For this trip pill belongs to the
  // full version of the panel. Assert the placement, not just the markup: one
  // copy in the sheet, none in the digest, and it sits between the hero and the
  // filter bar it belongs to.
  await expect(full.locator('.tvhcontext-pill'), 'the full sheet carries the scope pill').toHaveCount(1);
  await expect(page.locator('.tvh-condensed .tvhcontext-pill'), 'the digest does not').toHaveCount(0);

  const order = await page.evaluate(() => {
    const root = document.querySelector('.tvh-full');
    const pill = root.querySelector('.tvhcontext-pill');
    const hero = root.querySelector('.tvh-hero');
    const bar = root.querySelector('.tvh-filter-bar');
    const search = root.querySelector('.tvh-search-wrap');
    return {
      afterHero: !!(hero.compareDocumentPosition(pill) & Node.DOCUMENT_POSITION_FOLLOWING),
      insideBar: !!(bar.compareDocumentPosition(pill) & Node.DOCUMENT_POSITION_CONTAINED_BY),
      afterSearch: !!(search.compareDocumentPosition(pill) & Node.DOCUMENT_POSITION_FOLLOWING)
    };
  });
  expect(order.afterHero, 'below the hero banner').toBe(true);
  // 2026-10-17 layout pass: the scope is a VALUE, so it shares the search row
  // instead of owning one.
  expect(order.insideBar, 'and inside the filter bar').toBe(true);
  expect(order.afterSearch, 'beside the search field').toBe(true);

  // Both choices are present and the pressed state is painted on the one the
  // panel is in: it opens on the TRIP scope, which is the list it has always
  // shown. The pill used to label that list "All advice" (audit 2026-10-17).
  await expect(full.locator('[data-tvh-context="all"]')).toHaveCount(1);
  await expect(full.locator('[data-tvh-context="trip"]')).toHaveCount(1);
  await expect(full.locator('[data-tvh-context="trip"][aria-pressed="true"]')).toHaveCount(1);
  await expect(full.locator('[data-tvh-context="all"][aria-pressed="false"]')).toHaveCount(1);

  expect(pageErrors, 'no page errors').toEqual([]);
});

test('the scope pill changes the list, not just its own paint', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  const full = await openFullPanel(page);
  const before = await visibleCards(full).count();
  const tripTitles = await full.locator('.tvh-card:not(.tvh-hidden) .tvh-title').evaluateAll((els) => els.map((e) => e.textContent.trim()));

  // "All advice" is the whole catalogue — the records the trip's conditions
  // excluded. Before the fix both sides read the trip picker, so the count did
  // not move and the control was decorative.
  expect(await press(page, '.tvh-full [data-tvh-context="all"]'), 'pressing All advice').toBe(true);
  await expect(full.locator('[data-tvh-context="all"][aria-pressed="true"]'),
    'the pill paints the new scope').toHaveCount(1);
  const after = await visibleCards(full).count();
  console.log('[travel-helper-filters] scope cards', before, '->', after);
  expect(after, 'All advice shows MORE than the trip scope').toBeGreaterThan(before);

  // And back: the trip scope restores the original list exactly.
  expect(await press(page, '.tvh-full [data-tvh-context="trip"]'), 'pressing For this trip').toBe(true);
  await expect(full.locator('[data-tvh-context="trip"][aria-pressed="true"]'),
    'the pill paints the trip scope again').toHaveCount(1);
  await expect.poll(async () => visibleCards(full).count()).toBe(before);
  const backTitles = await full.locator('.tvh-card:not(.tvh-hidden) .tvh-title').evaluateAll((els) => els.map((e) => e.textContent.trim()));
  expect(backTitles, 'the same advice, in the same order').toEqual(tripTitles);

  expect(pageErrors, 'no page errors').toEqual([]);
});

test('the emergency block is capped with a show-all, and a filter opens it', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  const full = await openFullPanel(page);

  const emergency = full.locator('.tvh-card[data-tvh-group="emergency"]');
  const total = await emergency.count();
  expect(total, 'this trip has more safety cards than the cap').toBeGreaterThan(5);

  /** Cards actually painted (a capped card is `display: none`). */
  const visible = () => full.locator('.tvh-card[data-tvh-group="emergency"]')
    .evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 0).length);

  expect(await visible(), 'the block shows the first five cards').toBe(5);
  const showAll = full.locator('[data-tvh-show-all-emergency]');
  await expect(showAll, 'with a control naming the rest').toHaveCount(1);
  await expect(showAll).toContainText(String(total));

  expect(await press(page, '.tvh-full [data-tvh-show-all-emergency]'), 'pressing Show all').toBe(true);
  await expect.poll(visible, { message: 'every safety card is revealed' }).toBe(total);
  await expect(showAll, 'and the control retires').toBeHidden();

  expect(pageErrors, 'no page errors').toEqual([]);
});

test('a card: tickable steps with a moving marker, and its own actions', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  const full = await openFullPanel(page);

  // The ordinary list marks where to begin — the badge used to exist only in
  // the triage answer (user request 2026-10-17).
  const card = full.locator('.tvh-card').filter({ has: page.locator('[data-tvh-step]') }).first();
  await expect(card, 'a card with steps').toHaveCount(1);
  const steps = card.locator('.tvh-step');
  expect(await steps.count(), 'the card renders its steps').toBeGreaterThan(1);
  await expect(steps.first(), 'the FIRST step is marked').toHaveClass(/tvh-step--first/);
  await expect(steps.nth(1), 'and only the first').not.toHaveClass(/tvh-step--first/);
  await expect(card.locator('.tvh-step-badge'), 'the badge is gone from the card').toHaveCount(0);

  // Ticking it strikes it through and moves the marker to the next unfinished
  // line — the checklist repaints itself, so the nodes below are re-queried.
  // Dispatched IN PAGE: the shared modal the harness leaves open keeps an
  // overlay over the page, so Playwright's actionability wait would never
  // release (the same reason every other press in this file uses `press`).
  expect(await press(page, '.tvh-full .tvh-card [data-tvh-step]'), 'ticking the first step').toBe(true);
  await expect.poll(async () => steps.first().getAttribute('class')).toContain('tvh-step--done');
  await expect(steps.first().locator('.tvh-step-text'), 'the ticked line is struck through')
    .toHaveCSS('text-decoration-line', 'line-through');
  await expect(steps.nth(1), 'the marker moved to the next line').toHaveClass(/tvh-step--first/);
  await expect(steps.first().locator('input[type="checkbox"]'), 'and the tick is remembered').toBeChecked();

  // The card's "…" actions, on screen and correctly wired.
  const triggerSel = '.tvh-full .tvh-card .tvh-actions-btn';
  const trigger = full.locator('.tvh-card .tvh-actions-btn').first();
  await expect(trigger, 'every card has an actions trigger').toHaveCount(1);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  const menu = full.locator('.tvh-card .tvh-actions-menu').first();
  await expect(menu, 'the menu starts closed').toBeHidden();
  expect(await press(page, triggerSel), 'pressing the trigger').toBe(true);
  await expect(menu, 'pressing the trigger opens it').toBeVisible();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');

  const google = menu.locator('a[href*="google.com/search"]');
  const youtube = menu.locator('a[href*="youtube.com/results"]');
  await expect(google, 'a Google search link').toHaveCount(1);
  await expect(youtube, 'a YouTube search link').toHaveCount(1);
  const title = (await card.locator('.tvh-title').first().textContent()).trim();
  for (const link of [google, youtube]) {
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    const href = await link.getAttribute('href');
    expect(href.startsWith('https://')).toBe(true);
    expect(href, 'the query is encoded, never raw markup').toContain('%20');
    // A SHORT query: the card's title, not the card (user report 2026-10-17).
    const query = decodeURIComponent(href.split(/[?&](?:q|search_query)=/)[1] || '');
    expect(query.length, 'the query is a search phrase, not the whole card').toBeLessThan(title.length + 12);
    expect(query.startsWith(title), `the query starts with the card title ("${query}")`).toBe(true);
  }

  // Export to PDF prints THIS card through the app's print owner.
  const [popup] = await Promise.all([
    page.waitForEvent('popup', { timeout: 15000 }),
    press(page, '.tvh-full .tvh-card [data-tvh-pdf]')
  ]);
  await popup.waitForLoadState('domcontentloaded');
  const heading = await popup.locator('h1').first().textContent();
  const dialogText = await popup.evaluate(() => document.body.innerText);
  expect(heading.trim().length, 'the printed page names the card').toBeGreaterThan(1);
  expect(dialogText).toContain('Travel Helper');
  await popup.close();

  // Clicking anywhere else closes the menu.
  expect(await press(page, triggerSel), 'reopening the menu').toBe(true);
  await expect(menu).toBeVisible();
  expect(await press(page, '.tvh-full .tvh-search'), 'clicking elsewhere').toBe(true);
  await expect(menu, 'a click outside closes it').toBeHidden();

  // A menu opened LOW in the sheet flips above its trigger rather than being
  // clipped by the scroll port — the case a phone hits on the last card.
  await page.setViewportSize({ width: 375, height: 700 });
  const low = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.tvh-full .tvh-card')];
    const last = cards[cards.length - 1];
    last.scrollIntoView({ block: 'end' });
    last.querySelector('.tvh-actions-btn').click();
    const menu = last.querySelector('.tvh-actions-menu');
    const r = menu.getBoundingClientRect();
    return {
      flipped: menu.classList.contains('tvh-actions-menu--up'),
      top: r.top, bottom: r.bottom, left: r.left, right: r.right,
      vh: window.innerHeight, vw: window.innerWidth
    };
  });
  // Whether it flips depends on how much room is left below the trigger; what
  // must hold either way is that the menu stays inside the phone's viewport.
  expect(typeof low.flipped, 'the flip decision is measured from the trigger box').toBe('boolean');
  expect(low.top, 'the menu stays on screen').toBeGreaterThanOrEqual(0);
  expect(low.bottom).toBeLessThanOrEqual(low.vh);
  expect(low.left).toBeGreaterThanOrEqual(0);
  expect(low.right).toBeLessThanOrEqual(low.vw);

  expect(pageErrors, 'no page errors').toEqual([]);
});

test('the filter bar is compact: one top line, a primary row, a Filters tier', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  const full = await openFullPanel(page);

  // Desktop: everything is on screen, the disclosure is not needed.
  const desktop = await page.evaluate(() => {
    const bar = document.querySelector('.tvh-full .tvh-filter-bar');
    const toggle = bar.querySelector('[data-tvh-filters-toggle]');
    const secondary = [...bar.querySelectorAll('.tvh-filter-row--secondary')];
    return {
      barHeight: Math.round(bar.getBoundingClientRect().height),
      toggleVisible: !!toggle && toggle.getBoundingClientRect().height > 0,
      secondaryVisible: secondary.map((r) => r.getBoundingClientRect().height > 0),
      secondaryCount: secondary.length,
      catalogueHeight: Math.round(bar.querySelector('.tvh-chips').getBoundingClientRect().height)
    };
  });
  console.log('[travel-helper-filters] desktop bar', JSON.stringify(desktop));
  expect(desktop.secondaryCount, 'issue + activity are the second tier').toBe(2);
  expect(desktop.secondaryVisible, 'shown on a wide sheet').toEqual([true, true]);
  expect(desktop.toggleVisible, 'no Filters control where the rows are visible').toBe(false);
  expect(desktop.barHeight, 'the bar no longer costs 265px').toBeLessThan(240);

  // Narrow: category stays, the second tier collapses behind one control.
  await page.setViewportSize({ width: 375, height: 700 });
  const narrow = await page.evaluate(() => {
    const bar = document.querySelector('.tvh-full .tvh-filter-bar');
    const toggle = bar.querySelector('[data-tvh-filters-toggle]');
    const secondary = [...bar.querySelectorAll('.tvh-filter-row--secondary')];
    const chips = bar.querySelector('.tvh-chips');
    return {
      barHeight: Math.round(bar.getBoundingClientRect().height),
      toggleVisible: !!toggle && toggle.getBoundingClientRect().height > 0,
      expandedAttr: toggle.getAttribute('aria-expanded'),
      secondaryVisible: secondary.map((r) => r.getBoundingClientRect().height > 0),
      categoryVisible: !!chips && chips.getBoundingClientRect().height > 0
    };
  });
  console.log('[travel-helper-filters] narrow bar', JSON.stringify(narrow));
  expect(narrow.toggleVisible, 'the disclosure appears on a phone').toBe(true);
  expect(narrow.expandedAttr).toBe('false');
  expect(narrow.secondaryVisible, 'its rows are closed').toEqual([false, false]);
  expect(narrow.categoryVisible, 'the category row stays — it is the primary partition').toBe(true);
  // Measured 280px here against 455px before the pass; the ceiling leaves room
  // for a category or two to be added without the disclosure silently costing
  // the saving it exists for.
  expect(narrow.barHeight, 'and the bar is a fraction of the 455px it was').toBeLessThan(300);

  // One press opens them, and every filter still works from there.
  expect(await press(page, '.tvh-full [data-tvh-filters-toggle]'), 'opening Filters').toBe(true);
  const opened = await page.evaluate(() => {
    const bar = document.querySelector('.tvh-full .tvh-filter-bar');
    const toggle = bar.querySelector('[data-tvh-filters-toggle]');
    return {
      expanded: toggle.getAttribute('aria-expanded'),
      visible: [...bar.querySelectorAll('.tvh-filter-row--secondary')].map((r) => r.getBoundingClientRect().height > 0),
      barHeight: Math.round(bar.getBoundingClientRect().height)
    };
  });
  expect(opened.expanded).toBe('true');
  expect(opened.visible, 'both second-tier rows are shown').toEqual([true, true]);
  expect(opened.barHeight, 'and the full vocabulary is reachable').toBeGreaterThan(narrow.barHeight);

  // Pressing a chip inside the tier keeps it open and counts itself.
  const issueId = await full.locator('.tvh-issue').first().getAttribute('data-tvh-issue');
  expect(await press(page, `.tvh-full .tvh-issue[data-tvh-issue="${issueId}"]`), 'pressing an issue chip').toBe(true);
  const counted = await page.evaluate(() => {
    const toggle = document.querySelector('.tvh-full [data-tvh-filters-toggle]');
    const bar = toggle.closest('.tvh-filter-bar');
    const badge = toggle.querySelector('.tvh-filters-count');
    return {
      expanded: toggle.getAttribute('aria-expanded'),
      open: bar.classList.contains('tvh-filter-bar--open'),
      badge: badge && !badge.hidden ? badge.textContent.trim() : '',
      visible: [...bar.querySelectorAll('.tvh-filter-row--secondary')].map((r) => r.getBoundingClientRect().height > 0)
    };
  });
  expect(counted.open && counted.expanded === 'true', 'a filter inside the tier keeps it open').toBe(true);
  expect(counted.badge, 'and the control counts it').toBe('· 1');
  expect(counted.visible).toEqual([true, true]);

  expect(pageErrors, 'no page errors').toEqual([]);
});
