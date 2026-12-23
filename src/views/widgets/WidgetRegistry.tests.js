/**
 * WidgetRegistry.tests.js — unit tests for WidgetRegistry lifecycle.
 * ===================================================================
 *
 * Strategy mirrors src/shell/shell.tests.js:
 *  - vm.runInContext to load .mjs sources (stripped of imports/exports).
 *  - Mock document + window via a sandbox object.
 *  - SimpleTester pattern (no jest/mocha deps).
 *
 * Coverage:
 *  - register / get / has / unregister / list semantics
 *  - register throws on invalid args (loud-failure contract)
 *  - mountSlots: dispatches to [data-widget] in parent subtree
 *  - mountSlots: missing widgets reported in `missing` array
 *  - mountSlots: per-widget data-widget-props merge
 *  - mountSlots: errors isolated (one bad mount doesn't block others)
 *  - unmountSlots: calls unmount + clears innerHTML
 *  - unmountSlots: skipped widgets reported
 *  - Convention fallback: window.mountFooWidget / window.unmountFooWidget
 *  - Profiles: setProfile / getProfile / listProfiles / mountProfile / unmountProfile
 *  - mountProfile: skips widgets not in profile, reports in skipped
 *  - mountProfile: unknown profile warns + returns empty result
 *
 * Run with:  node src/views/widgets/WidgetRegistry.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ─── SimpleTester ─────────────────────────────────────────────

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log('\n' + name);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push.apply(this.failures, t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log('  ✗ ' + msg); }
  }
  report() {
    console.log('\n' + this.passed + ' passed, ' + this.failed + ' failed');
    if (this.failed > 0) this.failures.forEach(function (f) { console.log('  - ' + f); });
    return this.failed === 0;
  }
}

// ─── Source load ──────────────────────────────────────────────

var REGISTRY_SRC = fs.readFileSync(
  path.join(__dirname, 'WidgetRegistry.mjs'),
  'utf8'
).replace(/^export\s+/gm, ''); // strip "export " kw

// ─── Sandbox helpers ──────────────────────────────────────────

function makeChildElement(opts) {
  opts = opts || {};
  var _classList = opts.classList || [];
  var _attrs = opts.attrs || {};
  var _children = opts.children || [];
  return {
    _children: _children,
    classList: {
      _classes: _classList.slice(),
      contains: function (cls) { return this._classes.indexOf(cls) !== -1; },
      add: function (cls) { if (this._classes.indexOf(cls) === -1) this._classes.push(cls); },
      remove: function (cls) { var i = this._classes.indexOf(cls); if (i !== -1) this._classes.splice(i, 1); },
    },
    get children() { return this._children || []; },
    getAttribute: function (attr) { return _attrs[attr] !== undefined ? _attrs[attr] : null; },
    setAttribute: function (attr, val) { _attrs[attr] = String(val); },
    removeAttribute: function (attr) { delete _attrs[attr]; },
  };
}

function buildMockContainer(id) {
  var _innerHTML = '';
  var _children = [];
  var _attrs = {};
  return {
    id: id || '',
    _innerHTML: '',
    _children: _children,
    _attrs: _attrs,
    style: {},
    classList: (function () {
      var classes = [];
      return {
        add: function (c) { if (classes.indexOf(c) < 0) classes.push(c); },
        remove: function (c) { var i = classes.indexOf(c); if (i >= 0) classes.splice(i, 1); },
        contains: function (c) { return classes.indexOf(c) >= 0; },
      };
    })(),
    get innerHTML() { return _innerHTML; },
    set innerHTML(v) { _innerHTML = v; this._children = []; },
    appendChild: function (node) { this._children.push(node); return node; },
    getAttribute: function (attr) {
      if (attr === 'data-widget') return this._dataWidget;
      if (attr === 'data-widget-props') return this._dataWidgetProps;
      return _attrs[attr] !== undefined ? _attrs[attr] : null;
    },
    setAttribute: function (attr, val) {
      if (attr === 'data-widget') { this._dataWidget = val; }
      if (attr === 'data-widget-props') { this._dataWidgetProps = val; }
      _attrs[attr] = String(val);
    },
    removeAttribute: function (attr) { delete _attrs[attr]; },
    get children() { return this._children || []; },
    querySelector: function (sel) {
      // Support :scope > .widget, :scope > [class*="widget"]
      if (sel.indexOf(':scope > ') === 0) {
        var subSel = sel.slice(':scope > '.length);
        for (var i = 0; i < (this._children || []).length; i++) {
          var child = this._children[i];
          if (subSel.indexOf('.widget') === 0 || subSel.indexOf('[class*="widget"]') === 0) {
            if (child.classList && child.classList.contains('widget')) return child;
          }
        }
      }
      // Support simple .class queries
      if (sel.indexOf('.') === 0) {
        var cls = sel.slice(1);
        // Search recursively through children
        function findIn(children) {
          for (var i = 0; i < children.length; i++) {
            var c = children[i];
            if (c.classList && c.classList.contains(cls)) return c;
            if (c._children && c._children.length) {
              var found = findIn(c._children);
              if (found) return found;
            }
          }
          return null;
        }
        return findIn(this._children || []);
      }
      return null;
    },
    querySelectorAll: function (sel) {
      if (sel === '[data-widget]') {
        var results = [];
        for (var i = 0; i < (this._children || []).length; i++) {
          var child = this._children[i];
          if (child._dataWidget) results.push(child);
          if (child._children && child._children.length) {
            results = results.concat(child.querySelectorAll(sel));
          }
        }
        return results;
      }
      if (sel === '[data-widget-state-hidden]') {
        var hidden = [];
        function findHidden(children) {
          for (var i = 0; i < children.length; i++) {
            var c = children[i];
            if (c.getAttribute && c.getAttribute('data-widget-state-hidden') === '') {
              hidden.push(c);
            }
            if (c._children && c._children.length) {
              findHidden(c._children);
            }
          }
        }
        findHidden(this._children || []);
        return hidden;
      }
      return [];
    },
  };
}

function buildMockParent(children) {
  var _innerHTML = '';
  var _children = children || [];
  return {
    _innerHTML: _innerHTML,
    _children: _children,
    get innerHTML() { return _innerHTML; },
    set innerHTML(v) { _innerHTML = v; },
    appendChild: function (node) { this._children.push(node); return node; },
    querySelectorAll: function (sel) {
      if (sel === '[data-widget]') {
        var results = [];
        for (var i = 0; i < this._children.length; i++) {
          var child = this._children[i];
          if (child._dataWidget) results.push(child);
          if (child._children && child._children.length) {
            results = results.concat(child.querySelectorAll(sel));
          }
        }
        return results;
      }
      return [];
    },
  };
}

function buildSandbox(windowExtras) {
  var sandbox = {
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    setInterval: setInterval,
    clearInterval: clearInterval,
    window: Object.assign({
      localStorage: {
        getItem: function () { return null; },
        setItem: function () {},
        removeItem: function () {},
      },
      location: { search: '' },
      console: console,
      setTimeout: setTimeout,
      clearTimeout: clearTimeout,
      setInterval: setInterval,
      clearInterval: clearInterval,
    }, windowExtras || {}),
  };
  sandbox.window.document = sandbox.document;
  vm.createContext(sandbox);
  return sandbox;
}

// ─── Tests ────────────────────────────────────────────────────

async function runTests() {
  var tester = new SimpleTester();

  // ─── 0. mount scaffold (loading placeholder) ─────────────────
  await tester.group('mount scaffold: an unpainted slot keeps its card box, a painted one fades in', async (t) => {
    var sandbox = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sandbox);

    // Deferred first paint (async widget): the slot holds a card-sized
    // scaffold so the grid does not measure a sliver and reflow.
    var wr = new sandbox.window.WidgetRegistryConstructor();
    var slot = buildMockContainer('slot-async');
    slot.setAttribute('data-widget', 'AsyncWidget');
    var parent = buildMockParent([slot]);
    wr.register('AsyncWidget', { mount: function () { /* paints on a later tick */ } });
    wr.mountSlots(parent);
    t.assert(slot.getAttribute('data-widget-loading') === '',
      'an unpainted slot is marked loading (the reserved box is CSS\'s job)');
    t.assert(String(slot.innerHTML).indexOf('widget-scaffold') !== -1,
      'and the scaffold markup is drawn into it');
    t.assert(slot.classList.contains('widget-ready'),
      'the one-shot fade class is set before the first paint, so content cannot flash visible first');

    // First real paint retires the scaffold and asks for the fade.
    var firstPaint = makeChildElement({ classList: ['widget'] });
    slot.innerHTML = '<div class="widget"><span class="w-h">Ready</span></div>';
    slot.appendChild(firstPaint);
    wr._endMountScaffold(slot);
    t.assert(slot.getAttribute('data-widget-loading') === null,
      'the loading marker is gone once the widget has painted');
    t.assert(String(slot.innerHTML).indexOf('widget-scaffold') === -1
      && String(slot.innerHTML).indexOf('Ready') !== -1,
      'and the scaffold never survives beside the widget\'s own content');
    t.assert(firstPaint.classList.contains('widget-first-paint'),
      'the fade class rides the element that replaced the scaffold');

    // A booting dashboard re-renders the same card (local state, then server
    // state). Those re-renders replace the painted element; the replacement
    // must not start the fade again — that replay was the visible blinking.
    var secondPaint = makeChildElement({ classList: ['widget'] });
    slot.innerHTML = '<div class="widget">Rendered again</div>';
    slot.appendChild(secondPaint);
    wr._endMountScaffold(slot);
    t.assert(!secondPaint.classList.contains('widget-first-paint'),
      'a re-render of the same card does not replay the fade');
    wr._clearMountScaffold(slot);

    // A synchronous mount paints in the same turn: no flash, no leftover.
    var wr2 = new sandbox.window.WidgetRegistryConstructor();
    var slot2 = buildMockContainer('slot-sync');
    slot2.setAttribute('data-widget', 'SyncWidget');
    var parent2 = buildMockParent([slot2]);
    wr2.register('SyncWidget', {
      mount: function (el) { el.innerHTML = '<div class="widget">Sync</div>'; },
    });
    wr2.mountSlots(parent2);
    t.assert(slot2.getAttribute('data-widget-loading') === null
      && String(slot2.innerHTML).indexOf('widget-scaffold') === -1,
      'a synchronous mount leaves no scaffold behind');

    // A re-mount over live content is a REFRESH: the slot must not be
    // blanked to draw a skeleton over content that is already there.
    var wr3 = new sandbox.window.WidgetRegistryConstructor();
    var slot3 = buildMockContainer('slot-live');
    slot3.setAttribute('data-widget', 'LiveWidget');
    slot3.innerHTML = '<div class="widget">Live content</div>';
    var parent3 = buildMockParent([slot3]);
    wr3.register('LiveWidget', { mount: function () { /* later render */ } });
    wr3.mountSlots(parent3);
    t.assert(slot3.getAttribute('data-widget-loading') === null
      && String(slot3.innerHTML).indexOf('Live content') !== -1,
      'a refresh over live content never replaces it with a skeleton');
    t.assert(!slot3.classList.contains('widget-ready'),
      'and a refresh does not restart the ready fade — the cause of the flicker');
    wr3._clearMountScaffold(slot3);
  });

  // ─── 1. register / get / has / unregister / list ──────────────
  await tester.group('WidgetRegistry: register / get / has / unregister / list', function (t) {
    var sb = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    t.assert(wr.list().length === 0, 'fresh registry has empty list');
    t.assert(wr.get('foo') === undefined, 'get on unknown returns undefined');
    t.assert(wr.has('foo') === false, 'has on unknown returns false');
    t.assert(wr.unregister('foo') === false, 'unregister on unknown returns false');

    var m1 = function () {};
    var m2 = function () {};
    wr.register('LunarPhase', { mount: m1, unmount: function () {} });
    wr.register('GearChecklist', { mount: m2 });
    t.assert(wr.list().length === 2, 'register adds to list');
    t.assert(wr.list().indexOf('LunarPhase') !== -1, 'list includes LunarPhase');
    t.assert(wr.list().indexOf('GearChecklist') !== -1, 'list includes GearChecklist');
    t.assert(wr.get('LunarPhase').mount === m1, 'get returns registered mount fn');
    t.assert(wr.get('GearChecklist').mount === m2, 'get returns second mount fn');
    t.assert(wr.has('LunarPhase') === true, 'has returns true for registered');

    t.assert(wr.unregister('LunarPhase') === true, 'unregister returns true');
    t.assert(wr.has('LunarPhase') === false, 'unregistered no longer registered');
    t.assert(wr.list().length === 1, 'list shrinks after unregister');
  });

  // ─── 2. register throws on invalid args ────────────────────
  await tester.group('WidgetRegistry: loud-failure on invalid register args', function (t) {
    var sb = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    var threw1 = false, threw2 = false, threw3 = false, threw4 = false;
    try { wr.register('', { mount: function () {} }); } catch (e) { threw1 = true; }
    try { wr.register('foo', null); } catch (e) { threw2 = true; }
    try { wr.register('foo', { mount: 'not-a-function' }); } catch (e) { threw3 = true; }
    wr.register('bar', { mount: function () {} });
    try { wr.register('bar', { mount: function () {} }); } catch (e) { threw4 = true; }
    t.assert(threw1, 'register with empty name throws');
    t.assert(threw2, 'register with null lifecycle throws');
    t.assert(threw3, 'register with non-function mount throws');
    t.assert(threw4, 'register with duplicate name throws');
  });

  // ─── 3. mountSlots: dispatching ─────────────────────────────
  await tester.group('WidgetRegistry: mountSlots dispatches to [data-widget] slots', function (t) {
    var sb = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    var callLog = [];
    wr.register('Foo', { mount: function (slot, props) { callLog.push({ slot: slot, props: props }); } });
    wr.register('Bar', { mount: function (slot, props) { callLog.push({ slot: slot, props: props }); } });

    var slotFoo = buildMockContainer('s1');
    slotFoo._dataWidget = 'Foo';
    var slotBar = buildMockContainer('s2');
    slotBar._dataWidget = 'Bar';
    var parent = buildMockParent([slotFoo, slotBar]);

    var result = wr.mountSlots(parent, { locale: 'en' });
    t.assert(callLog.length === 2, 'both mount functions called');
    t.assert(callLog[0].slot === slotFoo, 'first call gets correct slot');
    t.assert(callLog[1].slot === slotBar, 'second call gets correct slot');
    t.assert(callLog[0].props.locale === 'en', 'props passed through');
    t.assert(result.mounted.length === 2, 'mounted list has 2 entries');
    t.assert(result.mounted.indexOf('Foo') !== -1, 'mounted includes Foo');
    t.assert(result.mounted.indexOf('Bar') !== -1, 'mounted includes Bar');
    t.assert(result.missing.length === 0, 'no missing widgets');
    t.assert(result.errored.length === 0, 'no errored widgets');
  });

  // ─── 4. mountSlots: missing widgets report ─────────────────
  await tester.group('WidgetRegistry: mountSlots reports missing widgets', function (t) {
    var sb = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    wr.register('Foo', { mount: function () {} });

    var slotFoo = buildMockContainer('s1');
    slotFoo._dataWidget = 'Foo';
    var slotMissing = buildMockContainer('s2');
    slotMissing._dataWidget = 'NotRegistered';
    var parent = buildMockParent([slotFoo, slotMissing]);

    var result = wr.mountSlots(parent);
    t.assert(result.mounted.length === 1, 'mounted only Foo');
    t.assert(result.missing.length === 1, 'missing reports NotRegistered');
    t.assert(result.missing[0] === 'NotRegistered', 'missing names the unregistered widget');
  });

  // ─── 5. mountSlots: per-slot data-widget-props merge ──────
  await tester.group('WidgetRegistry: mountSlots merges data-widget-props', function (t) {
    var sb = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    var callLog = [];
    wr.register('MergeTest', { mount: function (slot, props) { callLog.push(props); } });

    var slot = buildMockContainer('s1');
    slot._dataWidget = 'MergeTest';
    slot._dataWidgetProps = '{"customKey":"customVal"}';
    var parent = buildMockParent([slot]);

    wr.mountSlots(parent, { locale: 'en', shared: true });
    t.assert(callLog.length === 1, 'mount called once');
    t.assert(callLog[0].locale === 'en', 'global props merged');
    t.assert(callLog[0].shared === true, 'global props merged');
    t.assert(callLog[0].customKey === 'customVal', 'per-slot props override');
  });

  // ─── 6. mountSlots: error isolation ──────────────────────
  await tester.group('WidgetRegistry: mountSlots error isolation', function (t) {
    var sb = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    var goodCalled = false;
    wr.register('Good', { mount: function () { goodCalled = true; } });
    wr.register('Bad', { mount: function () { throw new Error('boom'); } });
    wr.register('AlsoGood', { mount: function () { goodCalled = true; } });

    var slotBad = buildMockContainer('s1');
    slotBad._dataWidget = 'Bad';
    var slotGood = buildMockContainer('s2');
    slotGood._dataWidget = 'Good';
    var slotAlso = buildMockContainer('s3');
    slotAlso._dataWidget = 'AlsoGood';
    var parent = buildMockParent([slotBad, slotGood, slotAlso]);

    var result = wr.mountSlots(parent);
    t.assert(goodCalled === true, 'Good + AlsoGood still mounted despite Bad throwing');
    t.assert(result.mounted.length === 2, 'mounted list has 2 entries (Good + AlsoGood)');
    t.assert(result.errored.length === 1, 'errored list has 1 entry');
    t.assert(result.errored[0].name === 'Bad', 'errored names Bad');
  });

  // ─── 7. unmountSlots: calls unmount + clears HTML ─────────
  await tester.group('WidgetRegistry: unmountSlots calls unmount + clears innerHTML', function (t) {
    var sb = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    var unmountLog = [];
    wr.register('Foo', {
      mount: function () {},
      unmount: function (slot) { unmountLog.push(slot); }
    });

    var slot = buildMockContainer('s1');
    slot._dataWidget = 'Foo';
    slot.innerHTML = '<p>content</p>';
    var parent = buildMockParent([slot]);

    var result = wr.unmountSlots(parent);
    t.assert(unmountLog.length === 1, 'unmount called');
    t.assert(unmountLog[0] === slot, 'unmount called with correct slot');
    t.assert(slot.innerHTML === '', 'innerHTML cleared');
    t.assert(result.unmounted.length === 1, 'unmounted reports Foo');
    t.assert(result.unmounted[0] === 'Foo', 'unmounted[0] is Foo');
  });

  // ─── 8. unmountSlots: skipped when no unmount registered ──
  await tester.group('WidgetRegistry: unmountSlots skips widgets without unmount', function (t) {
    var sb = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    wr.register('OnlyMount', { mount: function () {} });

    var slot = buildMockContainer('s1');
    slot._dataWidget = 'OnlyMount';
    slot.innerHTML = '<p>stuff</p>';
    var parent = buildMockParent([slot]);

    var result = wr.unmountSlots(parent);
    t.assert(result.skipped.length === 1, 'skipped reports OnlyMount');
    t.assert(result.skipped[0] === 'OnlyMount', 'skipped names the widget');
    t.assert(slot.innerHTML === '', 'innerHTML still cleared (belt + suspenders)');
  });

  // ─── 9. mountSlots: convention fallback ────────────────────
  await tester.group('WidgetRegistry: mountSlots falls back to window.mount*Widget convention', function (t) {
    var sb = buildSandbox({
      mountLegacyWidget: function (slot, props) {
        slot.__called = true;
        slot.__props = props;
      }
    });
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();
    // NOT explicitly registered — should resolve via convention

    var slot = buildMockContainer('s1');
    slot._dataWidget = 'Legacy';
    var parent = buildMockParent([slot]);

    var result = wr.mountSlots(parent, { locale: 'en' });
    t.assert(result.mounted.length === 1, 'convention fallback mounted Legacy');
    t.assert(result.mounted[0] === 'Legacy', 'mounted[0] is Legacy');
    t.assert(slot.__called === true, 'mount function called via convention');
    t.assert(slot.__props.locale === 'en', 'props passed via convention');
  });

  // ─── 10. unmountSlots: convention fallback ────────────────
  await tester.group('WidgetRegistry: unmountSlots falls back to window.unmount*Widget convention', function (t) {
    var umLog = [];
    var sb = buildSandbox({
      unmountLegacyWidget: function (slot) { umLog.push(slot); }
    });
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    var slot = buildMockContainer('s1');
    slot._dataWidget = 'Legacy';
    slot.innerHTML = '<p>content</p>';
    var parent = buildMockParent([slot]);

    var result = wr.unmountSlots(parent);
    t.assert(umLog.length === 1, 'convention fallback unmount called');
    t.assert(umLog[0] === slot, 'unmount called with correct slot');
    t.assert(slot.innerHTML === '', 'innerHTML cleared');
    t.assert(result.unmounted.length === 1, 'unmounted reports Legacy');
  });

  // ─── 11. Profiles: setProfile / getProfile / listProfiles ──
  await tester.group('WidgetRegistry: setProfile / getProfile / listProfiles', function (t) {
    var sb = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    t.assert(wr.listProfiles().length === 0, 'no profiles initially');

    wr.setProfile('pre-deploy', ['Weather', 'Insights', 'Score']);
    wr.setProfile('active', ['Today', 'Timer', 'Map']);
    wr.setProfile('complete', ['Debrief', 'Insights', 'Score']);

    t.assert(wr.listProfiles().length === 3, '3 profiles registered');
    t.assert(wr.listProfiles().indexOf('pre-deploy') !== -1, 'list includes pre-deploy');
    t.assert(wr.listProfiles().indexOf('active') !== -1, 'list includes active');
    t.assert(wr.listProfiles().indexOf('complete') !== -1, 'list includes complete');

    var pre = wr.getProfile('pre-deploy');
    t.assert(Array.isArray(pre), 'getProfile returns array');
    t.assert(pre.length === 3, 'pre-deploy has 3 widgets');
    t.assert(pre[0] === 'Weather' && pre[1] === 'Insights' && pre[2] === 'Score', 'pre-deploy widget order preserved');
    // Defensive copy: mutations don't affect stored profile
    pre.push('Extra');
    t.assert(wr.getProfile('pre-deploy').length === 3, 'stored profile not mutated');
  });

  // ─── 12. mountProfile: skips widgets not in profile ──────
  await tester.group('WidgetRegistry: mountProfile mounts only profile widgets, skips others', function (t) {
    var sb = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    var activeCalled = 0;
    wr.register('Today', { mount: function () { activeCalled++; } });
    wr.register('Timer', { mount: function () { activeCalled++; } });
    wr.register('Score', { mount: function () { activeCalled++; } });
    wr.setProfile('active', ['Today', 'Timer']);

    var slotToday = buildMockContainer('s1');
    slotToday._dataWidget = 'Today';
    var slotTimer = buildMockContainer('s2');
    slotTimer._dataWidget = 'Timer';
    var slotScore = buildMockContainer('s3');
    slotScore._dataWidget = 'Score'; // not in active profile
    var parent = buildMockParent([slotToday, slotTimer, slotScore]);

    var result = wr.mountProfile(parent, 'active');
    t.assert(activeCalled === 2, 'only 2 profile widgets mounted');
    t.assert(result.mounted.length === 2, 'mounted list has 2');
    t.assert(result.skipped.length === 1, 'skipped reports Score');
    t.assert(result.skipped[0] === 'Score', 'skipped[0] is Score');
    t.assert(slotScore.innerHTML === '', 'skipped slot cleared');
  });

  // ─── 12a. Deferred (paint-first) mount: priority sync, rest per frame ──
  await tester.group('WidgetRegistry: async mount mounts priority widgets now and queues the rest one per frame', function (t) {
    var frames = [];
    var events = [];
    var sb = buildSandbox({
      requestAnimationFrame: function (cb) { frames.push(cb); return frames.length; },
      CustomEvent: function (type) { this.type = type; },
    });
    sb.document = { dispatchEvent: function (e) { events.push(e.type); } };
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();
    var calls = [];
    wr.register('First', { mount: function () { calls.push('First'); } });
    wr.register('Second', { mount: function () { calls.push('Second'); } });
    wr.register('Third', { mount: function () { calls.push('Third'); } });
    wr.setProfile('p', ['First', 'Second', 'Third']);
    var s1 = buildMockContainer('s1'); s1._dataWidget = 'First';
    var s2 = buildMockContainer('s2'); s2._dataWidget = 'Second';
    var s3 = buildMockContainer('s3'); s3._dataWidget = 'Third';
    var parent = buildMockParent([s1, s2, s3]);

    var result = wr.mountProfile(parent, 'p', {}, { async: true, priority: ['First'] });
    t.assert(calls.length === 1 && calls[0] === 'First', 'priority widget mounts synchronously');
    t.assert(result.mounted.length === 3, 'mounted list still reports all three');
    t.assert(frames.length === 1, 'the queue waits for one frame before the first deferred widget');
    t.assert(s2.getAttribute('data-widget-mounted') === 'Second', 'queued slot is marked so a second arrange does not duplicate it');

    frames.shift()();
    t.assert(calls.length === 2 && calls[1] === 'Second', 'first frame mounts one deferred widget');
    t.assert(frames.length === 1, 'the next deferred widget waits for the next frame');
    frames.shift()();
    t.assert(calls.length === 3 && calls[2] === 'Third', 'last frame mounts the last deferred widget');
    t.assert(events.length === 1 && events[0] === 'td:view-widgets-mounted', 'queue drain announces completion once');

    var again = wr.mountProfile(parent, 'p', {}, { async: true, skipMounted: true });
    t.assert(again.mounted.length === 3 && calls.length === 3, 'a second arrange skips the queued slots (no duplicate mount)');
  });

  // ─── 12b. Plugin gate: disabled owning plugin never mounts ──
  await tester.group('WidgetRegistry: widgets with a disabled owning plugin never mount (mountSlots + mountProfile)', function (t) {
    // Regression (user request): the AT view showed the Forecast widget
    // (demo fallback) even with the weather plugin disabled. The registry
    // must skip + clear those slots everywhere.
    var sb = buildSandbox({
      globalIsPluginEnabled: function (pluginId) { return pluginId !== 'weather'; },
    });
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    var mounts = [];
    wr.register('Forecast', { mount: function (slot) { mounts.push('Forecast'); } });
    // GearCloset (NOT GearPack): the canonical catalogue still gates the
    // closet on the gearManager plugin — GearPack itself carries no
    // pluginId (it must mount in the AT focus grid on the gear step for
    // every user).
    wr.register('GearCloset', { mount: function (slot) { mounts.push('GearCloset'); } });
    wr.registerMeta('Forecast', { label: 'Weather Window', pluginId: 'weather' });
    wr.registerMeta('GearCloset', { label: 'Gear Closet', pluginId: 'gearManager' });
    wr.setProfile('at-active', ['Forecast', 'GearCloset']);

    // mountSlots: disabled-plugin widget is skipped + cleared.
    var slotFc = buildMockContainer('s1');
    slotFc._dataWidget = 'Forecast';
    slotFc.innerHTML = '<div class="fc-demo-widget">demo</div>'; // stale demo content
    var slotGp = buildMockContainer('s2');
    slotGp._dataWidget = 'GearCloset';
    var parent = buildMockParent([slotFc, slotGp]);

    var res = wr.mountSlots(parent, { locale: 'en' });
    t.assert(mounts.length === 1 && mounts[0] === 'GearCloset',
      'Forecast never mounts when the weather plugin is disabled');
    t.assert(res.mounted.length === 1 && res.mounted[0] === 'GearCloset', 'mounted reports GearCloset only');
    t.assert(res.skipped.length === 1 && res.skipped[0] === 'Forecast', 'skipped reports Forecast');
    t.assert(slotFc.innerHTML === '', 'disabled-plugin slot cleared (no stale demo content)');

    // mountProfile: same gate.
    mounts.length = 0;
    var parent2 = buildMockParent([
      { _dataWidget: 'Forecast', innerHTML: '<div>old</div>', _innerHTML: '<div>old</div>', getAttribute: function (a) { return a === 'data-widget' ? 'Forecast' : null; }, setAttribute: function () {}, removeAttribute: function () {}, querySelector: function () { return null; }, querySelectorAll: function () { return []; }, _children: [], children: [] },
      { _dataWidget: 'GearCloset', innerHTML: '', _innerHTML: '', getAttribute: function (a) { return a === 'data-widget' ? 'GearCloset' : null; }, setAttribute: function () {}, removeAttribute: function () {}, querySelector: function () { return null; }, querySelectorAll: function () { return []; }, _children: [], children: [] },
    ]);
    var res2 = wr.mountProfile(parent2, 'at-active');
    t.assert(mounts.length === 1 && mounts[0] === 'GearCloset', 'mountProfile: Forecast skipped, GearCloset mounts');
    t.assert(res2.skipped.indexOf('Forecast') !== -1, 'mountProfile: skipped reports Forecast');
    t.assert(parent2._children[0].innerHTML === '', 'mountProfile: disabled-plugin slot cleared');
  });

  await tester.group('WidgetRegistry: Insights is gated by the insights plugin (user request 2026-08)', function (t) {
    // User request (2026-08): Trip Insights & Warnings is gated by the
    // `insights` plugin toggle — when the plugin is disabled the widget
    // slot clears (WidgetRegistry._pluginUnavailable gate) and the AT-25
    // inspector panel hides. Safety-critical
    // advice notifications (tacticAdvice/crewMismatch) moved to the
    // always-on system plugin so they keep firing.
    var store = { 'plugin_insights': 'false' };
    var sb = buildSandbox({
      localStorage: {
        getItem: function (k) { return store[k] !== undefined ? store[k] : null; },
        setItem: function (k, v) { store[k] = String(v); },
        removeItem: function (k) { delete store[k]; },
      },
    });
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    var mounts = [];
    wr.register('Insights', { mount: function () { mounts.push('Insights'); } });
    wr.registerMeta('Insights', { label: 'Trip Insights & Warnings', pluginId: 'insights' });

    var slot = buildMockContainer('s1');
    slot._dataWidget = 'Insights';
    slot.innerHTML = '<div>stale</div>';
    var parent = buildMockParent([slot]);
    var res = wr.mountSlots(parent);
    t.assert(mounts.length === 0,
      'Insights does NOT mount with plugin_insights=false (gated by insights plugin)');
    t.assert(res.skipped.indexOf('Insights') !== -1,
      'skipped reports Insights when plugin_insights disabled');
    t.assert(slot.innerHTML === '',
      'disabled-insights slot cleared (no stale content)');

    // The canonical meta must gate on insights, not system.
    t.assert(wr._meta.Insights && wr._meta.Insights.pluginId === 'insights',
      'Insights meta pluginId is insights (gated by the insights toggle)');
    t.assert(wr._pluginUnavailable('Insights') === true,
      '_pluginUnavailable("Insights") is true with plugin_insights disabled');

    // Re-enabling the plugin re-mounts the widget.
    delete store['plugin_insights'];
    mounts.length = 0;
    slot.innerHTML = '<div>stale</div>';
    wr.mountSlots(parent);
    t.assert(mounts.length === 1 && mounts[0] === 'Insights',
      'Insights re-mounts after plugin_insights is re-enabled');
  });

  await tester.group('WidgetRegistry: cross-plugin dependency refresh (user request)', function (t) {
    // Dependency-refresh rule: widgets declare dependsOn (the plugins whose
    // data they read). getPluginDependents(pluginId) resolves the widget→
    // plugin graph, and pluginHasDependents gates the views' re-apply so an
    // unrelated plugin's data:updated never churns the grid. The graph is
    // widget→plugin only (never plugin→plugin), so it cannot cycle.
    var sb = buildSandbox({});
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    wr.registerMeta('Insights', { label: 'Trip Insights', pluginId: 'insights', dependsOn: ['weather', 'celestial'] });
    wr.registerMeta('Score', { label: 'Trip Score', pluginId: 'insights', dependsOn: ['weather', 'gearManager'] });
    wr.registerMeta('TripDialer', { label: 'Mission Guide', pluginId: 'system', dependsOn: ['weather', 'gearManager'] });
    wr.registerMeta('Notes', { label: 'My Notes', pluginId: 'system' });

    t.assert(wr.pluginHasDependents('weather') === true, 'weather has dependents');
    t.assert(wr.pluginHasDependents('gearManager') === true, 'gearManager has dependents');
    t.assert(wr.pluginHasDependents('celestial') === true, 'celestial has dependents');
    t.assert(wr.pluginHasDependents('map') === false, 'unrelated plugin has no dependents');

    var weatherDeps = wr.getPluginDependents('weather').sort();
    t.assert(weatherDeps.indexOf('Insights') !== -1 && weatherDeps.indexOf('Score') !== -1 && weatherDeps.indexOf('TripDialer') !== -1,
      'getPluginDependents(weather) returns every weather-reading widget');
    t.assert(weatherDeps.indexOf('Notes') === -1, 'Notes (no dependsOn) is not a weather dependent');

    var gearDeps = wr.getPluginDependents('gearManager').sort();
    t.assert(gearDeps.length === 2 && gearDeps.indexOf('Score') !== -1 && gearDeps.indexOf('TripDialer') !== -1,
      'getPluginDependents(gearManager) returns Score + TripDialer only');

    // getPluginDependents is a fresh array each call (callers can sort).
    t.assert(wr.getPluginDependents('weather') !== wr.getPluginDependents('weather'),
      'each call returns a fresh array');
  });

  await tester.group('WidgetRegistry: plugin gate falls back to localStorage plugin_<id> marker', function (t) {
    // No globalIsPluginEnabled in this sandbox → the registry reads the
    // canonical localStorage marker, same as widget-persistence's
    // _pluginEnabled fallback.
    var store = { 'plugin_weather': 'false' };
    var sb = buildSandbox({
      localStorage: {
        getItem: function (k) { return store[k] !== undefined ? store[k] : null; },
        setItem: function (k, v) { store[k] = String(v); },
        removeItem: function (k) { delete store[k]; },
      },
    });
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    var mounts = [];
    wr.register('Forecast', { mount: function () { mounts.push('Forecast'); } });
    // GearCloset (NOT GearPack) — see the gate test above; GearPack's
    // canonical meta has no pluginId, the closet stays gate-able.
    wr.register('GearCloset', { mount: function () { mounts.push('GearCloset'); } });
    wr.registerMeta('Forecast', { label: 'Weather Window', pluginId: 'weather' });
    wr.registerMeta('GearCloset', { label: 'Gear Closet', pluginId: 'gearManager' });

    var slotFc = buildMockContainer('s1');
    slotFc._dataWidget = 'Forecast';
    var slotGp = buildMockContainer('s2');
    slotGp._dataWidget = 'GearCloset';
    var parent = buildMockParent([slotFc, slotGp]);

    var res = wr.mountSlots(parent);
    t.assert(mounts.length === 1 && mounts[0] === 'GearCloset',
      'plugin_weather === "false" blocks Forecast via the storage fallback');
    t.assert(res.skipped.indexOf('Forecast') !== -1, 'skipped reports Forecast');

    // Clearing the marker re-enables the widget.
    delete store['plugin_weather'];
    mounts.length = 0;
    slotFc.innerHTML = '';
    wr.mountSlots(parent);
    t.assert(mounts.indexOf('Forecast') !== -1, 'removing the marker re-enables Forecast');
  });

  await tester.group('WidgetRegistry: mountProfile error isolation — a throwing widget never breaks the profile', function (t) {
    // Regression: the AT once logged
    //   [WidgetRegistry] mountProfile "at-pre-deploy" widget "GearPack" threw:
    //   (intermediate value).toLowerCase is not a function
    // and the whole widget silently failed to render. The guard must REPORT
    // the failure (errored list + console.warn) while every other widget in
    // the profile still mounts — even when the thrower is FIRST in the slots.
    var warns = [];
    var spyConsole = {
      warn: function () { warns.push(Array.prototype.slice.call(arguments).join(' ')); },
      log: function () {}, error: function () {}, info: function () {}, debug: function () {},
    };
    var sb = buildSandbox({ console: spyConsole });
    sb.console = spyConsole;          // bare `console` inside the vm (registry warn path)
    sb.window.console = spyConsole;
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    var calls = [];
    wr.register('GearPack', { mount: function () { throw new Error('boom'); } });
    wr.register('Insights', { mount: function () { calls.push('Insights'); } });
    wr.register('Score', { mount: function () { calls.push('Score'); } });
    wr.setProfile('at-pre-deploy', ['GearPack', 'Insights', 'Score']);

    var slotGear = buildMockContainer('s1');
    slotGear._dataWidget = 'GearPack';
    var slotIns = buildMockContainer('s2');
    slotIns._dataWidget = 'Insights';
    var slotScore = buildMockContainer('s3');
    slotScore._dataWidget = 'Score';
    var parent = buildMockParent([slotGear, slotIns, slotScore]);

    var result = wr.mountProfile(parent, 'at-pre-deploy');
    t.assert(calls.length === 2 && calls[0] === 'Insights' && calls[1] === 'Score',
      'Insights + Score still mount after GearPack throws (profile order preserved)');
    t.assert(result.mounted.length === 2, 'mounted reports the 2 healthy widgets');
    t.assert(result.errored.length === 1, 'errored reports exactly 1 widget');
    t.assert(result.errored[0].name === 'GearPack', 'errored names GearPack');
    t.assert(!!result.errored[0].err, 'errored carries the thrown error');
    t.assert(warns.length >= 1 && warns[0].indexOf('[WidgetRegistry] mountProfile') !== -1 &&
      warns[0].indexOf('GearPack') !== -1,
      'mount failure reported via console.warn with the widget name');
  });

  // ─── 13. mountProfile: unknown profile warns ────────────
  await tester.group('WidgetRegistry: mountProfile unknown profile returns empty result', function (t) {
    var sb = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    var result = wr.mountProfile(buildMockParent([]), 'nonexistent');
    t.assert(result.mounted.length === 0, 'mounted empty');
    t.assert(result.missing.length === 0, 'missing empty');
    t.assert(result.errored.length === 0, 'errored empty');
    t.assert(result.skipped.length === 0, 'skipped empty');
  });

  // ─── 14. onStateChange lifecycle ───────────────────────
  await tester.group('WidgetRegistry: onStateChange called when setWidgetState changes state', function (t) {
    var sb = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    var stateLog = [];
    wr.register('Stateful', {
      mount: function () {},
      onStateChange: function (slot, newState, oldState) {
        stateLog.push({ newState: newState, oldState: oldState });
      }
    });

    var slot = buildMockContainer('s1');
    slot._dataWidget = 'Stateful';
    slot.classList = { add: function () {}, remove: function () {} };

    // Set to mini
    var changed1 = wr.setWidgetState(slot, 'mini');
    t.assert(changed1 === true, 'setWidgetState("mini") returns true (changed)');
    t.assert(stateLog.length === 1, 'onStateChange called once');
    t.assert(stateLog[0].newState === 'mini', 'newState is mini');
    t.assert(stateLog[0].oldState === 'expanded', 'oldState is expanded');
    t.assert(slot.getAttribute('data-widget-state') === 'mini', 'data-widget-state set to mini');

    // Set back to expanded
    var changed2 = wr.setWidgetState(slot, 'expanded');
    t.assert(changed2 === true, 'setWidgetState("expanded") returns true (changed)');
    t.assert(stateLog.length === 2, 'onStateChange called second time');
    t.assert(stateLog[1].newState === 'expanded', 'newState is expanded');
    t.assert(stateLog[1].oldState === 'mini', 'oldState is mini');

    // No-op: already expanded
    var changed3 = wr.setWidgetState(slot, 'expanded');
    t.assert(changed3 === false, 'setWidgetState same state returns false (no change)');
    t.assert(stateLog.length === 2, 'onStateChange NOT called for no-op');
  });

  await tester.group('WidgetRegistry: setWidgetState hides body content via data-widget-state-hidden', function (t) {
    var sb = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    wr.register('TestWidget', {
      mount: function () {}
    });

    // Build a slot with .widget wrapper containing .w-h header + body children
    var slot = buildMockContainer('s1');
    slot._dataWidget = 'TestWidget';

    var headerEl = makeChildElement({ classList: ['w-h'] });
    var bodyEl1 = makeChildElement({ classList: ['widget-content'] });
    var bodyEl2 = makeChildElement({ classList: ['cond-grid'] });
    var wrapper = makeChildElement({ classList: ['widget'] });
    wrapper._children = [headerEl, bodyEl1, bodyEl2];
    slot._children = [wrapper];

    // Collapse to mini
    var changed1 = wr.setWidgetState(slot, 'mini');
    t.assert(changed1 === true, 'setWidgetState("mini") returns true');
    t.assert(slot.getAttribute('data-widget-state') === 'mini', 'data-widget-state="mini"');
    // Body children should be hidden, header should NOT be hidden
    t.assert(bodyEl1.getAttribute('data-widget-state-hidden') === '', 'body content hidden');
    t.assert(bodyEl2.getAttribute('data-widget-state-hidden') === '', 'grid content hidden');
    t.assert(headerEl.getAttribute('data-widget-state-hidden') === null, 'header NOT hidden');

    // Expand back
    var changed2 = wr.setWidgetState(slot, 'expanded');
    t.assert(changed2 === true, 'setWidgetState("expanded") returns true');
    t.assert(bodyEl1.getAttribute('data-widget-state-hidden') === null, 'body content restored');
    t.assert(bodyEl2.getAttribute('data-widget-state-hidden') === null, 'grid content restored');

    // No-op: same state
    var changed3 = wr.setWidgetState(slot, 'expanded');
    t.assert(changed3 === false, 'no-op returns false');
  });

  // ─── 16a2. Layout passes must not persist (dashboard ↔ Active Trip share the key)
  await tester.group('WidgetRegistry: setWidgetState { persist: false } leaves the saved choice alone', function (t) {
    var store = {};
    var sb = buildSandbox({
      localStorage: {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
        setItem: function (k, v) { store[k] = String(v); },
        removeItem: function (k) { delete store[k]; },
      },
    });
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    function mkSlot(name) {
      var slot = buildMockContainer('slot-' + name.toLowerCase());
      slot._dataWidget = name;
      var bodyEl = makeChildElement({ classList: ['widget-content'] });
      var wrapper = makeChildElement({ classList: ['widget'] });
      wrapper._children = [makeChildElement({ classList: ['w-h'] }), bodyEl];
      slot._children = [wrapper];
      return { slot: slot, body: bodyEl };
    }

    // The user's own dashboard answer: Forecast expanded.
    var f = mkSlot('Forecast');
    wr.setWidgetState(f.slot, 'expanded');
    t.assert(JSON.parse(store['td_widget_state']).Forecast === 'expanded',
      'a real toggle persists (Forecast: expanded)');

    // The Active Trip's layout parks Forecast in Everything Else and collapses it.
    wr.setWidgetState(f.slot, 'mini', { persist: false });
    t.assert(f.slot.getAttribute('data-widget-state') === 'mini',
      'persist:false still applies the DOM state (slot mini)');
    t.assert(f.body.getAttribute('data-widget-state-hidden') === '',
      'persist:false still hides the body (mini rendering intact)');
    t.assert(JSON.parse(store['td_widget_state']).Forecast === 'expanded',
      'the saved dashboard choice survives the layout pass');

    // A widget the user never touched gains no entry from a layout pass.
    var n = mkSlot('Notes');
    wr.setWidgetState(n.slot, 'mini', { persist: false });
    t.assert(!Object.prototype.hasOwnProperty.call(JSON.parse(store['td_widget_state'] || '{}'), 'Notes'),
      'layout state for an untouched widget is never written');

    // …and a real toggle afterwards still works (the flag is per call).
    wr.setWidgetState(n.slot, 'expanded');
    t.assert(JSON.parse(store['td_widget_state']).Notes === 'expanded',
      'the next real toggle persists again');
  });

  await tester.group('WidgetRegistry: setWidgetState mini preserves wam-trigger sibling', function (t) {
    var sb = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    wr.register('WithTrigger', {
      mount: function () {}
    });

    var slot = buildMockContainer('s1');
    slot._dataWidget = 'WithTrigger';

    // Simulate WidgetActionMenu injection: wam-trigger is sibling of .widget wrapper
    var triggerEl = makeChildElement({ classList: ['wam-trigger'] });
    var headerEl = makeChildElement({ classList: ['w-h'] });
    var bodyEl = makeChildElement({ classList: ['widget-content'] });
    var wrapper = makeChildElement({ classList: ['widget'] });
    wrapper._children = [headerEl, bodyEl];
    slot._children = [triggerEl, wrapper];

    wr.setWidgetState(slot, 'mini');
    t.assert(bodyEl.getAttribute('data-widget-state-hidden') === '', 'body hidden');
    t.assert(headerEl.getAttribute('data-widget-state-hidden') === null, 'header not hidden');
    // Trigger is a sibling of wrapper, not inside it — verify it was never touched
    t.assert(triggerEl.getAttribute('data-widget-state-hidden') === null, 'trigger preserved');
  });

  // ─── 16b. Re-apply onto a wrapper that mounted AFTER the collapse ──────
  // User report: the Elevation Profile card rendered blank when collapsed.
  // The Active Trip collapses its "everything else" slots BEFORE the widgets
  // mount (atApplyStepWidgetLayout runs first), and mount() replaces the
  // wrapper inside the slot — so the fresh .widget had no data-widget-state,
  // the wrapper-scoped mini CSS never matched, and the widget's own
  // [data-widget-state="mini"] body rule (which matches the SLOT) hid the
  // body: a collapsed card with nothing in it.
  await tester.group('WidgetRegistry: setWidgetState re-applies onto a wrapper that mounted after the collapse', function (t) {
    var sb = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    var fired = 0;
    wr.register('ElevationProfile', {
      mount: function () {},
      onStateChange: function () { fired++; }
    });

    var slot = buildMockContainer('slot-elevation-at');
    slot._dataWidget = 'ElevationProfile';

    // 1. Layout pass collapses the EMPTY slot (its widget has not mounted yet).
    var first = wr.setWidgetState(slot, 'mini');
    t.assert(first === true, 'first collapse reports a change');
    t.assert(slot.getAttribute('data-widget-state') === 'mini', 'slot carries mini');

    // 2. The widget mounts: a FRESH wrapper replaces whatever was there.
    var headerEl = makeChildElement({ classList: ['w-h'] });
    var miniEl = makeChildElement({ classList: ['widget-mini-preview', 'ep-mini-preview'] });
    var bodyEl = makeChildElement({ classList: ['ep-root'] });
    var freshWrapper = makeChildElement({ classList: ['widget'] });
    freshWrapper._children = [headerEl, miniEl, bodyEl];
    freshWrapper.querySelector = function () { return null; };
    slot._children = [freshWrapper];

    t.assert(freshWrapper.getAttribute('data-widget-state') === null,
      'the freshly mounted wrapper starts with no state attribute (the bug)');

    // 3. The layout pass runs again (globalUpdateTripUI) with the SAME state.
    var reapplied = wr.setWidgetState(slot, 'mini');
    t.assert(reapplied === false, 'a no-op re-apply still reports "not changed"');
    t.assert(freshWrapper.getAttribute('data-widget-state') === 'mini',
      'the wrapper is mirrored so the mini preview CSS matches');
    t.assert(bodyEl.getAttribute('data-widget-state-hidden') === '', 'body hidden via the registry marker');
    t.assert(headerEl.getAttribute('data-widget-state-hidden') === null, 'header stays visible');
    t.assert(miniEl.getAttribute('data-widget-state-hidden') === null, 'mini preview stays visible');

    // 4. onStateChange fired once for the real change and must NOT re-fire for
    //    the idempotent re-apply.
    t.assert(fired === 1, 'onStateChange fired exactly once (the real change)');
    wr.setWidgetState(slot, 'mini');
    t.assert(fired === 1, 'no-op re-apply does not re-fire onStateChange');

    // 5. Expanding still cleans both the mirror and the markers.
    var expanded = wr.setWidgetState(slot, 'expanded');
    t.assert(expanded === true, 'expanding reports a change');
    t.assert(freshWrapper.getAttribute('data-widget-state') === null, 'wrapper attribute cleared');
    t.assert(bodyEl.getAttribute('data-widget-state-hidden') === null, 'body restored');
  });

  // A widget may replace the slot's children LONG after the collapse — its
  // refresh, a loading/error swap, or an async fetch landing minutes later
  // (the dashboard Map card re-renders from its own geocode/wiki fetch). The
  // collapsed state lives on the .widget wrapper the widget REPLACES, so the
  // replacement used to un-collapse the card silently: no mirror ⇒
  // .widget[data-widget-state="mini"] stops matching ⇒ the preview row goes
  // back to display:none, the body markers are gone and the fixed card height
  // is lost while the SLOT still says mini. Measured on the built app before
  // the guard: a collapsed Map card re-rendered to 103.19px (vs the uniform
  // 84px) with its Leaflet body back in flow.
  await tester.group('WidgetRegistry: a collapsed card survives the widget\u2019s OWN re-render', function (t) {
    // A MutationObserver stand-in: records observe() and lets the test fire it.
    var observers = [];
    function FakeObserver(cb) {
      this._cb = cb;
      this._target = null;
      this._opts = null;
      this.disconnected = false;
      observers.push(this);
    }
    FakeObserver.prototype.observe = function (target, opts) {
      this._target = target; this._opts = opts;
    };
    FakeObserver.prototype.disconnect = function () { this.disconnected = true; };
    FakeObserver.prototype.fire = function () {
      if (this.disconnected) return;
      this._cb([]);
    };

    var sb = buildSandbox({ MutationObserver: FakeObserver });
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    var fired = 0;
    wr.register('DashboardMap', {
      mount: function () {},
      onStateChange: function () { fired++; }
    });

    var slot = buildMockContainer('slot-map');
    slot._dataWidget = 'DashboardMap';

    var headerEl = makeChildElement({ classList: ['w-h'] });
    var miniEl = makeChildElement({ classList: ['widget-mini-preview', 'dash-map-mini'] });
    var bodyEl = makeChildElement({ classList: ['dash-map-root'] });
    var wrapper = makeChildElement({ classList: ['widget', 'dashboard-map-widget'] });
    wrapper._children = [headerEl, miniEl, bodyEl];
    wrapper.querySelector = function () { return null; };
    slot._children = [wrapper];

    wr.setWidgetState(slot, 'mini');
    t.assert(wrapper.getAttribute('data-widget-state') === 'mini', 'collapse mirrors the wrapper');
    t.assert(observers.length === 1, 'collapsing installed ONE re-render watcher');
    // Guarded so a missing watcher reports failures instead of crashing the run.
    var watcher = observers[0] || { _opts: {}, fire: function () {}, disconnected: false };
    t.assert(watcher._target === slot && watcher._opts && watcher._opts.childList === true,
      'the watcher watches the SLOT\u2019s child list (not attributes — that would re-enter)');
    t.assert(watcher._opts.subtree !== true, 'childList only, no subtree walk');

    // The widget re-renders itself: a FRESH wrapper, nothing re-applied.
    var newHeader = makeChildElement({ classList: ['w-h'] });
    var newMini = makeChildElement({ classList: ['widget-mini-preview', 'dash-map-mini'] });
    var newBody = makeChildElement({ classList: ['dash-map-root'] });
    var freshWrapper = makeChildElement({ classList: ['widget', 'dashboard-map-widget'] });
    freshWrapper._children = [newHeader, newMini, newBody];
    freshWrapper.querySelector = function () { return null; };
    slot._children = [freshWrapper];
    t.assert(freshWrapper.getAttribute('data-widget-state') === null,
      'the re-rendered wrapper starts with no state attribute (the bug)');

    watcher.fire();
    t.assert(freshWrapper.getAttribute('data-widget-state') === 'mini',
      'the watcher re-mirrors the state onto the NEW wrapper');
    t.assert(newBody.getAttribute('data-widget-state-hidden') === '',
      'the new body is hidden again');
    t.assert(newHeader.getAttribute('data-widget-state-hidden') === null, 'the new header stays visible');
    t.assert(newMini.getAttribute('data-widget-state-hidden') === null, 'the new mini preview stays visible');
    t.assert(fired === 1, 'the re-assert does not re-fire onStateChange (idempotent, no loop)');

    // A slot that is NOT collapsed must not be force-collapsed by a re-render.
    wr.setWidgetState(slot, 'expanded');
    t.assert(watcher.disconnected === true, 'expanding disconnects the watcher');
    slot._children = [makeChildElement({ classList: ['widget'] })];
    watcher.fire();
    t.assert(slot._children[0].getAttribute('data-widget-state') === null,
      'an expanded slot is never pushed back to mini by a re-render');

    // Teardown drops the watcher too (a dead slot must not answer DOM writes).
    var slot2 = buildMockContainer('slot-map-2');
    slot2._dataWidget = 'DashboardMap';
    var w2 = makeChildElement({ classList: ['widget'] });
    w2._children = [makeChildElement({ classList: ['w-h'] }), makeChildElement({ classList: ['x-root'] })];
    w2.querySelector = function () { return null; };
    slot2._children = [w2];
    wr.setWidgetState(slot2, 'mini');
    var watcher2 = observers[observers.length - 1] || { disconnected: false };
    t.assert(slot2._tdWidgetStateObserver === watcher2, 'the watcher is stored on the slot');
    // The mock parent recurses through child containers, so drop the wrapper
    // first (this half is about the watcher, not the mount markers).
    slot2._children = [];
    var parent = buildMockParent([slot2]);
    wr.unmountSlots(parent);
    t.assert(watcher2.disconnected === true, 'unmounting a slot disconnects its watcher');
    t.assert(!slot2._tdWidgetStateObserver, 'the slot no longer holds a watcher');

    // No MutationObserver in the host (old browser / test stub) → the collapse
    // still works, it simply cannot self-heal.
    var sb2 = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sb2);
    var wr2 = new sb2.window.WidgetRegistryConstructor();
    var slot3 = buildMockContainer('slot-plain');
    slot3._dataWidget = 'Plain';
    var w3 = makeChildElement({ classList: ['widget'] });
    w3._children = [makeChildElement({ classList: ['w-h'] }), makeChildElement({ classList: ['p-root'] })];
    w3.querySelector = function () { return null; };
    slot3._children = [w3];
    var ok3 = true;
    try { wr2.setWidgetState(slot3, 'mini'); } catch (_) { ok3 = false; }
    t.assert(ok3 && w3.getAttribute('data-widget-state') === 'mini',
      'without MutationObserver the collapse still applies (no throw)');
  });

  await tester.group('WidgetRegistry: getWidgetState returns default or stored state', function (t) {
    var sb = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    var slot1 = buildMockContainer('s1');
    t.assert(wr.getWidgetState(slot1) === 'expanded', 'no state attribute → expanded');
    t.assert(wr.getWidgetState(null) === 'expanded', 'null slot → expanded');

    slot1.setAttribute('data-widget-state', 'mini');
    t.assert(wr.getWidgetState(slot1) === 'mini', 'data-widget-state="mini" → mini');

    slot1.setAttribute('data-widget-state', 'expanded');
    t.assert(wr.getWidgetState(slot1) === 'expanded', 'data-widget-state="expanded" → expanded');
  });

  // ─── 17. mountSlots: parentEl null/undefined saftey ──────
  await tester.group('WidgetRegistry: mountSlots / unmountSlots null safety', function (t) {
    var sb = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    var mResult = wr.mountSlots(null);
    t.assert(mResult.mounted.length === 0, 'mountSlots(null) returns empty result');
    t.assert(mResult.missing.length === 0, 'mountSlots(null) no missing');
    t.assert(mResult.errored.length === 0, 'mountSlots(null) no errors');

    var uResult = wr.unmountSlots(undefined);
    t.assert(uResult.unmounted.length === 0, 'unmountSlots(undefined) returns empty');
    t.assert(uResult.skipped.length === 0, 'unmountSlots(undefined) no skipped');
  });

  // ─── 15. mountProfile calls unmount first for changed slots ──
  // (This is more of a contract test — mountProfile should only mount
  // widgets that are in the profile. If a slot had a widget from a
  // previous profile, it should be cleared first.)
  await tester.group('WidgetRegistry: mountProfile clears non-profile slots', function (t) {
    var sb = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    wr.register('Foo', { mount: function (s) { s.innerHTML = 'Foo rendered'; } });
    wr.register('Bar', { mount: function (s) { s.innerHTML = 'Bar rendered'; } });
    wr.setProfile('profile-a', ['Foo']);

    var slotFoo = buildMockContainer('s1');
    slotFoo._dataWidget = 'Foo';
    slotFoo.innerHTML = 'Previous content';
    var slotBar = buildMockContainer('s2');
    slotBar._dataWidget = 'Bar';
    slotBar.innerHTML = 'Previous content';
    var parent = buildMockParent([slotFoo, slotBar]);

    var result = wr.mountProfile(parent, 'profile-a');
    t.assert(result.mounted.length === 1, 'only Foo mounted');
    t.assert(result.mounted[0] === 'Foo', 'mounted[0] is Foo');
    t.assert(slotFoo.innerHTML === 'Foo rendered', 'Foo slot rendered');
    t.assert(slotBar.innerHTML === '', 'Bar slot cleared (not in profile)');
  });

  // ─── 16. reconcileSlots: missing/disabled/hidden slots leave no grid gap ──
  await tester.group('WidgetRegistry: reconcileSlots hides unavailable slots and preserves renderable slots', function (t) {
    var enabled = false;
    var sb = buildSandbox({
      globalIsPluginEnabled: function (id) { return id !== 'disabled-plugin' || enabled; }
    });
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();
    wr.register('Available', { mount: function () {} });
    wr.register('Disabled', { mount: function () {} });
    wr.registerMeta('Available', { label: 'Available', pluginId: 'system' });
    wr.registerMeta('Disabled', { label: 'Disabled', pluginId: 'disabled-plugin' });

    var available = buildMockContainer('slot-available');
    available._dataWidget = 'Available';
    var missing = buildMockContainer('slot-missing');
    missing._dataWidget = 'NotRegistered';
    missing.innerHTML = '<div>stale card</div>';
    var disabled = buildMockContainer('slot-disabled');
    disabled._dataWidget = 'Disabled';
    var hidden = buildMockContainer('slot-hidden');
    hidden._dataWidget = 'Available';
    var parent = buildMockParent([available, missing, disabled, hidden]);

    var result = wr.reconcileSlots(parent, { visibility: { 'slot-hidden': false } });
    t.assert(result.available.indexOf('Available') !== -1, 'registered slot remains renderable');
    t.assert(result.missing.indexOf('NotRegistered') !== -1, 'missing registration is reported');
    t.assert(result.skipped.indexOf('Disabled') !== -1, 'disabled plugin slot is reported as skipped');
    t.assert(result.hidden.indexOf('Available') !== -1, 'explicitly hidden slot is reported as hidden');
    t.assert(missing.style.display === 'none', 'missing slot is display:none so CSS Grid has no empty tile');
    t.assert(missing.innerHTML === '', 'missing slot stale content is cleared');
    t.assert(disabled.style.display === 'none', 'disabled plugin slot is display:none');
    t.assert(hidden.style.display === 'none', 'user-hidden slot is display:none');
    t.assert(available.style.display !== 'none', 'available slot is not hidden');

    // Re-enabling a plugin restores the slot without creating a duplicate.
    enabled = true;
    var result2 = wr.reconcileSlots(parent);
    t.assert(result2.available.indexOf('Disabled') !== -1, 're-enabled plugin slot becomes available');
    t.assert(disabled.style.display === '', 're-enabled slot is restored');
  });

  // ─── 17. reconcileSlots: catalogue descriptors create stable slots ────────
  await tester.group('WidgetRegistry: reconcileSlots creates catalogue slots without duplicates', function (t) {
    var sb = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();
    wr.register('CatalogWidget', { mount: function () {} });

    var created = [];
    var parent = buildMockParent([]);
    parent.ownerDocument = {
      getElementById: function () { return null; },
      createElement: function () {
        var node = buildMockContainer('');
        node.style = {};
        node.setAttribute = function (attr, value) {
          if (attr === 'data-widget') node._dataWidget = String(value);
          else node._attrs[attr] = String(value);
        };
        created.push(node);
        return node;
      }
    };
    var descriptor = { id: 'slot-catalog', name: 'CatalogWidget', category: 'planning', span: 2 };
    var first = wr.reconcileSlots(parent, { descriptors: [descriptor] });
    t.assert(first.available.indexOf('CatalogWidget') !== -1, 'catalogue-defined slot is reconciled immediately');
    t.assert(parent._children.length === 1, 'catalogue descriptor creates one slot');
    t.assert(parent._children[0].id === 'slot-catalog', 'created slot keeps canonical ID');
    t.assert(parent._children[0].getAttribute('data-widget') === 'CatalogWidget', 'created slot keeps widget name');
    t.assert(parent._children[0].getAttribute('data-widget-cat') === 'planning', 'created slot receives category');
    t.assert(parent._children[0].className === 'grid-span-2', 'created slot receives span class');

    // The document lookup in a real DOM prevents duplicate creation on repeat.
    parent.ownerDocument.getElementById = function (id) {
      return id === 'slot-catalog' ? parent._children[0] : null;
    };
    wr.reconcileSlots(parent, { descriptors: [descriptor] });
    t.assert(parent._children.length === 1 && created.length === 1, 'repeat reconciliation is idempotent');
  });

  // ─── 18. unmountSlots: multiple widgets ─────────────────
  await tester.group('WidgetRegistry: unmountSlots unmounts multiple widgets', function (t) {
    var sb = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    var umLog = [];
    wr.register('A', { mount: function () {}, unmount: function () { umLog.push('A'); } });
    wr.register('B', { mount: function () {}, unmount: function () { umLog.push('B'); } });
    wr.register('C', { mount: function () {} }); // no unmount

    var slotA = buildMockContainer('s1');
    slotA._dataWidget = 'A';
    slotA.innerHTML = 'a';
    var slotB = buildMockContainer('s2');
    slotB._dataWidget = 'B';
    slotB.innerHTML = 'b';
    var slotC = buildMockContainer('s3');
    slotC._dataWidget = 'C';
    slotC.innerHTML = 'c';
    var parent = buildMockParent([slotA, slotB, slotC]);

    var result = wr.unmountSlots(parent);
    t.assert(umLog.length === 2, '2 unmounts called');
    t.assert(umLog.indexOf('A') !== -1, 'A unmounted');
    t.assert(umLog.indexOf('B') !== -1, 'B unmounted');
    t.assert(result.unmounted.length === 2, '2 widgets unmounted');
    t.assert(result.skipped.length === 1, '1 widget skipped (no unmount)');
    t.assert(result.skipped[0] === 'C', 'C was skipped');
    t.assert(slotA.innerHTML === '' && slotB.innerHTML === '' && slotC.innerHTML === '', 'all slots cleared');
  });

  // ─── Duplicate-mount watchdog: redundant re-mounts are counted ──
  // Boot/arrange/profile passes used to re-mount already-live slots silently
  // (each re-mount wipes the rendered DOM and re-fetches). The registry now
  // marks mounted slots and counts re-mount attempts against a live marker.
  await tester.group('WidgetRegistry: duplicate-mount watchdog counts redundant re-mounts', function (t) {
    var sb = buildSandbox();
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    var mountLog = [];
    wr.register('Foo', { mount: function (slot) { mountLog.push(slot); } });

    var slot = buildMockContainer('s1');
    slot._dataWidget = 'Foo';
    var parent = buildMockParent([slot]);

    wr.mountSlots(parent);
    t.assert(slot.getAttribute('data-widget-mounted') === 'Foo', 'successful mount marks the slot');
    t.assert(wr.getChurnStats().total === 0, 'first mount is not churn');

    // A second mountSlots pass over the same still-live slot (redundant).
    wr.mountSlots(parent);
    var stats = wr.getChurnStats();
    t.assert(stats.total === 1, 're-mounting a live slot counts as churn');
    t.assert(stats.byName.Foo === 1, 'churn attributes the widget name');
    t.assert(mountLog.length === 2, 'mount still ran (registry keeps mounting; watchdog only reports)');

    // A legit unmount clears the marker → a later mount is clean.
    wr.unmountSlots(parent);
    t.assert(slot.getAttribute('data-widget-mounted') === null, 'unmount clears the mounted marker');
    wr.mountSlots(parent);
    t.assert(wr.getChurnStats().total === 1, 'mount after unmount is not counted as churn');

    // Swapping the slot to a different widget refreshes the marker without
    // tripping the same-name duplicate counter; the new widget's own
    // redundant re-mount is then caught.
    wr.register('Bar', { mount: function () {} });
    slot._dataWidget = 'Bar';
    wr.mountSlots(parent);
    t.assert(slot.getAttribute('data-widget-mounted') === 'Bar', 'marker follows the mounted widget name');
    t.assert(wr.getChurnStats().total === 1, 'widget swap into the slot is not a duplicate');
    wr.mountSlots(parent);
    t.assert(wr.getChurnStats().total === 2, 'redundant re-mount of the swapped widget is caught too');
  });

  function namedSlot(name) {
    var el = buildMockContainer('slot-' + name.toLowerCase());
    el._dataWidget = name;
    return el;
  }

  // ─── 18. an unresolvable widget is REPORTED, not silently collected ────
  // Audit D22: a widget declared in the fixture, the catalogue, the canonical id
  // list, the AT template and BOTH AT profiles sat with no mount anywhere for
  // months, and produced no signal at all — because both mount paths pushed the
  // name onto a `missing` array and every caller discarded the return value. These
  // pin that the report now happens, through the sanctioned logging seam.
  await tester.group('WidgetRegistry: a declared widget with no mount is reported, not silent', function (t) {
    var warns = [];
    var sb = buildSandbox();
    sb.window._Logger = { warn: function (msg, meta) { warns.push({ msg: msg, meta: meta }); } };
    sb.globalThis = sb.window;
    vm.runInContext(REGISTRY_SRC, sb);
    var wr = new sb.window.WidgetRegistryConstructor();

    var result = wr.mountSlots(buildMockParent([namedSlot('NoSuchWidget')]));
    t.assert(result.missing.indexOf('NoSuchWidget') !== -1,
      'the name is still collected in `missing` (the return value is the contract)');
    t.assert(warns.length === 1, 'and it is now reported once through _Logger.warn');
    // Null-safe on purpose: a mutation that removes the report must produce an
    // ASSERTION, not a crash on the next line — a crash answers nothing about
    // which contract failed, and it is what makes a suite look 'caught' to a
    // mutation prover that only reads the summary line.
    t.assert(!!warns[0] && warns[0].msg.indexOf('NoSuchWidget') !== -1, 'the warning names the unresolvable widget');
    t.assert(!!warns[0] && warns[0].meta && warns[0].meta.widget === 'NoSuchWidget',
      'the warning carries the widget name as structured data (a log line someone can grep)');
    t.assert(!!warns[0] && warns[0].meta && warns[0].meta.scope === 'mountSlots',
      'and the scope, so a profile report is distinguishable from a grid report');

    // mountProfile reports through the same one method, with the profile in scope.
    var warns2 = [];
    var sb2 = buildSandbox();
    sb2.window._Logger = { warn: function (msg, meta) { warns2.push(meta); } };
    sb2.globalThis = sb2.window;
    vm.runInContext(REGISTRY_SRC, sb2);
    var wr2 = new sb2.window.WidgetRegistryConstructor();
    wr2.setProfile('p1', ['AlsoMissing']);
    var r2 = wr2.mountProfile(buildMockParent([namedSlot('AlsoMissing')]), 'p1');
    t.assert(r2.missing.indexOf('AlsoMissing') !== -1, 'mountProfile still collects the name');
    t.assert(warns2.length === 1 && !!warns2[0] && warns2[0].scope === 'mountProfile:p1',
      'and reports it with the profile name in scope (one method, two call sites)');

    // No Logger (a partial boot) must not throw, and must not invent a console.
    var sb3 = buildSandbox();
    sb3.window._Logger = undefined;
    sb3.globalThis = sb3.window;
    vm.runInContext(REGISTRY_SRC, sb3);
    var wr3 = new sb3.window.WidgetRegistryConstructor();
    var ok = true;
    try { wr3.mountSlots(buildMockParent([namedSlot('StillMissing')])); } catch (e) { ok = false; }
    t.assert(ok, 'the report degrades silently when _Logger is absent instead of throwing');

    // A widget that DOES resolve must not produce a warning — the report has to be
    // able to mean something, or it is noise nobody reads.
    var warns4 = [];
    var sb4 = buildSandbox();
    sb4.window._Logger = { warn: function (m, meta) { warns4.push(meta); } };
    sb4.globalThis = sb4.window;
    vm.runInContext(REGISTRY_SRC, sb4);
    var wr4 = new sb4.window.WidgetRegistryConstructor();
    wr4.register('Resolvable', { mount: function () {} });
    wr4.mountSlots(buildMockParent([namedSlot('Resolvable')]));
    t.assert(warns4.length === 0, 'a widget that resolves raises no warning');
  });

  // ─── 19. the DERIVED slot check: every declared widget resolves ────
  // The assertion D22 needed and no gate made. Derived from the sources that
  // DECLARE and the sources that IMPLEMENT, never hand-written, because a
  // hand-written list is the thing that goes stale. Anti-no-op floors on the
  // corpus, so a broken path or an empty regex reads as a FAILURE rather than as
  // a clean tree.
  await tester.group('WidgetRegistry: every widget declared in a profile resolves to a mount', function (t) {
    var fixtureSrc = fs.readFileSync(
      path.join(__dirname, '..', '..', '..', 'fixtures', 'plugin-surfaces.json5'), 'utf8');
    var atSrc = fs.readFileSync(path.join(__dirname, '..', 'ActiveTripView.mjs'), 'utf8');
    var idsSrc = fs.readFileSync(
      path.join(__dirname, '..', '..', '..', 'src', 'widgets', 'ids.mjs'), 'utf8');
    var catSrc = fs.readFileSync(
      path.join(__dirname, '..', '..', '..', 'src', 'widgets', 'widget-catalogue.mjs'), 'utf8');
    var persistenceSrc = fs.readFileSync(
      path.join(__dirname, '..', '..', '..', 'src', 'widgets', 'widget-persistence.mjs'), 'utf8');

    // ── 1. What the app DECLARES ──────────────────────────────────────────
    var declaredSlots = [];
    var m;
    var slotRe = /\{\s*slot:\s*'([^']+)'/g;
    while ((m = slotRe.exec(fixtureSrc)) !== null) declaredSlots.push(m[1]);
    t.assert(declaredSlots.length >= 30,
      'the sweep read a real fixture, not an empty one (' + declaredSlots.length
      + ' declared widget slots — a shrunk scan would pass vacuously)');
    t.assert(declaredSlots.indexOf('slot-trends-at') === -1,
      "the removed Trends slot is gone from the fixture (D22's actual fix)");

    var catalogueIds = [];
    var idRe = /\{\s*id:\s*'([^']+)'/g;
    while ((m = idRe.exec(catSrc)) !== null) catalogueIds.push(m[1]);
    t.assert(catalogueIds.length >= 25,
      'the gallery catalogue was read too (' + catalogueIds.length + ' ids)');
    t.assert(catalogueIds.indexOf('slot-trends-at') === -1,
      'and no longer offers the removed card in the gallery');

    // ── 2. What the app IMPLEMENTS, read from the real widget modules ─────
    // Two signals, because the registry resolves a name through exactly two:
    // an explicit WidgetRegistry.register(name), or the documented
    // window['mount' + name + 'Widget'] convention fallback. A registerMeta entry
    // is deliberately NOT a signal — meta is a label, and a card that has a label
    // and no mount IS the D22 shape.
    var registered = Object.create(null);
    var convention = Object.create(null);
    var widgetDir = path.join(__dirname);
    var widgetFiles = fs.readdirSync(widgetDir).filter(function (f) { return /\.mjs$/.test(f); });
    widgetFiles.forEach(function (f) {
      var src = fs.readFileSync(path.join(widgetDir, f), 'utf8');
      var re = /WidgetRegistry\.register\(\s*'([^']+)'/g;
      var mm;
      while ((mm = re.exec(src)) !== null) registered[mm[1]] = f;
      var re2 = /(?:window|globalThis)\.mount([A-Za-z0-9]+)Widget\s*=/g;
      while ((mm = re2.exec(src)) !== null) convention[mm[1]] = f;
    });
    var registeredCount = Object.keys(registered).length;
    var conventionCount = Object.keys(convention).length;
    t.assert(registeredCount >= 30,
      'the explicit registrations were read (' + registeredCount + ')');
    t.assert(conventionCount >= 5,
      'the convention-fallback mounts were read (' + conventionCount + ')');
    t.assert(widgetFiles.length >= 40,
      'the widget module corpus is real (' + widgetFiles.length + ' files)');

    // ── 3. Every name an AT profile declares must resolve ─────────────────
    var profileNames = [];
    var profRe = /wr\.setProfile\('([^']+)'/g;
    while ((m = profRe.exec(atSrc)) !== null) profileNames.push(m[1]);
    t.assert(profileNames.length >= 2,
      'both AT profiles were read out of the source that declares them (' + profileNames.length + ')');

    var unresolvable = [];
    var checked = 0;
    profileNames.forEach(function (profile) {
      var idx = atSrc.indexOf("wr.setProfile('" + profile + "'");
      var chunk = atSrc.slice(idx, idx + 2000);
      var close = chunk.indexOf(']');
      if (close !== -1) chunk = chunk.slice(0, close);
      var names = [];
      var nameRe = /'([A-Z][A-Za-z0-9]+)'/g;
      var nm;
      while ((nm = nameRe.exec(chunk)) !== null) names.push(nm[1]);
      names.forEach(function (name) {
        checked++;
        if (!registered[name] && !convention[name]) {
          unresolvable.push(profile + ':' + name);
        }
      });
    });
    t.assert(checked > 20, 'the sweep actually checked profile entries (' + checked + ')');
    t.assert(unresolvable.length === 0,
      'every widget named in an AT profile resolves to a mount (D22)'
      + (unresolvable.length ? ':\n      ' + unresolvable.join('\n      ') : ''));

    // ── 4. The removed id must be INERT wherever persistence could honour it ──
    //
    // The spec for this PR states that removing the id "becomes unknown, which
    // WidgetPersistence.load()'s canonical filter drops (the PR-SEP-26
    // mechanism)" and asks for that to be ASSERTED rather than assumed. It was
    // assumed, and the assumption is wrong: `_loadVis()`
    // (src/widgets/widget-persistence.mjs:126-132) seeds defaults for enabled
    // widgets but never filters the parsed map, so a stale entry passes straight
    // through. It is not executable as JS to test here (the file is an
    // HTML-comment-wrapped legacy artifact), so this asserts the four facts that
    // make the surviving entry HARMLESS instead, and the load filter itself is
    // recorded as the PR-SEP-26 follow-up rather than quietly assumed here.
    //
    // Note the residue is also permanent: `_saveVis`'s `if (!opts.clearAt)` branch
    // re-adds any previously-persisted AT slot that this state map did not carry,
    // so the key can never age out on its own. That is the follow-up's real subject.
    t.assert(idsSrc.indexOf('slot-trends-at') === -1,
      'the removed id is out of CANONICAL_IDS, so the gallery cannot re-seed it');
    t.assert(atSrc.indexOf("'Trends'") === -1 && atSrc.indexOf('slot-trends-at') === -1,
      'and out of the AT template, both profiles and every step layout list');
    t.assert(catSrc.indexOf('slot-trends-at') === -1,
      'and out of the gallery catalogue, which is what reconcileSlots and the toggle list enumerate');
    t.assert(fixtureSrc.indexOf('slot-trends-at') === -1,
      'and out of the plugin fixture, so no plugin surface can mount it');
    // Nothing consumes a persisted key it cannot find a slot for: the loader hands
    // back a map, and every reader enumerates slots/catalogue entries, not keys.
    t.assert(!/for\s*\(\s*var\s+\w+\s+in\s+state\s*\)[\s\S]{0,200}?\.mount\s*\(/.test(persistenceSrc),
      'no reader mounts from a persisted-key enumeration (an unknown entry has no slot to fill)');
  });

  var passed = tester.report();
  if (!passed) process.exit(1);
}

runTests().catch(function (err) {
  console.error('Test runner crashed:', err && err.message || err);
  process.exit(1);
});
