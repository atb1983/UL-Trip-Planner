/* gate.mjs — TripDesigner helpers (split from misc.mjs).
 * Functions attach to globalThis; shared state lives in ./state.mjs.
 * The "Start here" spotlight helpers are module-scoped (NOT new globals):
 * only tdArmGateHintDismiss + its mutation observer need them.
 */

// ── "Start here" show-count cap ───────────────────────────────────────
// Show the gate-hint badge (and its spotlight) to new users only — up to
// TD_GATE_HINT_MAX_SHOWS arms, then retire it for good. Uses a dedicated
// localStorage key so it doesn't interfere with the Dashboard badge counter.
var TD_GATE_HINT_MAX_SHOWS = 2;
var TD_GATE_HINT_SHOWN_KEY = 'td_designer_gate_hint_shown';
function _tdGateHintShownCount() {
  try { return parseInt(window.localStorage.getItem(TD_GATE_HINT_SHOWN_KEY) || '0', 10) || 0; } catch (_) { return 0; }
}
function _tdGateHintIncrShown() {
  try { window.localStorage.setItem(TD_GATE_HINT_SHOWN_KEY, String(_tdGateHintShownCount() + 1)); } catch (_) {}
}

// ── "Start here" spotlight (user request) ─────────────────────────────
// Mirrors the Dashboard hero spotlight: while the gate hint is visible, a
// full-screen dim highlights the Quick Presets banner + the hint. The dim
// element IS a transparent "hole" (JS positions it over the live target
// rects) whose huge spread box-shadow darkens everything around it — no
// clip-path needed. Purely visual: pointer-events: none, so it never
// blocks the banner or preset buttons. Shown every time the hint arms
// (mount + Reset); hidden by the auto-dismiss timer, by the CSS-driven
// state changes that remove the hint (start picked → .td-start-chosen,
// banner collapsed) and by unmount clearing canvasEl — the mutation
// observer below tracks all of those. CSS lives in TripDesignerView.html
// (.cta-spotlight; z-index 4000 — above canvas content, below shell
// modals). Appended to #shell so it is never trapped by #shell-canvas's
// entrance-animation transform and dies with the workspace.
var _tdSpotlight = null; // { el, targets, settleTimer }
function _tdSpotlightHost() {
  if (typeof document === 'undefined') return null;
  return document.getElementById('shell') || document.body || document.documentElement;
}
function _tdSpotlightSync() {
  var sp = _tdSpotlight;
  if (!sp || !sp.el || typeof window === 'undefined') return;
  var rects = [];
  for (var i = 0; i < sp.targets.length; i++) {
    var t = sp.targets[i];
    if (!t || typeof t.getBoundingClientRect !== 'function') continue;
    var r = t.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    rects.push(r);
  }
  if (!rects.length) return;
  var pad = 16;
  var left = Math.max(0, Math.min.apply(null, rects.map(function (r) { return r.left; })) - pad);
  var top = Math.max(0, Math.min.apply(null, rects.map(function (r) { return r.top; })) - pad);
  var right = Math.min(window.innerWidth, Math.max.apply(null, rects.map(function (r) { return r.right; })) + pad);
  var bottom = Math.min(window.innerHeight, Math.max.apply(null, rects.map(function (r) { return r.bottom; })) + pad);
  sp.el.style.left = left + 'px';
  sp.el.style.top = top + 'px';
  sp.el.style.width = Math.max(0, right - left) + 'px';
  sp.el.style.height = Math.max(0, bottom - top) + 'px';
}
function _tdSpotlightHide() {
  var sp = _tdSpotlight;
  _tdSpotlight = null;
  if (!sp || !sp.el) return;
  if (typeof window !== 'undefined') {
    window.removeEventListener('scroll', _tdSpotlightSync, true);
    window.removeEventListener('resize', _tdSpotlightSync);
    if (sp.settleTimer) { try { clearTimeout(sp.settleTimer); } catch (_) {} }
  }
  if (sp.docClick && typeof document !== 'undefined') {
    document.removeEventListener('click', sp.docClick, true);
  }
  var el = sp.el;
  el.classList.remove('is-on');
  // Drop after the fade-out (matches the CSS 0.4s) so a rapid re-show
  // never stacks stale elements.
  setTimeout(function () {
    // parentNode is usually a real Node, but guard the method too: a mocked or
    // polyfilled element can expose a parentNode that is not a Node, and an
    // unguarded call throws asynchronously (uncatchable at the call site).
    // Same defensive shape as inspector.mjs / GearClosetPanel.mjs.
    if (el.parentNode && typeof el.parentNode.removeChild === 'function') {
      el.parentNode.removeChild(el);
    }
  }, 450);
}
function _tdSpotlightShow(canvasEl) {
  if (typeof document === 'undefined' || typeof window === 'undefined' || !canvasEl) return;
  var hint = canvasEl.querySelector('#td-gate-hint');
  var banner = canvasEl.querySelector('#td-presets-banner');
  if (!hint || !banner) return;
  // Only spotlight while the hint is genuinely on screen (armed, gate state,
  // banner open, not dismissed); otherwise hide any stale spotlight. The
  // armed class is the paint gate — an unarmed hint is invisible, so it must
  // never be spotlighted either.
  if (!hint.classList.contains('td-gate-hint-on') || hint.classList.contains('td-gate-hint-out') || hint.offsetParent === null) {
    _tdSpotlightHide();
    return;
  }
  _tdSpotlightHide();
  var host = _tdSpotlightHost();
  if (!host) return;
  var el = document.createElement('div');
  el.className = 'cta-spotlight';
  el.setAttribute('aria-hidden', 'true');
  host.appendChild(el);
  _tdSpotlight = { el: el, targets: [banner, hint] };
  // Click-outside dismiss (user request): clicking anywhere OUTSIDE the
  // highlighted banner/hint zone clears the DIM overlay only — the '👇
  // Start here' badge stays on the banner (its own auto-dismiss timer /
  // starting-point pick still own it). The dim element is
  // pointer-events:none, so this listens for clicks on document capture.
  function _onDocClick(ev) {
    var spNow = _tdSpotlight;
    if (!spNow || !ev) return;
    var target = ev.target;
    if (!target || typeof target.closest !== 'function') return;
    for (var di = 0; di < spNow.targets.length; di++) {
      var zone = spNow.targets[di];
      if (zone && zone.contains && zone.contains(target)) return;
    }
    _tdSpotlightHide();
  }
  _tdSpotlight.docClick = _onDocClick;
  document.addEventListener('click', _onDocClick, true);
  _tdSpotlightSync();
  window.addEventListener('scroll', _tdSpotlightSync, true);
  window.addEventListener('resize', _tdSpotlightSync);
  // Kick a frame so the fade-in plays after the element is in the DOM,
  // then re-sync once the hint's own fade/bounce animation has settled.
  requestAnimationFrame(function () {
    if (el.isConnected) el.classList.add('is-on');
  });
  _tdSpotlight.settleTimer = setTimeout(_tdSpotlightSync, 420);
}
function _tdSpotlightHintVisible(canvasEl) {
  if (!canvasEl) return false;
  var h = canvasEl.querySelector('#td-gate-hint');
  if (!h || !h.isConnected || !h.classList) return false;
  if (!h.classList.contains('td-gate-hint-on')) return false;
  if (h.classList.contains('td-gate-hint-out')) return false;
  return h.offsetParent !== null;
}
// Tracks every path that can remove the hint without JS (starting point
// picked → .td-start-chosen on .td-canvas-forms, banner collapse) plus
// unmount (canvasEl.innerHTML = '' → childList mutation) so the spotlight
// never outlives the hint it highlights. Cheap fast path: while no
// spotlight is on screen the callback returns immediately.
function _tdWireSpotlightObserver(canvasEl) {
  if (typeof MutationObserver === 'undefined' || !canvasEl) return;
  if (canvasEl._tdSpotlightObserver) {
    try { canvasEl._tdSpotlightObserver.disconnect(); } catch (_) {}
    canvasEl._tdSpotlightObserver = null;
  }
  var observer = new MutationObserver(function () {
    if (!_tdSpotlight) return;
    if (!_tdSpotlightHintVisible(canvasEl)) _tdSpotlightHide();
  });
  canvasEl._tdSpotlightObserver = observer;
  [canvasEl.querySelector('#td-gate-hint'), canvasEl.querySelector('#td-presets-banner'), canvasEl.querySelector('.td-canvas-forms')].filter(Boolean).forEach(function (t) {
    observer.observe(t, { attributes: true, attributeFilter: ['class'] });
  });
  observer.observe(canvasEl, { childList: true, subtree: true });
}

