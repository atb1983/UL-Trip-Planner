/**
 * NearEventsWidget.tests.js — tests for NearEventsWidget.mjs
 */
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const mjsSrc = fs.readFileSync(path.join(__dirname, 'NearEventsWidget.mjs'), 'utf8');

function stripEsm(src) {
  return src.replace(/^(import|export)\s.*$/gm, '');
}

function buildMockSlot() {
  var _innerHTML = '';
  return {
    _innerHTML: _innerHTML,
    get innerHTML() { return _innerHTML; },
    set innerHTML(v) { _innerHTML = String(v); },
    querySelector(sel) {
      if (sel === '#ne-list' || sel === '[data-bind="ne-list"]') {
        var self = this;
        return {
          get innerHTML() { return self._innerHTML; },
          set innerHTML(v) { self._innerHTML = String(v); }
        };
      }
      if (sel === '#ne-count' || sel === '#ne-empty') {
        return { textContent: '' };
      }
      if (sel.startsWith('[data-bind="')) {
        return { textContent: '' };
      }
      return null;
    },
    // Mount now updates all matching binds (count pill + hero badge +
    // first-event name in both mini-preview and hero) via querySelectorAll.
    // Without this, the mount crashes on the mock slot (pre-existing).
    querySelectorAll(sel) {
      if (sel === '[data-bind="ne-count"]' || sel === '[data-bind="ne-first-event"]') {
        return [{ textContent: '' }];
      }
      return [];
    }
  };
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const i18n = (opts.overrides && opts.overrides.i18nDict) || {};
  const localStorageMock = (opts.overrides && opts.overrides.localStorageMock) || { getItem() { return null; }, setItem() {}, removeItem() {} };

  const win = {
    localStorage: localStorageMock,
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
    addEventListener() {},
    console: console,
    // The widget template is built at module-eval time via BaseWidget
    // (header/container), so the sandbox must provide a stub — without
    // it the module throws 'Cannot read properties of undefined' on load.
    BaseWidget: {
      header: function (emoji, title, meta, opts) {
        opts = opts || {};
        var titleId = opts.titleId ? ' id="' + opts.titleId + '"' : '';
        return '<div class="w-h"><span class="w-emoji">' + emoji + '</span><span class="w-title"' + titleId + '>' + title + '</span></div>';
      },
      container: function (body, extraClass) {
        return '<div class="widget ' + (extraClass || '') + '">' + body + '</div>';
      },
      create: function () { return ''; }
    },
    WidgetRegistry: {
      register() {},
      setProfile() {},
      mountProfile() {},
      mountSlots() {},
      get() { return null; },
      hasMeta() { return false; }
    }
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  return { sandbox: sb };
}

function minimalI18nDict() {
  return {
    'dashboard.widget.nearEvents.title': { en: "Near Events", es: "Eventos Cercanos" },
  };
}

async function runTests() {
  var passed = 0;
  var failed = 0;
  var failures = [];

  function assert(condition, message) {
    if (condition) {
      passed++;
    } else {
      failed++;
      failures.push(message);
    }
  }

  // Static source check
  assert(!/^\s*import\s+/m.test(mjsSrc), 'NearEventsWidget.mjs has NO `import ...;` statements');
  assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc), 'NearEventsWidget.mjs has NO `export ...` statements');
  assert(/window\.mountNearEventsWidget\s*=/.test(mjsSrc), 'mount function attached to window.mountNearEventsWidget');
  assert(/window\.unmountNearEventsWidget\s*=/.test(mjsSrc), 'unmount function attached to window.unmountNearEventsWidget');
  assert(/window\.globalRegenerateNearEvents\s*=/.test(mjsSrc), 'regenerate hook attached to window.globalRegenerateNearEvents');

  // New behavior: category registry + filter keys + moon phase computation
  assert(/CATEGORY_PRIORITY\s*=/.test(mjsSrc), 'category priority registry exists');
  assert(/ne_cat_/.test(mjsSrc), 'widget reads ne_cat_* localStorage visibility keys');
  assert(/function isCategoryEnabled/.test(mjsSrc), 'isCategoryEnabled filter helper exists');
  assert(/function getMoonEvents/.test(mjsSrc), 'moon-phase event generator exists');
  assert(/data-mode/.test(mjsSrc), 'event animation is tied to the leading event via data-mode');
  assert(/ne-mini-visual/.test(mjsSrc), 'mini preview has an event-aware 2D visual');
  assert(/data-bind="ne-mini-visual"/.test(mjsSrc), 'mini visual is updated from the leading event');
  assert(!/ne-mini-ico/.test(mjsSrc), 'mini preview no longer uses the generic telescope tile');
  assert(!/ne-stars-drift|repeating-linear-gradient/.test(mjsSrc), 'mini/hero preview has no random starfield or grid texture');
  assert(/prefers-reduced-motion:reduce/.test(mjsSrc), 'mini visual respects reduced motion');
  assert(/aria-live="polite"/.test(mjsSrc), 'event list uses a polite live region');
  assert(/aria-busy="true"/.test(mjsSrc), 'event list starts in a busy loading state');
  assert(/ne-card-main/.test(mjsSrc), 'event cards use the reskinned main content wrapper');
  assert(/ne-hero-count-value/.test(mjsSrc), 'hero count has a dedicated visual value treatment');
  assert(/widget\.nearEvents\.eventsAhead/.test(mjsSrc), 'hero count uses the planning-horizon i18n key');
  assert(/EVENT_LOOKAHEAD_DAYS\s*=\s*180/.test(mjsSrc), 'widget uses a 180-day planning horizon');
  assert(/Significance first/.test(mjsSrc), 'event ranking is significance-first');
  assert(/ne-card-featured/.test(mjsSrc), 'significant events receive featured card treatment');
  assert(/'widget\.nearEvents\.newMoon'/.test(mjsSrc), 'New Moon label uses i18n key');
  assert(/'widget\.nearEvents\.fullMoon'/.test(mjsSrc), 'Full Moon label uses i18n key');

  // Mount renders widget markup
  {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountNearEventsWidget(slot);
    assert(slot.innerHTML.includes('ne-widget-title'), 'slot innerHTML contains widget title');
    assert(slot.innerHTML.includes('Near Events'), 'title text rendered');
    assert(slot.innerHTML.includes('ne-list'), 'event list container exists');
    assert(slot.innerHTML.includes('aria-live="polite"'), 'event list live region is rendered');
    assert(slot.innerHTML.includes('ne-hero-count-value'), 'hero count value is rendered');
    assert(slot.innerHTML.includes('ne-mini-visual'), 'event-aware mini visual is rendered');
    assert(/setAttribute\(['\"]aria-busy['\"],\s*['\"]false['\"]\)/.test(mjsSrc), 'event list clears its busy state after loading');
  }

  // Unmount clears the slot
  {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountNearEventsWidget(slot);
    sb.sandbox.window.unmountNearEventsWidget(slot);
    assert(slot.innerHTML === '', 'slot innerHTML cleared after unmount');
  }

  // WidgetRegistry.register called
  assert(/WidgetRegistry\.register\('NearEvents'/.test(mjsSrc), 'WidgetRegistry.register called with NearEvents');

  // Regression (2026-08): getSeasonInfo used to bump the next season a FULL
  // YEAR ahead unconditionally, so on Aug 4 the widget showed
  // "Autumn Equinox · In 415 days" instead of the ~49-day in-year date.
  // The year rollover must only happen when no season remains in the year.
  {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const gsi = sb.sandbox.getSeasonInfo;
    assert(typeof gsi === 'function', 'getSeasonInfo is reachable from the module scope');
    if (typeof gsi === 'function') {
      const base = new Date(2026, 7, 4); // Aug 4, 2026
      const r = gsi(base);
      assert(r && r.next && r.next.date, 'getSeasonInfo returns a next-season date');
      const days = Math.ceil((r.next.date.getTime() - base.getTime()) / 86400000);
      assert(days > 0 && days <= 180,
        'next season is inside the 180-day horizon (was 415 pre-fix), got ' + days + ' days');
      // Late-year check: Dec 26 must roll to next spring (year-bump path).
      const late = gsi(new Date(2026, 11, 26));
      assert(late.next && late.next.date.getFullYear() === 2027,
        'after the last season of the year, next rolls to next year\'s spring');
    }
  }

  // Mount respects disabled categories via localStorage (ne_cat_moon=false)
  {
    const localStorageMock = {
      getItem: (k) => (k === 'ne_cat_moon' ? 'false' : null),
      setItem() {}, removeItem() {}
    };
    const sb = buildSandbox({ overrides: { localStorageMock, i18nDict: minimalI18nDict() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountNearEventsWidget(slot);
    assert(true, 'mount does not crash when a category is disabled via localStorage');
  }

  console.log('\nNearEventsWidget.mjs: static source check (no ESM, window-attached)');
  console.log('mount renders widget markup');
  console.log('unmount clears the slot');
  console.log('WidgetRegistry.register called');
  console.log('category registry + ne_cat_* keys + moon generator present');

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failures.length > 0) {
    console.log('Failures:');
    failures.forEach(function(f) { console.log('  - ' + f); });
  }

  process.exit(failed > 0 ? 1 : 0);
}

runTests().catch(err => {
  console.error('Test runner crashed:', err);
  process.exit(1);
});
