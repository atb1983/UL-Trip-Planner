'use strict';
/**
 * .freebuff/td-i18n-review.cjs — the Trip Designer i18n/a11y review follow-ups,
 * proven in the SERVED app (headless Chromium against public/).
 *
 * Review findings this pins:
 *  1. six When-chip labels (SOON / TODAY / TOMORROW / +2d / Quick (2-3h) /
 *     Day Trip) were English literals — now [data-i18n] keys in BOTH dict
 *     surfaces, with the icon in the VALUE (a [data-i18n] node is rewritten to
 *     textContent, so an icon left in the button is stripped).
 *  2. the Surprise-Me modal body (desc + 4 moods + Generate CTA) was English —
 *     now rebuilt per open through tdI18nText, so a language switch before
 *     opening is respected.
 *  3. the Crew "Add" card was English — now resolved at render time.
 *  4. the presets-banner collapse toggle had a SECOND dead wiring block
 *     (retired #td-presets-section, aria-checked on a disclosure, a second
 *     encoding of td_presets_collapsed). It is gone; the live owner
 *     (tdTogglePresetsBanner) must still collapse/expand.
 *  5. .presets-banner-h is the toggle itself and was a 28px touch target — it
 *     now owes the 44px floor on touch viewports only.
 *  6. the designer's own inputs use :focus-visible (a text input still shows
 *     the ring when clicked).
 *
 * Run: node .freebuff/td-i18n-review.cjs   (exit 0 = every check passes)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4933;

async function launchAny() {
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (require('fs').existsSync(CACHED)) tries.push({ executablePath: CACHED });
  tries.push({}, { channel: 'msedge' }, { channel: 'chrome' });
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

/** Mount the designer (the caller waits out its deferred wiring). */
const MOUNT = (locale) => {
  const canvas = document.getElementById('shell-canvas');
  document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
  if (canvas && typeof window.globalMountTripDesignerView === 'function') {
    window.globalMountTripDesignerView(canvas, { locale: locale });
  }
  return !!canvas;
};

/** Read every surface this change touched (after the mount has settled). */
const READ = (locale) => {
  const canvas = document.getElementById('shell-canvas');
  const btn = (sel) => canvas.querySelector(sel);
  const label = (sel) => {
    const el = btn(sel);
    return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : null;
  };
  const chips = {};
  ['now', 'today', 'tomorrow', '+2'].forEach((seg) => {
    chips['start:' + seg] = label('.td-when-chip[data-start-segment="' + seg + '"]');
  });
  ['0.1', '1', 'overnight', '2', '3'].forEach((d) => {
    chips['dur:' + d] = label('.td-when-chip[data-duration-days="' + d + '"]');
  });
  const groups = Array.prototype.map.call(
    canvas.querySelectorAll('.td-when-group-label'), (el) => String(el.textContent).trim());
  const groupArias = Array.prototype.map.call(
    canvas.querySelectorAll('.td-when-segments'), (el) => el.getAttribute('aria-label'));
  const addCard = btn('#td-add-crew-member');
  const whoBadge = btn('[data-badge="who"]');
  const banner = btn('#td-presets-banner');
  const toggle = btn('#td-presets-toggle');
  const bannerH = btn('.presets-banner-h');

  // Surprise Me → capture the body the shared modal receives.
  let aiBody = null;
  const realShow = window.globalShowSharedModal;
  window.globalShowSharedModal = function (cfg) { aiBody = (cfg && cfg.bodyHtml) || null; return null; };
  const aiChip = btn('#td-presets .td-preset[data-preset="ai"]');
  if (aiChip) aiChip.click();
  window.globalShowSharedModal = realShow;

  // The presets toggle must still collapse/expand (the dead block is gone).
  let toggleState = null;
  if (toggle && banner) {
    toggle.click();
    const collapsedAfterFirst = banner.classList.contains('collapsed');
    const expandedAria = toggle.getAttribute('aria-expanded');
    toggle.click();
    toggleState = {
      collapsedAfterFirst: collapsedAfterFirst,
      collapsedAria: expandedAria,
      reExpanded: !banner.classList.contains('collapsed'),
      reExpandedAria: toggle.getAttribute('aria-expanded'),
    };
  }
  return {
    locale: (window.__tripDesignerLocale || null),
    chips: chips,
    groups: groups,
    groupArias: groupArias,
    addCardText: addCard ? String(addCard.querySelector('.name').textContent).trim() : null,
    addCardAria: addCard ? addCard.getAttribute('aria-label') : null,
    whoBadge: whoBadge ? String(whoBadge.textContent).trim() : null,
    aiBody: aiBody,
    bannerMinH: bannerH ? getComputedStyle(bannerH).minHeight : null,
    toggleState: toggleState,
    // A text input must still show its focus ring when CLICKED (a text input
    // matches :focus-visible on any focus, so :focus-visible loses nothing).
    focusRing: (() => {
      const inputs = canvas.querySelectorAll('input[type="text"], input:not([type])');
      for (let i = 0; i < inputs.length; i++) {
        const el = inputs[i];
        if (!el.offsetParent || el.classList.contains('td-hidden')) continue;
        el.focus();
        const cs = getComputedStyle(el);
        const ring = (cs.boxShadow && cs.boxShadow !== 'none') || (cs.outlineStyle && cs.outlineStyle !== 'none' && cs.outlineWidth !== '0px');
        return { cls: el.className, ring: !!ring };
      }
      return null;
    })(),
  };
};