// ── Auto-dismiss, PAUSED while the user is engaged ───────────────────
// The badge is on a timer, and a timer that hides the thing you are reading
// — or pointing at, or tabbed onto — is the classic helpful-chrome bug. Hover
// and focus pause it; leaving re-arms a fresh window. Re-arming is NOT a show:
// TD_GATE_HINT_MAX_SHOWS counts arms (mount / Reset), so a paused read must
// not burn one of a new user's two.
function _tdGateHintTargets(canvasEl) {
  return [canvasEl.querySelector('#td-gate-hint'), canvasEl.querySelector('#td-presets-banner')].filter(Boolean);
}
function _tdArmDismissTimer(canvasEl) {
  if (canvasEl._tdGateHintTimer) {
    try { clearTimeout(canvasEl._tdGateHintTimer); } catch (_) {}
  }
  canvasEl._tdGateHintTimer = setTimeout(function () {
    canvasEl._tdGateHintTimer = null;
    var h = canvasEl.querySelector('#td-gate-hint');
    if (h && h.classList && h.isConnected !== false) {
      // Drop the armed class first: the fade-out is the base rule's opacity
      // transition, and -out is the terminal "never again this arm" state.
      h.classList.remove('td-gate-hint-on');
      h.classList.add('td-gate-hint-out');
    }
    _tdSpotlightHide();
  }, TD_GATE_HINT_DISMISS_MS);
}
function _tdWireGateHintPause(canvasEl) {
  if (canvasEl._tdGateHintUnwire) {
    try { canvasEl._tdGateHintUnwire(); } catch (_) {}
    canvasEl._tdGateHintUnwire = null;
  }
  var targets = _tdGateHintTargets(canvasEl);
  if (!targets.length) return;
  var paused = false;
  function pause() {
    if (paused) return;
    paused = true;
    if (canvasEl._tdGateHintTimer) {
      try { clearTimeout(canvasEl._tdGateHintTimer); } catch (_) {}
      canvasEl._tdGateHintTimer = null;
    }
  }
  function resume() {
    if (!paused) return;
    paused = false;
    // Only a still-live badge re-arms: a hint that was already dismissed (or
    // retired by the show cap) must not be resurrected by the pointer leaving.
    // -out is terminal and armed is the only "live" state, so anything else
    // (including a half-set element) gets no timer.
    var h = canvasEl.querySelector('#td-gate-hint');
    if (!h || !h.classList) return;
    if (h.classList.contains('td-gate-hint-out') || !h.classList.contains('td-gate-hint-on')) return;
    _tdArmDismissTimer(canvasEl);
  }
  var wired = [];
  for (var i = 0; i < targets.length; i++) {
    var t = targets[i];
    if (!t || typeof t.addEventListener !== 'function') continue;
    t.addEventListener('mouseenter', pause);
    t.addEventListener('mouseleave', resume);
    t.addEventListener('focusin', pause);
    t.addEventListener('focusout', resume);
    wired.push({ el: t, pause: pause, resume: resume });
  }
  if (!wired.length) return;
  canvasEl._tdGateHintUnwire = function () {
    for (var j = 0; j < wired.length; j++) {
      var w = wired[j];
      if (typeof w.el.removeEventListener !== 'function') continue;
      w.el.removeEventListener('mouseenter', w.pause);
      w.el.removeEventListener('mouseleave', w.resume);
      w.el.removeEventListener('focusin', w.pause);
      w.el.removeEventListener('focusout', w.resume);
    }
  };
}

