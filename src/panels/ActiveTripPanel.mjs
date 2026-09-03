/**
 * ActiveTripPanel.mjs — inspector panel for the 🚀 Active Trip rail tab.
 * ======================================================================
 * Panel contract: { id, mount(slotEl, props), unmount(slotEl), refresh(slotEl, props) }
 */

'use strict';

var ActiveTripPanel = {
  id: 'active',
  mount: function (slotEl, props) {
    if (typeof window !== 'undefined' && typeof window.mountActiveTripFull === 'function') {
      return window.mountActiveTripFull(slotEl, Object.assign({}, props, { compact: false }));
    }
  },
  unmount: function (slotEl) {
    if (typeof window !== 'undefined' && typeof window.unmountActiveTripFull === 'function') {
      return window.unmountActiveTripFull(slotEl);
    }
    if (slotEl) slotEl.innerHTML = '';
  },
  refresh: function (slotEl, props) {
    return this.mount(slotEl, props);
  }
};

if (typeof window !== 'undefined') {
  window.ActiveTripPanel = ActiveTripPanel;
  if (window.globalRightInspector && typeof window.globalRightInspector.registerPanel === 'function') {
    try { window.globalRightInspector.registerPanel('active', ActiveTripPanel); } catch (_) {}
  }
}

export { ActiveTripPanel };
