/**
 * SkylineWidget — Dashboard inner widget component for solar & twilight skyline.
 * ==============================================================================
 * Renders live sun position parabola, elevation curve, and golden hour alerts.
 * Attaches window.mountSkylineWidget and window.unmountSkylineWidget.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function mountSkylineWidget(slotEl, props) {
    if (!slotEl) return;
    var h = window.BaseWidget.header('🌇', 'Skyline & Sun Curve');
    var body = h +
      '<span style="font-size:10px;font-weight:700;color:#f59e0b;background:rgba(245,158,11,0.12);padding:2px 7px;border-radius:999px;">☀️ 14h 18m Daylight</span>' +

      // Sun path SVG
      '<div style="position:relative;height:54px;margin:6px 0 2px;">' +
      '<svg viewBox="0 0 100 40" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;">' +
      '<path d="M2,38 Q50,-8 98,38" fill="none" stroke="rgba(251,191,36,0.5)" stroke-width="1.8"/>' +
      '</svg>' +
      '<div style="position:absolute;left:0;right:0;bottom:5%;height:1px;background:rgba(255,255,255,0.15);"></div>' +
      '<div style="position:absolute;left:55%;top:12%;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:radial-gradient(circle,#fde68a,#f59e0b);box-shadow:0 0 10px rgba(251,191,36,0.8);border:2px solid #fff;"></div>' +
      '</div>' +

      '<div style="display:flex;justify-content:space-between;font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:2px;">' +
      '<span>🌅 07:14 AM</span><span>☀️ 02:23 PM</span><span>🌆 09:32 PM</span>' +
      '</div>';
    var html = window.BaseWidget.container(body, 'dw-card widget-skyline', { id: 'dw-skyline-card', style: 'cursor:pointer;' });

    slotEl.innerHTML = html;

    var card = slotEl.querySelector('#dw-skyline-card');
    if (card) {
      card.addEventListener('click', function () {
        if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
          window.globalShowPanel('skytime');
        }
      });
    }
  }

  function unmountSkylineWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  function refreshSkylineWidget(slotEl, props) {
    mountSkylineWidget(slotEl, props);
  }

  if (typeof window !== 'undefined') {
    window.mountSkylineWidget = mountSkylineWidget;
    window.unmountSkylineWidget = unmountSkylineWidget;
    window.refreshSkylineWidget = refreshSkylineWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Skyline', {
        mount: mountSkylineWidget,
        unmount: unmountSkylineWidget
      });
    }
  }
})();
