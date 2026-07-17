/**
 * FavouritesPanel — P5.3 PR-N — inspector-slot adapter for Favourites.
 * ====================================================================
 *
 * Thin wrapper that calls the existing window.globalOpenFavouritesPanelInline()
 * function (defined in src/components/FavouritesPanel.html). The function
 * navigates to the 'favourites' step and injects the panel body into
 * #saved-routes-inline-container.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var FAVOURITES_PANEL_ID = 'favourites';

function favouritesPanelMount(slotEl, props) {
  // Write a status card to the inspector slot.
  if (slotEl) {
    slotEl.innerHTML = '<div style="padding:20px;text-align:center;">'
      + '<div style="font-size:28px;margin-bottom:8px;">⭐</div>'
      + '<div style="font-size:13px;font-weight:700;color:#fff;margin-bottom:4px;">Favourites</div>'
      + '<div style="font-size:11px;color:#94a3b8;">Favourite locations panel opened.</div>'
      + '</div>';
  }
  if (typeof window !== 'undefined' && typeof window.globalOpenFavouritesPanelInline === 'function') {
    try { window.globalOpenFavouritesPanelInline(); } catch (_) { /* best-effort */ }
  }
}

function favouritesPanelUnmount() {
  // Return to dashboard when unmounting.
  if (typeof window !== 'undefined' && typeof window.globalChangeStep === 'function') {
    try { window.globalChangeStep(0); } catch (_) { /* best-effort */ }
  }
}

function favouritesPanelRefresh(slotEl, props) {
  favouritesPanelMount(slotEl, props);
}

var FavouritesPanel = {
  mount: favouritesPanelMount,
  unmount: favouritesPanelUnmount,
  refresh: favouritesPanelRefresh
};

if (typeof window !== 'undefined') {
  window.FavouritesPanel = FavouritesPanel;
}
