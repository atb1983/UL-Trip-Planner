/* presets.mjs — TripDesigner helper functions (decomposed from monolith).
 * Shared state lives in ./state.mjs (globalThis). Functions are attached to
 * globalThis so bare calls resolve in real ES modules.
 */

// Preset chips carry a mark, never a platform emoji: the suggestion data stores
// emoji as its icon vocabulary (the Inspiration engine's categories, the
// activity templates, ✏️ for a custom activity), and an emoji-only code point
// has no text glyph — the platform answers with its boxed hex code on a machine
// without an emoji font. Each mark below is a 24-box stroke SVG so it inherits
// the chip's own colour and survives the 13px suggested row. Unknown icons fall
// back to the sparkle rather than rendering a missing glyph.
var _TD_PI_SVG_OPEN = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">';
function _tdPiSvg(paths) { return _TD_PI_SVG_OPEN + paths + '</svg>'; }
var _TD_PI_ICONS = {
  '🚀': _tdPiSvg('<path d="M12 2.5c2.6 2.3 4 5.4 4 8.7 0 2.3-.9 4.4-2.4 6L12 19l-1.6-1.8A9 9 0 0 1 8 11.2c0-3.3 1.4-6.4 4-8.7Z"></path><circle cx="12" cy="9.5" r="1.6"></circle><path d="M8.6 12.8 6 15.5l3 .4"></path><path d="M15.4 12.8 18 15.5l-3 .4"></path><path d="M12 19v3"></path>'),
  '⛺': _tdPiSvg('<path d="M12 4.5 2.5 20h19L12 4.5z"></path><path d="M12 12.5 8.5 20h7L12 12.5z"></path>'),
  '⛰': _tdPiSvg('<path d="M2 19h20"></path><path d="M9.5 18.5 14 9l4.5 9.5"></path><path d="M4.5 18.5 8 12l1.6 2.7"></path>'),
  '🥾': _tdPiSvg('<path d="M9 3c2.2 0 3.3 2.1 3.3 5.2 0 2.4-1.1 3.8-3.3 3.8S5.7 10.6 5.7 8.2C5.7 5.1 6.8 3 9 3Z"></path><path d="M5.8 14.2c.4-1 1.2-1.6 2.2-1.6h2c1 0 1.8.6 2.2 1.6l.6 1.7c.4 1.2-.5 2.3-1.8 2.3H7c-1.3 0-2.2-1.1-1.8-2.3z"></path>'),
  '🏃': _tdPiSvg('<path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z"></path>'),
  '🚴': _tdPiSvg('<circle cx="5.5" cy="17.5" r="3.5"></circle><circle cx="18.5" cy="17.5" r="3.5"></circle><path d="M15 6a1 1 0 1 0 0-2 1 1 0 0 0 0 2z"></path><path d="M12 17.5V14l-3-3 4-3 2 3h2"></path>'),
  '☕': _tdPiSvg('<path d="M4 8h12v4.5a4.5 4.5 0 0 1-4.5 4.5h-3A4.5 4.5 0 0 1 4 12.5V8Z"></path><path d="M16 9h1.5a2.5 2.5 0 0 1 0 5H16"></path><path d="M7 3v2"></path><path d="M10.5 3v2"></path><path d="M14 3v2"></path>'),
  '🌅': _tdPiSvg('<path d="M3 19h18"></path><path d="M7 19a5 5 0 0 1 10 0"></path><path d="M12 7V3"></path><path d="m9.5 5.5 2.5-2.5 2.5 2.5"></path>'),
  '🌇': _tdPiSvg('<path d="M3 19h18"></path><path d="M7 19a5 5 0 0 1 10 0"></path><path d="M12 3v5"></path><path d="m9.5 5.5 2.5 2.5 2.5-2.5"></path>'),
  '🌿': _tdPiSvg('<path d="M20 4C12.5 4 5 8 5 16c0 2.2 1.8 4 4 4 8 0 11-8 11-16Z"></path><path d="M5 20c2-5 5.5-8.5 10-11"></path>'),
  '🌍': _tdPiSvg('<circle cx="12" cy="12" r="9"></circle><path d="M3 12h18"></path><path d="M12 3a14.5 14.5 0 0 1 0 18 14.5 14.5 0 0 1 0-18Z"></path>'),
  '✏': _tdPiSvg('<path d="m4 16-.8 4.8L8 20l11-11a2.1 2.1 0 0 0-3-3L5 17"></path><path d="m14.5 7.5 2 2"></path>'),
  '🌙': _tdPiSvg('<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z"></path>'),
  '☀': _tdPiSvg('<circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="M4.9 4.9l1.4 1.4"></path><path d="M17.7 17.7l1.4 1.4"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="M4.9 19.1l1.4-1.4"></path><path d="M17.7 6.3l1.4-1.4"></path>'),
  '❄': _tdPiSvg('<path d="M12 2v20"></path><path d="M3.5 6.5l17 11"></path><path d="M20.5 6.5l-17 11"></path>'),
  '🔥': _tdPiSvg('<path d="M12 3c0 4-5 6-5 11a5 5 0 0 0 10 0c0-3-2-4-2-7-1 1-2 2-2 4 0-3-1-5-1-8Z"></path>'),
  '📸': _tdPiSvg('<path d="M4 8h3l1.5-2h7L17 8h3v11H4z"></path><circle cx="12" cy="13" r="3.5"></circle>'),
  '✨': _tdPiSvg('<path d="M12 3c.6 4.6 3 7 7.6 7.6C15 11.2 12.6 13.6 12 18.2 11.4 13.6 9 11.2 4.4 10.6 9 10 11.4 7.6 12 3Z"></path><path d="M18.5 16.5v3"></path><path d="M17 18h3"></path>')
};
// The suggestion vocabulary writes the same mark with and without U+FE0F
// (🏕️ vs 🏕) and uses the whole moon-phase family for the same idea, so map
// those onto the one stroke shape instead of letting them fall through.
var _TD_PI_ALIASES = {
  '\u{1F3D5}\uFE0F': '⛺', '\u{1F3D4}\uFE0F': '⛰', '\u{1F3DE}\uFE0F': '⛰', '\u{1F304}': '🌅', '🚶': '🥾',
  '🌑': '🌙', '🌕': '🌙', '🌓': '🌙', '🌗': '🌙', '🌒': '🌙', '🌘': '🌙',
  '🌎': '🌍', '🌏': '🌍', '🍂': '🌿', '🍁': '🌿', '🌸': '☀', '🌻': '☀', '🌼': '☀'
};
for (var _piAlias in _TD_PI_ALIASES) {
  var _piAliasKey = _piAlias.replace(/\uFE0F/g, '');
  if (_TD_PI_ICONS[_TD_PI_ALIASES[_piAlias]]) _TD_PI_ICONS[_piAliasKey] = _TD_PI_ICONS[_TD_PI_ALIASES[_piAlias]];
}
function _tdPresetIconSvg(icon) {
  var key = String(icon || '').replace(/\uFE0F/g, '').trim();
  return _TD_PI_ICONS[key] || _TD_PI_ICONS['✨'];
}

globalThis.tdShowPickedPreset = function tdShowPickedPreset(canvasEl, label) {
  if (!canvasEl) return;
  var el = canvasEl.querySelector('#td-preset-picked');
  if (!el) return;
  if (!label) {
    el.setAttribute('hidden', '');
    el.textContent = '';
    el.classList.remove('td-preset-picked-pop');
    // Back to "not set": re-arm the dim on the preset row.
    var banner = canvasEl.querySelector('#td-presets-banner');
    if (banner) banner._tdPresetDimDismissed = false;
    tdRefreshPresetHeader(canvasEl);
    return;
  }
  el.textContent = label;
  el.removeAttribute('hidden');
  // Restart the glow animation on every pick (reflow trick).
  el.classList.remove('td-preset-picked-pop');
  void el.offsetWidth;
  el.classList.add('td-preset-picked-pop');
  tdRefreshPresetHeader(canvasEl);
};

// Mark the state a RESTORED trip is already in: no preset was recorded,
// because a pick is a starting point and not a persisted field. Everything
// below is filled in by the user, so Custom is the honest selection — an
// edited trip used to show "— Not set" beside a complete form while every
// chip stayed aria-pressed="false" (user report 2026-11).
globalThis.tdSelectCustomPreset = function tdSelectCustomPreset(canvasEl) {
  if (!canvasEl || typeof canvasEl.querySelectorAll !== 'function') return;
  try {
    var btns = canvasEl.querySelectorAll('#td-presets .td-preset');
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute('data-preset') === 'custom';
      btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      if (btns[i].classList && typeof btns[i].classList.toggle === 'function') {
        btns[i].classList.toggle('active', on);
      }
    }
    if (typeof tdClearSuggestedSelection === 'function') tdClearSuggestedSelection(canvasEl);
  } catch (_) { /* presentation only — never block the restore */ }
  tdShowPickedPreset(canvasEl, tdResolveBadgeText('designer.preset.custom', 'Custom'));
};

globalThis.tdRefreshPresetHeader = function tdRefreshPresetHeader(canvasEl) {
  if (!canvasEl) return;
  var picked = canvasEl.querySelector('#td-preset-picked');
  var notset = canvasEl.querySelector('#td-preset-notset');
  if (!picked || !notset) return;
  try {
    // "— Not set" is the GATE's own state, not a collapsed-only badge: a new
    // trip opens with the banner EXPANDED (the preset choices are the point)
    // and nothing picked, and that header has to say so instead of leaving a
    // blank strip (user request). ONE condition — no pick — for both banner
    // states; picking a starting point replaces it with the picked label.
    var hasPick = (typeof picked.hasAttribute === 'function')
      ? !picked.hasAttribute('hidden') && !!picked.textContent
      : !!picked.textContent;
    if (!hasPick) notset.removeAttribute('hidden');
    else notset.setAttribute('hidden', '');
    // While no preset is set, dim the REST of the designer a little so the
    // Quick Presets row stands out. Tapping the dimmed area clears it
    // (tdDismissPresetDim) and a pick removes it for good.
    var banner = canvasEl.querySelector('#td-presets-banner');
    if (banner && banner.classList) {
      var view = (typeof canvasEl.querySelector === 'function')
        ? canvasEl.querySelector('#tripdesigner-view') : null;
      if (!view && canvasEl && canvasEl.id === 'tripdesigner-view') view = canvasEl;
      if (!hasPick) {
        banner.classList.toggle('td-presets-unset', !banner._tdPresetDimDismissed);
        if (view && view.classList) {
          view.classList.toggle('td-presets-unset', !banner._tdPresetDimDismissed);
          view.classList.toggle('td-rest-dimmed', !banner._tdPresetDimDismissed);
        }
      } else {
        banner.classList.remove('td-presets-unset');
        banner._tdPresetDimDismissed = false;
        if (view && view.classList) {
          view.classList.remove('td-presets-unset');
          view.classList.remove('td-rest-dimmed');
        }
      }
    }
  } catch (_) { /* best-effort header badge — never block the banner */ }
};

globalThis.tdDismissPresetDim = function tdDismissPresetDim(canvasEl) {
  if (!canvasEl) return;
  var banner = canvasEl.querySelector('#td-presets-banner');
  if (!banner || !banner.classList) return;
  banner._tdPresetDimDismissed = true;
  banner.classList.remove('td-presets-unset');
  var view = (typeof canvasEl.querySelector === 'function')
    ? canvasEl.querySelector('#tripdesigner-view') : null;
  if (!view && canvasEl && canvasEl.id === 'tripdesigner-view') view = canvasEl;
  if (view && view.classList) {
    view.classList.remove('td-presets-unset');
    view.classList.remove('td-rest-dimmed');
  }
};

globalThis.tdSetPresetsBanner = function tdSetPresetsBanner(canvasEl, collapsed) {
  if (!canvasEl) return;
  var banner = canvasEl.querySelector('#td-presets-banner');
  var toggle = canvasEl.querySelector('#td-presets-toggle');
  if (!banner || !toggle) return;
  var collapsedState = !!collapsed;
  toggle.setAttribute('aria-expanded', collapsedState ? 'false' : 'true');
  banner.classList.toggle('collapsed', collapsedState);
  // Picking a starting point collapses the banner — the Reset attention
  // flash has served its purpose, drop it so the hint can't linger.
  if (collapsedState && banner.classList) banner.classList.remove('td-presets-attention');
  tdRefreshPresetHeader(canvasEl);
  // CSS rotation on .collapsed handles the visual toggle
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('td_presets_collapsed', collapsedState ? 'true' : '');
    }
  } catch (_) {}
};

globalThis.tdFlashPresetsBanner = function tdFlashPresetsBanner(canvasEl, opts) {
  if (!canvasEl) return;
  opts = opts || {};
  // Scroll the whole designer back into view — the Reset CTA lives in the
  // pinned sticky bar, so the top of the form is usually off-screen. The
  // entry flash passes opts.scroll === false: a fresh plan mounts at the
  // top, and an unwanted smooth-scroll would fight the user.
  if (opts.scroll !== false) {
    var view = canvasEl.querySelector('#tripdesigner-view') || canvasEl;
    try { view.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) {
      try { view.scrollIntoView(); } catch (__) {}
    }
  }
  var banner = canvasEl.querySelector('#td-presets-banner');
  if (!banner || !banner.classList) return;
  // Never flash a COLLAPSED banner — the attention glow belongs to the
  // expanded gate. The entry flash could otherwise land after the user
  // already picked a preset (banner collapsed within the 450ms window)
  // and glow the collapsed header for the whole flash window.
  if (banner.classList.contains('collapsed')) return;
  banner.classList.add('td-presets-attention');
  // Orphan-timer safety (mirrors the reveal-flash pattern): never mutate a
  // node that has already been collected from the DOM mid-flash.
  if (banner._tdPresetsFlashTimer) clearTimeout(banner._tdPresetsFlashTimer);
  var flashMs = (typeof window !== 'undefined' && typeof window.TD_PRESETS_FLASH_MS === 'number')
    ? window.TD_PRESETS_FLASH_MS
    : (typeof globalThis !== 'undefined' && typeof globalThis.TD_PRESETS_FLASH_MS === 'number'
        ? globalThis.TD_PRESETS_FLASH_MS
        : (typeof TD_PRESETS_FLASH_MS !== 'undefined' ? TD_PRESETS_FLASH_MS : 3600));
  banner._tdPresetsFlashTimer = setTimeout(function () {
    if (banner.isConnected !== false && banner.classList) {
      banner.classList.remove('td-presets-attention');
    }
  }, flashMs);
};

globalThis.tdTogglePresetsBanner = function tdTogglePresetsBanner(canvasEl) {
  if (!canvasEl) return;
  var toggle = canvasEl.querySelector('#td-presets-toggle');
  if (!toggle) return;
  tdSetPresetsBanner(canvasEl, toggle.getAttribute('aria-expanded') !== 'false');
};

globalThis.tdRestorePresetsBannerState = function tdRestorePresetsBannerState(canvasEl) {
  if (!canvasEl) return;
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem('td_presets_collapsed') === 'true') {
      var banner = canvasEl.querySelector('#td-presets-banner');
      var toggle = canvasEl.querySelector('#td-presets-toggle');
      if (banner && toggle) {
        toggle.setAttribute('aria-expanded', 'false');
        banner.classList.add('collapsed');
        // CSS rotation on .collapsed handles the visual toggle
      }
    }
  } catch (_) {}
};

