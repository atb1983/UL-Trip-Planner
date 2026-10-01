'use strict';
/**
 * .freebuff/bp-togglet-persist.cjs — does the Trip Prep card's collapse actually
 * SURVIVE in the built app?
 *
 * The unit suite drives `_brWireTripDialerToggle` against a fake card. This
 * drives the SERVED bundle: it loads public/index.html's module block, mounts
 * the real briefing markup, clicks the real ▾ button, and then checks the three
 * things the private copy could not do — the state is written to a key, a
 * REBUILD re-applies it, and re-expanding persists too.
 *
 * The important detail is that the bridge must be resolved at CALL time. The
 * widget modules import js/card-toggle.mjs, but the Briefing panel cannot, so
 * if the shell did not load the owner as a module script then `window.CardToggle`
 * would be undefined on a page with no gear widget and the toggle would silently
 * never wire — with no error anywhere. So the probe asserts the BRIDGE exists
 * before it asserts any behaviour.
 *
 * Run: node .freebuff/bp-togglet-persist.cjs
 */
const path = require('path');
const fs = require('fs');
const express = require('express');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5111;

function launchAny() {
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (fs.existsSync(CACHED)) tries.push({ executablePath: CACHED });
  tries.push({}, { channel: 'msedge' }, { channel: 'chrome' });
  let last = null;
  return (async () => {
    for (const a of tries) {
      try { return await chromium.launch(Object.assign({ headless: true }, a)); }
      catch (e) { last = e; }
    }
    throw last;
  })();
}

const PROBE = [
  '<!doctype html><html><head><meta charset="utf-8">',
  '<style>html,body{margin:0;background:#0b1220;color:#e2e8f0;font-family:Inter,system-ui,sans-serif;}</style>',
  '</head><body><div id="shell"></div></body></html>',
].join('');

