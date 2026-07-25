/**
 * InspirationFullWidget.mjs — Extended Inspiration inspector panel.
 * Visual reskin with clean layout.
 */
(function () {
  'use strict';

  var PLACES = [
    { name: 'Chamonix, FR', region: 'French Alps', desc: 'The heart of the French Alps. Iconic trails and high-alpine views.', emoji: '🏔️', img: '' },
    { name: 'Yosemite, US', region: 'California', desc: 'Vast wilderness and granite monoliths. A must-do for any hiker.', emoji: '🌲', img: '' },
    { name: 'Dolomites, IT', region: 'Italian Alps', desc: 'Sharp limestone peaks and perfect alpine meadows.', emoji: '🏔️', img: '' },
    { name: 'Patagonia, CL', region: 'Chile', desc: 'Towering peaks, glaciers, and wild Patagonian steppe.', emoji: '🏕️', img: '' },
    { name: 'Mount Fuji, JP', region: 'Japan', desc: 'Japan\'s iconic peak with ancient shrines and stunning sunrise views.', emoji: '🗻', img: '' },
  ];

  function mountInspirationFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};

    var featured = PLACES[0];
    var others = PLACES.slice(1);

    var html =
      '<div style="padding:16px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">' +
        '<div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">' +
          '<span style="font-size:20px;">✨</span>' +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-family:\'Outfit\',sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);">Destination Ideas</div>' +
            '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:1px;">' + PLACES.length + ' curated destinations</div>' +
          '</div>' +
        '</div>' +
        '<div style="background:linear-gradient(135deg, rgba(167,139,250,0.15) 0%, rgba(6,182,212,0.15) 100%);border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:14px;margin-bottom:14px;">' +
          '<div style="display:flex;align-items:flex-start;gap:10px;margin-bottom:8px;">' +
            '<span style="font-size:28px;line-height:1;flex-shrink:0;">' + featured.emoji + '</span>' +
            '<div style="flex:1;min-width:0;">' +
              '<div style="font-size:8px;font-weight:800;color:var(--accent,#06b6d4);text-transform:uppercase;letter-spacing:0.6px;margin-bottom:2px;">Featured</div>' +
              '<div style="font-size:13px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;margin-bottom:2px;">' + featured.name + '</div>' +
              '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);">' + featured.region + '</div>' +
            '</div>' +
          '</div>' +
          '<div style="font-size:10.5px;color:var(--text-secondary,#94a3b8);line-height:1.5;padding-left:38px;">' + featured.desc + '</div>' +
        '</div>' +
        '<div style="font-size:9px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;">More Destinations</div>' +
        '<div style="display:flex;flex-direction:column;gap:6px;">';

    for (var i = 0; i < others.length; i++) {
      var p = others[i];
      html +=
        '<div style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:10px;">' +
          '<span style="font-size:18px;line-height:1;flex-shrink:0;">' + p.emoji + '</span>' +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;margin-bottom:2px;">' + p.name + '</div>' +
            '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.5;">' + p.desc + '</div>' +
          '</div>' +
        '</div>';
    }

    html += '</div></div>';
    slotEl.innerHTML = html;
  }

  function unmountInspirationFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.InspirationFullTemplate = null;
    window.mountInspirationFull = mountInspirationFull;
    window.unmountInspirationFull = unmountInspirationFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('InspirationFull', { mount: mountInspirationFull, unmount: unmountInspirationFull });
    }
  }
})();