globalThis.tdRenderPresetInfoRows = function tdRenderPresetInfoRows(info) {
  var html = '';
  // Split on literal backslash-n (the data attribute format) OR real
  // newlines (defensive — some callers may join with actual \n).
  var lines = String(info || '').split(/\\n|\r?\n/);
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].replace(/\r/g, '');
    if (!line.trim()) continue;
    var ico = '\u2022';
    for (var k = 0; k < TD_PRESET_INFO_ICONS.length; k++) {
      if (line.indexOf(TD_PRESET_INFO_ICONS[k].label) === 0) { ico = TD_PRESET_INFO_ICONS[k].ico; break; }
    }
    // Localize the label prefix for display (the data attributes and the
    // matcher stay in the canonical English format so icon matching and
    // stored preset info keep working in any locale).
    line = tdLocalizePresetInfoLine(line);
    html += '<div class="td-preset-popover-row"><span class="td-preset-popover-ico" aria-hidden="true">' + ico + '</span><span class="td-preset-popover-txt">' + _tdPopEsc(line) + '</span></div>';
  }
  return html;
};

// A popover row's label, ready to take its value after one ': '.
//
// The catalog carries these labels WITH their colon and space ('Viaje: '),
// because the static chips' English `data-preset-info` lines are matched by
// prefix ('Trip: Day Hike') and rewritten in place. The dynamic chips build
// their rows the other way round — label, then ': ', then the value — so using
// the catalog value verbatim produced "Viaje: : Último viaje" on every row of
// every suggestion's popover. One helper strips whatever trailing punctuation
// the label carries, so either shape renders one colon (user report
// 2026-11-27).
function _tdPresetInfoLabel(key, fallback) {
  var v = (typeof tdI18nText === 'function') ? tdI18nText(key, fallback) : fallback;
  var s = String(v == null ? '' : v);
  if (!s.trim()) s = String(fallback || '');
  return s.replace(/[\s:\u00B7]+$/, '');
}

globalThis.tdLocalizePresetInfoLine = function tdLocalizePresetInfoLine(line) {
  if (typeof line !== 'string') return line;
  var prefixMap = [
    { label: 'Trip: ', key: 'designer.preset.info.trip' },
    { label: 'Destination: (pick on map)', key: 'designer.preset.info.destPick' },
    { label: 'Destination: ', key: 'designer.preset.info.dest' },
    { label: 'Activity: ', key: 'designer.preset.info.activity' },
    { label: 'Duration: ', key: 'designer.preset.info.duration' },
    { label: 'Distance: ', key: 'designer.preset.info.distance' },
    { label: 'Crew: ', key: 'designer.preset.info.crew' },
    { label: 'Pack: ', key: 'designer.preset.info.pack' }
  ];
  for (var i = 0; i < prefixMap.length; i++) {
    var pm = prefixMap[i];
    if (line.indexOf(pm.label) === 0) {
      line = tdResolveBadgeText(pm.key, pm.label) + line.slice(pm.label.length);
      break;
    }
  }
  // Value tokens used by the static chips (Custom / Trip idea).
  return line
    .split('your choice').join(tdResolveBadgeText('designer.preset.info.custom', 'your choice'))
    .split('smart pick').join(tdResolveBadgeText('designer.preset.info.smartPick', 'smart pick'))
    .split('Trip idea').join(tdResolveBadgeText('designer.preset.info.surprise', 'Trip idea'));
};

globalThis.tdWirePresetPopovers = function tdWirePresetPopovers(canvasEl) {
  var banner = canvasEl.querySelector('#td-presets-banner');
  if (!banner || banner.__tdPresetPopWired) return;
  // Build the shared popover element once.
  var pop = document.createElement('div');
  pop.className = 'td-preset-popover';
  pop.setAttribute('role', 'tooltip');
  pop.setAttribute('id', 'td-preset-popover');
  pop.innerHTML = '<div class="td-preset-popover-title"></div><div class="td-preset-popover-body"></div>';
  var popHost = null;
  try { popHost = (document.body || document.documentElement || document); } catch (_) {}
  if (!popHost || typeof popHost.appendChild !== 'function') return; // no host (tests/pre-load) — progressive enhancement
  banner.__tdPresetPopWired = true;
  popHost.appendChild(pop);
  var popTitle = typeof pop.querySelector === 'function' ? pop.querySelector('.td-preset-popover-title') : null;
  var popBody = typeof pop.querySelector === 'function' ? pop.querySelector('.td-preset-popover-body') : null;
  var hideTimer = null;

  function showFor(btn) {
    if (!btn) return;
    var info = typeof btn.getAttribute === 'function' ? btn.getAttribute('data-preset-info') : '';
    if (!info) return;
    var nameEl = typeof btn.querySelector === 'function' ? btn.querySelector('.pn') : null;
    if (popTitle) popTitle.textContent = (nameEl && nameEl.textContent) || tdResolveBadgeText('designer.preset.info.title', 'Preset');
    if (popBody) popBody.innerHTML = tdRenderPresetInfoRows(info);
    // Position above the chip (or below if near the top edge) in VIEWPORT
    // coordinates (fixed positioning).
    var rect = btn.getBoundingClientRect();
    var vw = (typeof window !== 'undefined' && window.innerWidth) || 900;
    var vh = (typeof window !== 'undefined' && window.innerHeight) || 700;
    var left = Math.max(8, Math.min(rect.left + rect.width / 2 - 90, vw - 208));
    pop.style.left = left + 'px';
    var above = rect.top > 140;
    pop.style.top = above ? 'auto' : (rect.bottom + 6) + 'px';
    pop.style.bottom = above ? (vh - rect.top + 6) + 'px' : 'auto';
    pop.classList.add('show');
  }
  function hide() {
    pop.classList.remove('show');
  }

  banner.addEventListener('mouseover', function (ev) {
    var tgt = ev && ev.target;
    var btn = tgt && typeof tgt.closest === 'function' ? tgt.closest('[data-preset-info]') : null;
    if (!btn) return;
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    showFor(btn);
  });
  banner.addEventListener('mouseout', function (ev) {
    var tgt = ev && ev.target;
    var btn = tgt && typeof tgt.closest === 'function' ? tgt.closest('[data-preset-info]') : null;
    if (!btn) return;
    hideTimer = setTimeout(hide, 120);
  });
  banner.addEventListener('focusin', function (ev) {
    var tgt = ev && ev.target;
    var btn = tgt && typeof tgt.closest === 'function' ? tgt.closest('[data-preset-info]') : null;
    if (btn) showFor(btn);
  });
  banner.addEventListener('focusout', function (ev) {
    var tgt = ev && ev.target;
    var btn = tgt && typeof tgt.closest === 'function' ? tgt.closest('[data-preset-info]') : null;
    if (btn) hide();
  });
  // Hide on tap/click of the CTA itself or anywhere outside the popover.
  banner.addEventListener('click', function (ev) {
    var tgt = ev && ev.target;
    var btn = tgt && typeof tgt.closest === 'function' ? tgt.closest('[data-preset-info]') : null;
    if (btn) {
      if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
      hide();
    }
  });
  if (!pop.__tdPresetDocHideWired) {
    pop.__tdPresetDocHideWired = true;
    document.addEventListener('click', function (ev) {
      if (!pop.classList || typeof pop.classList.contains !== 'function' || !pop.classList.contains('show')) return;
      var tgt = ev && ev.target;
      if (tgt && typeof tgt.closest === 'function' && tgt.closest('.td-preset-popover')) return;
      if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
      hide();
    }, true);
  }
};

/* ── A measured place distance is not yet a trip ─────────────────────────
 * 100 km out and 100 km back is 200 km of ground and roughly two days of
 * riding. The row used to keep the archetype's "2-3h" and simply print the new
 * km beside it, which is a trip nobody can take (user report 2026-11: "do not
 * recommend me a cycle 100km and head back as quick trip of 2-3h").
 *
 * PACE is per activity: moving speed on the ground, and the distance one honest
 * day covers. The SHAPE decides whether the trip returns:
 *   • round trip when the return leg still fits in one day's ground — the one
 *     distance then states the whole loop, not half of it;
 *   • one-way otherwise, because "and come back the same day" would be a lie
 *     about the distance the reader is being sold.
 * This is one rule for every surface that needs the answer; the chips read it
 * from here rather than each keeping a table of paces.
 */
var TD_TRIP_PACE = {
  walk:   { kmh: 4.5, dayKm: 25 },
  hike:   { kmh: 3.2, dayKm: 20 },
  run:    { kmh: 9,   dayKm: 25 },
  cycle:  { kmh: 16,  dayKm: 70 },
  custom: { kmh: 4,   dayKm: 15 }
};
var TD_TRIP_MAX_HOURS_DAY = 8;

/** Realistic shape for a trip to a place `oneWayKm` away. Returns
 *  `{ roundTrip, distance, durationDays, hours }`, or null with no distance.
 *  `durationDays <= 0.1` is the sub-day band the chips render as "2-3h", so it
 *  is only ever used for a trip that genuinely fits in a couple of hours. */
globalThis.tdRealisticTripShape = function tdRealisticTripShape(activity, oneWayKm, opts) {
  var km = (typeof oneWayKm === 'number' && isFinite(oneWayKm) && oneWayKm > 0) ? oneWayKm : 0;
  if (!km) return null;
  var pace = TD_TRIP_PACE[String(activity || '').toLowerCase()] || { kmh: 4, dayKm: 15 };
  var maxHours = (opts && typeof opts.maxHours === 'number' && opts.maxHours > 0)
    ? opts.maxHours : TD_TRIP_MAX_HOURS_DAY;
  // The return leg is ground too — include it only while it still fits a day.
  var roundTrip = (km * 2) <= pace.dayKm;
  var total = roundTrip ? km * 2 : km;
  var hours = total / pace.kmh;
  var durationDays = hours <= 3
    ? 0.1
    : Math.min(7, Math.max(1, Math.ceil(hours / maxHours)));
  return {
    roundTrip: roundTrip,
    distance: (typeof tdRoundDistanceKm === 'function') ? tdRoundDistanceKm(total) : Math.round(total),
    durationDays: durationDays,
    hours: hours
  };
};

/** Days a trip of `km` takes at an activity's own pace.
 *
 * The ONE answer for a distance + activity pair, so a suggestion can never
 * print a 5 km walk beside "2 days" (user report 2026-11: "for a walk of 5km
 * we shouldn't have a duration of 2 days"). The pace table above decides the
 * moving speed; eight hours is one honest day on the ground; the result is
 * whole days, floored at 1 (a suggestion is at least a day) and capped at the
 * same 7 days the chips use. Returns 0 with no usable distance.
 */
globalThis.tdDurationDaysForTrip = function tdDurationDaysForTrip(activity, km) {
  var n = (typeof km === 'number' && isFinite(km) && km > 0) ? km : 0;
  if (!n) return 0;
  var key = String(activity || '').toLowerCase();
  var pace = TD_TRIP_PACE[key];
  if (!pace) {
    if (/hik/.test(key)) pace = TD_TRIP_PACE.hike;
    else if (/cycl|bike/.test(key)) pace = TD_TRIP_PACE.cycle;
    else if (/run/.test(key)) pace = TD_TRIP_PACE.run;
    else if (/walk/.test(key)) pace = TD_TRIP_PACE.walk;
    else pace = TD_TRIP_PACE.custom;
  }
  var hours = n / pace.kmh;
  // A trip that fits within a single day's moving hours is a 1-day trip (e.g.
  // a 5 km walk is ~1 h, never 2 days), even if callers round up aggressively.
  return Math.min(7, Math.max(1, Math.ceil(hours / TD_TRIP_MAX_HOURS_DAY)));
};

/**
 * Personalize a suggestion's SHAPE from the user's trip history — the ONE rule
 * behind both adaptive surfaces (the quick preset chips and Surprise Me).
 *
 * The archetype supplies duration + distance; the user's average trip length
 * tunes the duration (tdTuneSuggestionDuration — the When section's own rule)
 * and the archetype's per-day pace scales the distance with it, so a
 * suggestion stays internally consistent (a 2d/8km walk tuned to 3 days reads
 * 12km, not 8km). A stored route's own distance — an actual measurement — wins
 * over both.
 *
 * Reads `sug.destDistance` (the destination's measured length, 0 when its
 * source carries none). A null `history` leaves the archetype figures as they
 * are. Mutates and returns the suggestion.
 */
globalThis.tdTuneSuggestionShape = function tdTuneSuggestionShape(sug, history) {
  if (!sug) return sug;
  // Named workout templates (5K/10K/fartlek/half marathon) encode their own
  // distance+duration; destination/history tuning must not contradict the name.
  if (sug.fixedShape) return sug;
  var avgDur = (history && typeof history.avgDuration === 'number' && history.avgDuration > 0) ? history.avgDuration : 0;
  try {
    var prof = history && history.activityProfiles && sug.activity ? history.activityProfiles[String(sug.activity).toLowerCase()] : null;
    if (prof && typeof prof.avgDuration === 'number' && prof.avgDuration > 0) avgDur = prof.avgDuration;
  } catch (_) {}
  var tunedDur = avgDur > 0
    ? tdTuneSuggestionDuration(sug.durationDays, avgDur)
    : sug.durationDays;
  if (typeof sug.destDistance === 'number' && sug.destDistance > 0) {
    // A MEASURED place distance decides the shape, the total and the duration
    // together (tdRealisticTripShape) — a route the rider needs a day for can
    // never keep the template's quick "2-3h", and the return leg is counted
    // when the trip actually comes back. History tuning stops here: an actual
    // measurement outranks a preference (see this function's contract above).
    var shape = (typeof tdRealisticTripShape === 'function')
      ? tdRealisticTripShape(sug.activity, sug.destDistance)
      : null;
    if (shape) {
      sug.distance = shape.distance;
      sug.durationDays = shape.durationDays;
      sug.roundTrip = shape.roundTrip;
      return sug;
    }
    sug.distance = tdRoundDistanceKm(sug.destDistance);
  } else if (tunedDur !== sug.durationDays) {
    // Scale the archetype distance with the tuned duration (the per-day pace
    // of the original figures).
    var pace = sug.durationDays > 0 ? sug.distance / sug.durationDays : 0;
    sug.distance = pace > 0 ? tdRoundDistanceKm(tunedDur * pace) : sug.distance;
  }
  sug.durationDays = tunedDur;
  return sug;
};

/*
 * Crew value → the crew LINE of the quick-preset popover.
 *
 * The suggested chips carry the crew the trip was SAVED with, which is the
 * storage encoding, not a label: the sentinel 'solo', or a roster of member
 * ids ('__self__,prt-1791556949298-j5n0'). The popover printed that verbatim,
 * so a chip built from a trip with one companion read "Crew:
 * __self__,prt-1791556949298-j5n0" (user report).
 *
 * So resolve each id to the NAME the designer's own crew surfaces show — the
 * inspector avatar row (tdCrewAvatarStackHtml) and the hero's "who" peek
 * (tdCrewPeekLabel) read the same two member lists — and keep the 'solo'
 * sentinel localized. An id we cannot resolve is DROPPED, never printed: when
 * nothing resolves at all the line falls back to the chip's own crew wording
 * ("1 person + 1 pet"), which is what the dashboard chip for that same trip
 * says.
 */
