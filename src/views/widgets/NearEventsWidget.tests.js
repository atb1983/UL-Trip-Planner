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

  // Mount renders widget markup
  {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountNearEventsWidget(slot);
    assert(slot.innerHTML.includes('ne-widget-title'), 'slot innerHTML contains widget title');
    assert(slot.innerHTML.includes('Near Events'), 'title text rendered');
    assert(slot.innerHTML.includes('ne-list'), 'event list container exists');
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

  console.log('\nNearEventsWidget.mjs: static source check (no ESM, window-attached)');
  console.log('mount renders widget markup');
  console.log('unmount clears the slot');
  console.log('WidgetRegistry.register called');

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
