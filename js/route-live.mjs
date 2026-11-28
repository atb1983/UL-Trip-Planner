/**
 * RouteLive — the ON-ROUTE surface of the full map modal.
 * =======================================================
 *
 * The Trip Route card already knows how far along the trip is, what the next
 * stop is and what the pace looks like; the full-screen map drew the route and
 * the walker's dot but said nothing about any of it, so "follow me on the map"
 * meant reading the card behind the modal. This module is that missing half: a
 * compact HUD that sits over the map and answers the four questions a walker
 * actually asks — how long have I been out, how fast am I going, when do I get
 * there, and which stop is next — plus the ONE action the card offers there:
 * **Registrar** (a check-in).
 *
 * Ownership (no second writers):
 *   - progress / next stop  ← `buildTrailProgress` output, PASSED IN. This file
 *     never re-derives a percentage: the caller (MapPanel) asks the same engine
 *     the card does, so the two surfaces cannot disagree.
 *   - check-ins             ← the caller's `onCheckIn`, which routes to
 *     `WaypointCheckins.checkIn` (the ONE writer). Nothing here touches storage.
 *   - live position         ← `window.TripDialedGps` (`subscribe`, one shared
 *     watch), never a private `navigator.geolocation.watchPosition`.
 *
 * What is pure and what is DOM:
 *   `routeLiveModel` / `routeLiveHudHtml` / `routeLiveCss` are pure (no `window`),
 *   so a Node test can pin the arithmetic and the markup without a browser.
 *   `attachRouteLiveHud` is the only DOM half and takes every dependency as an
 *   argument (root, t, gps, onCenter, onCheckIn), which keeps it testable with a
 *   handful of fake elements.
 */