function _tdPresetCrewText(crew) {
  var raw = String(crew || '').trim();
  if (!raw) return '';
  if (raw === 'solo') return tdResolveBadgeText('designer.chip.crewSolo', 'Solo');
  var members = (typeof tdReadCrewMembers === 'function') ? tdReadCrewMembers() : [];
  var byId = {};
  for (var i = 0; i < members.length; i++) {
    var id = _tdMemberId(members[i]);
    if (id) byId[String(id)] = members[i];
  }
  var ids = raw.split(',').map(function (s) { return s.trim(); })
    .filter(function (s) { return !!s; });
  var names = [];
  for (var j = 0; j < ids.length; j++) {
    var m = byId[ids[j]];
    var name = (m && m.name) ? String(m.name).trim()
      : (ids[j] === '__self__' ? tdResolveBadgeText('panel.crew.you', 'You') : '');
    if (name && names.indexOf(name) === -1) names.push(name);
  }
  if (names.length) return names.join(', ');
  // Nothing resolved (a member deleted since the trip was saved): state the
  // count instead. Same wording the trip's own crew chip will render.
  //
  // Read through `window.`, the way the designer's other modules read the
  // shared component (flash.mjs): the chip component is published as
  // `window.TripSummaryChips`, and a bare-global read only resolves while
  // window IS globalThis — under a vm sandbox (the test harness) it does not,
  // and the branch silently answers ''.
  var chips = (typeof window !== 'undefined' && window.TripSummaryChips)
    ? window.TripSummaryChips : null;
  if (chips && typeof chips.formatCrew === 'function') {
    // The member list is passed in: it is the SAME list the names above were
    // resolved against, so the names and the count of a crew line can never be
    // measured against two different member sets (formatCrew resolves its own
    // when omitted, and its reader prefers appDataStore — a second resolution
    // this function has no reason to make).
    return chips.formatCrew(raw, members) || '';
  }
  return '';
}

// The row's ideas when the Inspiration engine is on the page: one per ENABLED
// category (the reader's own Preferences decide which), titled with the
// category and dressed with that category's current badge. This is why the row
// no longer answers "Peak Challenge / Bike Tour" every time — those are the
// fallback shapes, used only when the engine is absent.
function _tdReadInspirationIdeas(deal) {
  // The structure a chip can prefill, per category. The ideas themselves —
  // which themes the reader enabled, which badge is current — belong to the
  // Inspiration engine; the designer owns only activity · duration · distance
  // · pack. Local data keeps this seam out of the global namespace.
  // Canonical shape per category — the shape a category starts from. The
  // ACTIVITY is no longer frozen to it: fixing adventure/discover/routes to
  // 'hike' made every chip in the row read "Hike" (user report 2026-11-12:
  // "hike is the only activity available — be more creative"). An idea is
  // activity · duration · distance · pack, so the numbers below follow the
  // activity the chip actually gets, not the category it came from.
  var shapes = {
    celestial: { activity: 'walk', durationDays: 2, distance: 10, packWeight: 5 },
    moon:      { activity: 'walk', durationDays: 1, distance: 8,  packWeight: 4 },
    discover:  { activity: 'hike', durationDays: 2, distance: 20, packWeight: 8 },
    adventure: { activity: 'hike', durationDays: 3, distance: 25, packWeight: 10 },
    photo:     { activity: 'walk', durationDays: 2, distance: 12, packWeight: 6 },
    routes:    { activity: 'hike', durationDays: 2, distance: 30, packWeight: 7 }
  };
  var ACTIVITY_SHAPES = {
    hike:  { durationDays: 2, distance: 20, packWeight: 8 },
    walk:  { durationDays: 1, distance: 8,  packWeight: 4 },
    run:   { durationDays: 1, distance: 10, packWeight: 3 },
    cycle: { durationDays: 1, distance: 30, packWeight: 5 }
  };
  // Ordered per category: the first entry is that category's canonical
  // activity (a moon idea is a night WALK), the rest are the variations the
  // row offers before any activity repeats. The deal rotates BOTH the badge
  // and this ladder, so "New ideas" changes the activity as well as the name.
  var activityLadders = {
    celestial: ['walk', 'hike'],
    moon:      ['walk', 'hike'],
    discover:  ['hike', 'walk', 'cycle'],
    adventure: ['hike', 'walk', 'run'],
    photo:     ['walk', 'hike', 'cycle'],
    routes:    ['cycle', 'hike', 'run']
  };
  // The Configuration panel's own title for each category (the engine's keys
  // are not all its config keys: `discover` is `discovery`, `adventure` is
  // `activities`, `routes` is `savedRoutes`). Photography has no config row.
  var labelKeys = {
    celestial: 'panel.inspirationConfig.celestial.title',
    moon: 'panel.inspirationConfig.moon.title',
    discover: 'panel.inspirationConfig.discovery.title',
    adventure: 'panel.inspirationConfig.activities.title',
    photo: 'designer.preset.idea.photo',
    routes: 'panel.inspirationConfig.savedRoutes.title'
  };
  var fn = (typeof window !== 'undefined'
    && typeof window.globalGetInspirationCategories === 'function')
    ? window.globalGetInspirationCategories : null;
  if (typeof fn !== 'function') return [];
  var cats = [];
  try { cats = fn() || []; } catch (_) { return []; }
  // Routes are map-owned: a saved route cannot exist (let alone be planned)
  // without the In-App Map, so its idea leaves the row with the plugin (user
  // request). Read per render, so a live plugin toggle re-deals the row.
  var mapOn = (typeof tdIsPluginEnabled === 'function') ? tdIsPluginEnabled('map') : true;
  function _tdIdeaPluginAvailable(pluginId) {
    if (!pluginId) return true;
    if (typeof tdIsPluginEnabled === 'function') return !!tdIsPluginEnabled(pluginId);
    try {
      if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
        return !!window.globalIsPluginEnabled(pluginId);
      }
    } catch (_) {}
    return false;
  }
  // Inspiration config gates some sources behind plugins/extensions. The engine's
  // category enabled flag reflects user prefs, but an unavailable source must not
  // surface suggested presets (e.g. celestial without the celestial extension,
  // discovered landmarks without the locations plugin).
  var requiredPluginByCat = {
    celestial: 'celestial',
    discover: 'locations',
    routes: 'map'
  };
  // Every enabled category contributes UP TO three of its own badges, dealt
  // round-robin so each category is represented before any category repeats
  // (user request 2026-11: the row always showed the same two category titles).
  // The badge is the idea's NAME now — "New Frontier", "Full Moon" — because
  // that is the phrase the Inspiration engine itself puts on a card; the
  // category stays as the popover's Trip line.
  var dealt = [];
  for (var i = 0; i < cats.length; i++) {
    var c = cats[i] || {};
    if (c.key === 'routes' && !mapOn) continue;
    var reqPlugin = requiredPluginByCat[c.key] || '';
    if (reqPlugin && !_tdIdeaPluginAvailable(reqPlugin)) continue;
    var shape = shapes[c.key];
    if (!shape || c.enabled === false || !c.badges || !c.badges.length) continue;
    // The deal rotates WHICH badge leads each category, so re-dealing changes
    // the names on screen, not just their order.
    var start = ((deal || 0) + i) % c.badges.length;
    dealt.push({
      cat: c,
      shape: shape,
      badges: c.badges.slice(start).concat(c.badges.slice(0, start))
    });
  }
  var out = [];
  var MAX_IDEAS = 6;
  var rounds = 0;
  for (var d = 0; d < dealt.length; d++) rounds = Math.max(rounds, dealt[d].badges.length);
  for (var round = 0; round < rounds && out.length < MAX_IDEAS; round++) {
    for (var di = 0; di < dealt.length && out.length < MAX_IDEAS; di++) {
      var entry = dealt[di];
      var badge = entry.badges[round];
      if (!badge) continue;
      // Shape variety: the same badge dealt again states a different window,
      // so a re-deal changes the numbers as well as the names. The factor is
      // deterministic (no randomness in a render), which keeps the row
      // assertable while it still moves with every deal.
      // Vary the ACTIVITY across the row instead of freezing each category to
      // one: successive chips take the next available rung of the ladder, so a
      // three-chip row reads hike · walk · cycle rather than three hikes.
      // tdActivityAvailable keeps this inside the activities the reader has
      // switched on — with the customization plugin off that is hiking only,
      // which is the documented rule and still correct.
      var ladder = activityLadders[entry.cat.key] || [entry.shape.activity];
      var picks = [];
      for (var li = 0; li < ladder.length; li++) {
        if (tdActivityAvailable(ladder[li])) picks.push(ladder[li]);
      }
      if (!picks.length) picks.push(entry.shape.activity);
      var activity = picks[out.length % picks.length];
      var shape = ACTIVITY_SHAPES[activity] || entry.shape;
      var factors = [1, 1.5, 0.8];
      var factor = factors[((deal || 0) + di + round) % factors.length];
      var distance = Math.max(4, Math.round((shape.distance * factor) / 5) * 5);
      var durationDays = shape.durationDays
        + ((((deal || 0) + di + round) % 2 === 1 && shape.durationDays < 5) ? 1 : 0);
      out.push({
        // The FIRST idea keeps the historical id, so a chip a reader already
        // knows still resolves; extras are numbered from 1.
        id: 'insp-' + entry.cat.key + (round === 0 ? '' : '-' + round),
        ideaKey: '',
        icon: entry.cat.icon || '🌍',
        name: _tdIdeaBadgeLabel(badge),
        // The popover's Theme line names the engine's badge; the Trip line
        // names the category, still localized from the Configuration panel.
        badge: _tdIdeaBadgeLabel(badge),
        activity: activity,
        durationDays: durationDays,
        crew: 'solo',
        distance: distance,
        packWeight: shape.packWeight,
        tripName: labelKeys[entry.cat.key]
          ? tdResolveBadgeText(labelKeys[entry.cat.key], entry.cat.label || entry.cat.key)
          : (entry.cat.label || entry.cat.key),
        // The builder resolves an archetype's trip name from its chip name;
        // an idea's trip name is the CATEGORY, so it keeps what it was given.
        tripNameFromCategory: true
      });
    }
  }
  return out;
}

/** The engine's badges are ALL-CAPS widget phrases; a chip TITLE is a name, so
 *  it is title-cased ("NEW FRONTIER" → "New Frontier"). */
function _tdTitleCaseBadge(badge) {
  return String(badge || '').trim().toLowerCase().replace(/(^|\s)([a-z])/g, function (m, sp, ch) {
    return sp + ch.toUpperCase();
  });
}

// Engine badge → idea-title key. The engine ships badges as ALL-CAPS copy;
// the row shows the same idea as a title, localized. An unknown badge (the
// engine can grow one) falls back to the title-cased badge, never to nothing.
var _tdIdeaBadgeKeys = {
  'CELESTIAL WINDOW': 'celestialWindow',
  'NEW MOON': 'newMoon',
  'FULL MOON': 'fullMoon',
  'QUARTER MOON': 'quarterMoon',
  'NEW FRONTIER': 'newFrontier',
  'RURAL AWARENESS': 'ruralAwareness',
  'MOUNTAIN MISSION': 'mountainMission',
  'LOCAL EXPLORATION': 'localExploration',
  'GOLDEN HOUR': 'goldenHour',
  'BLUE HOUR': 'blueHour',
  'SPRING BLOOMS': 'springBlooms',
  'SUMMER LIGHT': 'summerLight',
  'AUTUMN COLOURS': 'autumnColours',
  'WINTER CONTRAST': 'winterContrast',
  'SAVED ROUTE': 'savedRoute'
};

function _tdIdeaBadgeLabel(badge) {
  var fallback = _tdTitleCaseBadge(badge);
  var key = _tdIdeaBadgeKeys[String(badge || '').trim().toUpperCase()];
  if (!key) return fallback;
  return tdResolveBadgeText('designer.preset.idea.' + key, fallback);
}

// The ONE definition of the six archetype trips. The suggested chips are built
// from this list when the Inspiration engine is not available, so every shape
// the row offers has exactly one definition (user report: two surfaces used to
// offer the same four trips twice, with different numbers and one of them
// hardcoded English).
globalThis.TD_SUGGESTION_ARCHETYPES = [
  { id: 'relax',      icon: '🏕️', name: 'Relaxing Getaway', desc: 'Walk · 2d · 8km',  activity: 'walk',  durationDays: 2, crew: 'solo', distance: 8,  packWeight: 5,  tripName: 'Relaxing Getaway' },
  { id: 'challenge',  icon: '⛰️', name: 'Peak Challenge',   desc: 'Hike · 1d · 15km', activity: 'hike',  durationDays: 1, crew: 'solo', distance: 15, packWeight: 10, tripName: 'Peak Challenge' },
  { id: 'scenic',     icon: '🏞️', name: 'Scenic Loop',      desc: 'Hike · 3d · 25km', activity: 'hike',  durationDays: 3, crew: 'solo', distance: 25, packWeight: 8,  tripName: 'Scenic Loop' },
  { id: 'expedition', icon: '🥾', name: 'Expedition Lite',  desc: 'Hike · 5d · 50km', activity: 'hike',  durationDays: 5, crew: 'solo', distance: 50, packWeight: 15, tripName: 'Expedition Lite' },
  { id: 'trailrun',   icon: '🏃', name: 'Trail Run',        desc: 'Run · 1d · 12km',  activity: 'run',   durationDays: 1, crew: 'solo', distance: 12, packWeight: 5,  tripName: 'Trail Run' },
  { id: 'biketour',   icon: '🚴', name: 'Bike Tour',        desc: 'Cycle · 2d · 60km', activity: 'cycle', durationDays: 2, crew: 'solo', distance: 60, packWeight: 6,  tripName: 'Bike Tour' }
];

globalThis.tdSuggestionArchetypes = function tdSuggestionArchetypes() {
  return globalThis.TD_SUGGESTION_ARCHETYPES;
};

// The ONE ideas surface. The quick chips are SHAPES (activity · duration ·
// distance) dressed with a real place when the user has one; the ideas
// themselves — themes, sky events, featured places — live in the Inspiration
// engine. This is the seam that sends a reader there instead of growing a
// second, weaker generator in the designer (user report 2026-11-10: "the trip
// idea and the quick presets are doing the same job"). The Surprise Me mood
// modal was REMOVED with this seam: one ideas engine, one entry point.
globalThis.tdOpenIdeas = function tdOpenIdeas(canvasEl) {
  if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
    try { window.globalOpenWidgetFullPanel('Inspiration'); return; } catch (_) { /* fall through */ }
  }
};

// How many times the reader has asked for other ideas. The row re-deals the
// saved-place pool from this offset — state, not randomness, so the same
// presses always produce the same row and the change can be asserted.
var _tdIdeasDeal = 0;

// Two statements the row can make about itself — a note and the one link to
// the real ideas surface. Local functions, not globals: they exist only while
// the row is being built.
function _tdAppendIdeasNote(container, key, fallback) {
  var note = document.createElement('span');
  note.className = 'td-suggested-note';
  note.textContent = (typeof tdI18nText === 'function') ? tdI18nText(key, fallback) : fallback;
  container.appendChild(note);
}

