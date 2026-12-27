/**
 * WidgetRegistry.mjs — declarative slot-dispatcher for dashboard & overview widgets.
 * ===================================================================================
 *
 * Replaces the hardcoded 80+ lines of if(typeof ... === 'function') mount/unmount
 * blocks in DashboardView.mjs and ActiveTripView.mjs with a single `mountSlots()`
 * call that scans `[data-widget]` in a DOM subtree and dispatches to registered
 * (or convention-resolved) widget mount functions.
 *
 * Mount contract:
 *   WidgetRegistry.register(widgetName, { mount, unmount })
 *     — explicit registration (widget files call this in their IIFE)
 *
 *   WidgetRegistry.mountSlots(parentEl, props)
 *     — scans parentEl.querySelectorAll('[data-widget]'), resolves each widget
 *       by name, calls mount(slotEl, mergedProps), stores unmount for later
 *
 *   WidgetRegistry.unmountSlots(parentEl)
 *     — scans same data-widget attributes, calls stored unmount functions
 *
 * Convention fallback (migration path):
 *   If a widget name is NOT explicitly registered, mountSlots falls back to
 *   window['mount' + name + 'Widget'] / window['unmount' + name + 'Widget'].
 *   This lets the orchestrator switch to mountSlots() BEFORE every widget file
 *   is migrated to explicit WidgetRegistry.register().
 *
 * Profile system:
 *   WidgetRegistry.setProfile(name, widgetNameArray) — defines a named profile
 *   WidgetRegistry.mountProfile(parentEl, profileName, props) — mounts only
 *     widgets in the named profile, skipping any [data-widget] not in the set.
 *     (Used by ActiveTripView to show different widgets per trip state.)
 *
 * Conventions:
   - Real ESM module (PR-R4.5 Slice 1): explicit `export`s; window bridge kept for legacy callers.
 *   - Window-attached; tests use vm.runInContext.
 *   - Mirrors src/shell/registry.mjs in pattern + naming but adapted for
 *     widget-specific lifecycle (mount + unmount) + DOM discovery.
 *
 * Tests: src/views/widgets/WidgetRegistry.tests.js
 */

  'use strict';

  /**
   * @constructor
   */
  function WidgetRegistry() {
    /** @type {Object<string, {mount: Function, unmount: Function}>} */
    this._widgets = {};
    /** @type {Object<string, string[]>} */
    this._profiles = {};
    /**
     * Metadata store — each entry: { label, icon, accent, category, type, desc, pluginId }
     * Populated via registerMeta() so the gallery / inspector can read the canonical
     * catalogue from the registry instead of a hardcoded array.
     * @type {Object<string, Object>}
     */
    this._meta = {};
    /**
     * Churn counters — see the duplicate-mount watchdog helpers below.
     * @type {{total:number, byName:Object<string,number>, warned:Object<string,boolean>}}
     */
    this._churn = { total: 0, byName: {}, warned: {} };
  }

  /**
   * Register a widget by name.
   * @param {string} name — matches the value of `data-widget="..."` in HTML
   * @param {Object} lifecycle
   * @param {Function} lifecycle.mount — mount(slotEl, props) => void
   * @param {Function} [lifecycle.unmount] — unmount(slotEl) => void (optional)
   * @param {Function} [lifecycle.onStateChange] — onStateChange(slotEl, newState, oldState) => void (optional)
   *   Called when the widget's data-widget-state attribute changes (e.g., 'expanded' ↔ 'mini').
   *   The widget can re-render its content to match the new state. When omitted, the
   *   registry falls back to toggling a 'widget-mini' CSS class on the slot.
   */
  WidgetRegistry.prototype.register = function (name, lifecycle) {
    if (typeof name !== 'string' || !name) {
      throw new Error('WidgetRegistry.register: name must be a non-empty string');
    }
    if (!lifecycle || typeof lifecycle.mount !== 'function') {
      throw new Error(
        'WidgetRegistry.register("' + name + '"): lifecycle.mount must be a function, got ' + typeof (lifecycle && lifecycle.mount)
      );
    }
    if (this._widgets[name]) {
      throw new Error(
        'WidgetRegistry.register("' + name + '"): widget already registered (call unregister first)'
      );
    }
    this._widgets[name] = {
      mount: lifecycle.mount,
      unmount: typeof lifecycle.unmount === 'function' ? lifecycle.unmount : null,
      onStateChange: typeof lifecycle.onStateChange === 'function' ? lifecycle.onStateChange : null
    };
  };

  /**
   * Unregister a widget by name.
   * @param {string} name
   * @returns {boolean} — true if existed and was removed
   */
  WidgetRegistry.prototype.unregister = function (name) {
    if (this._widgets[name]) {
      delete this._widgets[name];
      return true;
    }
    return false;
  };

  /**
   * Check if a widget is registered.
   * @param {string} name
   * @returns {boolean}
   */
  WidgetRegistry.prototype.has = function (name) {
    return !!this._widgets[name];
  };

  /**
   * Get a widget's lifecycle object.
   * @param {string} name
   * @returns {{mount: Function, unmount: Function}|undefined}
   */
  WidgetRegistry.prototype.get = function (name) {
    return this._widgets[name] || undefined;
  };

  /**
   * List all registered widget names.
   * @returns {string[]}
   */
  WidgetRegistry.prototype.list = function () {
    return Object.keys(this._widgets);
  };

  // ── Metadata methods — canonical catalogue source ──────────

  /**
   * Register metadata for a widget. Does NOT require the widget to already be
   * registered via register() — metadata can be registered independently so the
   * gallery/inspector catalogue can be populated at init time before any widget
   * file has mounted.
   *
   * @param {string} name — matches the value of `data-widget="..."` in HTML
   * @param {Object} meta
   * @param {string} meta.label — Display name (e.g. "Conditions")
   * @param {string} meta.icon — Emoji icon (e.g. "🌡️")
   * @param {string} meta.accent — Accent hex colour (e.g. "#3b82f6")
   * @param {string} meta.category — Category code (e.g. "cond", "gear", "activity", "trip", "system")
   * @param {string} meta.type — "grid" or "floating"
   * @param {string} [meta.desc] — Short description
   * @param {string} [meta.pluginId] — Owning plugin (e.g. "weather", "map")
   * @param {string} [meta.tier] — Tier gate ("basic" | "pro") when the widget
   *   is a Pro-only feature
   * @param {boolean} [meta.hideDefault] — Starts hidden if true
   */
  WidgetRegistry.prototype.registerMeta = function (name, meta) {
    if (typeof name !== 'string' || !name) {
      throw new Error('WidgetRegistry.registerMeta: name must be a non-empty string');
    }
    if (!meta || typeof meta !== 'object') {
      throw new Error('WidgetRegistry.registerMeta("' + name + '"): meta must be an object');
    }
    this._meta[name] = meta;
  };

  /**
   * Get metadata for a specific widget.
   * @param {string} name
   * @returns {Object|undefined}
   */
  WidgetRegistry.prototype.getMeta = function (name) {
    return this._meta[name] || undefined;
  };

  /**
   * Get metadata for all registered widgets.
   * Returns an array sorted by label for consistent UI ordering.
   * @returns {Array<{name: string, label: string, icon: string, accent: string, category: string, type: string, desc?: string, pluginId?: string, tier?: string, hideDefault?: boolean}>}
   */
  WidgetRegistry.prototype.getAllMeta = function () {
    var result = [];
    for (var name in this._meta) {
      if (this._meta.hasOwnProperty(name)) {
        var m = this._meta[name];
        result.push({
          name: name,
          label: m.label || name,
          icon: m.icon || '🧩',
          accent: m.accent || '#94a3b8',
          category: m.category || 'system',
          type: m.type || 'grid',
          desc: m.desc || '',
          pluginId: m.pluginId || null,
          tier: m.tier || null,
          hideDefault: !!m.hideDefault
        });
      }
    }
    // Sort by label for consistent UI ordering.
    result.sort(function (a, b) {
      var la = a.label.toLowerCase();
      var lb = b.label.toLowerCase();
      if (la < lb) return -1;
      if (la > lb) return 1;
      return 0;
    });
    return result;
  };

  /**
   * Check if a widget has registered metadata.
   * @param {string} name
   * @returns {boolean}
   */
  WidgetRegistry.prototype.hasMeta = function (name) {
    return !!this._meta[name];
  };

  // ── Cross-plugin dependency refresh ────────────────────────

  /**
   * Return the names of widgets whose meta.dependsOn includes pluginId.
   * This is the declarative side of the dependency-refresh rule: if widget A
   * declares dependsOn: ['weather'], then when the weather plugin refreshes
   * or toggles, the owning surface re-runs its layout re-apply so A re-renders
   * with the fresh data (user request: "if plugin A has dependencies on plugin
   * B, plugin B refreshes, plugin A needs to be refreshed as well").
   * The graph is widget→plugin (never plugin→plugin), so it cannot cycle; the
   * views additionally guard re-apply with a busy flag as belt-and-suspenders.
   * @param {string} pluginId
   * @returns {string[]}
   */
  WidgetRegistry.prototype.getPluginDependents = function (pluginId) {
    var out = [];
    for (var name in this._meta) {
      if (!this._meta.hasOwnProperty(name)) continue;
      var m = this._meta[name];
      if (Array.isArray(m.dependsOn) && m.dependsOn.indexOf(pluginId) !== -1) {
        out.push(name);
      }
    }
    return out;
  };

  /**
   * True when at least one widget declares a dependency on pluginId.
   * Cheap guard the views use before re-running their re-apply, so an
   * unrelated plugin's data:updated never churns the grid.
   * @param {string} pluginId
   * @returns {boolean}
   */
  WidgetRegistry.prototype.pluginHasDependents = function (pluginId) {
    return this.getPluginDependents(pluginId).length > 0;
  };

  // ── Convention fallback helpers ─────────────────────────────

  /**
   * Resolve a widget's mount function by name, checking:
   *   1. explicit registration first, then
   *   2. window['mount' + name + 'Widget'] convention fallback
   *   3. window['globalMount' + name + 'Widget'] secondary fallback
   *      (for widgets following the globalMount*Widget naming pattern
   *       e.g. TripDialer)
   * @param {string} name
   * @returns {Function|undefined}
   */
  WidgetRegistry.prototype._resolveMount = function (name) {
    var w = this._widgets[name];
    if (w) return w.mount;
    if (typeof window !== 'undefined') {
      var fn = window['mount' + name + 'Widget'];
      if (typeof fn === 'function') return fn;
      var fn2 = window['globalMount' + name + 'Widget'];
      if (typeof fn2 === 'function') return fn2;
    }
    return undefined;
  };

  /**
   * Resolve a widget's unmount function by name, checking:
   *   1. explicit registration first, then
   *   2. window['unmount' + name + 'Widget'] convention fallback
   *   3. window['globalUnmount' + name + 'Widget'] secondary fallback
   * @param {string} name
   * @returns {Function|undefined}
   */
  WidgetRegistry.prototype._resolveUnmount = function (name) {
    var w = this._widgets[name];
    if (w && w.unmount) return w.unmount;
    if (typeof window !== 'undefined') {
      var fn = window['unmount' + name + 'Widget'];
      if (typeof fn === 'function') return fn;
      var fn2 = window['globalUnmount' + name + 'Widget'];
      if (typeof fn2 === 'function') return fn2;
    }
    return undefined;
  };

  // ── Slot discovery & dispatch ──────────────────────────────

  /**
   * True when a widget's owning plugin is disabled for this user. Uses the
   * same semantics as widget-persistence's _pluginEnabled: the canonical
   * window.globalIsPluginEnabled() wins when present, otherwise the
   * localStorage 'plugin_<id>' === 'false' marker. Widgets without metadata
   * or without a pluginId are never gated (no meta = no owning plugin).
   *
   * @param {string} name
   * @returns {boolean}
   */
  /**
   * Report a DECLARED widget that resolves to no mount function.
   *
   * This is the reporting half of both mount paths (`mountSlots` and
   * `mountProfile`), and it exists as ONE method because the silence was one
   * defect in two places: both collected the name into a `missing` array, and both
   * arrays were discarded by their callers - `mountProfile`'s by all four call
   * sites, `mountSlots`' by three of its four. So a widget declared in the
   * fixture, the catalogue, the canonical id list, the AT template and BOTH AT
   * profiles could sit with no mount anywhere for months and produce no signal at
   * all (audit D22 - the `Trends` slot). Every one of those declarations agreed
   * with every other, so the fixture↔catalogue gate stayed green throughout.
   *
   * Deliberately NOT clearing the slot and NOT folding into `skipped`, unlike the
   * sibling not-in-profile / plugin-disabled branches: those own a slot that
   * SHOULD be empty, whereas this one must not become a way to blank a card that
   * happens to be holding live content.
   *
   * @param {string} scope 'mountSlots' | 'mountProfile:<profileName>'
   * @param {string} name  widget name as declared
   */
  WidgetRegistry.prototype._warnUnresolvableWidget = function (scope, name) {
    var log = globalThis._Logger;
    if (!log || typeof log.warn !== 'function') return false;
    log.warn('[WidgetRegistry] ' + scope + ' declares widget "' + name
      + '" but it resolves to no mount function; the slot will stay empty', {
        scope: scope,
        widget: name,
      });
    return true;
  };

  WidgetRegistry.prototype._pluginUnavailable = function (name) {
    var meta = this._meta[name];
    if (!meta || !meta.pluginId) return false;
    try {
      if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
        return !window.globalIsPluginEnabled(meta.pluginId);
      }
      if (typeof window !== 'undefined' && window.localStorage &&
          typeof window.localStorage.getItem === 'function') {
        return window.localStorage.getItem('plugin_' + meta.pluginId) === 'false';
      }
    } catch (_) {}
    return false;
  };

  /**
   * Return widget slots that are direct children of a grid/container.
   * Real grids expose `children`; the querySelectorAll fallback keeps this
   * seam usable by the small DOM adapters used during the migration.
   */
  WidgetRegistry.prototype._directWidgetSlots = function (parentEl) {
    var out = [];
    if (!parentEl) return out;
    var children = parentEl.children;
    if (children && typeof children.length === 'number') {
      for (var i = 0; i < children.length; i++) {
        var child = children[i];
        if (child && child.getAttribute && child.getAttribute('data-widget')) out.push(child);
      }
      return out;
    }
    if (typeof parentEl.querySelectorAll === 'function') {
      var found = parentEl.querySelectorAll('[data-widget]') || [];
      for (var j = 0; j < found.length; j++) {
        var slot = found[j];
        if (!slot || !slot.getAttribute) continue;
        if (!slot.parentNode || slot.parentNode === parentEl) out.push(slot);
      }
    }
    return out;
  };

  /**
   * Ensure catalogue-defined slots exist, then hide slots that cannot render.
   *
   * This is the shared boundary for Dashboard and Active Trip grids:
   * catalogue descriptors may add a slot, while missing registrations,
   * disabled plugins, and explicit visibility=false all become `display:none`
   * grid items. CSS Grid therefore reflows the remaining cards without a
   * placeholder gap. A hidden slot is retained (rather than destroyed) so a
   * later plugin enable or lazy registration can restore it safely.
   *
   * @param {HTMLElement} parentEl — grid/container to reconcile
   * @param {{descriptors?: Array, visibility?: Object}} [options]
   * @returns {{available: string[], missing: string[], skipped: string[], hidden: string[]}}
   */
  WidgetRegistry.prototype.reconcileSlots = function (parentEl, options) {
    var result = { available: [], missing: [], skipped: [], hidden: [] };
    if (!parentEl) return result;
    options = options || {};
    var descriptors = Array.isArray(options.descriptors) ? options.descriptors : [];
    var doc = parentEl.ownerDocument || (typeof document !== 'undefined' ? document : null);

    // Add newly catalogued slots to the supplied grid. If a SPA re-arrange
    // already moved the slot to the other grid, locate and reuse it instead
    // of creating a duplicate.
    for (var di = 0; di < descriptors.length; di++) {
      var desc = descriptors[di] || {};
      if (!desc.id || !desc.name) continue;
      var existing = null;
      try {
        if (doc && typeof doc.getElementById === 'function') existing = doc.getElementById(desc.id);
      } catch (_) {}
      if (!existing) {
        var existingSlots = this._directWidgetSlots(parentEl);
        for (var ei = 0; ei < existingSlots.length; ei++) {
          if (existingSlots[ei].id === desc.id) { existing = existingSlots[ei]; break; }
        }
      }
      if (existing) continue;
      if (!doc || typeof doc.createElement !== 'function' || typeof parentEl.appendChild !== 'function') continue;
      try {
        var created = doc.createElement('div');
        created.id = desc.id;
        created.setAttribute('data-widget', desc.name);
        if (desc.category) created.setAttribute('data-widget-cat', desc.category);
        var span = Number(desc.span) || 1;
        created.className = desc.className || ('grid-span-' + Math.max(1, Math.min(3, span)));
        created.setAttribute('data-widget-source', 'catalogue');
        parentEl.appendChild(created);
      } catch (_) { /* a partial DOM must not block the existing grid */ }
    }

    var slots = this._directWidgetSlots(parentEl);
    var visibility = options.visibility && typeof options.visibility === 'object'
      ? options.visibility : null;
    for (var si = 0; si < slots.length; si++) {
      var slotEl = slots[si];
      var name = slotEl.getAttribute('data-widget');
      if (!name) continue;
      var unavailable = !this._resolveMount(name);
      var pluginOff = this._pluginUnavailable(name);
      var reason = unavailable ? 'missing' : (pluginOff ? 'plugin-disabled' : '');
      if (reason) {
        var previousReason = slotEl.getAttribute('data-widget-unavailable');
        if (previousReason !== reason) {
          var cleanup = this._resolveUnmount(name);
          if (typeof cleanup === 'function') {
            try { cleanup(slotEl); } catch (_) {}
          }
          try { slotEl.innerHTML = ''; } catch (_) {}
          this._clearMountMarker(slotEl);
        }
        if (slotEl.style) slotEl.style.display = 'none';
        slotEl.setAttribute('data-widget-unavailable', reason);
        (reason === 'missing' ? result.missing : result.skipped).push(name);
        continue;
      }

      // A previously unavailable slot can be restored after a lazy widget
      // module registers or its plugin is re-enabled. Do not reset ordinary
      // display:none state here; step layouts, filters, and user visibility
      // own that state outside this boundary.
      if (slotEl.getAttribute('data-widget-unavailable')) {
        // A caller may have applied a second gate (for example a tier or
        // scenario rule) after the first reconciliation pass. In that final
        // pass remove our stale marker without undoing the caller's
        // display:none decision.
        if (options.restoreUnavailable !== false && slotEl.style) slotEl.style.display = '';
        slotEl.removeAttribute('data-widget-unavailable');
      }
      if (visibility && visibility[slotEl.id] === false) {
        if (slotEl.style) slotEl.style.display = 'none';
        result.hidden.push(name);
        continue;
      }
      result.available.push(name);
    }
    return result;
  };

  // ── Duplicate-mount watchdog (widget churn audit) ───────────────
  // A mount that lands on a slot the registry already mounted (same widget,
  // no intervening unmount/clear) wipes the rendered DOM and re-runs the
  // widget's render + fetch for zero benefit. Repeated arrange/profile
  // passes used to do this silently on every boot, and per-widget guards
  // cannot see it. Every slot is marked data-widget-mounted on a successful
  // mount; a re-mount attempt against that marker is counted here. Console
  // warnings are gated to local dev + opt-in (localStorage
  // td_churn_audit=1) and fire once per widget name per registry instance;
  // the counters are ALWAYS recorded and exposed via getChurnStats() so
  // tests and the shell can assert on them.
  function _churnAuditEnabled() {
    try {
      if (typeof window === 'undefined') return false;
      if (window.location && (window.location.hostname === 'localhost' ||
          window.location.hostname === '127.0.0.1')) return true;
      if (window.localStorage && typeof window.localStorage.getItem === 'function' &&
          window.localStorage.getItem('td_churn_audit') === '1') return true;
    } catch (_) { /* best-effort */ }
    return false;
  }

  /**
   * Record a mount attempt against a slot. When the slot is already marked
   * mounted for the SAME widget name, count it as a duplicate re-mount.
   * When opts.willSkip is true the caller is suppressing the actual re-mount
   * (no DOM wipe), so the scary warning is suppressed.
   * @param {HTMLElement} slot
   * @param {string} name
   * @param {{willSkip?: boolean}} [opts]
   */
  WidgetRegistry.prototype._noteMountAttempt = function (slot, name, opts) {
    if (!slot || typeof slot.getAttribute !== 'function') return;
    try {
      if (slot.getAttribute('data-widget-mounted') === name) {
        this._churn.total += 1;
        this._churn.byName[name] = (this._churn.byName[name] || 0) + 1;
        var _willSkip = !!(opts && opts.willSkip);
        if (!_willSkip && _churnAuditEnabled() && !this._churn.warned[name]) {
          this._churn.warned[name] = true;
          if (typeof console !== 'undefined' && console.warn) {
            console.warn('[widget-churn] "' + name + '" mounted while already mounted — the mount wipes + re-renders live content. Skip the redundant mount or unmount first (count: ' + this._churn.byName[name] + ').');
          }
        }
      }
    } catch (_) { /* non-DOM slot */ }
  };

  // ── Deferred (paint-first) widget mounting ─────────────────────
  // A view mounts 10–15 widgets in one turn; a few of them (Gear Pack earlier)
  // take hundreds of milliseconds each, so the whole page stays blocked before
  // its first paint. With `opts.async` the registry mounts the priority widgets
  // now (the slots later code reads), paints their scaffolds, and queues the
  // rest for the NEXT frame. The whole queue drains in that one frame so the
  // cards cannot pop in one by one from different mount durations — they all
  // replace their scaffolds together and share the same entrance fade. Without
  // rAF (tests, old hosts) the caller keeps the synchronous contract.
  var _tdAsyncMountQueue = [];
  var _tdAsyncMountPump = false;
  function _tdEnqueueAsyncMount(task) {
    if (typeof task !== 'function') return;
    _tdAsyncMountQueue.push(task);
    _tdAsyncMountKick();
  }
  function _tdAsyncMountKick() {
    if (_tdAsyncMountPump || !_tdAsyncMountQueue.length) return;
    _tdAsyncMountPump = true;
    var w = (typeof window !== 'undefined') ? window : null;
    var schedule = function (fn) {
      try {
        if (w && typeof w.requestAnimationFrame === 'function') {
          w.requestAnimationFrame(fn);
          return;
        }
        if (typeof setTimeout === 'function') {
          setTimeout(fn, 0);
          return;
        }
      } catch (_) { /* fall through */ }
      fn();
    };
    schedule(function () {
      // Drain this batch together: one paint, one coordinated reveal.
      var batch = _tdAsyncMountQueue.splice(0);
      for (var i = 0; i < batch.length; i++) {
        try { batch[i](); } catch (_) {}
      }
      _tdAsyncMountPump = false;
      // A widget mounted in this batch may enqueue more (a nested profile).
      if (_tdAsyncMountQueue.length) { _tdAsyncMountKick(); return; }
      try {
        if (typeof document !== 'undefined' && typeof document.dispatchEvent === 'function'
            && typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
          document.dispatchEvent(new window.CustomEvent('td:view-widgets-mounted'));
        }
      } catch (_) {}
    });
  }

  /** Mark a slot as mounted for the given widget (after a successful mount). */
  WidgetRegistry.prototype._markMounted = function (slot, name) {
    if (slot && typeof slot.setAttribute === 'function') {
      try { slot.setAttribute('data-widget-mounted', name); } catch (_) {}
    }
  };

  /** Clear a slot's mounted marker (unmount / content-clear paths). */
  WidgetRegistry.prototype._clearMountMarker = function (slot) {
    if (slot && typeof slot.removeAttribute === 'function') {
      try { slot.removeAttribute('data-widget-mounted'); } catch (_) {}
    }
  };

  // ── Mount scaffold (loading placeholder) ───────────────────────
  // A widget slot that has not painted yet measures its own empty content, so
  // the card collapses to a sliver and the grid reflows around it; the widget
  // then paints and the card snaps to size. The scaffold reserves a card-sized
  // box from the first frame and is replaced by the widget's own content on
  // its first real paint, with a one-shot fade. ONLY an empty slot gets one:
  // a re-mount over live content is a refresh, and blanking it to draw a
  // skeleton would be the collapse this exists to prevent.
  var _WIDGET_SCAFFOLD_HTML = '<div class="widget-scaffold" aria-hidden="true">'
    + '<span class="widget-scaffold-bar is-title"></span>'
    + '<span class="widget-scaffold-bar"></span>'
    + '<span class="widget-scaffold-bar is-short"></span>'
    + '</div>';

  /**
   * Draw the loading scaffold into an empty slot.
   * @param {HTMLElement} slot
   * @returns {boolean} true when a scaffold was drawn
   */
  WidgetRegistry.prototype._beginMountScaffold = function (slot) {
    if (!slot || typeof slot.setAttribute !== 'function') return false;
    try {
      var hasContent = (slot.children && slot.children.length > 0)
        || (typeof slot.innerHTML === 'string' && slot.innerHTML.replace(/\s+/g, '') !== '');
      if (hasContent) return false;
      slot.setAttribute('data-widget-loading', '');
      slot._tdScaffoldPending = true;
      if (typeof slot.innerHTML !== 'undefined') slot.innerHTML = _WIDGET_SCAFFOLD_HTML;
      // The ready class goes on BEFORE the mount. A synchronous widget inserts
      // `.widget` in this same turn, and adding the class afterwards would paint
      // one visible frame and then fade from zero — the flash this avoids.
      if (slot.classList && typeof slot.classList.add === 'function') {
        slot.classList.add('widget-ready');
      }
      // A widget may paint later than its mount returns (an async fetch path).
      // Watch the slot for the first child that is not the scaffold; the
      // timeout is the fallback for a widget that never paints at all.
      if (typeof window !== 'undefined' && typeof window.MutationObserver === 'function') {
        var self = this;
        var obs = new window.MutationObserver(function () {
          var sc = (typeof slot.querySelector === 'function') ? slot.querySelector('.widget-scaffold') : null;
          if (!sc || !slot.children || slot.children.length > 1) self._endMountScaffold(slot);
        });
        obs.observe(slot, { childList: true });
        slot._tdScaffoldObserver = obs;
        slot._tdScaffoldTimer = setTimeout(function () { self._endMountScaffold(slot, true); }, 6000);
      }
      return true;
    } catch (_) {
      if (slot) {
        slot._tdScaffoldPending = false;
        if (slot.classList && typeof slot.classList.remove === 'function') {
          slot.classList.remove('widget-ready');
        }
      }
      return false;
    }
  };

  /**
   * Retire the scaffold once the widget has painted. When the slot still holds
   * only the scaffold, it stays (that IS the loading state) unless `force`.
   * A refresh over live content is left completely alone: it never had a
   * scaffold, so it must not restart the ready fade.
   * @param {HTMLElement} slot
   * @param {boolean} [force] — drop the scaffold even if nothing painted yet
   */
  WidgetRegistry.prototype._endMountScaffold = function (slot, force) {
    if (!slot) return;
    try {
      var pending = slot._tdScaffoldPending === true;
      var scaffold = (typeof slot.querySelector === 'function') ? slot.querySelector('.widget-scaffold') : null;
      var html = (typeof slot.innerHTML === 'string') ? slot.innerHTML : '';
      var childCount = slot.children ? slot.children.length : 0;
      // Real DOM: the scaffold is the only CHILD. A mock slot (and any host that
      // exposes innerHTML without live child nodes) is read from the markup, so
      // the "still loading" answer does not depend on node identity.
      var onlyScaffold = (scaffold && childCount === 1)
        || (html.indexOf('widget-scaffold') !== -1 && childCount === 0 && !scaffold);
      if (onlyScaffold && !force) return;
      if (!pending && !scaffold) return;
      slot._tdScaffoldPending = false;
      this._clearMountScaffold(slot, true);
      if (scaffold && scaffold.parentNode && typeof scaffold.parentNode.removeChild === 'function') {
        scaffold.parentNode.removeChild(scaffold);
      }
      // One-shot fade on the element that replaced the scaffold. The class
      // rides the PAINTED CHILD, not the slot, so a widget that re-renders
      // again (a booting dashboard paints each card 2–3 times as local state,
      // then server state, arrives) cannot replay it: the re-render replaces
      // this element, and its replacement never carries the class. The old
      // slot-scoped animation did replay, once per render.
      if (pending && !slot._tdReadyFaded) {
        var painted = null;
        try {
          painted = (typeof slot.querySelector === 'function') ? slot.querySelector(':scope > .widget') : null;
        } catch (_) { painted = null; }
        if (!painted && slot.children && slot.children.length) painted = slot.children[0];
        if (painted && painted.classList && typeof painted.classList.add === 'function') {
          try {
            painted.classList.add('widget-first-paint');
            slot._tdReadyFaded = true;
            if (typeof painted.addEventListener === 'function') {
              painted.addEventListener('animationend', function () {
                try { painted.classList.remove('widget-first-paint'); } catch (_) {}
              });
            }
          } catch (_) { /* a partial DOM must not break a mount */ }
        }
      }
      // Hold the class for the one-shot animation, then drop it. Leaving it on
      // the slot made every later re-render of `.widget` start the fade again,
      // which is the flicker this replaces.
      if (slot._tdScaffoldReadyTimer && typeof clearTimeout === 'function') {
        clearTimeout(slot._tdScaffoldReadyTimer);
      }
      slot._tdScaffoldReadyTimer = null;
      if (typeof setTimeout === 'function') {
        slot._tdScaffoldReadyTimer = setTimeout(function () {
          slot._tdScaffoldReadyTimer = null;
          if (slot.classList && typeof slot.classList.remove === 'function') {
            slot.classList.remove('widget-ready');
          }
        }, 360);
      } else if (slot.classList && typeof slot.classList.remove === 'function') {
        slot.classList.remove('widget-ready');
      }
    } catch (_) { /* a partial DOM must not break a mount */ }
  };

  /** Detach a slot's scaffold watcher (painted, unmounted or torn down). */
  WidgetRegistry.prototype._clearMountScaffold = function (slot, keepReady) {
    if (!slot) return;
    try {
      if (slot._tdScaffoldObserver) {
        slot._tdScaffoldObserver.disconnect();
        slot._tdScaffoldObserver = null;
      }
      if (slot._tdScaffoldTimer) {
        clearTimeout(slot._tdScaffoldTimer);
        slot._tdScaffoldTimer = null;
      }
      slot._tdScaffoldPending = false;
      if (!keepReady) {
        if (slot._tdScaffoldReadyTimer) {
          clearTimeout(slot._tdScaffoldReadyTimer);
          slot._tdScaffoldReadyTimer = null;
        }
        if (slot.classList && typeof slot.classList.remove === 'function') {
          slot.classList.remove('widget-ready');
        }
      }
      if (typeof slot.removeAttribute === 'function') slot.removeAttribute('data-widget-loading');
    } catch (_) {}
  };

  /** Read-only duplicate-mount counters. */
  WidgetRegistry.prototype.getChurnStats = function () {
    return { total: this._churn.total, byName: Object.assign({}, this._churn.byName) };
  };

  /**
   * Mount all widget slots found within parentEl's subtree.
   * Uses data-widget attribute values to resolve mount functions.
   * Widgets whose owning plugin is disabled are skipped (slot cleared).
   *
   * @param {HTMLElement} parentEl — container to scan for [data-widget]
   * @param {Object} [props] — shared props passed to every widget mount
   * @param {{skipMounted?: boolean}} [opts] — when true, skip invoking mount
   *   for slots already mounted to the same widget (bulk layout idempotency).
   *   Duplicate attempts are still counted by the churn watchdog.
   * @returns {{mounted: string[], missing: string[], errored: {name: string, err: *}[], skipped: string[]}}
   */
  WidgetRegistry.prototype.mountSlots = function (parentEl, props, opts) {
    var mounted = [];
    var missing = [];
    var errored = [];
    var skipped = [];

    if (!parentEl || typeof parentEl.querySelectorAll !== 'function') {
      return { mounted: mounted, missing: missing, errored: errored, skipped: skipped };
    }

    props = props || {};
    opts = opts || {};
    var asyncOnSlots = opts.async === true && typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function';
    var prioritySlots = {};
    if (Array.isArray(opts.priority)) {
      for (var _psi = 0; _psi < opts.priority.length; _psi++) prioritySlots[opts.priority[_psi]] = true;
    }
    var slots = parentEl.querySelectorAll('[data-widget]');
    for (var i = 0; i < slots.length; i++) {
      var slot = slots[i];
      var name = slot.getAttribute('data-widget');
      if (!name) continue;

      // Plugin gate (user request): a widget whose owning plugin is disabled
      // must never mount — the AT view was showing the Forecast widget (its
      // demo fallback) with the weather plugin off. Clear the slot so no
      // stale content lingers, same as mountProfile's skip path.
      if (this._pluginUnavailable(name)) {
        var gUnmount = this._resolveUnmount(name);
        if (typeof gUnmount === 'function') {
          try { gUnmount(slot); } catch (_) {}
        }
        try { slot.innerHTML = ''; } catch (_) {}
        this._clearMountMarker(slot);
        skipped.push(name);
        continue;
      }

      var mountFn = this._resolveMount(name);
      if (typeof mountFn !== 'function') {
        missing.push(name);
        this._warnUnresolvableWidget('mountSlots', name);
        continue;
      }

      // Merge per-slot props from data-widget-props JSON attribute
      var slotProps = props;
      var rawSlotProps = slot.getAttribute('data-widget-props');
      if (rawSlotProps) {
        try {
          var parsed = JSON.parse(rawSlotProps);
          if (parsed && typeof parsed === 'object') {
            // Shallow merge: per-slot props override global props
            slotProps = {};
            for (var k in props) {
              if (props.hasOwnProperty(k)) slotProps[k] = props[k];
            }
            for (var pk in parsed) {
              if (parsed.hasOwnProperty(pk)) slotProps[pk] = parsed[pk];
            }
          }
        } catch (_) {
          // Invalid JSON — use global props
        }
      }

      try {
        var _alreadyMounted = slot.getAttribute && slot.getAttribute('data-widget-mounted') === name;
        var _willSkip = !!(opts.skipMounted && _alreadyMounted);
        this._noteMountAttempt(slot, name, { willSkip: _willSkip });
        if (_willSkip) {
          mounted.push(name);
          continue;
        }
        if (asyncOnSlots && !prioritySlots[name]) {
          this._markMounted(slot, name);
          mounted.push(name);
          this._enqueueSlotMount(slot, name, slotProps, mountFn, 'mount');
          continue;
        }
        // Card-sized scaffold BEFORE the mount: an unpainted slot holds its
        // box instead of collapsing the grid, and the fade runs when the
        // widget's first paint retires it.
        this._beginMountScaffold(slot);
        mountFn(slot, slotProps);
        this._endMountScaffold(slot);
        mounted.push(name);
        this._markMounted(slot, name);
      } catch (err) {
        errored.push({ name: name, err: err });
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('[WidgetRegistry] mount "' + name + '" threw:', err && err.message);
        }
      }
    }

    return { mounted: mounted, missing: missing, errored: errored, skipped: skipped };
  };

  /**
   * Unmount all widget slots found within parentEl's subtree.
   * Clears slot innerHTML regardless of unmount function existence,
   * but gives widgets a chance to clean up timers/listeners first.
   *
   * @param {HTMLElement} parentEl
   * @returns {{unmounted: string[], skipped: string[]}}
   */
  WidgetRegistry.prototype.unmountSlots = function (parentEl) {
    var unmounted = [];
    var skipped = [];

    if (!parentEl || typeof parentEl.querySelectorAll !== 'function') {
      return { unmounted: unmounted, skipped: skipped };
    }

    var slots = parentEl.querySelectorAll('[data-widget]');
    for (var i = 0; i < slots.length; i++) {
      var slot = slots[i];
      var name = slot.getAttribute('data-widget');
      if (!name) continue;

      var unmountFn = this._resolveUnmount(name);
      if (typeof unmountFn === 'function') {
        try {
          unmountFn(slot);
          unmounted.push(name);
        } catch (_) {
          // Don't let one bad unmount block the whole teardown
        }
      } else {
        skipped.push(name);
      }
    }

    // Also clear innerHTML for all slots (belt + suspenders)
    for (var j = 0; j < slots.length; j++) {
      var s = slots[j];
      if (s && typeof s.innerHTML !== 'undefined') {
        try { s.innerHTML = ''; } catch (_) {}
      }
      // A torn-down slot keeps no re-render watcher (the DOM writes above
      // would otherwise be answered by a re-assert on a dead slot).
      this._unwatchSlotForRerender(s);
      this._clearMountScaffold(s);
      this._clearMountMarker(s);
    }

    return { unmounted: unmounted, skipped: skipped };
  };

  // ── State change lifecycle ───────────────────────────

  /**
   * Get the current display state for a widget slot.
   * Returns 'expanded' by default, or the value of data-widget-state on the slot.
   * @param {HTMLElement} slotEl
   * @returns {string}
   */
  WidgetRegistry.prototype.getWidgetState = function (slotEl) {
    if (!slotEl) return 'expanded';
    var state = slotEl.getAttribute('data-widget-state');
    return state || 'expanded';
  };

  /**
   * Set the display state on a widget slot.
   *
   * When collapsing to 'mini': hides all children of the .widget wrapper div
   * except the .w-h header (using a data-widget-state-hidden attribute).
   * This preserves the full DOM — event listeners, data-bind values, and the
   * .wam-trigger button injected by WidgetActionMenu all remain intact.
   *
   * When expanding to 'expanded': removes the hidden attribute from all
   * previously-hidden children, restoring the full widget content.
   *
   * @param {HTMLElement} slotEl — the [data-widget] container
   * @param {string} newState — 'expanded' or 'mini'
   * @param {{persist?: boolean}} [opts] — `persist: false` for LAYOUT passes:
   *   the DOM state is applied but the persisted per-widget choice is left
   *   alone. `td_widget_state` is ONE key shared by the dashboard and the
   *   Active Trip, so a surface that applies its own layout (Focus expanded,
   *   Everything Else mini) must not rewrite the other surface's answer.
   * @returns {boolean} — true if the state changed
   */
  WidgetRegistry.prototype.setWidgetState = function (slotEl, newState, opts) {
    if (!slotEl) return false;
    var oldState = this.getWidgetState(slotEl);
    var changed = oldState !== newState;

    // Re-apply the DOM state even when the state itself is unchanged.
    // The Active Trip collapses every "everything else" slot BEFORE its
    // widgets mount (atApplyStepWidgetLayout runs first so widgets land in
    // their step-appropriate grids), and a widget's mount() replaces the
    // wrapper inside that slot. The fresh .widget therefore carries no
    // data-widget-state, so the wrapper-scoped CSS that shows
    // .widget-mini-preview never matched and the collapsed card rendered
    // blank (the widget's own [data-widget-state="mini"] body rule still
    // matched on the SLOT, hiding the body) with no way back short of a
    // manual expand/collapse. Mirroring is idempotent, so only the return
    // value + the onStateChange notification depend on a real change.
    slotEl.setAttribute('data-widget-state', newState);

    // Persist the widget state to localStorage so it survives page reloads.
    // The key td_widget_state is the canonical per-widget mini/expanded state.
    //
    // NOT persisted when the caller is applying a LAYOUT rather than recording
    // a choice (`opts.persist === false`). The dashboard and the Active Trip
    // share this one key, keyed by widget NAME, and both apply a default layout:
    // the dashboard collapses "Everything else" and the AT collapses its own
    // Everything-Else grid on every mount. Those defaults are not answers to
    // "did the user collapse this widget?" — writing them clobbered the other
    // surface. The AT puts Forecast (a dashboard FOCUS widget) in its secondary
    // grid on the gear/start/on-trail steps, so every trip ended by leaving
    // `td_widget_state.Forecast = 'mini'` behind, and the dashboard obediently
    // restored it collapsed (user report 2026-11: "after I completed the trip I
    // came back to the dashboard and was all collapsed").
    //
    // The flag is remembered on the slot so the re-render watcher re-asserts
    // the state with the SAME intent — otherwise a layout collapse would still
    // reach storage on the widget's next async render.
    var shouldPersist = !(opts && opts.persist === false);
    try { slotEl._tdWidgetStatePersist = shouldPersist; } catch (_) {}
    try {
      if (shouldPersist && typeof window !== 'undefined' && window.localStorage) {
        var existing = JSON.parse(window.localStorage.getItem('td_widget_state') || '{}');
        existing = existing || {};
        // Merge: the new entry wins over any existing entry for this widget.
        existing[slotEl.getAttribute('data-widget')] = newState;
        window.localStorage.setItem('td_widget_state', JSON.stringify(existing));
      }
    } catch (_) { /* best-effort */ }

    // ── Robust DOM-based mini state ──────────────────────────
    // Find the widget wrapper (.widget class div) — all widgets wrap
    // content in a .widget div with .w-h as a direct child.
    var wrapper = slotEl.querySelector(':scope > .widget, :scope > [class*="widget"]');

    // Mirror data-widget-state onto the .widget wrapper so CSS rules
    // scoped to .widget[data-widget-state="mini"] match consistently.
    // (The slot-level attribute is still needed for .wam-trigger + grid-span
    // rules that target siblings of .widget.)
    if (wrapper && typeof wrapper.setAttribute === 'function') {
      if (newState === 'expanded') {
        wrapper.removeAttribute('data-widget-state');
      } else {
        wrapper.setAttribute('data-widget-state', newState);
      }
    }

    // Collapsed state must outlive the widget's own re-renders (see the
    // watcher below). Installed here, on the ONE collapse path.
    if (newState === 'mini') {
      this._watchSlotForRerender(slotEl);
    } else if (newState === 'expanded') {
      this._unwatchSlotForRerender(slotEl);
    }

    if (newState === 'mini') {
      if (wrapper) {
        // Hide all children of the wrapper except .w-h (header) and
        // .widget-mini-preview (collapsed preview content).
        // The .wam-trigger button is a sibling of the wrapper (injected
        // by WidgetActionMenu.attach()), so it's not affected.
        var children = wrapper.children || [];
        for (var ci = 0; ci < children.length; ci++) {
          var child = children[ci];
          if (!child.classList.contains('w-h') &&
              !child.classList.contains('widget-mini-preview')) {
            child.setAttribute('data-widget-state-hidden', '');
          }
        }
      } else {
        // No .widget class wrapper — hide slot children directly
        // (preserving .wam-trigger, .wam-menu, and .widget-mini-preview).
        var slotChildren = slotEl.children || [];
        for (var si = 0; si < slotChildren.length; si++) {
          var sChild = slotChildren[si];
          if (!sChild.classList.contains('w-h') &&
              !sChild.classList.contains('wam-trigger') &&

              !sChild.classList.contains('wam-menu') &&
              !sChild.classList.contains('widget-mini-preview')) {
            sChild.setAttribute('data-widget-state-hidden', '');
          }
        }
      }
    } else if (newState === 'expanded') {
      // Remove hidden markers from all previously-hidden children.
      var hiddenEls = slotEl.querySelectorAll('[data-widget-state-hidden]');
      for (var hi = 0; hi < hiddenEls.length; hi++) {
        hiddenEls[hi].removeAttribute('data-widget-state-hidden');
      }
    }

    // Notify the widget via its onStateChange callback (if registered).
    // Skipped on a no-op re-apply — nothing changed, so an idempotent layout
    // pass must not re-fire per-widget state hooks.
    var name = slotEl.getAttribute('data-widget');
    if (changed && name) {
      var stateChangeFn = this._resolveStateChange(name);
      if (typeof stateChangeFn === 'function') {
        try {
          stateChangeFn(slotEl, newState, oldState);
        } catch (err) {
          if (typeof console !== 'undefined' && console.warn) {
            console.warn('[WidgetRegistry] onStateChange for "' + name + '" threw:', err && err.message);
          }
        }
      }
    }

    return changed;
  };

  /**
   * Keep a collapsed slot collapsed across the widget's OWN re-renders.
   *
   * A widget may replace the slot's children at any time — its mount, a
   * refresh, a loading/error swap, or an async fetch landing minutes after
   * the card was collapsed. The collapsed state lives on the .widget wrapper,
   * which the widget REPLACES, so the replacement silently un-collapses the
   * card: the fresh wrapper carries no data-widget-state, `.widget[data-
   * widget-state="mini"]` stops matching (the preview row goes back to
   * display:none, the body markers are gone, the fixed card height is lost)
   * and the card grows to its natural size while the SLOT still says mini.
   * Measured on the built app before this guard: a collapsed dashboard Map
   * card re-rendered to 103.19px (against the uniform 84px) with its Leaflet
   * body back in flow — which is also why the widget's template markup looked
   * expanded in a bug report while its neighbours stayed mini.
   *
   * Re-asserting is idempotent on the registry's side: the state is read from
   * the slot (which the widget never writes) and `setWidgetState` re-applies
   * the DOM without re-firing the widget's onStateChange hook, so the watcher
   * cannot loop. childList-only, because the re-render is a children swap;
   * watching attributes would re-enter on the registry's own writes.
   */
  WidgetRegistry.prototype._watchSlotForRerender = function (slotEl) {
    if (!slotEl || typeof window === 'undefined' || typeof window.MutationObserver !== 'function') return;
    if (slotEl._tdWidgetStateObserver) return;
    var self = this;
    var obs = new window.MutationObserver(function () {
      if (self.getWidgetState(slotEl) !== 'mini') return;
      var wrapper = slotEl.querySelector(':scope > .widget, :scope > [class*="widget"]');
      // Still mirrored → nothing was lost, nothing to re-apply.
      if (wrapper && wrapper.getAttribute('data-widget-state') === 'mini') return;
      // Re-assert with the intent of the collapse that installed this watcher:
      // a layout-driven mini must stay out of td_widget_state.
      self.setWidgetState(slotEl, 'mini', { persist: slotEl._tdWidgetStatePersist !== false });
    });
    obs.observe(slotEl, { childList: true });
    slotEl._tdWidgetStateObserver = obs;
  };

  /**
   * Stop watching a slot's re-renders (expand, or teardown).
   * @param {HTMLElement} slotEl
   */
  WidgetRegistry.prototype._unwatchSlotForRerender = function (slotEl) {
    if (!slotEl || !slotEl._tdWidgetStateObserver) return;
    try { slotEl._tdWidgetStateObserver.disconnect(); } catch (_) { /* already gone */ }
    try { delete slotEl._tdWidgetStateObserver; } catch (_) { slotEl._tdWidgetStateObserver = null; }
  };

  /**
   * Resolve a widget's onStateChange function by name.
   * Checks:
   *   1. explicit registration first, then
   *   2. window['onStateChange' + name + 'Widget'] convention fallback
   * @param {string} name
   * @returns {Function|null}
   */
  WidgetRegistry.prototype._resolveStateChange = function (name) {
    var w = this._widgets[name];
    if (w && w.onStateChange) return w.onStateChange;
    if (typeof window !== 'undefined') {
      var fn = window['onStateChange' + name + 'Widget'];
      if (typeof fn === 'function') return fn;
    }
    return null;
  };

  // ── Profile system ─────────────────────────────────────────

  /**
   * Define or overwrite a widget profile.
   * A profile is a named set of widget names that should be mounted
   * for a particular application state (e.g., 'pre-deploy', 'active', 'complete').
   *
   * @param {string} profileName
   * @param {string[]} widgetNames — ordered list of widget names
   */
  WidgetRegistry.prototype.setProfile = function (profileName, widgetNames) {
    if (typeof profileName !== 'string' || !profileName) {
      throw new Error('WidgetRegistry.setProfile: profileName must be a non-empty string');
    }
    if (!Array.isArray(widgetNames)) {
      throw new Error(
        'WidgetRegistry.setProfile("' + profileName + '"): widgetNames must be an array, got ' + typeof widgetNames
      );
    }
    this._profiles[profileName] = widgetNames.slice(); // defensive copy
  };

  /**
   * Get a profile's widget list (defensive copy).
   * @param {string} profileName
   * @returns {string[]|undefined}
   */
  WidgetRegistry.prototype.getProfile = function (profileName) {
    var list = this._profiles[profileName];
    return list ? list.slice() : undefined;
  };

  /**
   * List all profile names.
   * @returns {string[]}
   */
  WidgetRegistry.prototype.listProfiles = function () {
    return Object.keys(this._profiles);
  };

  /**
   * Mount only the widgets defined in the named profile.
   * Any [data-widget] slots not in the profile's list are skipped.
   *
   * @param {HTMLElement} parentEl
   * @param {string} profileName
   * @param {Object} [props]
   * @param {{skipMounted?: boolean}} [opts] — when true, skip invoking mount
   *   for slots already mounted to the same widget (bulk layout idempotency).
   * @returns {{mounted: string[], missing: string[], errored: {name: string, err: *}[], skipped: string[]}}
   */
  WidgetRegistry.prototype.mountProfile = function (parentEl, profileName, props, opts) {
    var profile = this._profiles[profileName];
    if (!profile) {
      var result = { mounted: [], missing: [], errored: [], skipped: [] };
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[WidgetRegistry] mountProfile: unknown profile "' + profileName + '"');
      }
      return result;
    }

    var profileSet = {};
    for (var p = 0; p < profile.length; p++) {
      profileSet[profile[p]] = true;
    }

    props = props || {};
    opts = opts || {};
    var mounted = [];
    var missing = [];
    var errored = [];
    var skipped = [];
    var asyncOn = opts.async === true && typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function';
    var priorityMap = {};
    if (Array.isArray(opts.priority)) {
      for (var _pri = 0; _pri < opts.priority.length; _pri++) priorityMap[opts.priority[_pri]] = true;
    }

    if (!parentEl || typeof parentEl.querySelectorAll !== 'function') {
      return { mounted: mounted, missing: missing, errored: errored, skipped: skipped };
    }

    var slots = parentEl.querySelectorAll('[data-widget]');
    for (var i = 0; i < slots.length; i++) {
      var slot = slots[i];
      var name = slot.getAttribute('data-widget');
      if (!name) continue;
      if (!profileSet[name]) {
        // Widget exists in DOM but is not in this profile — skip it.
        // Call unmount first (if available) to clean up timers/listeners,
        // then clear the slot so stale content doesn't show.
        var skipUnmount = this._resolveUnmount(name);
        if (typeof skipUnmount === 'function') {
          try { skipUnmount(slot); } catch (_) {}
        }
        try { slot.innerHTML = ''; } catch (_) {}
        this._clearMountMarker(slot);
        skipped.push(name);
        continue;
      }

      // Plugin gate (user request): never mount a widget whose owning plugin
      // is disabled — the AT view was showing the Forecast widget (demo
      // fallback) with the weather plugin off. Same cleanup as above.
      if (this._pluginUnavailable(name)) {
        var pUnmount = this._resolveUnmount(name);
        if (typeof pUnmount === 'function') {
          try { pUnmount(slot); } catch (_) {}
        }
        try { slot.innerHTML = ''; } catch (_) {}
        this._clearMountMarker(slot);
        skipped.push(name);
        continue;
      }

      var mountFn = this._resolveMount(name);
      if (typeof mountFn !== 'function') {
        missing.push(name);
        this._warnUnresolvableWidget('mountProfile:' + profileName, name);
        continue;
      }

      // Merge per-slot props (same logic as mountSlots)
      var slotProps = props;
      var rawSlotProps = slot.getAttribute('data-widget-props');
      if (rawSlotProps) {
        try {
          var parsed = JSON.parse(rawSlotProps);
          if (parsed && typeof parsed === 'object') {
            slotProps = {};
            for (var k in props) {
              if (props.hasOwnProperty(k)) slotProps[k] = props[k];
            }
            for (var pk in parsed) {
              if (parsed.hasOwnProperty(pk)) slotProps[pk] = parsed[pk];
            }
          }
        } catch (_) {}
      }

      try {
        var _alreadyMounted = slot.getAttribute && slot.getAttribute('data-widget-mounted') === name;
        var _willSkip = !!(opts.skipMounted && _alreadyMounted);
        this._noteMountAttempt(slot, name, { willSkip: _willSkip });
        if (_willSkip) {
          mounted.push(name);
          continue;
        }
        if (asyncOn && !priorityMap[name]) {
          this._markMounted(slot, name);
          mounted.push(name);
          this._enqueueSlotMount(slot, name, slotProps, mountFn, 'mountProfile "' + profileName + '"');
          continue;
        }
        // Card-sized scaffold BEFORE the mount: an unpainted slot holds its
        // box instead of collapsing the grid, and the fade runs when the
        // widget's first paint retires it.
        this._beginMountScaffold(slot);
        mountFn(slot, slotProps);
        this._endMountScaffold(slot);
        mounted.push(name);
        this._markMounted(slot, name);
      } catch (err) {
        errored.push({ name: name, err: err });
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('[WidgetRegistry] mountProfile "' + profileName + '" widget "' + name + '" threw:', err && err.message);
        }
      }
    }

    return { mounted: mounted, missing: missing, errored: errored, skipped: skipped };
  };

  /** Queue one widget slot for the next paint frames. The slot already shows
   *  the loading scaffold and carries its mounted marker so a second arrange
   *  pass in the same turn does not enqueue a duplicate. */
  WidgetRegistry.prototype._enqueueSlotMount = function (slot, name, slotProps, mountFn, scope) {
    var self = this;
    this._beginMountScaffold(slot);
    _tdEnqueueAsyncMount(function () {
      if (!slot || slot.isConnected === false) return;
      try {
        try { mountFn(slot, slotProps); } finally { self._endMountScaffold(slot); }
      } catch (err) {
        try { self._clearMountMarker(slot); } catch (_) {}
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('[WidgetRegistry] deferred ' + scope + ' "' + name + '" threw:', err && err.message);
        }
      }
    });
  };

  /**
   * Unmount all widget slots found within parentEl's subtree,
   * then clear them. (Same as unmountSlots — suitable for profile teardown.)
   * @param {HTMLElement} parentEl
   * @returns {{unmounted: string[], skipped: string[]}}
   */
  WidgetRegistry.prototype.unmountProfile = function (parentEl) {
    return this.unmountSlots(parentEl);
  };

  // ── Singleton + constructor on window (for tests) ───────────

  var globalWidgetRegistry = new WidgetRegistry();

  if (typeof window !== 'undefined') {
    window.WidgetRegistry = globalWidgetRegistry;
    // Also expose constructor for test isolation (new instance per group).
    window.WidgetRegistryConstructor = WidgetRegistry;
  }

// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { WidgetRegistry, globalWidgetRegistry };
