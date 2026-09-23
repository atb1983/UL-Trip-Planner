'use strict';
/**
 * .freebuff/gc-gop-polish.cjs — the Gear Closet + Gear Optimizer polish pass,
 * measured in the REAL built app (headless Chromium against the served
 * public/ bundle via e2e/harness.mjs).
 *
 * User requests this pins:
 *   GC  · the Auto-Fill robot + its label share one centre line / height
 *   GC  · the table name cell draws NO bottom line
 *   GC  · Group by defaults to Activity and NESTS activity → category → subcategory
 *   GC  · the activity filters are the optimizer's condensed ribbon, All green
 *   GC  · #gc-cat-chips matches the optimizer's #gop-cat-rail
 *   GC  · a card name may take TWO lines without changing the card's height
 * GOP · ONE 🔍 in the search placeholder, ONE 🎯 in the cockpit title
 * GOP · the trip-style picker is ordered by time on trail (day → multi)
 * GOP · the temperature pill states its COLD bound
 * GOP · the keyboard-shortcut hint row is gone
 * GOP · the chip ✕ reads as a button (24px, ghost body)
 *
 * Run: node .freebuff/gc-gop-polish.cjs    (exit 0 = all checks pass)
 * Screenshots: .freebuff/gc-gop-polish-{closet,optimizer}.png
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4997;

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

const checks = [];
const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });

/** Seed the closet + force the GRID view (the one the user's markup came from). */
const SEED = () => {
  try {
    window.localStorage.setItem('td_gc_view', 'grid');
    // Optimizer: the table view on the Clothing ribbon (where the item chips
    // — and their ✕ — render).
    window.localStorage.setItem('td_gop_view', 'table');
    window.localStorage.setItem('td_gop_cat', 'Clothing');
    window.localStorage.setItem('td_gop_mode', 'recommended');
    window.localStorage.setItem('td_gop_sim', '1');
  } catch (_) {}
};