// ONE row action, pinned to its right edge: "New ideas" (↻).
//
// It used to be TWO pills — ↻ "New ideas" (re-dealt the row from the saved
// places) and ✦ "More ideas" (opened the ideas engine). Two doors with the same
// promise sat side by side and read as a choice the reader did not have to make
// (user report 2026-11-13). They are one control now, and it always answers the
// same question — "show me other ideas" — with the cheapest honest answer:
//   · another place to deal  → re-deal the row in place (no panel, no wait);
//   · nothing left to deal   → open the ideas engine, the surface that can
//                              actually produce NEW ideas rather than reshuffle
//                              the same saved places.
// It is the same door that used to hide behind the ⚙ in the banner header, and
// still no second generator: the engine owns the ideas, the row dresses them.
// The ⚙ idea-settings control stays in the banner header, not in this row.
function _tdAppendIdeasActions(container, canvasEl, withRefresh) {
  var group = document.createElement('div');
  group.className = 'td-suggested-actions';
  var btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'td-suggested-refresh';
  var aria = (typeof tdI18nText === 'function')
    ? tdI18nText('designer.presets.refreshIdeasAria', 'Show other trip ideas')
    : 'Show other trip ideas';
  btn.setAttribute('aria-label', aria);
  btn.setAttribute('title', aria);
  var ico = document.createElement('span');
  ico.className = 'td-suggested-refresh-ico';
  ico.setAttribute('aria-hidden', 'true');
  // A typographic arrow, not an emoji: the colour emoji rendered at a
  // different weight from every other control in the row (user report).
  ico.textContent = '↻';
  btn.appendChild(ico);
  var label = document.createElement('span');
  label.className = 'td-suggested-refresh-label';
  label.textContent = (typeof tdI18nText === 'function')
    ? tdI18nText('designer.presets.refreshIdeas', 'New ideas') : 'New ideas';
  btn.appendChild(label);
  btn.addEventListener('click', function () {
    // ASKING FOR IDEAS IS A DECISION (user request 2026-11-22: "the first
    // suggestion should be the last trip's conditions. but if the user clicks on
    // new ideas ignore this ok?"). The gear pack holds the basis this trip was
    // packed against; this press is the one thing that releases it, so the next
    // render plans on today's forecast. The gear pack owns its storage key — this
    // surface only asks through the bridge, and a page with no pack is a no-op.
    try {
      var gp = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
      if (gp && typeof gp.requestNewRecommendations === 'function') gp.requestNewRecommendations();
    } catch (_) { /* no pack loaded — nothing to release */ }
    // …and the row's own last-trip chip retires with it: the press means "show
    // me something else", so repeating the trip just taken is exactly what the
    // reader said no to (user request 2026-11-23).
    try { if (typeof tdHideLastTripSuggestion === 'function') tdHideLastTripSuggestion(); } catch (_) {}
    if (!withRefresh) {
      if (typeof tdOpenIdeas === 'function') tdOpenIdeas(canvasEl);
      return;
    }
    _tdIdeasDeal++;
    if (typeof tdRenderSuggestedPresets === 'function') tdRenderSuggestedPresets(canvasEl);
    // Show the re-dealt row from its first chip: the reader may have
    // scrolled to this control, and the new leading chip is the answer.
    var strip = canvasEl.querySelector('.presets-banner .td-presets');
    if (strip) { try { strip.scrollLeft = 0; } catch (_) { /* not scrollable */ } }
  });
  group.appendChild(btn);
  container.appendChild(group);
}

// The Trip Ideas plugin (id `discovery`) owns the ideas row AND the whole
// presets banner (user decision 2026-11-10). The banner exists to pick a
// STARTING POINT; with the ideas engine off there is nothing to pick, and a
// substitute row of archetypes was the bug (it ignored the reader's enabled
// categories). The gate is read on every render, not cached, because first
// paint can run before PluginsManager defines it — the plugin-sync pass
// re-renders this row, so an "unknown" first paint does not decide once.
globalThis.tdIdeasGateState = function tdIdeasGateState() {
  if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
    try { return window.globalIsPluginEnabled('discovery') ? 'on' : 'off'; } catch (_) { return 'off'; }
  }
  return 'unknown';
};

globalThis.tdApplyIdeasGate = function tdApplyIdeasGate(canvasEl) {
  if (!canvasEl) return 'unknown';
  var state = globalThis.tdIdeasGateState();
  var banner = canvasEl.querySelector('#td-presets-banner');
  var sep = canvasEl.querySelector('#td-suggested-sep');
  var container = canvasEl.querySelector('#td-suggested-presets');
  var config = canvasEl.querySelector('#td-presets-config');
  if (state === 'off') {
    // The "Start here" hint is INSIDE the banner, so hiding the banner hides
    // it too — the badge is only ever shown with the choices it points at.
    if (banner) banner.hidden = true;
    if (sep) sep.style.display = 'none';
    if (config) config.hidden = true;
    if (container) { container.innerHTML = ''; container.style.display = 'none'; }
  } else if (state === 'on') {
    if (banner) banner.hidden = false;
    if (config) config.hidden = false;
  }
  return state;
};

// ── The idea templates are DATA; this is where the data becomes copy ─────────
//
// The per-activity templates below are authored in English because they are
// ranked, rotated and keyword-matched as data (`_kwScore` matches 'sunset',
// 'long', 'weekend'… against the user's own trip names). Their NAMES and THEME
// words are user-facing copy, though, so they resolve through the flat catalog.
//
// Both callers already asked for this seam — the idea builder and the chip
// renderer each guarded `typeof _tdLocalizePresetTemplateText === 'function'` —
// but the function itself was never defined, so every personalized chip dealt
// its template's English name and theme into a Spanish row (user report
// 2026-11-27: "Caminar · 2-3h · 5km" under the title "Easy Walk").
var TD_PRESET_TEMPLATE_SLUGS = {
  'quick run': 'quickRun',
  'easy pace run': 'easyPaceRun',
  '5k run': 'run5k',
  'fartlek training': 'fartlekTraining',
  '10k run': 'run10k',
  'training run': 'trainingRun',
  'sunrise run': 'sunriseRun',
  'half marathon': 'halfMarathon',
  'easy spin': 'easySpin',
  'coffee ride': 'coffeeRide',
  'commute ride': 'commuteRide',
  'hill intervals': 'hillIntervals',
  '30k ride': 'ride30k',
  'sunrise ride': 'sunriseRide',
  'training ride': 'trainingRide',
  'long ride': 'longRide',
  'easy walk': 'easyWalk',
  'neighborhood walk': 'neighborhoodWalk',
  'sunset walk': 'sunsetWalk',
  'long walk': 'longWalk',
  'nature walk': 'natureWalk',
  'weekend walk': 'weekendWalk',
  'day hike': 'dayHike',
  'sunrise hike': 'sunriseHike',
  'summit hike': 'summitHike',
  'trail hike': 'trailHike',
  'overnight hike': 'overnightHike',
  'weekend trek': 'weekendTrek',
  'custom session': 'customSession',
  'custom outing': 'customOuting',
  'trip idea': 'tripIdea',
  'adventure': 'tripAdventure',
  'explore': 'tripExplore'
};

var TD_PRESET_THEME_SLUGS = {
  'quick session': 'quickSession',
  'easy pace': 'easyPace',
  '5k': 'fiveK',
  'interval training': 'intervalTraining',
  '10k': 'tenK',
  'training': 'training',
  'sunrise': 'sunrise',
  'race prep': 'racePrep',
  'recovery ride': 'recoveryRide',
  'social ride': 'socialRide',
  'commute': 'commute',
  'intervals': 'intervals',
  'easy': 'easy',
  'local': 'local',
  'sunset': 'sunset',
  'endurance': 'endurance',
  'nature': 'nature',
  'weekend': 'weekend',
  'summit': 'summit',
  'trail': 'trail',
  'overnight': 'overnight',
  'day hike': 'dayHike',
  'custom': 'custom',
  'idea': 'idea',
  'adventure': 'tripAdventure',
  'explore': 'tripExplore',
  'from your trips': 'fromYourTrips'
};

/**
 * Translate a template's authored name / theme word.
 * @param {string} name  English template name (`'Easy Walk'`), or '' when the
 *                       caller only has a theme to translate.
 * @param {string} theme English theme word (`'Sunset'`), or ''.
 * @returns {{name: string, theme: string}} the catalog's copy in the active
 *   locale; unknown text (a user's own trip name, a place's own theme) passes
 *   through unchanged, so nothing invented ever reaches a chip.
 */
function _tdLocalizePresetTemplateText(name, theme) {
  var tx = function (k, fb) { return (typeof tdI18nText === 'function') ? tdI18nText(k, fb) : fb; };
  var out = { name: name || '', theme: theme || '' };
  var nameKey = name ? TD_PRESET_TEMPLATE_SLUGS[String(name).trim().toLowerCase()] : '';
  if (nameKey) out.name = tx('designer.preset.template.' + nameKey, name);
  var themeKey = theme ? TD_PRESET_THEME_SLUGS[String(theme).trim().toLowerCase()] : '';
  if (themeKey) out.theme = tx('designer.preset.theme.' + themeKey, theme);
  return out;
}

function _tdGenerateActivityIdeas(activity, deal, inspirationIdeas, archetypes, history) {
  activity = String(activity || '').toLowerCase();
  if (!activity) return [];
  var intensity = (typeof tdIntensityFor === 'function') ? tdIntensityFor(activity) : '';
  var rot = (deal || 0);
  var prof = null;
  try {
    prof = history && history.activityProfiles ? history.activityProfiles[activity] : null;
  } catch (_) { prof = null; }

  var templatesByActivity = {
    run: [
      { name: 'Quick Run', tripName: 'Quick Run', durationDays: 0.1, distance: 5, packWeight: 2, icon: '🏃', theme: 'Quick session' },
      { name: 'Easy Pace Run', tripName: 'Easy Pace Run', durationDays: 0.1, distance: 5, packWeight: 2, icon: '🏃', theme: 'Easy pace' },
      { name: '5K Run', tripName: '5K Run', durationDays: 0.1, distance: 5, packWeight: 2, icon: '🏃', theme: '5K', fixedShape: true },
      { name: 'Fartlek Training', tripName: 'Fartlek Training', durationDays: 0.1, distance: 6, packWeight: 2, icon: '🏃', theme: 'Interval training', fixedShape: true },
      { name: '10K Run', tripName: '10K Run', durationDays: 0.1, distance: 10, packWeight: 2, icon: '🏃', theme: '10K', fixedShape: true },
      { name: 'Training Run', tripName: 'Training Run', durationDays: 0.1, distance: 8, packWeight: 3, icon: '🏃', theme: 'Training' },
      { name: 'Sunrise Run', tripName: 'Sunrise Run', durationDays: 0.1, distance: 6, packWeight: 2, icon: '🌅', theme: 'Sunrise' },
      { name: 'Half Marathon', tripName: 'Half Marathon', durationDays: 1, distance: 21, packWeight: 3, icon: '🏃', theme: 'Race prep', fixedShape: true }
    ],
    cycle: [
      { name: 'Easy Spin', tripName: 'Easy Spin', durationDays: 1, distance: 15, packWeight: 4, icon: '🚴', theme: 'Recovery ride' },
      { name: 'Coffee Ride', tripName: 'Coffee Ride', durationDays: 1, distance: 25, packWeight: 4, icon: '☕', theme: 'Social ride' },
      { name: 'Commute Ride', tripName: 'Commute Ride', durationDays: 1, distance: 10, packWeight: 4, icon: '🚴', theme: 'Commute' },
      { name: 'Hill Intervals', tripName: 'Hill Intervals', durationDays: 1, distance: 20, packWeight: 4, icon: '⛰️', theme: 'Intervals' },
      { name: '30K Ride', tripName: '30K Ride', durationDays: 1, distance: 30, packWeight: 5, icon: '🚴', theme: 'Training' },
      { name: 'Sunrise Ride', tripName: 'Sunrise Ride', durationDays: 1, distance: 20, packWeight: 4, icon: '🌅', theme: 'Sunrise' },
      { name: 'Training Ride', tripName: 'Training Ride', durationDays: 1, distance: 40, packWeight: 5, icon: '🚴', theme: 'Training' },
      { name: 'Long Ride', tripName: 'Long Ride', durationDays: 1, distance: 60, packWeight: 6, icon: '🚴', theme: 'Endurance' }
    ],
    walk: [
      { name: 'Easy Walk', tripName: 'Easy Walk', durationDays: 1, distance: 4, packWeight: 3, icon: '🚶', theme: 'Easy' },
      { name: 'Neighborhood Walk', tripName: 'Neighborhood Walk', durationDays: 1, distance: 5, packWeight: 3, icon: '🚶', theme: 'Local' },
      { name: 'Sunset Walk', tripName: 'Sunset Walk', durationDays: 1, distance: 6, packWeight: 3, icon: '🌇', theme: 'Sunset' },
      { name: 'Long Walk', tripName: 'Long Walk', durationDays: 1, distance: 10, packWeight: 4, icon: '🚶', theme: 'Endurance' },
      { name: 'Nature Walk', tripName: 'Nature Walk', durationDays: 1, distance: 8, packWeight: 4, icon: '🌿', theme: 'Nature' },
      { name: 'Weekend Walk', tripName: 'Weekend Walk', durationDays: 2, distance: 14, packWeight: 5, icon: '🚶', theme: 'Weekend' }
    ],
    hike: [
      { name: 'Day Hike', tripName: 'Day Hike', durationDays: 1, distance: 10, packWeight: 7, icon: '🥾', theme: 'Day hike' },
      { name: 'Sunrise Hike', tripName: 'Sunrise Hike', durationDays: 1, distance: 8, packWeight: 6, icon: '\u{1F304}', theme: 'Sunrise' },
      { name: 'Summit Hike', tripName: 'Summit Hike', durationDays: 1, distance: 14, packWeight: 8, icon: '⛰️', theme: 'Summit' },
      { name: 'Trail Hike', tripName: 'Trail Hike', durationDays: 1, distance: 18, packWeight: 8, icon: '🥾', theme: 'Trail' },
      { name: 'Overnight Hike', tripName: 'Overnight Hike', durationDays: 2, distance: 24, packWeight: 10, icon: '🏕️', theme: 'Overnight' },
      { name: 'Weekend Trek', tripName: 'Weekend Trek', durationDays: 3, distance: 36, packWeight: 11, icon: '🥾', theme: 'Weekend' }
    ],
    custom: [
      { name: 'Custom Session', tripName: 'Custom Session', durationDays: 1, distance: 8, packWeight: 5, icon: '✏️', theme: 'Custom' },
      { name: 'Custom Outing', tripName: 'Custom Outing', durationDays: 2, distance: 15, packWeight: 6, icon: '✏️', theme: 'Custom' }
    ]
  };

  var templates = templatesByActivity[activity] || [
    { name: 'Trip Idea', tripName: 'Trip Idea', durationDays: 1, distance: 10, packWeight: 6, icon: '🌍', theme: 'Idea' },
    { name: 'Adventure', tripName: 'Adventure', durationDays: 2, distance: 20, packWeight: 6, icon: '🌍', theme: 'Adventure' },
    { name: 'Explore', tripName: 'Explore', durationDays: 1, distance: 15, packWeight: 6, icon: '🌍', theme: 'Explore' }
  ];
  // Clone so we can rank per-user without mutating the shared template list.
  templates = templates.map(function (t) { return Object.assign({}, t); });

  // Learn from completed trips for this activity (sub-activity tailoring):
  // prefer templates similar to the user's usual distances/durations and to
  // keywords found in their past trip names (e.g. 5K, fartlek, sunrise, long).
  if (prof && prof.count > 0) {
    var nameBlob = '';
    try {
      var names = Array.isArray(prof.names) ? prof.names : [];
      for (var ni = 0; ni < names.length; ni++) nameBlob += ' ' + String(names[ni] || '').toLowerCase();
    } catch (_) {}
    function _kwScore(text) {
      var t = String(text || '').toLowerCase();
      var score = 0;
      var kws = [
        '5k', '10k', 'half', 'marathon', 'fartlek', 'interval', 'tempo', 'easy', 'quick',
        'long', 'sunrise', 'sunset', 'training', 'recovery', 'commute', 'coffee', 'hill',
        'spin', 'summit', 'overnight', 'weekend', 'nature'
      ];
      for (var ki = 0; ki < kws.length; ki++) {
        var kw = kws[ki];
        if (nameBlob.indexOf(kw) !== -1 && t.indexOf(kw) !== -1) score += 4;
      }
      return score;
    }
    var avgDist = (typeof prof.avgDistance === 'number' && prof.avgDistance > 0) ? prof.avgDistance : 0;
    var avgDur = (typeof prof.avgDuration === 'number' && prof.avgDuration > 0) ? prof.avgDuration : 0;
    for (var ti = 0; ti < templates.length; ti++) {
      var tpl = templates[ti];
      var score = 0;
      var label = (tpl.name || '') + ' ' + (tpl.theme || '') + ' ' + (tpl.tripName || '');
      score += _kwScore(label);
      if (avgDist > 0 && tpl.distance > 0) {
        var diff = Math.abs(tpl.distance - avgDist);
        score += Math.max(0, 8 - (diff / Math.max(1, avgDist / 2)));
      }
      if (avgDur > 0 && tpl.durationDays > 0) {
        score += Math.max(0, 3 - Math.abs(tpl.durationDays - avgDur));
      }
      tpl._learnScore = score;
    }
    templates.sort(function (a, b) {
      var ds = (b._learnScore || 0) - (a._learnScore || 0);
      if (ds !== 0) return ds;
      return 0;
    });

    // Add one personalized idea from the user's own recent trip names for this
    // activity when it gives a clear signal (kept additive and de-duped).
    try {
      var ownNames = Array.isArray(prof.names) ? prof.names : [];
      for (var oi = 0; oi < ownNames.length && oi < 2; oi++) {
        var own = String(ownNames[oi] || '').trim();
        if (!own || own.length < 3) continue;
        var ownLc = own.toLowerCase();
        // Skip if essentially same as an existing template name.
        var dup = false;
        for (var di = 0; di < templates.length; di++) {
          if (String(templates[di].name || '').toLowerCase() === ownLc) { dup = true; break; }
        }
        if (dup) continue;
        templates.unshift({
          name: own,
          tripName: own,
          durationDays: avgDur || 1,
          distance: avgDist || (templates[0] && templates[0].distance) || 5,
          packWeight: (templates[0] && templates[0].packWeight) || 3,
          icon: (templates[0] && templates[0].icon) || '🏃',
          theme: 'From your trips',
          _learnScore: 99
        });
        break;
      }
    } catch (_) {}
  }

  if (templates.length > 1 && rot) {
    var start = rot % templates.length;
    templates = templates.slice(start).concat(templates.slice(0, start));
  }

  var out = [];
  var seen = {};
  function push(idea) {
    if (!idea || idea.activity !== activity) return;
    var k = [idea.name, idea.theme || '', idea.durationDays, idea.distance].join('|');
    if (seen[k]) return;
    seen[k] = true;
    out.push(idea);
  }

  // Prefer activity-specific templates; if inspiration ideas exist, borrow their
  // place-friendly badges/themes when they don't replace the concrete activity idea.
  var insp = (inspirationIdeas || []).filter(function (x) { return x; });
  for (var i = 0; i < templates.length && out.length < 6; i++) {
    var t = templates[i];
    var src = insp.length ? insp[(i + rot) % insp.length] : null;
    var srcTheme = (src && (src.badge || src.theme || src.name)) || '';
    var srcLc = String(srcTheme || '').trim().toLowerCase();
    var keepInspTheme = srcTheme && srcLc !== 'other' && srcLc !== String(t.name || '').toLowerCase();
    var _locTpl = (typeof _tdLocalizePresetTemplateText === 'function')
      ? _tdLocalizePresetTemplateText(t.name, t.theme || '')
      : { name: t.name, theme: (t.theme || '') };
    push({
      id: 'act-' + activity + '-' + i + '-' + rot,
      ideaKey: (src && src.ideaKey) || '',
      icon: t.icon || '🌍',
      name: _locTpl.name,
      badge: _locTpl.theme || _locTpl.name,
      theme: _locTpl.theme || (keepInspTheme ? srcTheme : ''),
      activity: activity,
      intensity: intensity,
      durationDays: t.durationDays,
      crew: (src && src.crew) || 'solo',
      distance: t.distance,
      packWeight: t.packWeight,
      fixedShape: !!t.fixedShape,
      tripName: _locTpl.name || t.tripName || t.name,
      tripNameFromCategory: false
    });
  }

  return out.slice(0, 6);
}

