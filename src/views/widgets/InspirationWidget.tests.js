/**
 * InspirationWidget.tests.js — regression coverage for the initial-load flicker fix.
 *
 * Run: node src/views/widgets/InspirationWidget.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed;
      this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) this.passed++;
    else {
      this.failed++;
      this.failures.push(msg);
      console.log(`  ✗ ${msg}`);
    }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach(f => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

const source = fs.readFileSync(path.join(__dirname, 'InspirationWidget.mjs'), 'utf8');

// PR-R4.5 Slice 1: the widget is now a real ESM module (top-level `export`).
// The vm sandbox executes classic scripts, so strip import/export lines
// before evaluating — same pattern as the other widget test suites.
function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

function buildSlot() {
  const slot = {
    _innerHTML: '',
    get innerHTML() { return this._innerHTML; },
    set innerHTML(value) { this._innerHTML = String(value); },
    querySelector(selector) {
      if (selector === '#insp-hero-root' && this._innerHTML.includes('id="insp-hero-root"')) {
        const owner = this;
        return {
          // _renderChoice now sets hero.style.backgroundImage for full-bleed photos.
          // An empty `style` object keeps the canonical-result tests asserting on
          // slot._innerHTML content without crashing on a missing DOM prop.
          style: {},
          set innerHTML(value) { owner._innerHTML = String(value); },
          get innerHTML() { return owner._innerHTML; }
        };
      }
      if (selector === '#insp-widget-cta' && this._innerHTML.includes('id="insp-widget-cta"')) {
        const owner = this;
        return {
          dataset: {},
          addEventListener(type, fn) {
            if (type === 'click') (owner.__ctaListeners = owner.__ctaListeners || []).push(fn);
          }
        };
      }
      return null;
    }
  };
  return slot;
}

function buildSandbox(options) {
  options = options || {};
  const callbacks = [];
  const timers = [];
  const baseWidget = {
    // Mirror the real BaseWidget.header: metaHtml (e.g. the ⚙ settings button)
    // is appended after the title, so the slot markup exposes it to tests.
    header: (emoji, title, meta, opts) => {
      const metaHtml = (opts && opts.metaHtml) ? opts.metaHtml : (meta ? '<span>' + meta + '</span>' : '');
      return '<header>' + title + metaHtml + '</header>';
    },
    container: (content, classes) => '<section class="' + classes + '">' + content + '</section>'
  };
  const win = {
    API: { rpc() { return Promise.resolve({}); } },
    BaseWidget: baseWidget,
    WidgetRegistry: null,
    globalGenerateInspiration(_hasLastAdventure, _force, _category, onChoice) {
      callbacks.push(onChoice);
    },
    localStorage: { getItem() { return null; }, setItem() {} },
    navigator: { language: 'en-GB' }
  };
  if (options.noGenerator) delete win.globalGenerateInspiration;
  if (options.gate) {
    win.globalConfirmTripCreation = (cb) => { win.__gateCallback = cb; };
    win.globalShellMode = { set() { win.__designerOpened = true; } };
  }
  const sandbox = {
    window: win,
    navigator: win.navigator,
    console,
    setTimeout: options.fakeTimers
      ? (fn, delay) => { const timer = { fn, delay, cleared: false }; timers.push(timer); return timer; }
      : setTimeout,
    clearTimeout: options.fakeTimers
      ? (timer) => { if (timer) timer.cleared = true; }
      : clearTimeout,
    Date
  };
  vm.createContext(sandbox);
  vm.runInContext(stripEsm(source), sandbox);
  return { sandbox, callbacks, timers };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('static loading lifecycle contract', (t) => {
    // The prefill rides the FLAG, payload and all (user report: a seed written
    // to `td_shell_designer_draft` read as a CREATED trip to every reader, so an
    // abandoned hand-off left a phantom trip — the created-trip marker contract
    // in js/views/trip-designer/draft.mjs).
    t.assert(/window\.__tdInspirationDraft = draft/.test(source),
      'CTA hands the seed itself to the Trip Designer mount');
    t.assert(!/localStorage\.setItem\('td_shell_designer_draft'/.test(source),
      'and writes NO draft: the shared trip key holds created trips only');
    t.assert(!/insp-settings-btn/.test(source),
      'legacy ⚙ header settings button removed (config opens from the tile Configure button)');
    t.assert(/grid-template-columns:1fr/.test(source),
      'hero content uses the single-column layout');
    t.assert(/function _buildLoadingMarkup\(\)/.test(source),
      'a dedicated loading shell exists');
    t.assert(/if \(canGenerate\) \{[\s\S]+?slotEl\.innerHTML = _buildLoadingMarkup\(\)/.test(source),
      'loading shell is painted before the canonical generator runs');
    t.assert(/slotEl\.__inspRequestId !== requestId/.test(source) && /if \(!choice\)/.test(source),
      'late callbacks are ignored and empty results render an error state');
    t.assert(/function unmountInspirationWidget\(slotEl\)[\s\S]+?__inspRequestId/.test(source),
      'unmount invalidates in-flight requests');
    t.assert(/hero\.setAttribute\('aria-label'/.test(source),
      'the painted card replaces the stale loading aria-label');
  });

  await tester.group('card background rides the shared widget contract (normalized)', (t) => {
    // User request: all widget cards must share the same bg color + opacity.
    // The shared .widget / --widget-card-bg system (src/styles/styles/_widgets.css)
    // is the single source; the old bespoke 0.4-alpha base here was far more
    // transparent than every other card (0.72/0.82) and washed out over a
    // light canvas.
    t.assert(!/^\.insp-widget\{[^}]*background:/m.test(source),
      '.insp-widget no longer sets its own card background (rides --widget-card-bg)');
    t.assert(!/rgba\(15, 23, 42, 0\.4\)/.test(source),
      'the old bespoke 0.4-alpha card base is gone');
    t.assert(/\.insp-widget\{border-color:rgba\(167,139,250,0\.3\);display:flex;flex-direction:column\}/.test(source),
      'the purple border accent + flex column identity are preserved');
  });

  await tester.group('mount does not flash synchronous preview content', (t) => {
    const { sandbox, callbacks } = buildSandbox();
    const slot = buildSlot();
    sandbox.window.mountInspirationWidget(slot);

    t.assert(callbacks.length === 1, 'canonical generator receives one callback');
    t.assert(slot._innerHTML.includes('insp-loading'), 'loading shell is visible while request is pending');
    t.assert(slot._innerHTML.includes('Preparing your next idea'), 'loading message is stable and explicit');
    t.assert(!slot._innerHTML.includes('The Maple Pass Loop'), 'curated preview is not painted before the canonical result');
    t.assert(!slot._innerHTML.includes('background-image:url'), 'random preview image is not painted before the canonical result');
  });

  await tester.group('generator unavailable does not paint a random preview', (t) => {
    const { sandbox } = buildSandbox({ noGenerator: true });
    const slot = buildSlot();
    sandbox.window.mountInspirationWidget(slot);

    t.assert(slot._innerHTML.includes('insp-error'), 'unavailable generator shows deterministic error state');
    t.assert(!slot._innerHTML.includes('The Maple Pass Loop'), 'curated fallback is not painted');
    t.assert(!slot._innerHTML.includes('background-image:url'), 'random fallback image is not painted');
  });

  await tester.group('empty generator result falls back to a usable inspiration card', (t) => {
    const { sandbox, callbacks } = buildSandbox();
    sandbox.window.i18nDict = {
      'dashboard.widget.inspiration.error': { en: 'Could not load inspiration right now.', es: 'No se pudo cargar la inspiración en este momento.' },
      'dashboard.widget.inspiration.retry': { en: 'Try again', es: 'Reintentar' },
      'dashboard.widget.inspiration.badge.default': { en: 'Inspiration', es: 'Inspiración' },
      'dashboard.widget.inspiration.reason.discovery-empty': { en: 'Discovery is enabled, but no landmarks are saved yet.', es: 'Discovery está activado, pero aún no hay lugares guardados.' },
      'dashboard.widget.inspiration.reason.unknown': { en: 'Check your connection and try again.', es: 'Comprueba tu conexión e inténtalo de nuevo.' },
    };
    sandbox.window.localStorage.getItem = (key) => key === 'td_locale' ? 'es' : null;
    const slot = buildSlot();
    sandbox.window.mountInspirationWidget(slot);
    callbacks[0](null, 'discovery-empty');

    t.assert(!slot._innerHTML.includes('class="insp-error"') && !slot._innerHTML.includes("class='insp-error'"), 'empty generator result does not render the error state when fallback content is available');
    t.assert(slot._innerHTML.includes('insp-hero') || slot._innerHTML.includes('featured insp-widget'), 'fallback inspiration content is rendered');
    t.assert(slot._innerHTML.includes('insp-widget-cta'), 'fallback card remains actionable');
    t.assert(!slot._innerHTML.includes('Preparing your next idea'), 'loading state is replaced immediately');
  });

  await tester.group('loading shell and CTA copy translate with the active locale', (t) => {
    const { sandbox, callbacks } = buildSandbox();
    sandbox.window.i18nDict = {
      'dashboard.widget.inspiration.loading': { en: 'Loading inspiration…', es: 'Cargando inspiración…' },
      'dashboard.widget.inspiration.loadingLabel': { en: 'Preparing your next idea…', es: 'Preparando tu próxima idea…' },
      'dashboard.widget.inspiration.planCta': { en: 'Plan This Trip', es: 'Planear este viaje' },
      'dashboard.widget.inspiration.createCta': { en: 'Start trip', es: 'Iniciar viaje' },
      'dashboard.widget.inspiration.ctaAria': { en: 'View trip inspiration details', es: 'Ver detalles de inspiración de viaje' },
    };
    sandbox.window.localStorage.getItem = (key) => key === 'td_locale' ? 'es' : null;
    const slot = buildSlot();
    sandbox.window.mountInspirationWidget(slot);

    t.assert(slot._innerHTML.includes('Cargando inspiración'), 'loading mini title is localized');
    t.assert(slot._innerHTML.includes('Preparando tu próxima idea'), 'loading label is localized');

    callbacks[0]({
      badge: 'TEST', text: 'A test idea', emoji: '🏔️', travelLabel: 'Far away', activity: 'Hiking', fromTo: ''
    });
    t.assert(slot._innerHTML.includes('Planear este viaje'), 'plan CTA is localized');
    t.assert(slot._innerHTML.includes('Ver detalles de inspiración de viaje'), 'CTA aria-label is localized');
    t.assert(!slot._innerHTML.includes('Plan This Trip'), 'English CTA is not leaked');
  });

  await tester.group('explicit fallback data does not add a random image', (t) => {
    const { sandbox } = buildSandbox({ noGenerator: true });
    const slot = buildSlot();
    sandbox.window.mountInspirationWidget(slot, {
      data: { tag: 'Saved', title: 'Known place', sub: 'Use the saved idea.', emoji: '🌍' }
    });

    t.assert(slot._innerHTML.includes('Known place'), 'explicit data still renders');
    t.assert(slot._innerHTML.includes('🌍'), 'explicit fallback uses its supplied emoji');
    t.assert(!slot._innerHTML.includes('background-image:url'), 'explicit fallback does not choose a random image');
  });

  await tester.group('request timeout replaces loading shell with an error', (t) => {
    const { sandbox, timers, callbacks } = buildSandbox({ fakeTimers: true });
    const slot = buildSlot();
    sandbox.window.mountInspirationWidget(slot);
    const timeout = timers.find(timer => timer.delay === 15000);

    t.assert(!!timeout, 'canonical request installs a 15-second timeout');
    timeout.fn();
    t.assert(slot._innerHTML.includes('insp-error'), 'timeout renders the deterministic error state');
    callbacks[0]({ badge: 'LATE', text: 'late result', place: { name: 'Late', lat: 1, lon: 1 } });
    t.assert(!slot._innerHTML.includes('late result'), 'result arriving after timeout is ignored');
  });

  await tester.group('canonical result replaces loading shell', (t) => {
    const { sandbox, callbacks } = buildSandbox();
    const slot = buildSlot();
    sandbox.window.mountInspirationWidget(slot);
    callbacks[0]({
      badge: '🌲 LOCAL EXPLORATION',
      text: 'Explore <span class="insp-highlight-loc">The Cairngorms</span>.',
      place: { name: 'The Cairngorms', lat: 57, lon: -3 },
      activity: 'Hiking 🏔️',
      time: '2',
      travelLabel: '<span>📍 Local</span>',
      img: 'https://images.unsplash.com/canonical.jpg'
    });

    t.assert(slot._innerHTML.includes('The Cairngorms'), 'canonical choice is rendered');
    t.assert(!slot._innerHTML.includes('insp-loading'), 'loading shell is removed after the result');
    t.assert(slot._innerHTML.includes('insp-cta-row'), 'CTA sits in the two-column .insp-cta-row wrapper');
    t.assert(slot._innerHTML.includes('Start trip'), 'local trips use the "Start trip" CTA');
    t.assert(!slot._innerHTML.includes('Explore Nearby'), 'old "Explore Nearby" label is gone');
    // The duration chip must carry the count, not the dictionary's raw
    // `{n}` placeholder: `_t` has no interpolation, so passing vars to it
    // rendered "⏱️ {n} days" verbatim in the widget.
    t.assert(slot._innerHTML.includes('⏱️ 2 days'), 'the duration chip interpolates the day count');
    t.assert(!slot._innerHTML.includes('{n}'), 'no raw {n} placeholder leaks into the chip');
  });

  // The activity chip printed TWO icons (user report: "🏃 Hiking 🏔️"): it
  // hardcoded a runner glyph AND appended the choice's own label, which still
  // carried its emoji — the strip regex matched only a lone surrogate pair, and
  // U+1F3D4 is followed by U+FE0F. ONE icon now, and it is the activity's own.
  await tester.group('the activity chip shows the activity\'s own icon, once', (t) => {
    const paint = (activity) => {
      const { sandbox, callbacks } = buildSandbox();
      const slot = buildSlot();
      sandbox.window.mountInspirationWidget(slot);
      callbacks[0]({
        badge: 'TEST', text: 'An idea', place: { name: 'Yosemite', lat: 37, lon: -119 },
        activity: activity, time: '2'
      });
      return String(slot._innerHTML);
    };
    const hiked = paint('Hiking 🏔️');
    t.assert(hiked.indexOf('<span class="insp-chip">🏔️ Hiking</span>') !== -1,
      'the hiking chip carries its own glyph once (got '
        + (hiked.match(/<span class="insp-chip">[^<]*<\/span>/g) || []).join(' ') + ')');
    t.assert(hiked.indexOf('🏃') === -1, 'and no second, hardcoded runner glyph sits beside it');
    t.assert(paint('Cycling 🚴').indexOf('<span class="insp-chip">🚴 Cycling</span>') !== -1,
      'cycling gets its own glyph, not the runner');
    t.assert(paint('Hike').indexOf('<span class="insp-chip">🏔️ Hiking</span>') !== -1,
      'a bare activity token resolves to the same label and glyph');
  });

  await tester.group('moon-themed choice gets the night-sky treatment', (t) => {
    const { sandbox, callbacks } = buildSandbox();
    const slot = buildSlot();
    sandbox.window.mountInspirationWidget(slot);
    callbacks[0]({
      badge: '🌕 FULL MOON — NIGHT HIKE',
      text: 'Moonlit <span class="insp-highlight-loc">Yosemite</span> night hike.',
      place: { name: 'Yosemite', lat: 37, lon: -119 },
      activity: 'Hiking 🏔️',
      time: '1',
      img: 'https://images.unsplash.com/moon.jpg'
    });

    // The canonical render swaps the loading shell class to .insp-hero and
    // appends the night variant — the glass overlay must apply (TODO: dark-sky bg).
    const nightSwap = /hero\.className\s*=\s*['"]insp-hero(\s+insp-hero-night)?['"]/.test(source);
    t.assert(nightSwap, 'render swaps the shell class to .insp-hero (+ optional night variant)');
    t.assert(/insp-hero-night/.test(source), 'night-sky variant class is defined');
    t.assert(/MOON\/i/.test(source), 'night variant keys off the MOON badge');
    t.assert(/background:linear-gradient\(180deg,rgba\(9,11,32/.test(source),
      'night overlay uses the deep-indigo dark-sky scrim');
  });

  await tester.group('gear settings button removed — config opens from the tile Configure button', (t) => {
    const { sandbox } = buildSandbox({ noGenerator: true });
    const slot = buildSlot();
    sandbox.window.mountInspirationWidget(slot, {
      data: { tag: 'Saved', title: 'Known place', sub: 'Use the saved idea.', emoji: '🌍' }
    });
    t.assert(!slot._innerHTML.includes('insp-settings-btn'), 'widget header no longer renders the ⚙ settings button');
    t.assert(!/insp-settings-btn/.test(source), 'source no longer ships the legacy settings button styles/markup');
    const panelSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'panels', 'InspirationConfigPanel.mjs'), 'utf8');
    t.assert(/INSPIRATION_CONFIG_PANEL_ID = 'inspiration-config'/.test(panelSrc) && /window\.InspirationConfigPanel/.test(panelSrc),
      'the inspiration-config panel stays mounted via the tile Configure seam');
  });

  await tester.group('old mount callback cannot repaint a remounted widget', (t) => {
    const { sandbox, callbacks } = buildSandbox();
    const slot = buildSlot();
    sandbox.window.mountInspirationWidget(slot);
    const oldCallback = callbacks[0];
    sandbox.window.unmountInspirationWidget(slot);
    sandbox.window.mountInspirationWidget(slot);
    const currentCallback = callbacks[1];

    oldCallback({ badge: 'OLD IDEA', text: 'stale result', place: { name: 'Old', lat: 1, lon: 1 } });
    t.assert(slot._innerHTML.includes('insp-loading'), 'stale result leaves the current loading shell intact');
    t.assert(!slot._innerHTML.includes('stale result'), 'stale result is not rendered');

    currentCallback({ badge: 'CURRENT IDEA', text: 'fresh result', place: { name: 'Current', lat: 2, lon: 2 } });
    t.assert(slot._innerHTML.includes('fresh result'), 'current result still renders normally');
  });

  await tester.group('create-plan CTA routes through the shared discard gate', (t) => {
    const { sandbox, callbacks } = buildSandbox({ gate: true });
    const slot = buildSlot();
    sandbox.window.mountInspirationWidget(slot);
    callbacks[0]({
      badge: 'FOOD',
      text: 'Fish tacos',
      place: { name: 'Baja', lat: 24, lon: -110 },
      activity: 'hike',
      duration: '3 days',
      distance: '12 mi'
    });
    const cta = slot.querySelector('#insp-widget-cta');
    const listeners = slot.__ctaListeners || [];
    t.assert(listeners.length === 1, 'CTA click handler bound after choice renders');
    listeners[0]();
    t.assert(typeof sandbox.window.__gateCallback === 'function',
      'CTA click routes through globalConfirmTripCreation instead of navigating directly');
    t.assert(!sandbox.window.__designerOpened, 'designer does NOT open before the gate confirms');
    sandbox.window.__gateCallback();
    t.assert(sandbox.window.__designerOpened, 'designer opens after the gate confirms (discard + proceed)');
  });

  await tester.group('overlapping mounts do not replay the loading shell', (t) => {
    const { sandbox, callbacks } = buildSandbox();
    const slot = buildSlot();
    sandbox.window.mountInspirationWidget(slot);
    const firstPaint = slot._innerHTML;
    t.assert(callbacks.length === 1, 'first mount starts one request');

    // Boot arrange paths call mount again while the request is in flight.
    sandbox.window.mountInspirationWidget(slot);
    sandbox.window.mountInspirationWidget(slot);
    t.assert(callbacks.length === 1, 'later mounts while loading start no second request');
    t.assert(slot._innerHTML === firstPaint, 'later mounts do not repaint the loading shell');

    callbacks[0]({ badge: 'HIKE', text: 'A painted idea', place: { name: 'Ciudad Real', lat: 39, lon: -4 } });
    const painted = slot._innerHTML;
    sandbox.window.mountInspirationWidget(slot);
    t.assert(callbacks.length === 1, 'mounts after the idea is painted start no new request');
    t.assert(slot._innerHTML === painted, 'and leave the painted idea untouched');

    sandbox.window.refreshInspirationWidget(slot);
    t.assert(callbacks.length === 2, 'an explicit refresh asks the generator again');
    t.assert(slot._innerHTML.includes('insp-loading'), 'an explicit refresh shows the loading shell');

    // A locale change is actionable: the card must repaint in the new language.
    slot._innerHTML = 'stale paint';
    sandbox.window.localStorage.getItem = (key) => key === 'td_locale' ? 'es' : null;
    sandbox.window.mountInspirationWidget(slot);
    t.assert(callbacks.length === 3, 'a locale change starts a fresh request');
    t.assert(!slot._innerHTML.includes('stale paint') && slot._innerHTML.includes('insp-loading'),
      'a locale change repaints the card');
  });

  await tester.group('a loaded hero does not replay an entrance animation', (t) => {
    // Dashboard arrange moves the widget slot between grids; re-inserting the
    // node restarts a CSS animation on it, which read as a loaded card
    // flashing a few times. The hero is static; only the loading shell moves.
    const heroRule = (source.match(/\.insp-hero\{[^}]*\}/) || [''])[0];
    t.assert(heroRule && heroRule.indexOf('animation:') === -1,
      'the loaded hero carries no entrance animation to restart');
    t.assert(source.indexOf('inspHeroEntrance') === -1,
      'the entrance keyframes are gone, not just unhooked');
  });

  return tester.report();
}

runTests()
  .then(ok => { process.exit(ok ? 0 : 1); })
  .catch(err => {
    console.error('Test runner crashed:', err);
    process.exit(2);
  });
