/**
 * TipsFullWidget.mjs — Extended Travel Tips inspector panel.
 * Visual reskin with clean card layout.
 */

  'use strict';

  var TIPS = [
    { icon: '🗺️', title: 'Check Trail Conditions', desc: 'Verify trail status, snow levels, and recent reports before heading out.' },
    { icon: '⛈️', title: 'Weather Briefing', desc: 'Check forecast for duration of trip, especially high-elevation conditions.' },
    { icon: '📱', title: 'Share Itinerary', desc: 'Leave your trip plan with someone who can raise the alarm if you\'re overdue.' },
    { icon: '🛡️', title: 'Pack Safety Gear', desc: 'First aid kit, emergency shelter, fire starter, and personal locator beacon.' },
    { icon: '💧', title: 'Hydration Plan', desc: 'Carry enough water capacity and know your refill sources along the route.' },
    { icon: '🎒', title: 'Ten Essentials', desc: 'Navigation, headlamp, sun protection, insulation, repair kit, fire, first aid, shelter, food, water.' },
    { icon: '🔋', title: 'Battery Management', desc: 'Power bank for phone/GPS, spare batteries for headlamp and camera.' },
    { icon: '🌿', title: 'Leave No Trace', desc: 'Pack out all trash, respect wildlife, camp on durable surfaces.' },
  ];

  function mountTipsFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};

    var html =
      '<div style="padding:16px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">' +
        '<div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">' +
          '<span style="font-size:20px;">💡</span>' +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-family:\'Outfit\',sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);">Travel Tips & Safety</div>' +
            '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:1px;">' + TIPS.length + ' tips for safe hiking</div>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex;flex-direction:column;gap:6px;">';

    for (var i = 0; i < TIPS.length; i++) {
      var t = TIPS[i];
      html +=
        '<div style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:10px;">' +
          '<span style="font-size:18px;line-height:1;flex-shrink:0;">' + t.icon + '</span>' +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;margin-bottom:2px;">' + t.title + '</div>' +
            '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.5;">' + t.desc + '</div>' +
          '</div>' +
        '</div>';
    }

    html += '</div></div>';
    slotEl.innerHTML = html;
  }

  function unmountTipsFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.TipsFullTemplate = null;
    window.mountTipsFull = mountTipsFull;
    window.unmountTipsFull = unmountTipsFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('TipsFull', { mount: mountTipsFull, unmount: unmountTipsFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountTipsFull, unmountTipsFull };