// The row's numbers depend on WHEN the trip leaves — a 16:00 start caps a day
// idea harder than an 08:00 one — so a departure edit re-fits them (user
// request 2026-11-18: "re-fit the suggested ideas when the departure time
// changes, so a late start re-caps them live"). ONE store subscription for the
// whole app; the row is resolved by id when it fires, because the designer can
// remount and the canvas node captured at render time would be gone.
var _tdIdeasRefitBound = false;
var _tdIdeasRefitTimer = null;
var _tdIdeasRefitSeen = null;

function _tdIdeasDepartureStamp() {
  var state = (typeof tdGetState === 'function') ? tdGetState() : null;
  if (typeof tdIdeasRefitStamp === 'function') {
    try { return tdIdeasRefitStamp(state); } catch (_) { /* fall through */ }
  }
  return state ? String(state.startDate || '') : '';
}

function _tdRefitSuggestedIdeasNow() {
  var doc = (typeof document !== 'undefined') ? document : null;
  if (!doc || typeof doc.querySelector !== 'function') return;
  if (!doc.querySelector('#td-suggested-presets')) return;
  if (typeof tdRenderSuggestedPresets !== 'function') return;
  // A re-render is about the numbers, not the row's shape: keep the chip the
  // reader picked and where they left the strip.
  var picked = doc.querySelector('#td-suggested-presets .td-preset[aria-pressed="true"]');
  var pickedId = picked ? picked.getAttribute('data-suggested') : null;
  var strip = doc.querySelector('#td-presets');
  var left = strip ? strip.scrollLeft : 0;
  tdRenderSuggestedPresets(doc);
  if (pickedId) {
    var again = doc.querySelector('#td-suggested-presets .td-preset[data-suggested="' + pickedId + '"]');
    if (again && typeof tdSetActive === 'function') tdSetActive(again, true);
  }
  var strip2 = doc.querySelector('#td-presets');
  if (strip2) { try { strip2.scrollLeft = left; } catch (_) { /* not scrollable */ } }
}

function _tdBindIdeasRefit() {
  if (_tdIdeasRefitBound) return;
  var store = (typeof tdStateStore !== 'undefined') ? tdStateStore : null;
  if (!store || typeof store.onChange !== 'function') return;
  _tdIdeasRefitBound = true;
  _tdIdeasRefitSeen = _tdIdeasDepartureStamp();
  store.onChange(function () {
    var stamp = _tdIdeasDepartureStamp();
    if (stamp === _tdIdeasRefitSeen) return;
    _tdIdeasRefitSeen = stamp;
    if (_tdIdeasRefitTimer) clearTimeout(_tdIdeasRefitTimer);
    // Debounced like the WHEN note: one re-render for a burst of edits, and the
    // row never rebuilds mid-keystroke.
    _tdIdeasRefitTimer = setTimeout(function () {
      _tdIdeasRefitTimer = null;
      _tdRefitSuggestedIdeasNow();
    }, 120);
  });
}

// ── The trip you just took, as the row's FIRST idea ──────────────────────────
//
// The row deals ideas for the NEXT trip, and the most likely next trip is the
// one you just did: same activity, same length, same distance, same crew. It
// used to open with an abstract shape every time, so a reader who had just
// walked a 7km day hike was offered "Relaxing Getaway" as if nothing had
// happened (user request 2026-11-23: the first idea could be the last trip's
// conditions, even if the trip was discarded).
//
// The record belongs to the DESIGNER, not to the trip log: a discarded trip
// never reaches `trip_dialed_pastLogs_cache`, and the conditions the user
// planned with are exactly what this chip has to repeat. It is written when a
// chip applies — the moment the planner knows a whole set of conditions — and it
// carries nothing beyond what the chip already shows.
//
// "New ideas" is the one press that retires it: the reader asked for something
// else, so the row deals fresh shapes instead of repeating their last trip, and
// remembering a new set of conditions brings it back.
var TD_LAST_TRIP_KEY = 'td_last_trip_conditions';
var TD_LAST_TRIP_HIDDEN_KEY = 'td_last_trip_idea_hidden';

// A coordinate is stored only when it IS one: a chip must never carry a string
// that later reads as "already placed".
function _tdNumOrNull(v) {
  var n = (typeof v === 'number') ? v : parseFloat(v);
  return (typeof n === 'number' && isFinite(n)) ? n : null;
}

function _tdLastTripStore() {
  try { return (typeof window !== 'undefined' && window.localStorage) ? window.localStorage : null; }
  catch (_) { return null; }
}

// The record is local to this browser but belongs to the account that ended the
// trip. Without an owner, a new account on the same browser inherited the
// previous user's "Last trip" chip even though it had never planned a trip.
function _tdCurrentUserId() {
  try {
    var ident = (typeof window !== 'undefined' && window.__userIdentity
      && typeof window.__userIdentity === 'object') ? window.__userIdentity : null;
    var id = ident ? (ident.id || ident.email || '') : '';
    return id ? String(id) : '';
  } catch (_) { return ''; }
}

globalThis.tdLastTripConditions = function tdLastTripConditions() {
  var ls = _tdLastTripStore();
  if (!ls) return null;
  try {
    var rec = JSON.parse(ls.getItem(TD_LAST_TRIP_KEY) || 'null');
    if (!rec || typeof rec !== 'object' || !rec.activity) return null;
    return rec;
  } catch (_) { return null; }
};

/**
 * The conditions of a TRIP, however the caller holds it — a live designer draft
 * or an archived log entry (whose planner facts sit under `missionParams`).
 *
 * One mapper, because the row's record is written from two endings (finished and
 * discarded) and read back from history: a second copy of this field list is
 * how the chip would come to describe one trip and apply another.
 */
function _tdTripConditionsOf(input) {
  var src = (input && typeof input === 'object') ? input : null;
  if (!src) return null;
  var mp = (src.missionParams && typeof src.missionParams === 'object') ? src.missionParams : {};
  var pick = function () {
    for (var i = 0; i < arguments.length; i++) {
      if (arguments[i] != null && arguments[i] !== '') return arguments[i];
    }
    return null;
  };
  var out = {
    activity: pick(src.activity, mp.activity),
    intensity: pick(src.intensity, mp.intensity),
    durationDays: pick(src.durationDays, src.tripDays, mp.durationDays, mp.tripDays,
      src.durationHours ? Number(src.durationHours) / 24 : null,
      mp.durationHours ? Number(mp.durationHours) / 24 : null, src.duration, mp.duration),
    distance: pick(src.distance, src.tripDistance, mp.distance, mp.tripDistance),
    crew: pick(src.crew, mp.crew),
    dest: pick(src.destination, src.dest, src.locationName, mp.destination, mp.dest, mp.locationName),
    destLat: pick(src.destinationLat, src.destLat, mp.destinationLat, mp.destLat),
    destLon: pick(src.destinationLon, src.destLon, mp.destinationLon, mp.destLon),
    origin: pick(src.origin, src.originName, mp.origin, mp.originName),
    originLat: pick(src.originLat, mp.originLat),
    originLon: pick(src.originLon, mp.originLon),
    routeId: pick(src.routeId, src.appliedRouteId, mp.routeId, mp.appliedRouteId),
    packWeight: pick(src.packWeight, src.baseWeight, mp.packWeight, mp.baseWeight),
    roundTrip: (typeof src.roundTrip === 'boolean') ? src.roundTrip
      : ((typeof mp.roundTrip === 'boolean') ? mp.roundTrip : undefined),
    tripName: pick(src.tripName, src.name, src.title, mp.tripName, mp.name, mp.title)
  };
  if (!out.activity) return null;   // a chip needs something to plan
  return out;
}

/**
 * Remember the trip that just ENDED — the row's "Last trip" (user request
 * 2026-12-04). Called by the Active Trip's finish and discard paths, which is
 * where a trip becomes the last one the user took; never by a suggestion press.
 */
globalThis.tdRememberTripFromDraft = function tdRememberTripFromDraft(input) {
  var c = _tdTripConditionsOf(input);
  if (!c) return false;
  return globalThis.tdRememberLastTripConditions(c);
};

/**
 * The newest COMPLETED trip in the history stores, as conditions, or null.
 *
 * The record above covers a trip that was DISCARDED (which never reaches the
 * log), while a finished trip has a richer, dated record in the history. Asking
 * both is what makes the chip "the last trip the user completed or discarded"
 * instead of "the last trip this device happened to write a record for".
 */
function _tdLastTripFromHistory() {
  var ls = _tdLastTripStore();
  if (!ls) return null;
  var keys = ['trip_dialed_pastLogs_cache', 'mission_history_logs'];
  var best = null;
  for (var i = 0; i < keys.length; i++) {
    var list = null;
    try {
      var raw = ls.getItem(keys[i]);
      list = raw ? JSON.parse(raw) : null;
    } catch (_) { list = null; }
    if (!Array.isArray(list)) continue;
    for (var j = 0; j < list.length; j++) {
      var c = _tdTripConditionsOf(list[j]);
      if (!c) continue;
      var at = Number(list[j] && (list[j].completedAt || list[j].timestamp || list[j].at)) || 0;
      c.at = at;
      if (!best || at > best.at) best = c;
    }
  }
  return best;
}

/**
 * The one record the row's first chip is built from: the newer of the ending
 * record and the newest finished trip in the history.
 */