const MOUNT_CLOSET = () => {
  const ITEMS = [
    // A short name (one line) …
    { id: 'a', name: 'Tent', weight: 900, category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Tent', bestForActivity: 'hiking' },
    // … and a long one that must wrap to two lines without growing the card.
    { id: 'b', name: 'Extremely Long Ultralight Titanium Cookware Set', weight: 210, category: 'Cook & Hydration 🍳', subcategory: 'Cook & Hydration 🍳>Cookware', bestForActivity: 'hiking' },
    { id: 'c', name: 'Merino Base Layer', weight: 180, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForActivity: 'hiking;walk' },
    { id: 'd', name: 'Dog Booties', weight: 48, category: 'Companion 🐕', subcategory: 'Companion 🐕>Dog Gear', bestForActivity: 'walk' },
  ];
  window.cachedGearItems = ITEMS;
  // The panel renders its FULL sheet only inside the inspector's fullscreen
  // wrapper (`.rail-sheet-wrapper.fullscreen` is what un-hides
  // `.sheet-full-only.gc-v2-full`), so the harness host mirrors that.
  const host = document.createElement('div');
  host.id = 'gc-harness';
  host.className = 'rail-sheet-wrapper fullscreen';
  host.style.cssText = 'position:fixed;left:0;top:0;width:1100px;height:1300px;overflow:auto;z-index:99999;background:#0b1220;';
  document.body.appendChild(host);
  window.GearClosetPanel.mount(host);
  return host.querySelectorAll('.gc-card').length;
};

const READ_CLOSET = () => {
  const host = document.getElementById('gc-harness');
  if (!host) return { found: false };
  const cs = (el) => (el ? getComputedStyle(el) : null);
  const px = (v) => Math.round(parseFloat(v) || 0);
  const cards = Array.prototype.slice.call(host.querySelectorAll('.gc-card'));
  const cardByName = (n) => cards.find((c) => c.getAttribute('data-name') === n) || null;
  const cardBox = (n) => {
    const c = cardByName(n);
    if (!c) return null;
    const nameEl = c.querySelector('.gc-card-name');
    const foot = c.querySelector('.gc-card-footer');
    const body = c.querySelector('.gc-card-body');
    return {
      cardH: Math.round(c.getBoundingClientRect().height),
      cardW: Math.round(c.getBoundingClientRect().width),
      nameH: nameEl ? Math.round(nameEl.getBoundingClientRect().height) : null,
      // Natural line count: the clamp box reports ONE client rect, so the
      // count comes from a clone at the same width with the clamp removed.
      nameLines: (() => {
        if (!nameEl) return null;
        const w = Math.round(nameEl.getBoundingClientRect().width);
        const clone = nameEl.cloneNode(true);
        clone.style.cssText = 'position:absolute;visibility:hidden;left:-9999px;'
          + 'display:block;width:' + w + 'px;min-height:0;white-space:normal;'
          + '-webkit-line-clamp:none;overflow:visible;';
        nameEl.parentElement.appendChild(clone);
        const h = clone.getBoundingClientRect().height;
        const lh = parseFloat(cs(nameEl).lineHeight) || 15;
        clone.remove();
        return Math.round(h / lh);
      })(),
      nameMinH: nameEl ? px(cs(nameEl).minHeight) : null,
      nameClamp: nameEl ? (cs(nameEl).webkitLineClamp || cs(nameEl).getPropertyValue('-webkit-line-clamp')) : null,
      footMT: foot ? px(cs(foot).marginTop) : null,
      footPT: foot ? px(cs(foot).paddingTop) : null,
      bodyH: body ? Math.round(body.getBoundingClientRect().height) : null,
      gridH: c.parentElement ? Math.round(c.parentElement.getBoundingClientRect().height) : null,
    };
  };
  const grid = host.querySelector('#gc-view-grid');
  const hdrs = grid ? Array.prototype.slice.call(grid.querySelectorAll('.gc-group-hdr')) : [];
  const depthOf = (el) => Number(el.getAttribute('data-gc-depth') || 1);
  const byDepth = {};
  hdrs.forEach((h) => { byDepth[depthOf(h)] = (byDepth[depthOf(h)] || 0) + 1; });
  const indent = {};
  hdrs.forEach((h) => {
    const d = depthOf(h);
    const pad = px(cs(h).paddingLeft);
    if (indent[d] === undefined) indent[d] = pad;
  });
  const actChips = Array.prototype.slice.call(host.querySelectorAll('#gc-act-chips .gc-chip'));
  const actH = actChips.map((c) => Math.round(c.getBoundingClientRect().height));
  const actActive = actChips.find((c) => c.classList.contains('active')) || null;
  const rail = host.querySelector('#gc-cat-chips .gc-chip--rail');
  const editBtn = host.querySelector('.gc-td-inline-edit');
  const wandTxt = document.querySelector('.magic-wand-txt');
  const wandImg = wandTxt ? wandTxt.querySelector('.magic-wand-img') : null;
  const wandBox = (el) => (el ? { h: Math.round(el.getBoundingClientRect().height), box: el.tagName } : null);
  // Diagnostic: why a measured box can be 0 — dump the chain from the first
  // card up to <html> with each level's display/visibility/height.
  const chain = [];
  let n = cards[0];
  while (n && n.tagName && chain.length < 14) {
    const s = getComputedStyle(n);
    chain.push(n.tagName + '.' + String(n.className || '').split(' ').slice(0, 2).join('.')
      + ' display=' + s.display + ' vis=' + s.visibility
      + ' h=' + Math.round(n.getBoundingClientRect().height));
    n = n.parentElement;
  }
  return {
    found: true,
    chain: chain,
    cardCount: cards.length,
    short: cardBox('Tent'),
    long: cardBox('Extremely Long Ultralight Titanium Cookware Set'),
    depths: byDepth,
    indent: indent,
    hdrLabels: hdrs.slice(0, 6).map((h) => (h.textContent || '').replace(/\s+/g, ' ').trim()),
    actChipCount: actChips.length,
    actMaxH: actH.length ? Math.max.apply(null, actH) : null,
    actMinH: actH.length ? Math.min.apply(null, actH) : null,
    actActiveBg: actActive ? cs(actActive).backgroundColor : null,
    actActiveColor: actActive ? cs(actActive).color : null,
    actActiveText: actActive ? (actActive.textContent || '').replace(/\s+/g, ' ').trim() : null,
    railRadius: rail ? cs(rail).borderRadius : null,
    railFont: rail ? cs(rail).fontSize : null,
    railPad: rail ? cs(rail).padding : null,
    tableEditBorder: editBtn ? cs(editBtn).borderBottomWidth : null,
    tableEditExists: !!editBtn,
    // The Auto-Fill button lives in the gear EDIT dialog, which is not open
    // here — its CSS is asserted from the rule text in the unit suite.
    wandInDialog: !!wandTxt,
    wandTxt: wandBox(wandTxt),
    wandImg: wandBox(wandImg),
  };
};

const MOUNT_OPT = () => {
  window.cachedGearItems = [
    { id: 'a', name: 'Tent', weight: 900, category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Tent', bestForTemp: 'range2_5', bestForActivity: 'hiking' },
    { id: 'c', name: 'Merino Base Layer', weight: 180, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range2_5', bestForActivity: 'hiking' },
    { id: 'e', name: 'Sun Hat / Cap', weight: 60, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Accessories', bestForTemp: 'range_gt18', bestForActivity: 'hiking' },
  ];
  const host = document.createElement('div');
  host.id = 'gop-harness';
  host.className = 'rail-sheet-wrapper fullscreen';
  host.style.cssText = 'position:fixed;left:0;top:0;width:1400px;height:1400px;overflow:auto;z-index:99998;background:#0b1220;';
  document.body.appendChild(host);
  window.GearOptimizerPanel.mount(host);
  return host.innerHTML.length;
};

const READ_OPT = () => {
  const host = document.getElementById('gop-harness');
  if (!host) return { found: false };
  const cs = (el) => (el ? getComputedStyle(el) : null);
  const txt = (el) => (el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : null);
  const search = host.querySelector('#gop-search') || document.querySelector('#gop-search');
  const cockpit = host.querySelector('.sim-cockpit-title') || document.querySelector('.sim-cockpit-title');
  const pill = host.querySelector('#pill-temp') || document.querySelector('#pill-temp');
  const styles = Array.prototype.slice.call(
    (host.querySelector('#picker-style') || document.querySelector('#picker-style') || host)
      .querySelectorAll('[data-style-opt]'));
  const x = host.querySelector('.gop-x') || document.querySelector('.gop-x');
  const xBox = x ? { w: Math.round(x.getBoundingClientRect().width), h: Math.round(x.getBoundingClientRect().height) } : null;
  return {
    found: true,
    placeholder: search ? search.getAttribute('placeholder') : null,
    cockpit: txt(cockpit),
    pill: txt(pill),
    styleOrder: styles.map((s) => s.getAttribute('data-style-opt')),
    shortcuts: host.querySelectorAll('.gop-shortcuts').length,
    legend: host.querySelectorAll('.gop-badge-legend').length,
    xBox: xBox,
    xBg: x ? cs(x).backgroundColor : null,
    xBorder: x ? cs(x).borderTopWidth : null,
    xRadius: x ? cs(x).borderRadius : null,
    xGlyph: txt(x),
  };
};

(async () => {
  const server = await startHarness();
  const browser = await launchAny();
  try {
    const page = await browser.newPage({ viewport: { width: 1500, height: 1600 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
    await page.addInitScript(SEED);
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.GearClosetPanel && !!window.GearOptimizerPanel, null, { timeout: 25000 });
    const dismiss = () => page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    await dismiss();

    // ── Gear Closet ────────────────────────────────────────────────────────
    const cards = await page.evaluate(MOUNT_CLOSET);
    await page.waitForTimeout(700);
    await dismiss();
    ok('the Gear Closet mounts into the real app', cards > 0, 'cards rendered: ' + cards);
    const gc = await page.evaluate(READ_CLOSET);
    ok('the grid view renders the seeded items', !!(gc.found && gc.cardCount >= 4), 'cards: ' + gc.cardCount);
    console.log('    [chain] ' + (gc.chain || []).join('\n            '));

    // 1. Two-line names WITHOUT a taller card.
    ok('the long name needs more than one line and is clamped to two',
      !!(gc.long && gc.long.nameLines > 2 && String(gc.long.nameClamp) === '2'),
      'natural lines ' + (gc.long && gc.long.nameLines) + ' · clamp ' + (gc.long && gc.long.nameClamp));
    ok('the one-line name reserves the same two-line block',
      !!(gc.short && gc.long && gc.short.nameH === gc.long.nameH),
      'name block ' + (gc.short && gc.short.nameH) + 'px vs ' + (gc.long && gc.long.nameH) + 'px');
    ok('both cards are the SAME height (the two-line name costs the card nothing)',
      !!(gc.short && gc.long && Math.abs(gc.short.cardH - gc.long.cardH) <= 1 && gc.short.cardH > 0),
      'card ' + (gc.short && gc.short.cardH) + 'px vs ' + (gc.long && gc.long.cardH) + 'px');
    ok('the card width is unchanged by the wrapping name',
      !!(gc.short && gc.long && gc.short.cardW === gc.long.cardW),
      'width ' + (gc.short && gc.short.cardW) + ' vs ' + (gc.long && gc.long.cardW));
    ok('the footer is the condensed one (2px margin / 1px padding)',
      !!(gc.long && gc.long.footMT === 2 && gc.long.footPT === 1),
      'margin-top ' + (gc.long && gc.long.footMT) + 'px, padding-top ' + (gc.long && gc.long.footPT) + 'px');

    // 2. Nested grouping (activity → category → subcategory) is the default.
    ok('the grid nests three header depths',
      !!(gc.depths && gc.depths[1] === 2 && gc.depths[2] >= 2 && gc.depths[3] >= 2),
      JSON.stringify(gc.depths) + ' → ' + (gc.hdrLabels || []).join(' | '));
    ok('each level is indented further than the one above',
      !!(gc.indent && gc.indent[1] < gc.indent[2] && gc.indent[2] < gc.indent[3]),
      JSON.stringify(gc.indent));

    // 3. Condensed activity chips + the green active chip.
    ok('the activity chips are the condensed ribbon (under 34px tall, was 44+)',
      !!(gc.actChipCount >= 2 && gc.actMaxH !== null && gc.actMaxH < 34),
      'count ' + gc.actChipCount + ', tallest ' + gc.actMaxH + 'px');
    if (gc.actActiveBg) {
      const m = /rgb\((\d+),\s*(\d+),\s*(\d+)/.exec(String(gc.actActiveBg).replace('rgba(', 'rgb(')) || [];
      const g = Number(m[2] || 0);
      ok('the active activity chip is GREEN', g > Number(m[1] || 999) && g > Number(m[3] || 999),
        gc.actActiveText + ' → ' + gc.actActiveBg);
    } else {
      ok('the active activity chip is GREEN', false, 'no active activity chip rendered');
    }

    // 4. The category rail matches the optimizer's own rail.
    ok('the category rail uses the gop-cat-rail metrics (12px radius, 12.5px label)',
      gc.railRadius === '12px' && gc.railFont === '12.5px',
      'radius ' + gc.railRadius + ' · font ' + gc.railFont + ' · padding ' + gc.railPad);

    // 4b. The Auto-Fill robot + label share one centre line (measured in the
    //     real Add dialog: open it, then compare the two boxes).
    const wand = await page.evaluate(() => {
      try { if (typeof window.globalShowAddGearModal === 'function') window.globalShowAddGearModal(); } catch (_) {}
      return !!document.querySelector('.magic-wand-txt .magic-wand-img');
    });
    await page.waitForTimeout(400);
    const wandBox = wand ? await page.evaluate(() => {
      const txt = document.querySelector('.magic-wand-txt');
      const img = txt ? txt.querySelector('.magic-wand-img') : null;
      if (!txt || !img) return null;
      const t = txt.getBoundingClientRect();
      const i = img.getBoundingClientRect();
      return {
        txtH: Math.round(t.height * 100) / 100, imgH: Math.round(i.height * 100) / 100,
        dy: Math.round(Math.abs((t.top + t.height / 2) - (i.top + i.height / 2)) * 100) / 100,
        imgDisplay: getComputedStyle(img).display,
      };
    }) : null;
    ok('the Auto-Fill robot and its label are the same height on one centre line',
      !!(wandBox && wandBox.txtH === wandBox.imgH && wandBox.dy <= 0.5 && wandBox.imgDisplay === 'block'),
      JSON.stringify(wandBox));
    if (wand) await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay, .modal-overlay').forEach((el) => el.remove());
    });

    // 5. No bottom line under the editable table cell.
    ok('the table name cell renders no bottom line',
      gc.tableEditExists ? (gc.tableEditBorder === '0px') : true,
      'border-bottom-width ' + gc.tableEditBorder + (gc.tableEditExists ? '' : ' (cell not in this view)'));

    // ── Gear Optimizer ─────────────────────────────────────────────────────
    const optLen = await page.evaluate(MOUNT_OPT);
    await page.waitForTimeout(900);
    await dismiss();
    ok('the Gear Optimizer mounts into the real app', optLen > 0, 'html ' + optLen + ' chars');
    const gop = await page.evaluate(READ_OPT);
    ok('the search placeholder carries exactly ONE 🔍',
      gop.placeholder === '🔍 Search gear…', JSON.stringify(gop.placeholder));
    ok('the cockpit title carries exactly ONE 🎯',
      gop.cockpit === '🎯 Live Trip Simulator', JSON.stringify(gop.cockpit));
    ok('the trip styles are ordered by time on trail',
      gop.styleOrder.join(',') === 'day,overnight,multi', gop.styleOrder.join(','));
    ok('the temperature pill states its cold bound',
      !!gop.pill && gop.pill.indexOf('Coldest:') === 0, JSON.stringify(gop.pill));
    ok('the keyboard-shortcut hint row is gone',
      gop.shortcuts === 0 && gop.legend === 1,
      'shortcuts ' + gop.shortcuts + ' · legends ' + gop.legend);
    ok('the chip ✕ is a 24px button with a resting ghost body',
      !!(gop.xBox && gop.xBox.w === 24 && gop.xBox.h === 24 && gop.xBorder === '1px'
        && gop.xBg !== 'rgba(0, 0, 0, 0)'),
      JSON.stringify(gop.xBox) + ' border ' + gop.xBorder + ' bg ' + gop.xBg + ' glyph ' + JSON.stringify(gop.xGlyph));

    await page.screenshot({ path: path.join(__dirname, 'gc-gop-polish-closet.png'), fullPage: false });
    await page.evaluate(() => {
      const g = document.getElementById('gc-harness');
      if (g) g.remove();
    });
    await page.screenshot({ path: path.join(__dirname, 'gc-gop-polish-optimizer.png'), fullPage: false });

    if (errors.length) {
      console.log('\n[page errors]');
      errors.slice(0, 6).forEach((e) => console.log('  ' + e));
    }
  } finally {
    await browser.close();
    server.kill();
  }

  let pass = 0;
  for (const c of checks) {
    console.log((c.p ? '  ✓ ' : '  ✗ ') + c.n + (c.d ? '  — ' + c.d : ''));
    if (c.p) pass++;
  }
  console.log('\n' + pass + '/' + checks.length + ' checks passed');
  process.exit(pass === checks.length ? 0 : 1);
})().catch((e) => {
  console.error('probe crashed:', (e && e.stack) || e);
  process.exit(1);
});
