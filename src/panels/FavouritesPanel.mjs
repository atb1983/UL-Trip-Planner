/**
 * FavouritesPanel — P5.3 / P.1 PR-N — inspector-slot adapter for Favourites.
 * ===========================================================================
 *
 * Renders saved places from FavoritePlacesRepository into the inspector slot.
 * Shows a list of favourite locations + a CTA to open the full panel via
 * globalShowPanel('favourites').
 *
 * P.1: Removed auto-call to globalOpenFavouritesPanelInline (opens in the
 * permanently hidden #setup-view). Content now renders in the inspector slot.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var FAVOURITES_PANEL_ID = 'favourites';

function _esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Build the panel body HTML string. Extracted from mount() so `getContent()`
 * (called by `globalShowPanel('favourites')`) can return the same markup
 * without mutating any DOM node.
 * @param {object} [props]
 * @returns {string} HTML markup
 */
function _favouritesPanelBuildBodyHtml(props) {
  // T.15 — designing-context header bar with "Back to Trip Designer" CTA.
  var html = '';
  if (props && props.designingContext === true) {
    html += '<div data-td-designing-context="1" style="background:rgba(167,139,250,.10);border:1px solid rgba(167,139,250,.30);padding:8px 12px;margin:0 0 8px 0;border-radius:8px;display:flex;align-items:center;gap:8px"><button type="button" id="fav-panel-back-to-td" style="background:transparent;border:none;color:#a78bfa;cursor:pointer;font-size:11px;font-weight:700;padding:0;font-family:inherit">← Back to Trip Designer</button></div>';
  }
  html += '<div style="padding:16px 20px 8px">'
    + '<div style="font-size:22px;margin-bottom:6px">⭐</div>'
    + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Favourites</div>'
    + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Saved locations</div></div>';
  // Read from FavoritePlacesRepository if available.
  var places = [];
  try {
    var repo = window.FavoritePlacesRepository;
    if (repo && typeof repo.getAll === 'function') {
      var all = repo.getAll();
      if (Array.isArray(all)) places = all;
    }
  } catch (_) { /* fall through */ }
  // Fallback: read from localStorage.
  if (!places.length) {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_favourite_places');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) places = parsed;
      }
    } catch (_) { /* fall through */ }
  }
  if (places.length) {
    for (var i = 0; i < Math.min(places.length, 8); i++) {
      var p = places[i];
      var name = p.name || p.locationName || p.city || 'Location';
      var sub = p.region || p.country || '';
      html += '<div style="padding:10px 20px;border-bottom:1px solid rgba(255,255,255,.06)">'
        + '<div style="font-size:13px;font-weight:700;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'
        + _esc(name) + '</div>';
      if (sub) html += '<div style="font-size:11px;color:#94a3b8">' + _esc(sub) + '</div>';
      html += '</div>';
    }
  } else {
    html += '<div style="padding:32px 20px;text-align:center;color:#94a3b8;font-size:12px">'
      + 'No favourite locations yet.<br>Save locations from the map or trip planner.</div>';
  }
  // CTA to open full panel.
  html += '<button type="button" style="display:block;width:calc(100% - 40px);margin:12px 20px;'
    + 'padding:10px;border:1px solid rgba(6,182,212,.3);border-radius:8px;background:rgba(6,182,212,.08);'
    + 'color:#06b6d4;font-size:12px;font-weight:700;cursor:pointer;text-align:center" '
    + 'id="fav-panel-open-full">Open Full Panel</button>';
  return html;
}

/**
 * Mount the Favourites panel into the inspector slot.
 * @param {HTMLElement} slotEl
 * @param {object} [props]
 */
function favouritesPanelMount(slotEl, props) {
  if (!slotEl) return;
  slotEl.innerHTML = _favouritesPanelBuildBodyHtml(props);
  // T.15 — designing-context back-to-designer CTA.
  var backBtn = slotEl.querySelector('#fav-panel-back-to-td');
  if (backBtn) {
    backBtn.addEventListener('click', function () {
      try {
        if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') window.globalRightInspector.close();
        if (window.globalShellMode && typeof window.globalShellMode.set === 'function') window.globalShellMode.set('designing');
      } catch (err) { console.warn('[FavouritesPanel] back-to-td click threw:', err); }
    });
  }
  var cta = slotEl.querySelector('#fav-panel-open-full');
  if (cta) {
    cta.addEventListener('click', function () {
      // A.7 — call the real full-view opener directly. The previous
      // A.6 fallback `globalShowPanel('favourites')` was itself a self-loop
      // (the panel ID matches the registerPanel ID) and is dead code in
      // production (the opener always loads via FavouritesPanel.html).
      try {
        if (typeof window.globalOpenFavouritesPanelInline === 'function') {
          window.globalOpenFavouritesPanelInline();
        }
      } catch (err) { console.warn('[FavouritesPanel] open-full click threw:', err); }
    });
  }
}

function favouritesPanelUnmount() { /* no-op */ }
function favouritesPanelRefresh(slotEl, props) { favouritesPanelMount(slotEl, props); }

var FavouritesPanel = {
  mount: favouritesPanelMount,
  unmount: favouritesPanelUnmount,
  refresh: favouritesPanelRefresh,
  // A.1 — see PreferencesPanel.getContent comment for the rationale.
  getContent: function (props) { return _favouritesPanelBuildBodyHtml(props); }
};

if (typeof window !== 'undefined') {
  window.FavouritesPanel = FavouritesPanel;
}