globalThis.tdResolveLastTripConditions = function tdResolveLastTripConditions() {
  var finished = _tdLastTripFromHistory();
  var remembered = (typeof globalThis.tdLastTripConditions === 'function')
    ? globalThis.tdLastTripConditions() : null;
  if (remembered) {
    var uid = _tdCurrentUserId();
    if (uid) {
      var owner = remembered.ownerId ? String(remembered.ownerId) : '';
      if (owner) {
        if (owner !== uid) remembered = null;
      } else if (!finished) {
        // Legacy record from before owner tagging: do not hand it to an
        // account with no trip history of its own (a brand-new user).
        remembered = null;
      }
    }
  }
  if (!finished) return remembered;
  if (!remembered) return finished;
  return (Number(finished.at) > Number(remembered.at || 0)) ? finished : remembered;
};

globalThis.tdRememberLastTripConditions = function tdRememberLastTripConditions(c) {
  var ls = _tdLastTripStore();
  if (!ls || !c || typeof c !== 'object' || !c.activity) return false;
  try {
    var rec = {
      activity: String(c.activity),
      intensity: c.intensity ? String(c.intensity) : '',
      durationDays: Number(c.durationDays) || 0,
      distance: Number(c.distance) || 0,
      crew: c.crew ? String(c.crew) : 'solo',
      dest: c.dest ? String(c.dest) : '',
      origin: c.origin ? String(c.origin) : '',
      // WHERE the trip actually was, not just what it was called (user report
      // 2026-11-27: tapping the last-trip chip landed a destination 0.3 km from
      // the start). A name alone has to be RE-RESOLVED on the next chip press —
      // through a saved-route match or a forward geocode — and a trip whose
      // destination name is its own route/trip name resolves to whatever that
      // text geocodes to, not to the place the trip went. The coordinates and
      // the applied route's id are what make the chip deterministic.
      originLat: _tdNumOrNull(c.originLat),
      originLon: _tdNumOrNull(c.originLon),
      destLat: _tdNumOrNull(c.destLat),
      destLon: _tdNumOrNull(c.destLon),
      routeId: c.routeId ? String(c.routeId) : '',
      packWeight: Number(c.packWeight) || 0,
      roundTrip: (typeof c.roundTrip === 'boolean') ? c.roundTrip : undefined,
      tripName: c.tripName ? String(c.tripName) : '',
      at: Date.now()
    };
    var ownerId = _tdCurrentUserId();
    if (ownerId) rec.ownerId = ownerId;
    ls.setItem(TD_LAST_TRIP_KEY, JSON.stringify(rec));
    // A NEW set of conditions is a new idea: this one has not been dismissed.
    ls.removeItem(TD_LAST_TRIP_HIDDEN_KEY);
    return true;
  } catch (_) { return false; }
};

globalThis.tdHideLastTripSuggestion = function tdHideLastTripSuggestion() {
  var ls = _tdLastTripStore();
  if (!ls) return false;
  try { ls.setItem(TD_LAST_TRIP_HIDDEN_KEY, String(Date.now())); return true; }
  catch (_) { return false; }
};

function _tdLastTripSuggestionHidden() {
  var ls = _tdLastTripStore();
  if (!ls) return false;
  try { return ls.getItem(TD_LAST_TRIP_HIDDEN_KEY) != null; } catch (_) { return false; }
}

// The chip itself: the SAME vocabulary as every other chip in the row (activity ·
// duration · distance, real destination), marked `lastTrip` so the row labels it
// as the trip just taken rather than as a new idea.
function _tdLastTripChip(rec) {
  var t = function (k, fb) { return (typeof tdI18nText === 'function') ? tdI18nText(k, fb) : fb; };
  var days = Number(rec.durationDays) || 1;
  var km = Number(rec.distance) || 0;
  var desc = (typeof tdSuggestedChipDesc === 'function')
    ? tdSuggestedChipDesc(rec.activity, days, km, rec.roundTrip)
    : ((typeof tdFormatSuggestedDuration === 'function' ? tdFormatSuggestedDuration(days) : days + 'd') + ' \u00B7 ' + km + 'km');
  if (rec.dest) desc += ' \u00B7 ' + rec.dest;
  return {
    id: 'last-trip',
    lastTrip: true,
    icon: '\u21BA',
    name: t('designer.presets.lastTrip', 'Last trip'),
    desc: desc,
    activity: rec.activity,
    intensity: rec.intensity || '',
    durationDays: days,
    distance: km,
    crew: rec.crew || 'solo',
    dest: rec.dest || '',
    packWeight: Number(rec.packWeight) || 0,
    roundTrip: rec.roundTrip,
    tripName: rec.tripName || '',
    // The trip's own WHERE: carried so the press restores the points the last
    // trip used instead of resolving a name that may describe a whole area.
    originLat: _tdNumOrNull(rec.originLat),
    originLon: _tdNumOrNull(rec.originLon),
    destLat: _tdNumOrNull(rec.destLat),
    destLon: _tdNumOrNull(rec.destLon),
    routeId: rec.routeId ? String(rec.routeId) : ''
  };
}

