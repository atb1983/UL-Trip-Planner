/**
 * FavouritesPanel — P5.3 + T.22 PR-N — inspector-slot adapter for Favourites.
 * ===========================================================================
 *
 * Renders saved places into the inspector slot (`#shell-inspector`, 420px).
 * Design aligned to `proposal/dashboard_mockup.html` Favourites rail-sheet:
 *   - Header bar with title + dynamic "<n> saved" status chip + close ✕
 *   - Body `.fav-quick-grid` of `.fav-quick-card` items (44×44 thumb + name +
 *     location + chip-style tags); click selects destination + closes panel.
 *   - Empty-state matching mockup's `.sheet-empty-state`
 *   - Footer CTA "Open Full Favourites Panel"
 *
 * P.1: Removed auto-call to globalOpenFavouritesPanelInline.
 * T.22 — designingContext:true prepends a purple "← Back to Trip Designer" bar.
 *
 * Migration (data_driven_inversion_plan.md Step 4): _readPlaces() reads from
 * window.appDataStore.getFavourites(). Subscribe/unsubscribe for async re-render.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/panels/panel-content.tests.js
 */

var FAVOURITES_PANEL_ID = 'favourites';
var _favUnsubscribe = null;

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function _escAttr(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;');
}

/**
 * Pull the live favourites list from the shared preload store.
 * The store preloads from FavoritePlacesRepository at boot (async),
 * so by the time the panel mounts the data is already warmed.
 * If the store hasn't loaded yet, returns [] and kicks off an async
 * load — the subscription in mount() will re-render when data arrives.
 *
 * Migration (data_driven_inversion_plan.md Step 4): the panel no longer
 * owns the fetch. appDataStore.preloadAppData() is called once at boot.
 *
 * Defensive — never throws.
 * @returns {Array<object>}
 */
function _readPlaces() {
  if (typeof window === 'undefined') return [];
  try {
    var store = window.appDataStore;
    if (store && typeof store.getFavourites === 'function') {
      return store.getFavourites();
    }
  } catch (_) { /* fall through */ }
  return [];
}

function _savedCountLabel(count) {
  return count + ' saved';
}

function _thumbForPlace(p) {
  if (!p || typeof p !== 'object') return '📍';
  if (p.icon) return String(p.icon).slice(0, 2);
  if (Array.isArray(p.tags) && p.tags[0]) return '🏷️';
  return '📍';
}

function _tagsForPlace(p) {
  if (!p || !Array.isArray(p.tags)) return [];
  var out = [];
  for (var i = 0; i < Math.min(p.tags.length, 3); i++) {
    var t = p.tags[i];
    if (t != null && String(t).trim()) out.push(_esc(String(t)));
  }
  return out;
}

/**
 * Build the panel body HTML string. Aligned to dashboard_mockup.html design.
 * @param {object} [props]
 * @returns {string}
 */