const checks = [];
const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });

const ES_START = { now: '⚡ PRONTO', today: '☀️ HOY', tomorrow: '🌅 MAÑANA', '+2': '📅 +2d' };
const ES_DUR = {
  '0.1': '⚡ Rápido (2-3 h)', '1': '🥾 Excursión de día', overnight: '🌙 Pernocta',
  '2': '⛺ 2 días', '3': '🏔️ 3 días',
};
const EN_START = { now: '⚡ SOON', today: '☀️ TODAY', tomorrow: '🌅 TOMORROW', '+2': '📅 +2d' };

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });

  await page.evaluate((l) => {
    try { localStorage.setItem('td_locale', l); } catch (e) { /* explicit prop still wins */ }
  }, 'es');
  await page.evaluate(MOUNT, 'es');
  // The presets-toggle wiring + banner-state restore run in the mount's
  // deferred setTimeout — click the toggle only after it has run.
  await page.waitForTimeout(1000);
  const es = await page.evaluate(READ, 'es');

  console.log('\n── ES chips\n' + JSON.stringify(es.chips, null, 2));
  console.log('── ES groups ' + JSON.stringify(es.groups) + ' arias ' + JSON.stringify(es.groupArias));
  console.log('── ES crew add ' + JSON.stringify({ text: es.addCardText, aria: es.addCardAria, badge: es.whoBadge }));
  console.log('── ES banner min-height ' + es.bannerMinH + '  toggle ' + JSON.stringify(es.toggleState));
  console.log('── focus ring ' + JSON.stringify(es.focusRing));
  console.log('── ES surprise body\n' + String(es.aiBody).replace(/></g, '>\n<').slice(0, 900));

  ok('ES: every Trip Start chip renders its Spanish label',
    Object.keys(ES_START).every((k) => es.chips['start:' + k] === ES_START[k]),
    JSON.stringify(es.chips));
  ok('ES: every Trip Duration chip renders its Spanish label',
    Object.keys(ES_DUR).every((k) => es.chips['dur:' + k] === ES_DUR[k]),
    JSON.stringify(es.chips));
  ok('ES: no English When chip label survives',
    Object.keys(es.chips).every((k) => !/SOON|TODAY|TOMORROW|Quick \(2-3h\)|Day Trip|2-Day|3-Day/.test(String(es.chips[k]))),
    JSON.stringify(es.chips));
  ok('ES: both When group labels are Spanish',
    es.groups.indexOf('Inicio del viaje') !== -1 && es.groups.indexOf('Duración del viaje') !== -1,
    JSON.stringify(es.groups));
  ok('ES: the group aria-labels are Spanish (template attribute pass)',
    es.groupArias.indexOf('Inicio rápido') !== -1 && es.groupArias.indexOf('Duración rápida') !== -1,
    JSON.stringify(es.groupArias));
  ok('ES: the Crew Add card renders Spanish text + aria-label',
    es.addCardText === 'Añadir' && es.addCardAria === 'Añadir persona o mascota',
    JSON.stringify({ t: es.addCardText, a: es.addCardAria }));
  ok('ES: the Who badge word is Spanish (both writers share the key)',
    /en el equipo/.test(String(es.whoBadge)), es.whoBadge);
  ok('ES: the Surprise-Me body is fully Spanish',
    es.aiBody && es.aiBody.indexOf('Elige un estilo') !== -1
    && es.aiBody.indexOf('Un fin de semana relajado') !== -1
    && es.aiBody.indexOf('Un pico desafiante') !== -1
    && es.aiBody.indexOf('Algo con grandes vistas') !== -1
    && es.aiBody.indexOf('Una travesía de varios días') !== -1
    && es.aiBody.indexOf('Generar viaje') !== -1,
    String(es.aiBody).slice(0, 200));
  ok('ES: no English mood/CTA string survives in the body',
    es.aiBody && es.aiBody.indexOf('A relaxing weekend') === -1 && es.aiBody.indexOf('Generate Trip') === -1,
    '');
  ok('ES: each mood option carries aria-pressed (not colour-only)',
    es.aiBody && (es.aiBody.match(/aria-pressed="false"/g) || []).length === 4,
    '');
  ok('the presets toggle still collapses and re-expands (dead block removed)',
    es.toggleState && es.toggleState.collapsedAfterFirst === true
    && es.toggleState.collapsedAria === 'false'
    && es.toggleState.reExpanded === true && es.toggleState.reExpandedAria === 'true',
    JSON.stringify(es.toggleState));
  ok('desktop keeps the dense 28px banner header', es.bannerMinH === '28px', es.bannerMinH);
  ok('a designer text input still shows its focus ring when focused',
    !es.focusRing || es.focusRing.ring === true, JSON.stringify(es.focusRing));

  // ── Control: the same mount in English keeps the English labels ─────────
  await page.evaluate(() => { try { localStorage.setItem('td_locale', 'en'); } catch (e) {} });
  await page.evaluate(MOUNT, 'en');
  await page.waitForTimeout(1000);
  const en = await page.evaluate(READ, 'en');
  ok('EN control: the chips stay English (the key never replaces the label)',
    Object.keys(EN_START).every((k) => en.chips['start:' + k] === EN_START[k])
    && en.chips['dur:1'] === '🥾 Day Trip' && en.chips['dur:0.1'] === '⚡ Quick (2-3h)',
    JSON.stringify(en.chips));
  ok('EN control: the Crew Add card is English again',
    en.addCardText === 'Add' && en.addCardAria === 'Add person or pet companion',
    JSON.stringify({ t: en.addCardText, a: en.addCardAria }));

  // ── Touch: the toggle owes the 44px floor where a finger taps ───────────
  const touch = await browser.newPage({
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
  });
  await touch.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await touch.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await touch.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
  const touchMin = await touch.evaluate(() => {
    const canvas = document.getElementById('shell-canvas');
    if (canvas && typeof window.globalMountTripDesignerView === 'function') {
      window.globalMountTripDesignerView(canvas, { locale: 'en' });
    }
    const h = canvas.querySelector('.presets-banner-h');
    return h ? { min: getComputedStyle(h).minHeight, h: h.getBoundingClientRect().height } : null;
  });
  console.log('── touch banner header ' + JSON.stringify(touchMin));
  ok('touch: the banner header reaches the 44px floor',
    touchMin && parseFloat(touchMin.min) >= 44, JSON.stringify(touchMin));

  if (errors.length) console.log('\nPAGE ERRORS ' + JSON.stringify(errors.slice(0, 4)));
  const failed = checks.filter((c) => !c.p);
  checks.forEach((c) => console.log((c.p ? '  ✓ ' : '  ✗ ') + c.n + (c.d ? '  [' + c.d + ']' : '')));
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' designer i18n-review checks passed'
    + (failed.length ? ' — FAILED: ' + failed.map((f) => f.n).join('; ') : ''));
  await browser.close();
  harness.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