globalThis.tdRenderSuggestedPresets = function tdRenderSuggestedPresets(canvasEl) {
  _tdBindIdeasRefit();
  if (!canvasEl) return;
  if (globalThis.tdApplyIdeasGate(canvasEl) === 'off') return;
  var container = canvasEl.querySelector('#td-suggested-presets');
  if (!container) return;
  // Clear previous chips.
  container.innerHTML = '';

  // Suggested trip presets — ONE archetype per canonical activity, so the
  // row can only ever offer a trip the user can actually take. The hike
  // trio (1d/3d/5d) keeps the shape richness for hikers; walk, run and
  // cycle each carry their own entry, because an activity with no
  // archetype is an activity the row cannot cover — and the old
  // "filter came up empty" fallback then re-offered the DISABLED hike and
  // walk chips (user report: the customization plugin was on, hike/walk
  // were switched off, and the row still suggested both under a fixed
  // label). Destinations are NEVER archetype placeholders (user request):
  // a chip only ever carries a REAL place (saved route / favourite) filled
  // below; with none available the destination stays empty and the form is
  // never pre-filled with a made-up location. Same rule as crew — presets
  // fill trip structure (activity/duration/distance), never fabricated data.
  // A COPY of the shared archetypes: this row personalizes every chip in place
  // (destination, tuned duration, crew), so it must never mutate the definition
  // the Surprise Me modal reads.
  // ONE product source: the Inspiration engine's enabled categories (user
  // decision 2026-11-10). The archetypes are NOT a fallback for "plugin on but
  // nothing enabled" — that configuration renders the note below. They survive
  // only where there is no gate to ask at all (`unknown`: a partial mount whose
  // shell has not defined globalIsPluginEnabled yet), which in the shipped app
  // is a first-paint window, not a configuration.
  var inspirationIdeas = _tdReadInspirationIdeas(_tdIdeasDeal);
  var suggestions;
  if (inspirationIdeas.length) suggestions = inspirationIdeas;
  else if (globalThis.tdIdeasGateState() === 'unknown') suggestions = tdSuggestionArchetypes().map(function (a) {
    return {
      id: a.id, icon: a.icon, name: a.name, desc: a.desc, activity: a.activity,
      durationDays: a.durationDays, crew: a.crew, distance: a.distance,
      packWeight: a.packWeight, tripName: a.tripName
    };
  });
  else suggestions = [];

  // Quick presets are activity-aware (user request): with the activities
  // customization plugin ON, chips whose activity the user has disabled
  // (activity_<Label> === 'false') are dropped, and a chip for the user's
  // custom activity is offered when one is defined. With the plugin OFF the
  // row is HIKING-ONLY (user request: "if activity customization plugin is
  // disabled, we can only show presets related to hiking activities") — the
  // walk/run/cycle archetypes are dropped because the app cannot express
  // those activities in that state; the rule lives in tdActivityAvailable,
  // which is why this filter needs no plugin branch of its own.
  //
  // There is deliberately NO "filter came up empty → restore the full set"
  // fallback: that is exactly how a disabled activity reappeared, because
  // the row is built from archetypes the user has switched off. If nothing
  // is available the row renders empty and hides (below); an empty row is
  // honest, an unavailable chip is not.
  // ONE enabled category is already a real idea (user decision 2026-11-10):
  // requiring two used to hand the row back to the archetype fallback, which
  // read as a different feature. Zero categories renders the note below.
  suggestions = suggestions.filter(function (s) {
    return tdActivityAvailable(s.activity);
  });
  // Read completed-trip history once: used for learned sub-activity ideas and
  // for later personalization/tuning.
  var history = tdReadTripHistory();

  // If the user has selected an activity in "What", generate ideas for it
  // (tailored shapes/themes) instead of only filtering mixed ideas down.
  var _selectedActivity = '';
  try {
    var _st = (typeof tdGetState === 'function') ? tdGetState() : null;
    _selectedActivity = (_st && _st.activity) ? String(_st.activity) : '';
  } catch (_) {}

  if (_selectedActivity && tdActivityAvailable(_selectedActivity)) {
    if (_selectedActivity === 'custom') {
      var customDef = tdLoadCustomActivity();
      var customName = (customDef && (customDef.name || '').trim()) || 'Custom Activity';
      suggestions = [{
        id: 'custom-activity', icon: '✏️', name: customName,
        desc: customName + ' · 2d · 8km', activity: 'custom',
        durationDays: 2, crew: 'solo',
        distance: 8, packWeight: 5, tripName: customName
      }];
    } else {
      suggestions = _tdGenerateActivityIdeas(_selectedActivity, _tdIdeasDeal, inspirationIdeas, tdSuggestionArchetypes(), history);
    }
  } else {
    if (tdActivityAvailable('custom')) {
      var customDef2 = tdLoadCustomActivity();
      var customName2 = (customDef2 && (customDef2.name || '').trim()) || 'Custom Activity';
      suggestions.push({
        id: 'custom-activity', icon: '✏️', name: customName2,
        desc: customName2 + ' · 2d · 8km', activity: 'custom',
        durationDays: 2, crew: 'solo',
        distance: 8, packWeight: 5, tripName: customName2
      });
    }
  }

  // Nothing available (every activity switched off): hide the row entirely
  // rather than resurrecting an unavailable chip.
  // AN EMPTY ROW MUST SAY WHY (user report 2026-11-10: the row "doesn't tell
  // you if there is not a suggested destination"). It used to vanish without a
  // word, which reads as a broken feature. Now it states the reason and offers
  // the surface that can actually answer it — the Inspiration ideas engine —
  // instead of resurrecting a chip for an activity the user switched off.
  if (suggestions.length === 0) {
    var emptySep = canvasEl.querySelector('#td-suggested-sep');
    if (emptySep) emptySep.style.display = '';
    container.style.display = '';
    _tdAppendIdeasNote(container, 'designer.presets.noneAvailable',
      'No ideas for your active activities');
    _tdAppendIdeasActions(container, canvasEl, false);
    return;
  }

  // Relevance order (user request): the user's most-used activities come
  // first, weighted by trip-count frequency from trip history — the more often
  // an activity has been taken, the higher its chips sit. Within one activity
  // the archetype order is kept (challenge → scenic → expedition), and every
  // zero-history activity keeps its place after the weighted ones — so with no
  // history the row is exactly the archetype order it always was.
  var actCounts = (history && history.activityCounts) ? history.activityCounts : null;
  var archetypeOrder = {};
  for (var ao = 0; ao < suggestions.length; ao++) archetypeOrder[suggestions[ao].id] = ao;
  function _suggCount(s) {
    return (actCounts && typeof actCounts[s.activity] === 'number') ? actCounts[s.activity] : 0;
  }
  var favActivity = (history && history.topActivity) || '';
  suggestions.sort(function (a, b) {
    var byFreq = _suggCount(b) - _suggCount(a);
    if (byFreq !== 0) return byFreq;
    // Equal frequency: the user's own top activity leads, then the order the
    // archetypes were authored in.
    var aFav = (favActivity && a.activity === favActivity) ? 0 : 1;
    var bFav = (favActivity && b.activity === favActivity) ? 0 : 1;
    if (aFav !== bFav) return aFav - bFav;
    return archetypeOrder[a.id] - archetypeOrder[b.id];
  });
  // Per-activity cap (user request): one activity must not fill the whole row,
  // so an activity trip history has actually weighted keeps at most 2 chips in
  // the row's leading block — its remaining chips are DEMOTED to the end rather
  // than dropped, so no shape (a 5-day expedition, say) is ever lost. The cap is
  // deliberately not applied to a row holding a single activity (the plugin-off
  // hiking-only row keeps every hike archetype) nor to an activity with no trip
  // history (the unweighted default row is untouched).
  var rowActivities = {};
  for (var ra = 0; ra < suggestions.length; ra++) rowActivities[suggestions[ra].activity] = true;
  if (Object.keys(rowActivities).length > 1) {
    var leading = [];
    var demoted = [];
    var perActivity = {};
    for (var rc = 0; rc < suggestions.length; rc++) {
      var rowChip = suggestions[rc];
      var used = perActivity[rowChip.activity] || 0;
      if (used >= 2 && _suggCount(rowChip) > 0) { demoted.push(rowChip); continue; }
      perActivity[rowChip.activity] = used + 1;
      leading.push(rowChip);
    }
    suggestions = leading.concat(demoted);
  }

  // Personalize the chips with the user's saved context (user request): every
  // destination comes from the ONE stored-place pool (saved routes → favourite
  // places → discovered places); durations are nudged toward the user's average
  // trip length and the distance follows the archetype's own per-day pace; the
  // user's common crew replaces the hardcoded crews; and each description is
  // regenerated from the values that actually land on the chip. With no
  // history, routes, favourites or discoveries every chip renders exactly as
  // before — the pool simply has nothing to offer.
  // A re-deal must not read as "nothing happened": rotating the PLACES alone
  // left the same six shape titles in the same order, so the row looked
  // unchanged unless the reader compared every caption. The deal rotates the
  // shapes too, so each press leads with a different trip (user report
  // 2026-11-10: "if I click on new ideas it doesn't seem to work").
  if (_tdIdeasDeal && suggestions.length > 1) {
    var _shapeRot = _tdIdeasDeal % suggestions.length;
    suggestions = suggestions.slice(_shapeRot).concat(suggestions.slice(0, _shapeRot));
  }

  var destPool = tdReadSuggestionDestinationPool();
  // A re-deal (the row's 🔄) rotates the place pool, so the SAME shapes are
  // dressed with the NEXT places: a different idea, not a different
  // generator. One press moves every chip, so the row always visibly changes.
  if (_tdIdeasDeal && destPool.length > 1) {
    var _dealRot = _tdIdeasDeal % destPool.length;
    destPool = destPool.slice(_dealRot).concat(destPool.slice(0, _dealRot));
  }
  var personalCrew = (history && history.topCrew && history.topCrew !== 'solo') ? history.topCrew : null;
  // A home base alone is ONE place but six ideas: it dresses all of them as
  // local trips from home, because leaving five chips asking for a place the
  // reader has already set is what made the row read as broken (user report
  // 2026-11-13). Saved places still deal one per chip, below.
  var homePick = (destPool.length === 1 && destPool[0] && destPool[0].home) ? destPool[0] : null;
  for (var si = 0; si < suggestions.length; si++) {
    var sug = suggestions[si];
    // Exhaust the pool in order (never repeat a destination in one row);
    // chips past the pool carry NO destination — never an archetype
    // placeholder (user request: no fake destinations in suggested presets).
    var destPick = destPool[si] || homePick;
    sug.dest = destPick ? destPick.name : '';
    sug.destDistance = destPick ? destPick.distance : 0;
    // The place's THEME (inspiration's own tag for it). A chip that carries a
    // place also carries what that place is FOR, so the row reads as ideas and
    // not as a row of identical shapes (user request 2026-11-10).
    // The engine's own badge leads the caption when the place has no theme of
    // its own: an idea chip should read as the idea, not only as a shape.
    // …but a place TYPE is not a theme: a saved place often carries
    // `category: 'Location'`, which used to overwrite the idea's own badge on
    // every chip in the row ("Theme: Location" on all six). Generic type words
    // are ignored here, so the chip states what the idea is for.
    var _pickTheme = (destPick && destPick.theme) || '';
    var _pickThemeGeneric = typeof globalThis.tdPlaceThemeIsGeneric === 'function'
      ? globalThis.tdPlaceThemeIsGeneric(_pickTheme)
      : /^(location|place|places|other|my location|ubicación|ubicacion|lugar|lugares|otro|otros)$/i.test(String(_pickTheme).trim());
    sug.theme = (!_pickThemeGeneric && _pickTheme) ? _pickTheme : (sug.badge || '');
    if (typeof _tdLocalizePresetTemplateText === 'function') {
      var _locTheme = _tdLocalizePresetTemplateText('', sug.theme || '');
      sug.theme = _locTheme.theme || sug.theme;
      var _locName = _tdLocalizePresetTemplateText(sug.name || '', '');
      if (_locName.name && sug.name) sug.name = _locName.name;
      if (!sug.tripNameFromCategory && _locName.name) sug.tripName = _locName.name;
    }
    tdTuneSuggestionShape(sug, history);
    if (personalCrew) sug.crew = personalCrew;
    if (sug.activity === 'custom') {
      // The chip's TITLE is already the user's activity name, so the
      // description states only the shape — repeating the name read as
      // duplicated data (user report).
      var _cdur = (typeof tdFormatSuggestedDuration === 'function')
        ? tdFormatSuggestedDuration(sug.durationDays)
        : (sug.durationDays + 'd');
      sug.desc = _cdur + ' · ' + sug.distance + 'km';
    } else {
      sug.desc = tdSuggestedChipDesc(sug.activity, sug.durationDays, sug.distance, sug.roundTrip);
    }
    // The place rides ON the chip too (user request: a chip should carry theme
    // and place, not just shape). Theme first — it is the part that makes a
    // shape an idea — then the shape, then the place it is dressed with.
    // Skip generic/empty themes like "Other".
    // Skip a theme that merely repeats the chip's own name (the Inspiration
    // row names the chip after its theme now), and the generic "Other".
    var themeLc = String(sug.theme || '').trim().toLowerCase();
    var nameLc = String(sug.name || '').trim().toLowerCase();
    var themeToShow = (sug.theme && !/^(location|place|places|other|my location|ubicación|ubicacion|lugar|lugares|otro|otros)$/i.test(themeLc) && themeLc !== nameLc) ? sug.theme : '';
    if (sug.dest) {
      sug.desc = (themeToShow ? themeToShow + ' · ' : '') + sug.desc + ' · ' + sug.dest;
    } else if (themeToShow) {
      sug.desc = themeToShow + ' · ' + sug.desc;
    }
    // A chip with no destination is a SHAPE, not an idea: say so on the chip
    // itself, not only in its popover (user report 2026-11-10).
    if (!sug.dest) {
      sug.desc += ' \u00B7 ' + ((typeof tdI18nText === 'function')
        ? tdI18nText('designer.presets.pickPlace', 'pick a place') : 'pick a place');
    }
  }

  // Get home origin for suggested trips.
  var userLoc = tdGetAvailableUserLocation();
  var homeOrigin = 'My Location';
  if (userLoc) {
    homeOrigin = userLoc.locationName || userLoc.name || 'My Location';
  }

  // The row's verbs TRAIL the ideas (user request 2026-11-10: "place the More
  // ideas to the right"): chips first, then 🔄 New ideas, then 💡 More ideas.
  // They are appended after the chip loop, at the tail of this function.

  // THE FIRST IDEA IS THE TRIP YOU JUST TOOK (user request 2026-11-23). It is
  // PREPENDED after the personalization pass because it carries its OWN
  // conditions — the row's place and shape dressing must not rewrite them — and
  // it is the one chip a re-deal RETIRES: "New ideas" is the reader asking for
  // something else.
  if (_tdIdeasDeal === 0 && !_tdLastTripSuggestionHidden()) {
    // …and it is the last trip the user FINISHED or DISCARDED, never the last
    // idea they tapped (user request 2026-12-04). The resolver asks both sources
    // and states the newer one.
    var _lastTripRec = (typeof tdResolveLastTripConditions === 'function')
      ? tdResolveLastTripConditions()
      : ((typeof tdLastTripConditions === 'function') ? tdLastTripConditions() : null);
    if (_lastTripRec) suggestions = [_tdLastTripChip(_lastTripRec)].concat(suggestions);
  }

  // Build and append each suggestion chip.
  for (var i = 0; i < suggestions.length; i++) {
    var s = suggestions[i];
    // Chip copy is a starting-point NAME, not data: translate the archetype
    // A chip's numbers are what the click applies, so the chip itself must be a
    // trip the route check can hold (user request 2026-11-18: "make sure all the
    // suggested ideas and its parametres won't make the trip unfeseable"). The
    // fit keeps the idea's duration and caps its distance; a fitting idea comes
    // back untouched.
    if (typeof tdFitSuggestedIdea === 'function') {
      try { s = tdFitSuggestedIdea(s); } catch (_) { /* the idea stands as authored */ }
    }
    // title (a Spanish row used to render six English trip titles). The trip
    // name is NOT pinned to it any more — the trip's own naming rule below
    // generates it from activity + destination.
    if (s.activity !== 'custom') {
      s.name = tdResolveBadgeText(s.ideaKey || ('designer.preset.suggest.' + s.id), s.name);
      // An idea that already carries the trip name keeps it (the Inspiration
      // row names the trip after the CATEGORY while the chip name is the
      // theme); archetypes name the trip after themselves.
      if (!s.tripNameFromCategory) s.tripName = s.name;
    }
    var _effortKey = (s && (s.intensity || (typeof tdIntensityFor === 'function' ? tdIntensityFor(s.activity) : ''))) || '';
    var _effDays = (s && typeof s.durationDays === 'number') ? s.durationDays : 1;
    var _effort = 'moderate';
    if (_effortKey === 'veryHigh' || _effortKey === 'high' || _effDays >= 3) _effort = 'hard';
    else if ((_effortKey === 'low' || _effortKey === '') && _effDays <= 1) _effort = 'easy';
    else if (_effortKey === 'mod' || _effDays > 1) _effort = 'moderate';

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'td-preset td-suggested-preset td-suggested-effort-' + _effort;
    btn.setAttribute('data-suggested', s.id);
    btn.setAttribute('data-effort', _effort);
    btn.setAttribute('data-duration-days', String(_effDays));

    // User request: info popover on each quick preset chip so the user
    // sees destination, distance, duration, activity, crew + the trip name
    // it will generate before picking. The data-attribute-driven popover
    // (tdWirePresetPopovers) renders it as icon rows; no native title —
    // the browser tooltip would duplicate it without icons or line breaks.
    var _tPop = function (k, fb) { return (typeof tdI18nText === 'function') ? tdI18nText(k, fb) : fb; };
    var infoLines = [];
    if (s.tripName) infoLines.push(_tdPresetInfoLabel('designer.preset.info.trip', 'Trip') + ': ' + s.tripName);
    if (s.theme) infoLines.push(_tdPresetInfoLabel('designer.preset.info.theme', 'Theme') + ': ' + s.theme);
    if (s.dest) infoLines.push(_tdPresetInfoLabel('designer.preset.info.destination', 'Destination') + ': ' + s.dest);
    else infoLines.push(_tdPresetInfoLabel('designer.preset.info.destination', 'Destination') + ': ' + _tPop('designer.preset.info.pickOnMap', '(pick on map)'));
    // The activity line names the activity the way the chip's own
    // description does — 'Cycle', not the stored 'cycle' — and a custom
    // activity keeps the user's name instead of collapsing to 'Custom'.
    var activityText = (s.activity === 'custom')
      ? (s.name || tdResolveBadgeText('designer.what.activity.custom', 'Custom'))
      : tdActivityLabelI18n(s.activity);
    infoLines.push(_tdPresetInfoLabel('designer.preset.info.activity', 'Activity') + ': ' + activityText);
    var _durInfo = (typeof tdFormatSuggestedDuration === 'function')
      ? tdFormatSuggestedDuration(s.durationDays)
      : (s.durationDays + 'd');
    infoLines.push(_tdPresetInfoLabel('designer.preset.info.duration', 'Duration') + ': ' + _durInfo);
    // The distance line states the SHAPE too: "100km · One way" and
    // "200km · Round trip" are different recommendations, and the number alone
    // left the reader to guess whether the way back was included.
    var _shapeWord = (typeof s.roundTrip === 'boolean')
      ? ' · ' + (s.roundTrip
        ? _tPop('designer.where.shape.roundTrip', 'Round trip')
        : _tPop('designer.where.shape.oneWay', 'One way'))
      : '';
    // Same reading as the chip caption (tdFormatDistanceKm): the popover must
    // not print the float the caption just rounded (user report 2026-11-27).
    var _kmText = (typeof tdFormatDistanceKm === 'function')
      ? tdFormatDistanceKm(s.distance)
      : String(s.distance);
    infoLines.push(_tdPresetInfoLabel('designer.preset.info.distance', 'Distance') + ': ' + _kmText + 'km' + _shapeWord);
    var crewText = _tdPresetCrewText(s.crew);
    if (crewText) infoLines.push(_tdPresetInfoLabel('designer.preset.info.crew', 'Crew') + ': ' + crewText);
    if (s.packWeight) infoLines.push(_tdPresetInfoLabel('designer.preset.info.pack', 'Pack') + ': ~' + s.packWeight + 'kg');
    // NOTE: join('\\n') produces LITERAL backslash-n (matches the static
    // chips' data-preset-info attributes). The popover splitter handles
    // both literal backslash-n and real newlines (tdRenderPresetInfoRows).
    var infoText = infoLines.join('\\n');
    btn.setAttribute('data-preset-info', infoText);
    btn.setAttribute('aria-describedby', 'td-preset-popover');

  var iconSpan = document.createElement('span');
  iconSpan.className = 'pi';
  iconSpan.setAttribute('aria-hidden', 'true');
  iconSpan.innerHTML = _tdPresetIconSvg(s.icon);
  btn.appendChild(iconSpan);

  var nameSpan = document.createElement('span');
  nameSpan.className = 'pn';
  nameSpan.textContent = s.name;
  btn.appendChild(nameSpan);

  var descSpan = document.createElement('span');
    descSpan.className = 'pd';
    descSpan.textContent = s.desc;
    btn.appendChild(descSpan);

    // Click handler: apply the suggested preset directly to the form.
    // Capture btn in the closure so each handler references its own button.
    btn.addEventListener('click', (function (suggest, homeOrigin, btnRef) {
      return function () {
        // Collapsed banner = no picking (same guard as the main presets).
        var banner = canvasEl.querySelector('#td-presets-banner');
        if (banner && banner.classList && banner.classList.contains('collapsed')) return;
        // Deactivate the currently active main preset button.
        var allPresets = canvasEl.querySelectorAll('#td-presets .td-preset[data-preset]');
        for (var p = 0; p < allPresets.length; p++) {
          allPresets[p].setAttribute('aria-pressed', 'false');
          allPresets[p].classList.remove('active');
        }

        // Activate the clicked suggestion chip, deactivate others.
        var allSuggested = canvasEl.querySelectorAll('#td-suggested-presets .td-preset');
        for (var ps = 0; ps < allSuggested.length; ps++) {
          tdSetActive(allSuggested[ps], false);
        }
        tdSetActive(btnRef, true);

        var state = tdGetState();
        // An explicit pick ends Reset's blank-slate suppression. The trip NAME
        // is still the naming rule's decision (activity + destination), made
        // below once the destination is placed.
        globalThis.tdAutoNameDisabled = false;
        state.activity = suggest.activity;
        // Intensity follows the CANONICAL mapping — the same rule the
        // activity picker applies (what.mjs) and the Conditions summary
        // reads (tdIntensityFor in renderers.mjs). A quick preset carries no
        // grade, and without this the pick left state.intensity at its blank
        // mount value (mount.mjs), so the deployed draft stored '' and the
        // hero's ⚡ grade badge on the Active Trip + Dashboard (both reading
        // draft.intensity RAW) stayed permanently hidden — an empty chip in
        // the activity · intensity · distance pill — while every other
        // surface (heat/cold ladders, hydration, route multipliers) graded
        // the trip from its activity anyway.
        state.intensity = suggest.intensity
          || ((typeof tdIntensityFor === 'function') ? tdIntensityFor(state) : '');
        // Destination is applied below — the origin pill is filled FIRST,
        // and the destination only when it's a real place (never an
        // auto-generated waypoint label like "Waypoint 1 → Waypoint 2").
        state.durationDays = suggest.durationDays;
        // The chip's crew is a MODE or a personal id CSV from trip history;
        // resolve it against the live roster (last trip's crew → leader) so a
        // prefilled Who always has somebody selected (see
        // tdResolveCrewForPrefill).
        state.crew = (typeof tdResolveCrewForPrefill === 'function')
          ? tdResolveCrewForPrefill(suggest.crew)
          : suggest.crew;
        state.distance = suggest.distance;
        state.packWeight = suggest.packWeight || 0;
        // The chip states its own SHAPE when a measured place decided it: a
        // loop that comes back, or a point-to-point trip. `undefined` (no
        // measured destination) leaves the form's own default alone.
        if (typeof suggest.roundTrip === 'boolean') state.roundTrip = suggest.roundTrip;

        // THE NEXT ROW'S FIRST IDEA (user request 2026-11-23): the conditions
        // the reader just planned with are the most likely next trip, and they
        // outlive the trip being discarded because this record is the
        // designer's, not the trip log's. It is written at the END of this
        // handler, once the WHERE has been resolved (route applied, or points
        // restored/placed): the record's job is to reproduce the trip, so it
        // must describe the trip as it ended up, not as the chip proposed it.

        // Set destination pill — only when the suggestion carries a REAL
        // destination (never an auto-generated waypoint label). Otherwise
        // the pill stays at its optional empty state and the destination
        // stays unset, so the trip preview can't claim "to Waypoint 1 → …".
        var realDest = (!tdIsJunkWaypointName(suggest.dest) && String(suggest.dest || '').trim())
          ? suggest.dest
          : '';
        // If the suggestion names a saved route, load that route so the trip gets
        // the route's real geometry/waypoints/distance (not a home→endpoint line).
        // The LAST-TRIP chip also carries the id of the route it was planned
        // with: an id survives a rename, so the trip comes back as the route it
        // was instead of a name lookup that can miss (user report 2026-11-27).
        var _suggestedRoute = null;
        if (realDest || (suggest.lastTrip && suggest.routeId)) {
          var _readRoutes = (typeof tdReadSavedRoutesFresh === 'function')
            ? tdReadSavedRoutesFresh
            : ((typeof tdReadSavedRoutes === 'function') ? tdReadSavedRoutes : null);
          if (_readRoutes) {
            try {
              var _lowerDest = String(realDest || '').trim().toLowerCase();
              var _allRoutes = _readRoutes() || [];
              if (suggest.lastTrip && suggest.routeId) {
                for (var _id = 0; _id < _allRoutes.length; _id++) {
                  var _byId = _allRoutes[_id];
                  if (_byId && String(_byId.id || '') === String(suggest.routeId)) { _suggestedRoute = _byId; break; }
                }
              }
              for (var _ri = 0; !_suggestedRoute && _ri < _allRoutes.length; _ri++) {
                var _rr = _allRoutes[_ri];
                if (_rr && _lowerDest && String(_rr.name || '').trim().toLowerCase() === _lowerDest) { _suggestedRoute = _rr; break; }
              }
            } catch (_) { _suggestedRoute = null; }
          }
        }
        var _routeApplied = false;
        var _appliedRouteId = '';
        if (_suggestedRoute && typeof tdApplyRoute === 'function') {
          try {
            tdApplyRoute(canvasEl, _suggestedRoute);
            _routeApplied = !!(canvasEl && canvasEl._tdRoute);
            if (_routeApplied) _appliedRouteId = String(_suggestedRoute.id || '');
          } catch (_) { _routeApplied = false; }
        }

        // Attempt to fill origin from user's home location (only when no route was
        // loaded — a loaded route owns its chain). A remembered trip answers with
        // the START IT ACTUALLY USED: a trip that began at a trailhead must not
        // come back beginning at home.
        var _originName = (suggest.lastTrip === true && suggest.origin) ? suggest.origin : homeOrigin;
        if (!_routeApplied && _originName && _originName !== 'My Location') {
          state.origin = _originName;
          var originPill = canvasEl.querySelector('#td-pill-origin-text');
          if (originPill) originPill.textContent = _originName;
          var originInput = canvasEl.querySelector('#td-origin');
          if (originInput) originInput.value = _originName;
        }

        // A LOADED ROUTE TAKES THE ACTIVITY OVER, and it does so above this
        // point (map.mjs `tdApplyRoute` fills the route-derived fields —
        // activity included — for a library route). The chip's own activity was
        // written BEFORE that, so a saved route tagged `cycle` turned a Walk
        // idea into a Cycle trip while the radio grid below was painted from
        // the CHIP's value: the grid showed Walk and the Trip Summary showed
        // "Cycle · High" (user report 2026-11-26). The chip is the answer the
        // user just picked — its popover named that activity — so it is
        // re-asserted after the route, and the grid is painted from the LIVE
        // state so no later writer can desync the two surfaces again.
        state.activity = suggest.activity;
        state.intensity = suggest.intensity
          || ((typeof tdIntensityFor === 'function') ? tdIntensityFor(state) : '');

        // Set activity UI.
        var actBtns = canvasEl.querySelectorAll('#td-activity-grid .td-activity-opt');
        for (var a = 0; a < actBtns.length; a++) {
          var isMatch = actBtns[a].getAttribute('data-activity') === state.activity;
          actBtns[a].setAttribute('aria-checked', isMatch ? 'true' : 'false');
          actBtns[a].classList.toggle('active', isMatch);
        }

        if (_routeApplied) {
          // Route owns the chain; re-apply preset shape (route load doesn't own it)
          // and sync the WHERE UI.
          if (typeof suggest.roundTrip === 'boolean') state.roundTrip = suggest.roundTrip;
          if (typeof tdRenderLocationPills === 'function') {
            try { tdRenderLocationPills(canvasEl, state); } catch (_) { /* best-effort */ }
          }
          if (typeof tdSyncRouteShapeUi === 'function') {
            try { tdSyncRouteShapeUi(canvasEl, state); } catch (_) { /* best-effort */ }
          }
        } else {
          state.destination = realDest;
          // THE LAST TRIP'S OWN POINTS (user report 2026-11-27: the chip landed a
          // destination 0.3 km from the start). A remembered trip puts its
          // coordinates back, so the chip restores where it went instead of
          // geocoding a name that may describe a whole area — the route panel
          // then shows the same distance and shape the trip had. Names that
          // were never placed still fall through to the placement seam below.
          if (suggest.lastTrip === true) {
            if (typeof suggest.destLat === 'number' && isFinite(suggest.destLat)
                && typeof suggest.destLon === 'number' && isFinite(suggest.destLon)) {
              state.destinationLat = suggest.destLat;
              state.destinationLon = suggest.destLon;
            }
            if (typeof suggest.originLat === 'number' && isFinite(suggest.originLat)
                && typeof suggest.originLon === 'number' && isFinite(suggest.originLon)) {
              state.originLat = suggest.originLat;
              state.originLon = suggest.originLon;
            }
          }
          var destPill = canvasEl.querySelector('#td-pill-dest-text');
          if (destPill && realDest) destPill.textContent = realDest;
          var destInput = canvasEl.querySelector('#td-dest');
          if (destInput) destInput.value = realDest;
          // A suggestion's destination is a NAME — it comes from a saved route's
          // or a favourite place's name — so on its own it has no position, and a
          // point with no coordinates is a point the trip chain drops: the map
          // preview drew a lone origin pin, the distance strip had nothing to
          // measure, and the route CREATE TRIP saved carried an endpoint that
          // could never be placed. Ask the placement seam for it here, where the
          // label lands (a saved route with that name answers immediately, else
          // the canonical forward-geocode; a name that resolves to nothing simply
          // stays as the user sees it).
          if (realDest && typeof tdPlaceNamedTripPoints === 'function') {
            try { tdPlaceNamedTripPoints(canvasEl, state); } catch (_) { /* best-effort */ }
          }
          // Repaint the WHERE chain through its ONE renderer (user report: after
          // picking a suggestion the destination pill "becomes non editable",
          // and the estimated distance is missing). Writing the pill's TEXT by
          // hand below was not enough: `.filled` is what reveals the pencil and
          // the clear control, only the renderer drops the empty-state i18n
          // hook, and only the renderer refreshes the straight-line distance +
          // the route actions. When the name could not be placed synchronously
          // (tdPlaceNamedTripPoints answers later, or never for an unresolvable
          // name) nothing repainted, so the pill kept the empty-state class on
          // top of a real place name and the distance stayed hidden.
          if (typeof tdRenderLocationPills === 'function') {
            try { tdRenderLocationPills(canvasEl, state); } catch (_) { /* best-effort */ }
          } else if (typeof suggest.roundTrip === 'boolean' && typeof tdSyncRouteShapeUi === 'function') {
            // Fallback for a partial mount without the pills renderer: the shape
            // control only renders with a destination, so it is synced AFTER the
            // pill lands — otherwise the chip's round-trip decision would be
            // stored on state while the Where section still shows "One way".
            try { tdSyncRouteShapeUi(canvasEl, state); } catch (_) { /* best-effort */ }
          }
        }

        // Name from the trip's OWN activity + destination (the ONE naming
        // rule). Pinning the chip's label made a real destination invisible in
        // the name and shipped an English title into a Spanish trip; the chip
        // label remains only as the fallback for a trip with nothing to name.
        state.tripName = '';
        if (typeof tdAutoGenerateTripName === 'function') {
          try { tdAutoGenerateTripName(canvasEl, state); } catch (_) { /* naming is best-effort */ }
        }
        if (!state.tripName) state.tripName = suggest.tripName || '';

        // APPLYING AN IDEA IS NOT A TRIP TAKEN, so nothing is remembered here
        // (user request 2026-12-04: "last trip should be the last trip the user
        // either completed or discarded"). This press used to write the row's
        // "Last trip" record, so the chip repeated whichever suggestion was
        // tapped last — a walk the user never left the house for — and a trip
        // they actually finished never reached it. The record is written where a
        // trip ENDS instead (`tdRememberTripFromDraft`, called by the Active
        // Trip's finish and discard paths).

        // Set duration.
        if (typeof tdSetDuration === 'function') {
          tdSetDuration(canvasEl, suggest.durationDays);
        }

        // Set a smart start date for the preset (user request): day trip →
        // today at sunrise; weekend → Saturday at sunrise (or NOW on the
        // weekend); 3-day → Friday; 5-day → Monday.
        state.startSource = '';
        state.startDate = tdStartISOForPreset(suggest.durationDays);
        if (typeof tdRefreshWhenSummary === 'function') tdRefreshWhenSummary(canvasEl);

        // Set crew. The selection is already resolved on state above; this
        // render is the avatar row reflecting it (the second argument used to
        // be `suggest.crew`, which the render never read — it only takes
        // {noAutoSeed}).
        if (typeof tdRenderCrewMembers === 'function') {
          tdRenderCrewMembers(canvasEl);
        }

        // Set trip name and distance in the details section.
        var nameInput = canvasEl.querySelector('#td-trip-name');
        if (nameInput) nameInput.value = state.tripName || '';
        tdSetDistanceValue(canvasEl, suggest.distance || 0);

        // Set weather source to live.
        state.forecastSource = 'live';

        // Refresh completion and inspector. Suppress the amber flash — a
        // suggested-trip pick is prefilling, not a manual edit.
        globalThis.tdSuppressFlash = true;
        if (typeof tdRefreshCompletion === 'function') {
          tdRefreshCompletion(canvasEl, state);
        }
        globalThis.tdSuppressFlash = false;
        if (typeof tdScheduleInspectorRefresh === 'function') {
          tdScheduleInspectorRefresh(canvasEl);
        }
        // Preset-first: a suggested trip is a starting point — the values
        // land in state + the Trip Summary card. EVERY form section opens
        // (user request: after picking a trip idea the Where / What / Who /
        // When sections must be expanded, not left as a collapsed roadmap),
        // and any still-missing required ones keep the amber attention
        // highlight so the user knows exactly what to fill next (A1). The
        // presets banner steps aside (collapses) to give the form room.
        tdSetStartingPoint(canvasEl, true, {
          expand: TD_FORM_SECTION_IDS.slice(),
          attention: true
        });
        tdRevealMissingRequired(canvasEl, tdGetState());
        tdSetPresetsBanner(canvasEl, true);

        // Inline picked-preset label (replaces the confirmation toast,
        // which floated over the sticky CREATE TRIP bar).
        tdShowPickedPreset(canvasEl, suggest.name);
      };
    })(s, homeOrigin, btn));

    container.appendChild(btn);
  }


  // No saved place to build an idea on: the chips above are shapes, and the
  // row says so once (user report 2026-11-10) instead of leaving the reader to
  // guess why none of them carries a destination.
  if (destPool.length === 0) {
    _tdAppendIdeasNote(container, 'designer.presets.noPlaces',
      'Ideas start from a place you save');
  }

  // The verbs come last, and in this order: a re-deal of the ideas already on
  // screen, then the way out to the ideas engine. The re-deal is offered only
  // when the pool holds another place to deal (one place would redraw the
  // identical row).
  _tdAppendIdeasActions(container, canvasEl, destPool.length > 1);

  // Show the suggested separator. THIS function is its one owner: the empty
  // branch above hides it and this line shows it, so the rule always follows
  // the row it separates. (A second writer used to hide it unconditionally —
  // it queried a selector no chip carried, so the rule disappeared on every
  // plugin sync while the row it belongs to stayed put.)
  var sep = canvasEl.querySelector('#td-suggested-sep');
  if (sep) sep.style.display = '';

  // Show the suggested container.
  container.style.display = '';
};

