/**
 * MissionTipsFullWidget.mjs — Extended Mission Tips inspector panel.
 * Visual reskin with clean card layout.
 */

  'use strict';

  var TIPS = [
    { icon: '🗺️', title: 'Route Navigation', desc: 'Download offline maps and GPX tracks before you lose signal. Mark waypoints for water sources and camp spots.' },
    { icon: '⛈️', title: 'Weather Windows', desc: 'Plan high-exposure sections for morning hours when winds are typically calmer. Afternoon thunderstorms are common in alpine terrain.' },
    { icon: '💧', title: 'Water Management', desc: 'Identify water sources on your route. Carry capacity for at least one full day between refills. Treat all natural water.' },
    { icon: '🎒', title: 'Gear Redundancy', desc: 'Carry backup light source, extra fire starter, and a repair kit for critical gear. Duct tape wraps on trekking poles save trips.' },
    { icon: '🍫', title: 'Nutrition Strategy', desc: 'Pack 2500-3500 cal/day for moderate exertion. Ready-to-eat meals save fuel. Electrolyte tabs in every water refill.' },
    { icon: '🆘', title: 'Emergency Plan', desc: 'Share itinerary with a contact. Know the nearest evacuation points. Carry a personal locator beacon in remote areas.' },
    { icon: '📱', title: 'Communication', desc: 'Satellite messenger or inReach recommended for multi-day trips beyond cell coverage. Test device before departure.' },
    { icon: '🏕️', title: 'Campsite Selection', desc: 'Arrive 2h before dark to set up camp. Look for natural windbreaks, level ground, and avoid dry creek beds.' },
  ];

  function mountMissionTipsFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};

    var html =
      '<div style="padding:16px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">' +
        '<div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">' +
          '<span style="font-size:20px;">💡</span>' +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-family:\'Outfit\',sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);">Trail Tips</div>' +
            '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:1px;">' + TIPS.length + ' essential tips</div>' +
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

  function unmountMissionTipsFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.MissionTipsFullTemplate = null;
    window.mountMissionTipsFull = mountMissionTipsFull;
    window.unmountMissionTipsFull = unmountMissionTipsFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('MissionTipsFull', { mount: mountMissionTipsFull, unmount: unmountMissionTipsFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountMissionTipsFull, unmountMissionTipsFull };