/**
 * Arm the '👇 Start here' gate badge: mark it ARMED (the only class that
 * paints it — an unarmed badge is never visible, so a retired one can't
 * flash), arm the auto-dismiss timer, and wire the hover/focus pause. A hint
 * that removes itself while it is being read (or while the keyboard is on
 * it) is the bug the pause exists for.
 */
globalThis.tdArmGateHintDismiss = function tdArmGateHintDismiss(canvasEl) {
  if (!canvasEl) return;
  var hint = canvasEl.querySelector('#td-gate-hint');
  if (canvasEl._tdGateHintTimer) {
    try { clearTimeout(canvasEl._tdGateHintTimer); } catch (_) {}
    canvasEl._tdGateHintTimer = null;
  }
  // Persistence: the '👇 Start here' badge is onboarding chrome — it
  // introduces the starting-point gate to a NEW user and then gets out of
  // the way for good. It is counted once per arm (mount and Reset), so
  // after TD_GATE_HINT_MAX_SHOWS shows it is retired. The decision is made
  // HERE, before the badge can be painted, and it is expressed as "armed":
  // the badge is invisible unless this function adds .td-gate-hint-on, so a
  // retired badge is never painted for a single frame. (Hiding a badge a
  // moment AFTER it renders is what flashed ~0.35s of it at users who had
  // already spent their shows — the entry animation outranked the dismissed
  // state. The banner's own glow still marks the gate, so nothing is lost
  // but the nagging. Checking BEFORE incrementing is what makes the cap
  // exact: shows 1 and 2 render, show 3 onward never does.)
  var retired = _tdGateHintShownCount() >= TD_GATE_HINT_MAX_SHOWS;
  if (hint && hint.classList) {
    hint.classList.toggle('td-gate-hint-on', !retired);
    hint.classList.toggle('td-gate-hint-out', retired);
  }
  if (retired) {
    _tdSpotlightHide();
    return;
  }
  _tdGateHintIncrShown();
  // Spotlight: dim the whole screen except the banner + its gate hint
  // (mirrors the Dashboard hero spotlight). Shown on every arm (mount,
  // Reset); the dismiss timer + the mutation observer take it down.
  _tdSpotlightShow(canvasEl);
  _tdWireSpotlightObserver(canvasEl);
  _tdWireGateHintPause(canvasEl);
  _tdArmDismissTimer(canvasEl);
};;

globalThis.tdSetActive = function tdSetActive(el, active, attr) {
  if (!el) return;
  attr = attr || 'pressed';
  el.classList.toggle('td-active', !!active);
  el.setAttribute('aria-' + attr, active ? 'true' : 'false');
};;

globalThis.tdIsPluginEnabled = function tdIsPluginEnabled(pluginId) {
  if (typeof window === 'undefined' || !window.localStorage) return true;
  try {
    return window.localStorage.getItem('plugin_' + pluginId) !== 'false';
  } catch (_) { return true; }
};;
