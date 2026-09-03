/**
 * SummaryPanel.mjs — inspector panel for the 📊 Trip Summary rail tab.
 * ======================================================================
 * Panel contract: { id, mount(slotEl, props), unmount(slotEl), refresh(slotEl, props) }
 */

'use strict';

var SummaryPanel = {
  id: 'summary',
  mount: function (slotEl, props) {
    if (typeof window !== 'undefined' && typeof window.mountSummaryFull === 'function') {
      return window.mountSummaryFull(slotEl, props);
    }
  },
  unmount: function (slotEl) {
    if (typeof window !== 'undefined' && typeof window.unmountSummaryFull === 'function') {
      return window.unmountSummaryFull(slotEl);
    }
    if (slotEl) slotEl.innerHTML = '';
  },
  refresh: function (slotEl, props) {
    return this.mount(slotEl, props);
  }
};

if (typeof window !== 'undefined') {
  window.SummaryPanel = SummaryPanel;
  if (window.globalRightInspector && typeof window.globalRightInspector.registerPanel === 'function') {
    try { window.globalRightInspector.registerPanel('summary', SummaryPanel); } catch (_) {}
  }
}

export { SummaryPanel };
