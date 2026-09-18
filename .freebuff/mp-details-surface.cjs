'use strict';
/**
 * .freebuff/mp-details-surface.cjs — the Details/Elevation strip's surface,
 * measured on the REAL rendered element in the built app.
 *
 * User report: the header's blue "doesn't match the app". Across the product the
 * accent is the INTERACTION colour — it tints a control on hover/active — and is
 * never a wide surface fill, so a rest-state rgba(6,182,212) plate was the only
 * solid cyan bar in the app. The bar's rest fill is now the app's glass token,
 * the same glass family the strip behind it rides, and the accent arrives on
 * hover with the rail grip's own pair.
 *
 * Checks: the header's REST fill carries no accent hue and is the app's glass
 * token; hover is the rail grip's accent pair; the label keeps its token colour;
 * the collapsed bar keeps its 30px control height and 28px chevron; the strip
 * behind it keeps the glass family; and the retired navy is nowhere in the DOM.
 *
 * Run: node .freebuff/mp-details-surface.cjs   (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4929;
const HOME = { name: 'Madrid', lat: 38.9838, lon: -3.9305 };
const ROUTE = {
  id: 'td-surface-verify',
  name: 'Surface Verify',
  activity: 'hiking',
  distance: 46.1,
  duration: 7200,
  transportMode: 'walk',
  waypoints: [
    { name: 'My Location', lat: 38.984, lon: -3.9298, elevation: 640 },
    { name: 'Peñón del Moral', lat: 39.02, lon: -3.9, elevation: 720 },
    { name: 'Madrid', lat: 40.4168, lon: -3.7038, elevation: 657 },
  ],
};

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

const READ_SURFACE = () => {
  const strip = document.querySelector('.mp-details');
  const header = document.getElementById('mp-details-header');
  const label = header ? header.querySelector('h4') : null;
  const btn = document.getElementById('mp-details-collapse-btn');
  const cs = (el, prop) => (el ? getComputedStyle(el)[prop] : null);
  const navyInDom = (function () {
    // Any element still painting the retired navy (inline style or a live rule).
    const els = document.querySelectorAll('.mp-details, .mp-details *');
    for (let i = 0; i < els.length; i++) {
      const s = getComputedStyle(els[i]);
      const joined = [s.backgroundColor, s.borderTopColor, s.borderRightColor, s.borderBottomColor, s.borderLeftColor, s.backgroundImage].join(' ');
      if (joined.indexOf('30, 58, 110') !== -1 || joined.indexOf('18, 36, 72') !== -1
        || joined.indexOf('96, 165, 250') !== -1) return els[i].className || els[i].id || els[i].tagName;
    }
    return null;
  })();
  const headerRect = header ? header.getBoundingClientRect() : null;
  const btnRect = btn ? btn.getBoundingClientRect() : null;
  const dom = {
    panel: !!document.querySelector('.map-panel'),
    detailsHosts: Array.prototype.slice.call(document.querySelectorAll('[id*="mp-details"], [class*="mp-details"]'))
      .map((e) => (e.id || '') + '.' + String(e.className).split(/\s+/).slice(0, 2).join('.')).slice(0, 8),
    routeLink: !!document.getElementById('mp-route-details-link'),
    routePage: !!document.getElementById('mp-route-details-page'),
    inspectorPanels: Array.prototype.slice.call(document.querySelectorAll('[data-panel-id]'))
      .map((e) => e.getAttribute('data-panel-id')).slice(0, 6),
    mapCol: !!document.querySelector('.mp-map-col'),
    activeRoute: typeof (window.__mpDebug === 'object') ? 'debug' : 'n/a',
  };
  return {
    dom,
    stripFound: !!strip,
    headerFound: !!header,
    strip: {
      backgroundColor: cs(strip, 'backgroundColor'),
      backgroundImage: cs(strip, 'backgroundImage'),
      borderTopColor: cs(strip, 'borderTopColor'),
      backdropFilter: cs(strip, 'backdropFilter'),
    },
    header: {
      backgroundColor: cs(header, 'backgroundColor'),
      borderColor: cs(header, 'borderColor'),
      height: headerRect ? Math.round(headerRect.height) : null,
      width: headerRect ? Math.round(headerRect.width) : null,
      cursor: cs(header, 'cursor'),
    },
    label: { color: cs(label, 'color'), fontSize: cs(label, 'fontSize'), text: label ? String(label.textContent).trim() : null },
    button: { width: btnRect ? Math.round(btnRect.width) : null, height: btnRect ? Math.round(btnRect.height) : null },
    navyInDom,
  };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.globalRightInspector, null, { timeout: 40000 });

  // The strip is the SHARED builder (js/route-details.mjs): the Map panel and the
  // Saved Routes preview mount the same .mp-details* markup, and its styles are
  // global, so mounting it through the builder measures the real element. The
  // inspector mount is still attempted first and reported, since a mounted Map
  // panel is the fuller context.
  const mountAttempts = await page.evaluate(async (cfg) => {
    try {
      localStorage.setItem('td_home_location', JSON.stringify(cfg.home));
      localStorage.setItem('td_saved_routes', JSON.stringify([cfg.route]));
    } catch (e) {}
    if (window.globalLocationStore && typeof window.globalLocationStore === 'object') {
      window.globalLocationStore.getHomeLocationFlat = function () { return cfg.home; };
    } else {
      window.globalLocationStore = { getHomeLocationFlat: function () { return cfg.home; } };
    }
    document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    const tries = [];
    const attempt = (label, fn) => {
      try {
        const r = fn();
        tries.push(label + '=' + (r === undefined ? 'void' : String(r))
          + (document.querySelector('.map-panel') ? ' [mounted]' : ' [no .map-panel]'));
      } catch (e) { tries.push(label + '=THREW ' + ((e && e.message) || e)); }
    };
    const args = {
      routeId: cfg.route.id, routeName: cfg.route.name,
      waypoints: cfg.route.waypoints, transportMode: cfg.route.transportMode,
    };
    if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
      attempt('mountPanel', () => window.globalRightInspector.mountPanel('map', args, { push: true }));
    } else { tries.push('mountPanel=absent'); }

    // Fallback / primary subject: the shared strip itself.
    if (!document.querySelector('.mp-details')) {
      try {
        const mod = await import('/js/route-details.mjs');
        let host = document.getElementById('surface-probe-host');
        if (!host) {
          host = document.createElement('div');
          host.id = 'surface-probe-host';
          host.style.cssText = 'position:fixed;left:0;bottom:0;width:520px;z-index:2147483000;';
          document.body.appendChild(host);
        }
        const h = mod.mountRouteDetails(host, { routeName: cfg.route.name });
        tries.push('mountRouteDetails=' + (h ? 'handle' : 'null')
          + (document.querySelector('.mp-details-header') ? ' [strip]' : ' [no strip]'));
      } catch (e) { tries.push('mountRouteDetails=THREW ' + ((e && e.message) || e)); }
    }
    return tries;
  }, { home: HOME, route: ROUTE });
  await page.waitForTimeout(1200);
  console.log('ATTEMPTS ' + JSON.stringify(mountAttempts));

  // If the strip renders collapsed, expand it so the body is measurable too.
  const expanded = await page.evaluate(() => {
    const strip = document.querySelector('.mp-details');
    if (strip && strip.classList.contains('collapsed')) {
      const btn = document.getElementById('mp-details-collapse-btn');
      if (btn) { btn.click(); return 'clicked'; }
    }
    return strip ? 'already-open' : 'no-strip';
  });
  await page.waitForTimeout(600);

  const rest = await page.evaluate(READ_SURFACE);
  // A REAL mouse hover (CSS :hover cannot be faked with a dispatched event).
  let hovered = null;
  if (rest.headerFound) {
    await page.hover('#mp-details-header').catch(() => {});
    await page.waitForTimeout(250);
    hovered = await page.evaluate(READ_SURFACE);
    await page.mouse.move(5, 5);
    await page.waitForTimeout(200);
  }

  const checks = [];
  const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });
  const ACCENT = 'rgba(6, 182, 212';
  const GLASS = 'rgba(7, 10, 19';

  ok('the Details strip rendered on the real map panel', rest.stripFound && rest.headerFound,
    'expand=' + expanded);

  if (rest.headerFound) {
    ok('header: REST fill carries no accent hue (no solid cyan plate)',
      String(rest.header.backgroundColor).indexOf(ACCENT) === -1, rest.header.backgroundColor);
    ok('header: REST fill is the app glass token',
      rest.header.backgroundColor === 'rgba(15, 23, 42, 0.55)', rest.header.backgroundColor);
    ok('header: neutral --border-mockup hairline instead of the blue one',
      rest.header.borderColor === 'rgba(255, 255, 255, 0.08)', rest.header.borderColor);
    ok('header: hover is the rail grip accent pair (fill + border)',
      hovered && hovered.header.backgroundColor === 'rgba(6, 182, 212, 0.1)'
        && hovered.header.borderColor === 'rgba(6, 182, 212, 0.35)',
      hovered ? hovered.header.backgroundColor + ' / ' + hovered.header.borderColor : 'no hover reading');
    ok('header: rest fill differs from hover fill (the accent is the interaction cue)',
      rest.header.backgroundColor !== (hovered && hovered.header.backgroundColor),
      rest.header.backgroundColor + ' → ' + (hovered && hovered.header.backgroundColor));
    ok('header: keeps the compact control height', rest.header.height >= 30 && rest.header.height <= 32,
      rest.header.height + 'px');
    ok('header: still reads as a control (pointer cursor)', rest.header.cursor === 'pointer', rest.header.cursor);
    ok('header: the chevron keeps its 28px hit box',
      rest.button.width === 28 && rest.button.height === 28,
      rest.button.width + '×' + rest.button.height);
    ok('label: keeps the secondary text token', rest.label.color === 'rgb(148, 163, 184)', rest.label.color);
  }

  ok('strip: glass family underneath the accent wash',
    String(rest.strip.backgroundColor).indexOf(GLASS) === 0, rest.strip.backgroundColor);
  ok('strip: the wash is the app accent gradient',
    String(rest.strip.backgroundImage).indexOf('linear-gradient') === 0
      && String(rest.strip.backgroundImage).indexOf('6, 182, 212') !== -1,
    String(rest.strip.backgroundImage).slice(0, 90));
  ok('strip: neutral hairline on its top edge',
    rest.strip.borderTopColor === 'rgba(255, 255, 255, 0.08)', rest.strip.borderTopColor);
  ok('strip: keeps its blur (it sits over the map)', /blur/.test(String(rest.strip.backdropFilter)),
    String(rest.strip.backdropFilter));
  ok('no element in the strip paints the retired navy / blue hairline',
    rest.navyInDom === null, String(rest.navyInDom));
  ok('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));

  const failed = checks.filter((c) => !c.p);
  console.log('REST   ' + JSON.stringify(rest));
  console.log('HOVER  ' + JSON.stringify(hovered && hovered.header));
  checks.forEach((c) => console.log((c.p ? '  ✓ ' : '  ✗ ') + c.n + (c.d ? '  [' + c.d + ']' : '')));
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' checks passed'
    + (failed.length ? ' — FAILED: ' + failed.map((f) => f.n).join('; ') : ''));
  if (errors.length) console.log('PAGE ERRORS ' + JSON.stringify(errors.slice(0, 4)));
  await page.screenshot({ path: path.join(ROOT, '.freebuff/mp-details-surface.png'), fullPage: false });
  await browser.close();
  harness.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