function _favouritesPanelBuildBodyHtml(props) {
  // Inline <style> for pseudo-class rules inline styles can't express.
  // Matches mockup .fav-quick-card:hover (line 479).
  var html = '<style>'
    + '.fav-quick-card:hover{background:rgba(255,255,255,.05)!important;border-color:rgba(255,255,255,.15)!important}'
    + '.fav-quick-card:focus-visible{outline:2px solid #06b6d4;outline-offset:2px}'
    + '.sheet-empty-state-btn:hover{filter:brightness(1.08)}'
    + '</style>'
    + '<div class="fav-panel-inner" style="display:flex;flex-direction:column;height:100%;overflow:hidden">';

  if (props && props.designingContext === true) {
    html += '<div data-td-designing-context="1" style="background:rgba(167,139,250,.10);border:1px solid rgba(167,139,250,.30);padding:8px 12px;margin:0 12px 8px;border-radius:8px;display:flex;align-items:center;gap:8px"><button type="button" id="fav-panel-back-to-td" style="background:transparent;border:none;color:#a78bfa;cursor:pointer;font-size:11px;font-weight:700;padding:0;font-family:inherit">← Back to Trip Designer</button></div>';
  }

  var places = _readPlaces();
  var count = places.length;

  // ── Condensed wrapper ──
  html += '<div class="sheet-condensed"><div style="display:flex;flex-direction:column;flex:1;min-height:0">';

  // Header bar (matches mockup rail-sheet-head style)
  html += '<div class="fav-panel-head" id="fav-panel-head" style="padding:14px 14px 10px;display:flex;align-items:center;justify-content:space-between;gap:10px;border-bottom:1px solid rgba(255,255,255,.06);background:linear-gradient(135deg,rgba(245,158,11,.06) 0%,transparent 70%)">'
    +   '<div style="display:flex;align-items:center;gap:8px;min-width:0">'
    +     '<span aria-hidden="true" style="font-size:18px;line-height:1">⭐</span>'
    +     '<span style="font-size:13px;font-weight:800;color:#f8fafc;letter-spacing:.6px;text-transform:uppercase;white-space:nowrap">Favourites</span>'
    +     '<span id="fav-saved-chip" class="chip ok" style="display:inline-flex;align-items:center;gap:5px;background:rgba(16,185,129,.08);border:1px solid rgba(16,185,129,.25);color:#10b981;padding:4px 9px;border-radius:20px;font-size:10.5px;font-weight:700;flex-shrink:0;white-space:nowrap" aria-label="' + _escAttr(_savedCountLabel(count)) + '">'
    +       '<span aria-hidden="true" style="width:6px;height:6px;border-radius:50%;background:#10b981;box-shadow:0 0 6px rgba(16,185,129,.6);display:inline-block"></span>'
    +       _esc(_savedCountLabel(count))
    +     '</span>'
    +   '</div>'
    +   '<button type="button" id="fav-panel-close" aria-label="Close favourites" style="background:transparent;border:1px solid rgba(255,255,255,.08);color:#94a3b8;cursor:pointer;font-size:14px;line-height:1;padding:6px 8px;border-radius:6px;font-family:inherit;flex-shrink:0;transition:all .15s ease">✕</button>'
    + '</div>';

  // Body — first 4 favourites (matches mockup .fav-quick-card: 44×44 thumb, 12px gap/padding, 10px grid gap)
  if (count > 0) {
    html += '<div class="fav-quick-grid" id="fav-quick-grid" style="padding:8px 10px 4px;display:flex;flex-direction:column;gap:10px;overflow-y:auto;flex:1;min-height:0">';
    var maxCards = Math.min(count, 4);
    for (var i = 0; i < maxCards; i++) {
      var p = places[i];
      var name = (p && (p.name || p.locationName || p.city)) || 'Location';
      var region = (p && p.region) || '';
      var country = (p && p.country) || '';
      var loc = [region, country].filter(Boolean).join(', ');
      var lat = (p && typeof p.lat === 'number') ? p.lat : null;
      var lon = (p && typeof p.lon === 'number') ? p.lon : null;
      var thumb = _thumbForPlace(p);
      var tags = _tagsForPlace(p);
      var cardId = (p && (p.id || p._id)) ? (p.id || p._id) : ('fav-quick-' + i);

      var dataAttrs = ' data-fav-card="' + _escAttr(cardId) + '"'
        + ' data-name="' + _escAttr(name) + '"';
      if (lat != null) dataAttrs += ' data-lat="' + lat + '"';
      if (lon != null) dataAttrs += ' data-lon="' + lon + '"';

      html += '<button type="button" class="fav-quick-card"'
        +   dataAttrs
        +   ' style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.06);border-radius:12px;padding:12px 14px;display:flex;align-items:flex-start;gap:12px;text-align:left;cursor:pointer;font-family:inherit;color:inherit;width:100%;transition:all .15s ease"'
        +   ' aria-label="' + _escAttr(name) + (_locString(loc, lat, lon) ? ' · ' + _esc(_locString(loc, lat, lon)) : '') + '">'
        // 44×44 thumb matching mockup .fav-quick-thumb
        +   '<span class="fav-quick-thumb" aria-hidden="true" style="flex-shrink:0;width:44px;height:44px;border-radius:10px;background:rgba(255,255,255,.05);display:flex;align-items:center;justify-content:center;font-size:22px;line-height:1">' + _esc(thumb) + '</span>'
        +   '<span class="fav-quick-body" style="flex:1;min-width:0;display:flex;flex-direction:column">'
        +     '<span class="fav-quick-name" style="font-size:13px;font-weight:800;color:#f8fafc;line-height:1.2;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + _esc(name) + '</span>'
        +     '<span class="fav-quick-loc" style="font-size:11px;color:#94a3b8;margin-top:2px;line-height:1.45;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">📍 ' + _esc(_locString(loc, lat, lon)) + '</span>';
      if (tags.length) {
        // Chip-style tags matching mockup .chip
        html += '<span class="fav-quick-tags" style="display:flex;gap:4px;margin-top:6px;flex-wrap:wrap">';
        for (var j = 0; j < tags.length; j++) {
          html += '<span class="chip" style="display:inline-flex;align-items:center;gap:5px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.06);padding:4px 9px;border-radius:20px;font-size:9px;font-weight:700;color:#cbd5e1;line-height:1">' + tags[j] + '</span>';
        }
        html += '</span>';
      }
      html += '</span></button>';
    }
    html += '</div>';
  } else {
    // Empty state matching mockup .sheet-empty-state (with Add CTA)
    html += '<div class="sheet-empty-state fav-empty" id="fav-empty" style="text-align:center;padding:32px 24px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;min-height:180px;flex:1">'
      +   '<span aria-hidden="true" style="font-size:40px;opacity:.55;display:block">⭐</span>'
      +   '<h3 style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:15px;margin:0;color:#f8fafc">No favourites saved</h3>'
      +   '<p style="font-size:12px;color:#94a3b8;margin:0;max-width:320px;line-height:1.5">Save locations from the map or trip planner to build your favourites list.</p>'
      +   '<button type="button" id="fav-empty-add" class="sheet-empty-state-btn" style="display:inline-flex;align-items:center;gap:6px;margin-top:6px;background:linear-gradient(135deg,#10b981 0%,#059669 100%);color:#fff;border:none;border-radius:10px;padding:10px 14px;font-family:inherit;font-weight:800;font-size:11.5px;cursor:pointer;box-shadow:0 4px 14px rgba(16,185,129,.4);transition:all .15s ease"><span aria-hidden="true" style="font-size:13px;line-height:1">➕</span> Add your first favourite</button>'
      + '</div>';
  }

  // Footer CTA
  html += '<button type="button" id="fav-panel-open-full" aria-label="Open full favourites panel" style="display:flex;flex-direction:column;align-items:flex-start;gap:4px;width:calc(100% - 24px);margin:10px 12px 14px;padding:11px 14px;border:1px solid rgba(6,182,212,.30);border-radius:10px;background:rgba(6,182,212,.08);color:#06b6d4;cursor:pointer;text-align:left;font-family:inherit;flex-shrink:0;transition:all .15s ease">'
    +   '<span style="display:flex;align-items:center;gap:8px;font-size:11px;font-weight:800;letter-spacing:.5px;text-transform:uppercase"><span aria-hidden="true" style="font-size:14px;line-height:1">⭐</span> Open Full Favourites Panel</span>'
    +   '<span style="font-size:9.5px;color:#94a3b8;letter-spacing:.2px;text-transform:none;font-weight:600">Search · filter · add new locations</span>'
    + '</button>';

  html += '</div></div>'; // close inner flex .sheet-condensed

  // ── Full-only wrapper (matches mockup .sheet-full-only pattern) ──
  html += '<div class="sheet-full-only"><div style="display:flex;flex-direction:column;flex:1;min-height:0">';
  html += '<div style="padding:24px 14px 8px"><div style="font-size:22px;margin-bottom:4px">⭐</div>'
    + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Favourites</div>'
    + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">All saved locations — expanded mode</div></div>';
  if (count > 0) {
    html += '<div class="fav-quick-grid" style="padding:8px 10px 4px;display:flex;flex-direction:column;gap:10px;overflow-y:auto;flex:1;min-height:0">';
    var allCards = Math.min(count, 24);
    for (var k = 0; k < allCards; k++) {
      var pf = places[k];
      var nf = (pf && (pf.name || pf.locationName || pf.city)) || 'Location';
      var rf = (pf && pf.region) || '';
      var cf = (pf && pf.country) || '';
      var lf = [rf, cf].filter(Boolean).join(', ');
      var latf = (pf && typeof pf.lat === 'number') ? pf.lat : null;
      var lonf = (pf && typeof pf.lon === 'number') ? pf.lon : null;
      var thumbf = _thumbForPlace(pf);
      html += '<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid rgba(255,255,255,.04)">'
        + '<span aria-hidden="true" style="width:32px;height:32px;border-radius:8px;background:rgba(255,255,255,.04);display:flex;align-items:center;justify-content:center;font-size:16px;flex-shrink:0;line-height:1">' + _esc(thumbf) + '</span>'
        + '<div style="flex:1;min-width:0">'
        + '<div style="font-size:13px;font-weight:700;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + _esc(nf) + '</div>'
        + '<div style="font-size:10.5px;color:#94a3b8">📍 ' + _esc(_locString(lf, latf, lonf)) + '</div>'
        + '</div></div>';
    }
    html += '</div>';
  } else {
    html += '<div class="sheet-empty-state" style="text-align:center;padding:32px 24px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;min-height:180px;flex:1">'
      + '<span aria-hidden="true" style="font-size:40px;opacity:.55;display:block">⭐</span>'
      + '<h3 style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:15px;margin:0;color:#f8fafc">No favourites saved</h3>'
      + '<p style="font-size:12px;color:#94a3b8;margin:0;max-width:320px;line-height:1.5">Save locations from the map or trip planner to build your favourites list.</p>'
      + '<button type="button" class="sheet-empty-state-btn fav-empty-add" style="display:inline-flex;align-items:center;gap:6px;margin-top:6px;background:linear-gradient(135deg,#10b981 0%,#059669 100%);color:#fff;border:none;border-radius:10px;padding:10px 14px;font-family:inherit;font-weight:800;font-size:11.5px;cursor:pointer;box-shadow:0 4px 14px rgba(16,185,129,.4);transition:all .15s ease"><span aria-hidden="true" style="font-size:13px;line-height:1">➕</span> Add your first favourite</button>'
      + '</div>';
  }
  html += '</div></div>'; // close inner flex .sheet-full-only

  html += '</div>'; // close .fav-panel-inner

  return html;
}

