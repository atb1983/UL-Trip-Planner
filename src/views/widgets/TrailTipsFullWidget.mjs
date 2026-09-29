/**
 * TrailTipsFullWidget.mjs — Extended Trail Tips inspector panel.
 * Visual reskin with clean card layout.
 */

  'use strict';

  // Audit D14 (PR-SEP-10): this panel mounts only when the user opens Trail
  // Tips, so the mount IS the engagement — unlike the dashboard widgets, which
  // render on their own. The rows carry no id, so the (unique) title is the
  // identity, namespaced so it cannot collide with the general tips pool.
  import { markTipViewed } from './trip-dialer-facts.mjs';

  var TIPS = [
    { icon: '🌍', title: 'Route Navigation', desc: 'Download offline maps and GPX tracks before you lose signal. Mark waypoints for water sources and camp spots.' },
    { icon: '⛈️', title: 'Weather Windows', desc: 'Plan high-exposure sections for morning hours when winds are typically calmer. Afternoon thunderstorms are common in alpine terrain.' },
    { icon: '💧', title: 'Water Management', desc: 'Identify water sources on your route. Carry capacity for at least one full day between refills. Treat all natural water.' },
    { icon: '🎒', title: 'Gear Redundancy', desc: 'Carry backup light source, extra fire starter, and a repair kit for critical gear. Duct tape wraps on trekking poles save trips.' },
    { icon: '🍫', title: 'Nutrition Strategy', desc: 'Pack 2500-3500 cal/day for moderate exertion. Ready-to-eat meals save fuel. Electrolyte tabs in every water refill.' },
    { icon: '🆘', title: 'Emergency Plan', desc: 'Share itinerary with a contact. Know the nearest evacuation points. Carry a personal locator beacon in remote areas.' },
    { icon: '📱', title: 'Communication', desc: 'Satellite messenger or inReach recommended for multi-day trips beyond cell coverage. Test device before departure.' },
    { icon: '🏕️', title: 'Campsite Selection', desc: 'Arrive 2h before dark to set up camp. Look for natural windbreaks, level ground, and avoid dry creek beds.' },
    { icon: '🥾', title: 'Foot Care', desc: 'Prevent blisters with moleskin and proper boot fit. Air out feet at every break. Change socks if feet get damp.' },
    { icon: '🧭', title: 'Navigation Backup', desc: 'Carry a compass and paper map even with GPS. Batteries die, screens crack, clouds block signals.' },
    { icon: '🌡️', title: 'Layer Management', desc: 'Use the onion principle: base, mid, shell. Strip before you sweat, add before you freeze. Never camp wet.' },
    { icon: '🐻', title: 'Wildlife Safety', desc: 'Store food in bear canisters or hung 10ft up. Make noise on blind corners. Give all animals plenty of space.' },
    { icon: '🔥', title: 'Fire Safety', desc: 'Use established fire rings only. Drown fires until cold to touch. Never leave a campfire unattended.' },
    { icon: '🌿', title: 'Leave No Trace', desc: 'Pack out all trash. Respect wildlife. Camp on durable surfaces. Stay on the trail. Leave rocks and plants where they are.' },
    { icon: '💊', title: 'First Aid Kit', desc: 'Blister care, ibuprofen, antihistamines, and an emergency blanket. Know how to use everything in your kit before you go.' },
    { icon: '⏱️', title: 'Pace Yourself', desc: 'Start slower than you think you need to. A sustainable pace prevents injury and keeps you hiking strong on day three.' },
    { icon: '☀️', title: 'Sun Protection', desc: 'Apply sunscreen every 2 hours, even on cloudy days. Wear a wide-brim hat and UV-blocking sunglasses at high elevation.' },
    { icon: '🌧️', title: 'Rain Strategy', desc: 'Pack a pack cover and keep critical items in dry bags. Ponchos work in a pinch but cause chafing on long hikes.' },
    { icon: '🧤', title: 'Extreme Cold', desc: 'Keep a warm layer and mittens in your pack even in summer. Hypothermia can strike at surprisingly mild temperatures if you are wet or tired.' },
    { icon: '🚰', title: 'Water Treatment', desc: 'Filter, UV, or chemical treatment all work. Carry a backup method. Giardia ruins trips — treat every questionable source.' },
  ];

  function mountTrailTipsFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};

    var html =
      '<div style="padding:16px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">' +
        '<div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">' +
          '<span style="font-size:20px;">💡</span>' +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-family:\'Sora\',sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);">Trail Tips</div>' +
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
            '<div style="font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Sora\',sans-serif;margin-bottom:2px;">' + t.title + '</div>' +
            '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.5;">' + t.desc + '</div>' +
          '</div>' +
        '</div>';
    }

    html += '</div></div>';
    slotEl.innerHTML = html;

    // Audit D14: record what was actually shown. The panel lists every tip at
    // once, so this is the whole pool — and since the panel is opened on
    // purpose, recording on render is the honest moment.
    for (var k = 0; k < TIPS.length; k++) {
      if (TIPS[k] && TIPS[k].title) markTipViewed('trailFull:' + TIPS[k].title);
    }
  }

  function unmountTrailTipsFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.TrailTipsFullTemplate = null;
    window.mountTrailTipsFull = mountTrailTipsFull;
    window.unmountTrailTipsFull = unmountTrailTipsFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('TrailTipsFull', { mount: mountTrailTipsFull, unmount: unmountTrailTipsFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountTrailTipsFull, unmountTrailTipsFull };