/** Metres between two {lat, lon} points (haversine, R = 6 371 km). */
export function routeLiveDistanceM(a, b) {
  if (!a || !b) return null;
  var lat1 = Number(a.lat), lon1 = Number(a.lon);
  var lat2 = Number(b.lat), lon2 = Number(b.lon);
  if (!isFinite(lat1) || !isFinite(lon1) || !isFinite(lat2) || !isFinite(lon2)) return null;
  var R = 6371000;
  var toRad = Math.PI / 180;
  var dLat = (lat2 - lat1) * toRad;
  var dLon = (lon2 - lon1) * toRad;
  var h = Math.sin(dLat / 2) * Math.sin(dLat / 2)
    + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Compass bearing from `a` to `b`, degrees clockwise from north (0–360). */
export function routeLiveBearingDeg(a, b) {
  if (!a || !b) return null;
  var lat1 = Number(a.lat), lon1 = Number(a.lon);
  var lat2 = Number(b.lat), lon2 = Number(b.lon);
  if (!isFinite(lat1) || !isFinite(lon1) || !isFinite(lat2) || !isFinite(lon2)) return null;
  var toRad = Math.PI / 180;
  var dLon = (lon2 - lon1) * toRad;
  var y = Math.sin(dLon) * Math.cos(lat2 * toRad);
  var x = Math.cos(lat1 * toRad) * Math.sin(lat2 * toRad)
    - Math.sin(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.cos(dLon);
  var deg = Math.atan2(y, x) * 180 / Math.PI;
  return (deg + 360) % 360;
}

/** The eight-sector arrow for a bearing, relative to the way the phone faces
 *  (`headingDeg`, when the device reports one). With no heading the arrow is
 *  the compass direction itself, which is still the honest answer for a map. */
export function routeLiveArrow(bearingDeg, headingDeg) {
  var b = Number(bearingDeg);
  if (!isFinite(b)) return '';
  var h = Number(headingDeg);
  var rel = isFinite(h) ? ((b - h) % 360 + 360) % 360 : ((b % 360) + 360) % 360;
  var sectors = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];
  return sectors[Math.round(rel / 45) % 8];
}

function _num(v) {
  var n = Number(v);
  return isFinite(n) ? n : null;
}

/**
 * The on-route model — everything the HUD prints, derived once.
 *
 * `progress` is `buildTrailProgress(...)` output (the ONE progress engine).
 * A caller that cannot supply it gets `{ ok: false }` and the HUD says it is
 * waiting, instead of a HUD that invents a remaining distance.
 *
 * @param {Object} input
 * @param {Array}  input.waypoints     the route's stops (for the next stop's coords)
 * @param {Object} input.progress      buildTrailProgress result
 * @param {Object} [input.userPos]     { lat, lon, accuracyM } — null without a fix
 * @param {number} [input.headingDeg]  device heading, so the arrow is relative
 * @param {number} [input.nowMs]
 * @param {number} [input.tripStartMs] when the trip started (elapsed clock)
 * @param {number} [input.planKm]      the route's planned distance
 * @param {number} [input.planMin]     the plan's expected moving minutes
 * @returns {Object} model
 */
export function routeLiveModel(input) {
  var src = input || {};
  var now = _num(src.nowMs);
  if (now == null) now = Date.now();
  var prog = src.progress || null;
  var wps = Array.isArray(src.waypoints) ? src.waypoints : [];
  var pos = (src.userPos && _num(src.userPos.lat) != null && _num(src.userPos.lon) != null)
    ? src.userPos : null;

  var out = {
    ok: false,
    now: now,
    next: null,
    toNextM: null,
    bearingDeg: null,
    arrow: '',
    total: 0,
    checked: 0,
    complete: false,
    remainingKm: null,
    remainingMin: null,
    elapsedMs: null,
    paceKph: null,
    etaMs: null,
    hasFix: !!pos
  };
  if (!prog || prog.ok !== true) return out;

  out.ok = true;
  out.total = _num(prog.total) || 0;
  out.checked = _num(prog.completedCount) || 0;
  out.complete = prog.complete === true;
  out.remainingKm = _num(prog.remainingKm);

  var nxt = prog.next || null;
  if (nxt) {
    var idx = _num(nxt.index);
    var wp = (idx != null && wps[idx]) ? wps[idx] : {};
    var lat = _num(nxt.lat);
    var lon = _num(nxt.lon);
    if (lat == null) lat = _num(wp.lat);
    if (lon == null) lon = _num(wp.lon);
    out.next = {
      index: idx,
      name: String(nxt.name || ''),
      role: String(nxt.role || 'stop'),
      lat: lat,
      lon: lon
    };
    if (pos && lat != null && lon != null) {
      var dM = routeLiveDistanceM(pos, { lat: lat, lon: lon });
      if (dM != null) out.toNextM = Math.round(dM);
      var bear = routeLiveBearingDeg(pos, { lat: lat, lon: lon });
      if (bear != null) {
        out.bearingDeg = Math.round(bear);
        out.arrow = routeLiveArrow(bear, src.headingDeg);
      }
    }
  }

  var start = _num(src.tripStartMs);
  if (start == null) start = _num(src.since);
  if (start != null && start > 0 && now >= start) out.elapsedMs = now - start;

  // Real pace = distance actually covered over the time actually out. The plan's
  // own rate is the fallback ONLY for the ETA, so an early walk still says when
  // it will arrive; the printed pace stays the measured one.
  var doneKm = _num(prog.doneKm);
  if (out.elapsedMs != null && out.elapsedMs >= 60000 && doneKm != null && doneKm > 0) {
    out.paceKph = doneKm / (out.elapsedMs / 3600000);
  }
  var planKm = _num(src.planKm);
  var planMin = _num(src.planMin);
  var planPace = (planKm != null && planKm > 0 && planMin != null && planMin > 0)
    ? planKm / (planMin / 60) : null;
  var pace = (out.paceKph != null && out.paceKph > 0) ? out.paceKph : planPace;
  if (pace != null && pace > 0 && out.remainingKm != null) {
    out.remainingMin = Math.round((out.remainingKm / pace) * 60);
    out.etaMs = now + out.remainingMin * 60000;
  }
  return out;
}

/** "1 h 22 m" / "48 m" — the duration wording the trip card already uses. */
export function routeLiveDurationLabel(ms) {
  var n = Number(ms);
  if (!isFinite(n) || n < 0) return '';
  var min = Math.round(n / 60000);
  if (min < 60) return min + ' m';
  var h = Math.floor(min / 60);
  var m = min % 60;
  return m ? (h + ' h ' + m + ' m') : (h + ' h');
}

/** Distance wording: metres under a kilometre, one decimal above it. */
export function routeLiveDistanceLabel(m) {
  var n = Number(m);
  if (!isFinite(n) || n < 0) return '';
  if (n < 1000) return Math.round(n) + ' m';
  return (Math.round((n / 1000) * 10) / 10).toFixed(1).replace('.', ',') + ' km';
}

/** Clock label for an instant (the ETA). Empty when the model has none. */
export function routeLiveClockLabel(ms) {
  var n = Number(ms);
  if (!isFinite(n) || n <= 0) return '';
  var d = new Date(n);
  var h = d.getHours();
  var m = d.getMinutes();
  return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
}

var _CSS = ''
  + '.rl-host{position:absolute;left:0;right:0;bottom:0;z-index:640;pointer-events:none;padding:0 10px 10px}'
  + '.rl-hud{pointer-events:auto;max-width:560px;margin:0 auto;border-radius:14px;border:1px solid rgba(255,255,255,0.14);'
  + 'background:rgba(15,23,42,0.92);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);'
  + 'box-shadow:0 10px 30px rgba(0,0,0,0.45);padding:10px 12px;color:var(--text-primary,#f8fafc);'
  + 'font-family:inherit;display:flex;flex-direction:column;gap:8px}'
  + '.rl-top{display:flex;align-items:center;gap:10px}'
  + '.rl-stats{display:flex;flex:1 1 auto;gap:12px;min-width:0;overflow:hidden}'
  + '.rl-stat{display:flex;flex-direction:column;min-width:0;line-height:1.15}'
  + '.rl-k{font-size:9px;font-weight:800;letter-spacing:0.5px;text-transform:uppercase;color:var(--text-tertiary,#64748b)}'
  + '.rl-v{font-size:13px;font-weight:800;color:var(--text-primary,#f8fafc);white-space:nowrap}'
  + '.rl-follow{flex:0 0 auto;min-height:44px;min-width:44px;padding:0 12px;border-radius:10px;cursor:pointer;'
  + 'font-family:inherit;font-size:11px;font-weight:800;display:inline-flex;align-items:center;gap:6px;'
  + 'border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.14);color:#67e8f9}'
  + '.rl-follow[aria-pressed="true"]{background:rgba(6,182,212,0.34);color:#fff;border-color:rgba(6,182,212,0.75)}'
  + '.rl-follow:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.rl-next{display:flex;align-items:center;gap:10px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.08)}'
  + '.rl-arrow{font-size:18px;line-height:1;color:var(--accent,#06b6d4);flex:0 0 auto}'
  + '.rl-next-body{flex:1 1 auto;min-width:0}'
  + '.rl-next-name{font-size:13px;font-weight:800;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
  + '.rl-next-meta{font-size:10.5px;color:var(--text-secondary,#94a3b8)}'
  + '.rl-checkin{flex:0 0 auto;min-height:44px;padding:0 14px;border-radius:10px;cursor:pointer;font-family:inherit;'
  + 'font-size:11px;font-weight:800;border:0;background:rgba(16,185,129,0.2);color:#a7f3d0}'
  + '.rl-checkin:hover{background:rgba(16,185,129,0.32);color:#d1fae5}'
  + '.rl-checkin:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.rl-checkin[disabled]{opacity:0.45;cursor:not-allowed}'
  + '.rl-pois{display:flex;flex-wrap:wrap;gap:6px}'
  + '.rl-poi{min-height:36px;padding:0 10px;border-radius:9px;cursor:pointer;font-family:inherit;font-size:10.5px;'
  + 'font-weight:700;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.06);color:var(--text-primary,#f8fafc)}'
  + '.rl-poi:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.rl-status{margin:0;font-size:10.5px;color:var(--text-secondary,#94a3b8);min-height:0}'
  + '.rl-status:empty{display:none}'
  // The full map is a two-column grid on a wide screen (map | sidebar, the
  // sidebar clamped 230–320px). The host spans the panel, so the HUD's box is
  // inset by that same clamp to stay over the MAP and off the sidebar's last
  // rows — the same rule the grid states, not a new breakpoint.
  + '@media (min-width: 900px){.rl-host{right:clamp(230px,24%,320px)}}'
  + '@media (prefers-reduced-motion: reduce){.rl-hud{transition:none}}';

export function routeLiveCss() { return _CSS; }

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * The HUD's markup. Every value is filled later by `attachRouteLiveHud` through
 * `data-rl-*` hooks, so a repaint of the model is a text write, never an
 * `innerHTML` rebuild that would drop focus from the Registrar button.
 */
export function routeLiveHudHtml(t) {
  var tt = typeof t === 'function' ? t : function (_k, fb) { return fb == null ? '' : String(fb); };
  return '<div class="rl-hud" data-rl-hud>'
    + '<div class="rl-top">'
    + '<div class="rl-stats">'
    + '<span class="rl-stat"><span class="rl-k">' + _esc(tt('at.routeLive.elapsed', 'Out for')) + '</span>'
    + '<span class="rl-v" data-rl-elapsed>--</span></span>'
    + '<span class="rl-stat"><span class="rl-k">' + _esc(tt('at.routeLive.pace', 'Pace')) + '</span>'
    + '<span class="rl-v" data-rl-pace>--</span></span>'
    + '<span class="rl-stat"><span class="rl-k">' + _esc(tt('at.routeLive.eta', 'Arrival')) + '</span>'
    + '<span class="rl-v" data-rl-eta>--</span></span>'
    + '<span class="rl-stat"><span class="rl-k">' + _esc(tt('at.routeLive.remaining', 'Left')) + '</span>'
    + '<span class="rl-v" data-rl-remaining>--</span></span>'
    + '</div>'
    + '<button type="button" class="rl-follow" data-rl-follow aria-pressed="false"'
    + ' aria-label="' + _esc(tt('at.routeLive.followAria', 'Follow my position on the map')) + '">'
    + '<span aria-hidden="true">◎</span> <span data-rl-follow-lbl>'
    + _esc(tt('at.routeLive.follow', 'Follow')) + '</span></button>'
    + '</div>'
    + '<div class="rl-next" data-rl-next hidden>'
    + '<span class="rl-arrow" data-rl-arrow aria-hidden="true">↑</span>'
    + '<div class="rl-next-body">'
    + '<div class="rl-next-name" data-rl-next-name>--</div>'
    + '<div class="rl-next-meta" data-rl-next-meta></div>'
    + '</div>'
    + '<button type="button" class="rl-checkin" data-rl-checkin'
    + ' aria-label="' + _esc(tt('at.routeLive.checkInAria', 'Check in at {name}')) + '">'
    + _esc(tt('at.routeLive.checkIn', 'Check in')) + '</button>'
    + '</div>'
    + '<div class="rl-pois" data-rl-pois hidden></div>'
    + '<p class="rl-status" data-rl-status role="status" aria-live="polite"></p>'
    + '</div>';
}

function _injectCss(doc) {
  try {
    if (!doc || !doc.head || typeof doc.createElement !== 'function') return;
    if (doc.querySelector && doc.querySelector('style[data-rl-css]')) return;
    var st = doc.createElement('style');
    st.setAttribute('data-rl-css', '1');
    st.textContent = routeLiveCss();
    doc.head.appendChild(st);
  } catch (_) { /* a document without a head keeps the panel's own CSS */ }
}

/**
 * Mount the HUD over the map.
 *
 * @param {Object}   opts
 * @param {Element}  opts.root        container the HUD is written into
 * @param {Function} [opts.t]         i18n lookup (key, fallback)
 * @param {Function} [opts.getState]  returns { waypoints, progress, since,
 *                                    tripStartMs, planKm, planMin, pois }
 * @param {Object}   [opts.gps]       TripDialedGps seam (subscribe/start)
 * @param {Function} [opts.onCenter]  centre the map on { lat, lon }
 * @param {Function} [opts.onCheckIn] perform a check-in for a target
 *                                    ({ kind:'stop', index } | { kind:'poi', ... })
 * @param {Function} [opts.now]       clock injection for tests
 */
export function attachRouteLiveHud(opts) {
  var o = opts || {};
  var root = o.root;
  if (!root || typeof root.querySelector !== 'function') return null;
  var t = typeof o.t === 'function' ? o.t : function (_k, fb) { return fb == null ? '' : String(fb); };
  var getState = typeof o.getState === 'function' ? o.getState : function () { return {}; };
  var now = typeof o.now === 'function' ? o.now : function () { return Date.now(); };

  var doc = o.document || (typeof document !== 'undefined' ? document : null);
  _injectCss(doc);
  try { root.innerHTML = routeLiveHudHtml(t); } catch (_) { return null; }

  var q = function (sel) { return root.querySelector(sel); };
  var elElapsed = q('[data-rl-elapsed]');
  var elPace = q('[data-rl-pace]');
  var elEta = q('[data-rl-eta]');
  var elRemain = q('[data-rl-remaining]');
  var elFollow = q('[data-rl-follow]');
  var elFollowLbl = q('[data-rl-follow-lbl]');
  var elNext = q('[data-rl-next]');
  var elArrow = q('[data-rl-arrow]');
  var elNextName = q('[data-rl-next-name]');
  var elNextMeta = q('[data-rl-next-meta]');
  var elCheckIn = q('[data-rl-checkin]');
  var elPois = q('[data-rl-pois]');
  var elStatus = q('[data-rl-status]');

  var pos = null;
  var heading = null;
  var follow = false;
  var wakeSentinel = null;
  var timer = null;
  var unsub = null;
  var model = null;

  function setText(el, txt) {
    if (el && 'textContent' in el) el.textContent = String(txt == null ? '' : txt);
  }
  function setAttr(el, name, val) {
    if (el && typeof el.setAttribute === 'function') el.setAttribute(name, String(val));
  }
  function setHidden(el, hidden) {
    if (!el) return;
    if ('hidden' in el) el.hidden = !!hidden;
    else setAttr(el, 'hidden', hidden ? '1' : '');
  }
  function setDisabled(el, disabled) {
    if (!el) return;
    if ('disabled' in el) el.disabled = !!disabled;
    setAttr(el, 'aria-disabled', disabled ? 'true' : 'false');
  }

  async function _requestWake() {
    try {
      if (typeof navigator === 'undefined' || !navigator.wakeLock || typeof navigator.wakeLock.request !== 'function') return;
      wakeSentinel = await navigator.wakeLock.request('screen');
    } catch (_) { wakeSentinel = null; }
  }
  function _releaseWake() {
    try { if (wakeSentinel && typeof wakeSentinel.release === 'function') wakeSentinel.release(); } catch (_) {}
    wakeSentinel = null;
  }

  function render() {
    var state = getState() || {};
    var input = {
      waypoints: state.waypoints,
      progress: state.progress,
      userPos: pos || state.userPos || null,
      headingDeg: heading,
      nowMs: now(),
      tripStartMs: state.tripStartMs,
      since: state.since,
      planKm: state.planKm,
      planMin: state.planMin
    };
    model = routeLiveModel(input);

    setText(elElapsed, model.elapsedMs != null ? routeLiveDurationLabel(model.elapsedMs) : '--');
    setText(elPace, model.paceKph != null
      ? (Math.round(model.paceKph * 10) / 10).toFixed(1).replace('.', ',') + ' km/h' : '--');
    setText(elEta, model.etaMs ? routeLiveClockLabel(model.etaMs) : '--');
    setText(elRemain, model.remainingKm != null
      ? (String(model.remainingKm).replace('.', ',') + ' km') : '--');

    if (elNext) {
      setHidden(elNext, !model.next);
      if (model.next) {
        setText(elNextName, model.next.name || t('at.routeLive.nextStop', 'Next stop'));
        var metaBits = [];
        if (model.toNextM != null) metaBits.push(routeLiveDistanceLabel(model.toNextM));
        if (model.remainingMin != null) metaBits.push(t('at.routeLive.etaIn', 'arrival in {d}', { d: routeLiveDurationLabel(model.remainingMin * 60000) }));
        if (model.next.role === 'return') metaBits.push(t('at.routeLive.backToStart', 'back to the start'));
        setText(elNextMeta, metaBits.join(' · '));
        setText(elArrow, model.arrow || '↑');
      }
    }
    if (elCheckIn) {
      var canCheck = !!(model.next && model.next.index != null);
      setDisabled(elCheckIn, !canCheck);
      setAttr(elCheckIn, 'aria-label', model.next
        ? t('at.routeLive.checkInAria', 'Check in at {name}', { name: model.next.name || '' })
        : t('at.routeLive.checkIn', 'Check in'));
    }
    if (elStatus && !elStatus.textContent) {
      setText(elStatus, model.ok
        ? (model.complete ? t('at.routeLive.complete', 'All stops checked in — tap a place to log it too')
          : (model.hasFix ? '' : t('at.routeLive.noFix', 'Waiting for a GPS fix…')))
        : t('at.routeLive.noRoute', 'No route loaded for this trip'));
    }

    // Nearby places the caller handed over: each one is check-in-able, which is
    // what makes a POI or a resupply stop a logged stop and not just a pin.
    var pois = Array.isArray(state.pois) ? state.pois : [];
    if (elPois) {
      setHidden(elPois, !pois.length);
      if (pois.length) {
        var html = '';
        for (var i = 0; i < pois.length; i++) {
          var p = pois[i] || {};
          if (!p.name) continue;
          html += '<button type="button" class="rl-poi" data-rl-poi="' + i + '"'
            + ' aria-label="' + _esc(t('at.routeLive.checkInPlace', 'Check in at {name}', { name: p.name })) + '">'
            + _esc(p.icon || (p.kind === 'resupply' ? '🛒' : '📍')) + ' ' + _esc(p.name) + '</button>';
        }
        try { elPois.innerHTML = html; } catch (_) {}
      }
    }
    if (follow && model.hasFix && typeof o.onCenter === 'function') {
      try { o.onCenter({ lat: Number(input.userPos.lat), lon: Number(input.userPos.lon) }); } catch (_) {}
    }
    return model;
  }

  function _setFollow(on) {
    follow = !!on;
    if (elFollow) setAttr(elFollow, 'aria-pressed', follow ? 'true' : 'false');
    setText(elFollowLbl, follow ? t('at.routeLive.following', 'Following') : t('at.routeLive.follow', 'Follow'));
    if (follow) {
      // The screen stays awake while following: a phone that sleeps mid-walk is
      // the one failure a "follow me" mode must not have (user request: both the
      // follow view and the screen wake, no turn prompts).
      _requestWake();
      render();   // render() centres on the fix when `follow` is on
    } else {
      _releaseWake();
    }
  }

  function _checkIn(target) {
    if (typeof o.onCheckIn !== 'function') return false;
    var res = null;
    try { res = o.onCheckIn(target); } catch (_) { res = null; }
    var ok = !!(res && res.ok !== false && res.skipped !== true);
    setText(elStatus, ok
      ? t('at.routeLive.checkedIn', '✓ Checked in')
      : t('at.routeLive.checkInFailed', 'Could not check in'));
    render();
    return ok;
  }

  if (elFollow && typeof elFollow.addEventListener === 'function') {
    elFollow.addEventListener('click', function () { _setFollow(!follow); });
  }
  if (elCheckIn && typeof elCheckIn.addEventListener === 'function') {
    elCheckIn.addEventListener('click', function () {
      if (!model || !model.next || model.next.index == null) return;
      _checkIn({ kind: 'stop', index: model.next.index, name: model.next.name });
    });
  }
  if (root && typeof root.addEventListener === 'function') {
    // ONE delegated listener: the places list is re-painted on every render, so a
    // per-button binding would be dropped with the node it was bound to.
    root.addEventListener('click', function (ev) {
      var target = ev && ev.target;
      var btn = (target && typeof target.closest === 'function') ? target.closest('[data-rl-poi]') : null;
      if (!btn || typeof btn.getAttribute !== 'function') return;
      var state = getState() || {};
      var idx = parseInt(btn.getAttribute('data-rl-poi'), 10);
      var place = (Array.isArray(state.pois) ? state.pois : [])[isNaN(idx) ? -1 : idx];
      if (!place) return;
      // A stop in the place list is a WAYPOINT press (`index`), a place beside
      // the route is a POI press (its own id namespace). Calling it resupply is
      // a label; which store write it triggers is decided here.
      if (place.stopIndex != null) {
        _checkIn({ kind: 'stop', index: Number(place.stopIndex), name: place.name });
        return;
      }
      _checkIn({ kind: 'poi', name: place.name, lat: place.lat, lon: place.lon, id: place.id || '' });
    });
  }

  var gps = o.gps || null;
  if (gps && typeof gps.subscribe === 'function') {
    try {
      unsub = gps.subscribe(function (snap) {
        if (!snap) return;
        if (snap.status === 'connected' && typeof snap.lat === 'number' && typeof snap.lon === 'number') {
          pos = { lat: snap.lat, lon: snap.lon, accuracyM: snap.accuracyM };
          if (typeof snap.heading === 'number' && isFinite(snap.heading)) heading = snap.heading;
          render();
        }
      });
      if (typeof gps.start === 'function') { try { gps.start(); } catch (_) {} }
    } catch (_) { unsub = null; }
  }

  function _onVisibility() {
    try {
      if (doc && doc.visibilityState === 'visible' && follow && !wakeSentinel) _requestWake();
    } catch (_) {}
  }
  try { if (doc && typeof doc.addEventListener === 'function') doc.addEventListener('visibilitychange', _onVisibility); } catch (_) {}

  render();
  var tickMs = _num(o.tickMs);
  if (tickMs !== 0) {
    timer = setInterval(function () {
      try { if (root && root.isConnected === false) { destroy(); return; } } catch (_) {}
      render();
    }, tickMs && tickMs > 0 ? tickMs : 30000);
  }

  function destroy() {
    if (timer) { try { clearInterval(timer); } catch (_) {} timer = null; }
    if (unsub) { try { unsub(); } catch (_) {} unsub = null; }
    try { if (doc && typeof doc.removeEventListener === 'function') doc.removeEventListener('visibilitychange', _onVisibility); } catch (_) {}
    _releaseWake();
  }

  return {
    render: render,
    destroy: destroy,
    model: function () { return model; },
    isFollowing: function () { return follow; },
    setFollow: _setFollow,
    setPosition: function (p) { pos = p || null; if (pos) render(); }
  };
}