function _locString(loc, lat, lon) {
  if (loc) return loc;
  if (lat != null && lon != null) {
    return Number(lat).toFixed(3) + '°, ' + Number(lon).toFixed(3) + '°';
  }
  return '';
}

function favouritesPanelMount(slotEl, props) {
  if (!slotEl) return;
  slotEl.innerHTML = _favouritesPanelBuildBodyHtml(props);

  var backBtn = slotEl.querySelector('#fav-panel-back-to-td');
  if (backBtn) {
    backBtn.addEventListener('click', function () {
      try {
        if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') window.globalRightInspector.close();
        if (window.globalShellMode && typeof window.globalShellMode.set === 'function') window.globalShellMode.set('designing');
      } catch (err) { console.warn('[FavouritesPanel] back-to-td click threw:', err); }
    });
  }

  var closeBtn = slotEl.querySelector('#fav-panel-close');
  if (closeBtn) {
    closeBtn.addEventListener('click', function () {
      try {
        if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') window.globalRightInspector.close();
      } catch (err) { console.warn('[FavouritesPanel] close click threw:', err); }
    });
  }

  var cards = slotEl.querySelectorAll('.fav-quick-card');
  cards.forEach(function (card) {
    card.addEventListener('click', function () {
      var name = card.dataset.name || '';
      if (name && typeof window.globalSelectLocation === 'function') {
        var lat = card.dataset.lat ? parseFloat(card.dataset.lat) : NaN;
        var lon = card.dataset.lon ? parseFloat(card.dataset.lon) : NaN;
        try {
          window.globalSelectLocation(name, isNaN(lat) ? null : lat, isNaN(lon) ? null : lon);
        } catch (err) { console.warn('[FavouritesPanel] globalSelectLocation threw:', err); }
      }
      try {
        if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') {
          window.globalRightInspector.close();
        }
      } catch (err) { console.warn('[FavouritesPanel] close threw:', err); }
    });
  });

  var cta = slotEl.querySelector('#fav-panel-open-full');
  if (cta) {
    cta.addEventListener('click', function () {
      try {
        if (typeof window.globalOpenFavouritesPanelInline === 'function') {
          window.globalOpenFavouritesPanelInline();
        }
      } catch (err) { console.warn('[FavouritesPanel] open-full click threw:', err); }
    });
  }

  // Empty-state "Add" CTA — opens the V2 Favourites panel to add a location.
  // Use class selector (not id) because both .sheet-condensed and .sheet-full-only
  // empty states have this button; only one is visible at a time.
  var addBtns = slotEl.querySelectorAll('.fav-empty-add');
  addBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      try {
        if (typeof window.globalOpenFavouritesPanelInline === 'function') {
          window.globalOpenFavouritesPanelInline();
        }
      } catch (err) { console.warn('[FavouritesPanel] empty-add click threw:', err); }
    });
  });

  // Subscribe to appDataStore for async-load re-render
  try {
    var store = window.appDataStore;
    if (store && typeof store.subscribe === 'function') {
      _favUnsubscribe = store.subscribe(function () {
        if (window.globalRightInspector && window.globalRightInspector.activePanelId === FAVOURITES_PANEL_ID) {
          if (_favUnsubscribe) { try { _favUnsubscribe(); } catch (_) {} _favUnsubscribe = null; }
          favouritesPanelMount(slotEl, props);
        }
      });
    }
  } catch (_) { /* best-effort */ }
}

function favouritesPanelUnmount() {
  if (_favUnsubscribe) {
    try { _favUnsubscribe(); } catch (_) {}
    _favUnsubscribe = null;
  }
}

function favouritesPanelRefresh(slotEl, props) { favouritesPanelMount(slotEl, props); }

var FavouritesPanel = {
  mount: favouritesPanelMount,
  unmount: favouritesPanelUnmount,
  refresh: favouritesPanelRefresh,
  getContent: function (props) { return _favouritesPanelBuildBodyHtml(props); }
};

if (typeof window !== 'undefined') {
  window.FavouritesPanel = FavouritesPanel;
}