globalThis.tdStartISOForPreset = function tdStartISOForPreset(durationDays) {
  var now = new Date();
  var day = now.getDay(); // 0 Sun .. 6 Sat
  var minDate = new Date(now.getTime() + 5 * 60 * 1000);

  // Days to add to reach the target weekday (0 = today).
  var targetDay;
  if (typeof durationDays !== 'number' || durationDays <= 0) {
    return tdStartISOForSegment('now');
  } else if (durationDays <= 1) {
    targetDay = day; // day trip: today
  } else if (durationDays <= 2) {
    // Weekend trip: if it's already the weekend, start right now.
    if (day === 6 || day === 0) return tdStartISOForSegment('now');
    targetDay = 6; // Saturday
  } else if (durationDays <= 3) {
    targetDay = 5; // Friday (long weekend)
  } else {
    targetDay = 1; // Monday (expedition)
  }

  var add = (targetDay - day + 7) % 7;
  var target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + add);
  var sun = tdComputeSunTimes(target);
  var sunrise = new Date(target.getFullYear(), target.getMonth(), target.getDate(),
    Math.floor(sun.sunrise / 60), sun.sunrise % 60, 0, 0);
  return tdFormatDateToISO(sunrise < minDate ? minDate : sunrise);
};

globalThis.tdApplyPreset = function tdApplyPreset(canvasEl, presetId) {
  var preset = PRESETS[presetId];
  var state = tdGetState();

  if (presetId === 'custom' || !preset) {
    // CUSTOM IS A MODE, NOT A WIPE. The click flow (wiring.mjs) opens every
    // section for manual control — tdSetStartingPoint + the banner collapse —
    // and this function writes NO form data, so values an earlier pick filled
    // in stay exactly as they were. That is deliberate: clearing the form on a
    // single chip press would be an unconfirmed destructive action, and Reset
    // (two steps, in the sticky bar) is the one that clears. The chip's own
    // copy states the mode for the same reason — "Build from scratch"
    // promised a blank form this chip does not produce, which read as a
    // contradiction to anyone who had already picked a suggested trip.
    return;
  }
  // A real preset pick is a fresh starting point → auto-naming may resume
  // (Reset's blank-slate suppression ends with an explicit choice).
  globalThis.tdAutoNameDisabled = false;

  // Activity radio.
  var activityOpts = canvasEl.querySelectorAll('#td-activity-grid .td-activity-opt');
  for (var i = 0; i < activityOpts.length; i++) {
    activityOpts[i].setAttribute('aria-checked', 'false');
    if (activityOpts[i].getAttribute('data-activity') === preset.activity) {
      activityOpts[i].setAttribute('aria-checked', 'true');
    }
  }
  state.activity = preset.activity;
  state.intensity = preset.intensity;

  // Crew — a preset does not name the people (its `crew` is the 'solo' MODE),
  // so the pick restores the crew from the last trip and falls back to the
  // leader (user report: after a preset, no avatar was selected). The old
  // order was half the bug: it rendered FIRST and wrote `preset.crew` after,
  // so the row kept the pre-pick selection and then sat under a 'solo' state
  // that the render's leader invariant exempts.
  state.crew = (typeof tdResolveCrewForPrefill === 'function')
    ? tdResolveCrewForPrefill(preset.crew)
    : preset.crew;
  tdRenderCrewMembers(canvasEl);

  // Duration slider.
  tdSetDuration(canvasEl, preset.durationDays);

  // Forecast source is always LIVE — set state + provider directly.
  state.forecastSource = 'live';
  tdSetWeatherService('live');

  // Refresh completion state (chips + progress + CREATE button). Suppress
  // the amber flash — a preset pick is prefilling, not a manual edit.
  globalThis.tdSuppressFlash = true;
  tdRefreshCompletion(canvasEl, state);
  globalThis.tdSuppressFlash = false;
  // Debounced inspector refresh.
  tdScheduleInspectorRefresh(canvasEl);
};