async function main() {
  const app = express();
  app.get('/probe.html', (q, s) => s.type('html').send(PROBE));
  app.use(express.static(path.join(ROOT, 'public')));
  const server = await new Promise((r) => { const s = app.listen(PORT, '127.0.0.1', () => r(s)); });

  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  let fails = 0;
  const check = (ok, label, detail) => {
    if (!ok) fails++;
    console.log((ok ? '  ✓ ' : '  ✗ ') + label + (detail ? '  ' + detail : ''));
  };

  try {
    // Load the SERVED shell itself (index.html) so the panel under test is the
    // real one inside the real module block, then graft the probe host into it.
    await page.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => new Promise((res) => setTimeout(res, 400)));
    await page.evaluate(() => {
      const h = document.createElement('div');
      h.id = 'shell';
      document.body.appendChild(h);
    });

    const out = await page.evaluate(async () => {
      const R = (el) => { const r = el.getBoundingClientRect(); return { h: r.height, top: r.top, left: r.left, w: r.width }; };
      // 0. Load the real shell so the panel under test is the SERVED one, in the
      //    real module block, with the real bridges — a blank host would test a
      //    hand-assembled page that no user ever sees.
      const KEY = 'td_trip_dialer_companion_expanded';
      try { window.localStorage.removeItem(KEY); } catch (e) {}

      const bridge = window.CardToggle;
      const bridgeOk = !!bridge && typeof bridge.wireCardToggle === 'function';
      if (!bridgeOk) return { bridgeOk: false, panel: false };
      if (!window.BriefingPanel) return { bridgeOk: true, panel: false };

      // 1. Mount the REAL panel, which is what calls the toggle wiring in the
      //    app. Seeding a draft is what makes the Trip Prep card render at all.
      try { window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
        origin: 'Boulder', destination: 'Estes Park', startDate: '2099-05-01T07:00',
        durationDays: 2,
      })); } catch (e) {}

      const host = document.getElementById('shell');
      const slot = document.createElement('div');
      host.appendChild(slot);
      try { window.BriefingPanel.mount(slot, {}); } catch (e) {
        return { bridgeOk: true, panel: false, mountError: String(e) };
      }

      const card = slot.querySelector('.br-card--tripprep');
      if (!card) return { bridgeOk: true, panel: false, noCard: true };
      const btn = card.querySelector('.br-card-toggle');
      if (!btn) return { bridgeOk: true, panel: false, noBtn: true };

      const readState = () => {
        const kids = Array.prototype.slice.call(card.children);
        return {
          aria: btn.getAttribute('aria-expanded'),
          glyph: btn.textContent,
          hidden: kids.filter((k) => k.style.display === 'none').map((k) => k.className),
          headVisible: !kids[0].style.display && !kids[1].style.display,
          rowVisible: !kids[2].style.display,
          key: window.localStorage.getItem(KEY),
        };
      };

      const atRest = readState();
      btn.click();
      const afterCollapse = readState();

      // 2. THE REBUILD, through the panel's own live-sync seam: the same signal
      //    that drives a real re-render (a trip change) re-renders the card.
      window.dispatchEvent(new Event('trip:changed'));
      window.dispatchEvent(new Event('at:confirm-state-changed'));
      const rebuiltCard = slot.querySelector('.br-card--tripprep');
      const rebuiltBtn = rebuiltCard && rebuiltCard.querySelector('.br-card-toggle');
      let afterRebuild = null;
      let afterExpand = null;
      if (rebuiltBtn) {
        const read = (c, b) => {
          const kids = Array.prototype.slice.call(c.children);
          return {
            aria: b.getAttribute('aria-expanded'),
            glyph: b.textContent,
            hidden: kids.filter((k) => k.style.display === 'none').map((k) => k.className),
            headVisible: !kids[0].style.display && !kids[1].style.display,
            key: window.localStorage.getItem(KEY),
          };
        };
        afterRebuild = read(rebuiltCard, rebuiltBtn);
        rebuiltBtn.click();
        afterExpand = read(rebuiltCard, rebuiltBtn);
      }

      return {
        bridgeOk: true, panel: true, frozen: Object.isFrozen(bridge),
        atRest: atRest, afterCollapse: afterCollapse,
        afterRebuild: afterRebuild, afterExpand: afterExpand,
      };
    });

    // The shell's half: does the BUILT document actually load the owner? A
    // bridge reachable only from this probe is not reachable from the app.
    const builtShell = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
    check(/import '\/js\/card-toggle\.mjs'/.test(builtShell),
      'the BUILT shell loads the owner as a module script (not only via a gear widget\'s import)');

    if (!out.bridgeOk) {
      check(false, 'window.CardToggle is published on a page that loads NO gear widget',
        'the bridge is missing, so the Trip Prep toggle silently never wires');
    } else if (!out.panel) {
      check(false, 'the SERVED panel mounts and renders a Trip Prep card with a toggle',
        JSON.stringify({ mountError: out.mountError, noCard: out.noCard, noBtn: out.noBtn }));
      if (out.noCard) console.log('    the card may need a seeded draft / an enabled tripDialer plugin');
    } else {
      check(true, 'window.CardToggle is published on a page that loads NO gear widget');
      check(out.frozen, 'the bridge object is frozen', 'frozen=' + out.frozen);
      const a = out.atRest;
      check(a.aria === 'true' && a.glyph === '\u25BE' && a.hidden.length === 0,
        'a first visit opens expanded \u2014 nothing hidden, glyph \u25BE',
        'aria=' + a.aria + ' hidden=' + a.hidden.length);

      const c = out.afterCollapse;
      check(c.aria === 'false' && c.glyph === '\u25B8', 'clicking collapses: aria + glyph flip',
        'aria=' + c.aria + ' glyph=' + c.glyph);
      check(c.headVisible, 'the head + separator STAY visible \u2014 the card is reopenable');
      check(!c.rowVisible && c.hidden.length === 5,
        'all five content regions hide', 'hidden=' + JSON.stringify(c.hidden));
      check(c.key === '0', 'the collapsed state is written to its own td_*_expanded key',
        'key=' + c.key);

      const r = out.afterRebuild;
      check(r.aria === 'false' && !r.rowVisible && r.hidden.length === 5,
        'after a REBUILD the collapse is re-applied — the signal refresh cannot spring it open',
        'aria=' + r.aria + ' hidden=' + r.hidden.length);
      check(r.key === '0', 'and the key is unchanged by the rebuild');

      const e = out.afterExpand;
      check(e.aria === 'true' && e.hidden.length === 0, 're-expanding restores every region');
      check(e.key === '1', 'and re-expanding persists too \u2014 not stuck collapsed', 'key=' + e.key);
    }

    console.log('\npage errors: ' + (errs.length ? errs.join(' | ') : 'none'));
    console.log(fails ? '\n\u2717 ' + fails + ' failed' : '\n\u2713 all Trip Prep toggle checks passed');
    if (fails) process.exitCode = 1;
  } catch (e) {
    console.error('PROBE ERROR', e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
}

main();
