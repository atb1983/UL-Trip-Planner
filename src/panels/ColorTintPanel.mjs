/**
 * ColorTintPanel — inspector-slot panel for choosing app visual preferences.
 * ===================================================================
 *
 * Three decoupled visual axes:
 *   1. Accent Color Tint — swatches for surface/border washes (Deep Navy [DEFAULT], Forest, Ocean, etc.)
 *   2. Ambient Backdrop Atmosphere — Static Ambient, Dynamic Time of Day, Topo Contours, 8-Bit Starfield, Cyber Grid.
 *   3. Visual Render Mode — Standard Glass, Pixel Art 8-Bit, Noir Film, Sepia Map, CRT Matrix Green.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

/** Map of removed tint IDs → nearest alternative for migration. */
var TINT_MIGRATIONS = {
  plum: 'violet', lavender: 'midnight', amethyst: 'violet',
  blush: 'rose', peony: 'rose',
  honey: 'golden', saffron: 'golden',
  pearl: 'fog', cream: 'warm',
  unsplash: 'default'
};

var COLOR_TINTS = [
  { id: 'default', label: 'Deep Navy', color: 'var(--bg, #0b0f19)', desc: 'Original dark theme', icon: '🌑', isDefault: true },
  { id: 'forest', label: 'Forest', color: 'var(--ct-forest, #0d1b0f)', desc: 'Deep green ambient', icon: '🌲' },
  { id: 'ocean', label: 'Ocean', color: 'var(--ct-ocean, #08101a)', desc: 'Cool blue depths', icon: '🌊' },
  { id: 'teal', label: 'Teal', color: 'var(--ct-teal, #0a1418)', desc: 'Dark cyan-teal wash', icon: '🦚' },
  { id: 'slate', label: 'Slate', color: 'var(--ct-slate, #0f1215)', desc: 'Neutral gray cast', icon: '🪨' },
  { id: 'warm', label: 'Warm', color: 'var(--ct-warm, #141210)', desc: 'Lighter warm gray', icon: '☀️' },
  { id: 'moss', label: 'Moss', color: 'var(--ct-moss, #0a140d)', desc: 'Deep forest floor', icon: '🍃' },
  { id: 'violet', label: 'Violet', color: 'var(--ct-violet, #0f0a1a)', desc: 'Deep purple-violet ambient', icon: '💜' },
  { id: 'magenta', label: 'Magenta', color: 'var(--ct-magenta, #1a0818)', desc: 'Bold pink-purple statement', icon: '🟪' },
  { id: 'midnight', label: 'Midnight', color: 'var(--ct-midnight, #0d0a1a)', desc: 'Purple-blue night sky', icon: '🌌' },
  { id: 'rose', label: 'Rose', color: 'var(--ct-rose, #1a0e14)', desc: 'Warm pink-rose tint', icon: '🌸' },
  { id: 'coral', label: 'Coral', color: 'var(--ct-coral, #1a0c0e)', desc: 'Warm pink-red coral reef', icon: '🪸' },
  { id: 'golden', label: 'Golden', color: 'var(--ct-golden, #1a1408)', desc: 'Warm golden-yellow', icon: '🌟' },
  { id: 'ember', label: 'Ember', color: 'var(--ct-ember, #1a0e08)', desc: 'Warm firelight glow', icon: '🔥' },
  { id: 'sunset', label: 'Sunset Orange', color: 'var(--ct-sunset, #1a0e0a)', desc: 'Warm sunset gradient', icon: '🌅' },
  { id: 'terra', label: 'Terra', color: 'var(--ct-terra, #14100c)', desc: 'Earthy brown terrain', icon: '🏔️' },
  { id: 'fog', label: 'Fog', color: 'var(--ct-fog, #141418)', desc: 'Light neutral mist', icon: '🌫️' }
];

var BACKDROP_SECTIONS = [
  {
    // TODO list: Canvas Background Color shown FIRST, then ToD.
    id: 'static',
    title: '🎨 Canvas Background Color',
    desc: 'Solid canvas background tone, presets and custom hex color',
    isCustomOnly: true,
    items: []
  },
  {
    id: 'solar',
    title: '☀️ Solar & Astronomy (Special)',
    desc: 'Real-time astronomical sun & sky cycle synced to your clock',
    items: [
      { id: 'tod', label: 'Dynamic ToD', icon: '🌤️', desc: 'Live solar sky cycle', badge: 'SPECIAL' }
    ]
  },
  {
    id: 'animated',
    title: '👾 Animated & Pixel Art',
    desc: 'Space Invaders 8-bit arcade aliens, retro starfield & neon wireframe',
    items: [
      { id: 'invaders', label: 'Space Invaders', icon: '👾', desc: '8-Bit arcade alien formation', badge: 'ANIMATED' },
      { id: 'stars', label: '8-Bit Starfield', icon: '⭐', desc: 'Twinkling retro night sky', badge: 'ANIMATED' },
      { id: 'cyber', label: 'Cyber Grid', icon: '🌐', desc: 'Futuristic neon grid', badge: 'ANIMATED' }
    ]
  },
  {
    id: 'topography',
    title: '🗺️ Topography & Expedition Maps',
    desc: 'Expedition azimuth rings, summit peaks and northern aurora glow',
    items: [
      { id: 'compass', label: 'Compass Grid', icon: '🧭', desc: 'Expedition azimuth lines' },
      { id: 'summit', label: 'Summit Peaks', icon: '🏔️', desc: 'Distant range silhouettes' },
      { id: 'aurora', label: 'Lighter Aurora', icon: '🌌', desc: 'Luminous ambient glow' }
    ]
  }
];

var BACKDROP_MODES = [
  { id: 'none',     label: 'Custom Canvas',    icon: '🎨', desc: 'Solid canvas background' },
  { id: 'tod',      label: 'Dynamic ToD',      icon: '🌤️', desc: 'Live solar sky cycle' },
  { id: 'invaders', label: 'Space Invaders',   icon: '👾', desc: '8-Bit arcade alien formation' },
  { id: 'stars',    label: '8-Bit Starfield',  icon: '⭐', desc: 'Twinkling retro night sky' },
  { id: 'cyber',    label: 'Cyber Grid',       icon: '🌐', desc: 'Futuristic neon grid' },
  { id: 'compass',  label: 'Compass Grid',     icon: '🧭', desc: 'Expedition azimuth lines' },
  { id: 'summit',   label: 'Summit Peaks',     icon: '🏔️', desc: 'Distant range silhouettes' },
  { id: 'aurora',   label: 'Lighter Aurora',   icon: '🌌', desc: 'Luminous ambient glow' }
];

var RENDER_MODES = [
  { id: 'standard',   label: 'Standard Glass',   icon: '✨', desc: 'Modern glassmorphism' },
  { id: 'pixel',      label: 'Pixel Art 8-Bit',  icon: '👾', desc: 'Chunky 8-bit styling' },
  { id: 'monochrome', label: 'Noir Film',        icon: '🎬', desc: 'High contrast B&W' },
  { id: 'sepia',      label: 'Sepia Map',        icon: '📜', desc: 'Warm vintage tone' },
  { id: 'crt-green',  label: 'CRT Matrix Green', icon: '📟', desc: 'Phosphor scanlines' },
  { id: 'retro',      label: 'Retro TV',         icon: '📺', desc: 'Warm VHS-era glow' }
];

var BACKDROP_MODE_PREVIEWS = {
  none:     { style: 'background: #0b0f19; border: 1px solid rgba(255,255,255,0.12); color: #f8fafc;', html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:6px;">🎨 Canvas Background Color</span><span style="font-size:10px;padding:2px 6px;background:rgba(255,255,255,0.08);color:#94a3b8;border-radius:6px;font-weight:600;">Clean Tint</span></div><div style="font-size:10.5px;color:#94a3b8;line-height:1.35;">Solid canvas with customized background tone</div>' },
  tod:      { style: 'background: radial-gradient(circle at 20% 30%, rgba(255,215,0,0.5), transparent 50%), linear-gradient(180deg, #1d1836 0%, #7d3544 100%); border: 1px solid rgba(255,215,0,0.4); color: #fff;', html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:6px;">🌤️ Dynamic Time of Day</span><span style="font-size:10px;padding:2px 6px;background:rgba(245,158,11,0.25);color:#fbbf24;border-radius:6px;font-weight:600;">Live Solar Sky</span></div><div style="font-size:10.5px;color:rgba(255,255,255,0.85);line-height:1.35;">Real-time sun &amp; sky lighting synced to your clock</div>' },
  invaders: { style: 'background-color: #050711; background-image: url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'88\' height=\'64\' viewBox=\'0 0 11 8\'%3E%3Cpath fill=\'%2306b6d4\' opacity=\'0.85\' d=\'M2,0h1v1h-1z M8,0h1v1h-1z M3,1h1v1h-1z M7,1h1v1h-1z M2,2h7v1h-7z M1,3h2v1h-2z M4,3h3v1h-3z M8,3h2v1h-2z M0,4h11v1h-11z M0,5h1v1h-1z M2,5h7v1h-7z M10,5h1v1h-1z M0,6h1v1h-1z M2,6h1v1h-1z M8,6h1v1h-1z M10,6h1v1h-1z M3,7h2v1h-2z M6,7h2v1h-2z\'/%3E%3C/svg%3E"); background-size: 88px 64px; border: 1px solid rgba(6,182,212,0.5); color: #22d3ee;', html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:6px;">👾 Space Invaders 8-Bit</span><span style="font-size:10px;padding:2px 6px;background:rgba(6,182,212,0.25);color:#22d3ee;border-radius:6px;font-weight:600;">Arcade Pixel</span></div><div style="font-size:10.5px;color:#94a3b8;line-height:1.35;">Retro 8-bit space alien formation with marching arcade animation</div>' },
  compass:  { style: 'background-color: #0b1220; background-image: radial-gradient(circle at center, transparent 28%, rgba(6,182,212,0.15) 29%, transparent 31%), linear-gradient(rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.06) 1px, transparent 1px); background-size: 60px 60px, 30px 30px, 30px 30px; border: 1px solid rgba(6,182,212,0.4); color: #22d3ee;', html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:6px;">🧭 Compass Grid</span><span style="font-size:10px;padding:2px 6px;background:rgba(6,182,212,0.25);color:#22d3ee;border-radius:6px;font-weight:600;">Azimuth Map</span></div><div style="font-size:10.5px;color:#94a3b8;line-height:1.35;">Navigational bearing rings, cardinal lines &amp; azimuth markers</div>' },
  aurora:   { style: 'background: radial-gradient(ellipse at 25% 0%, rgba(74,222,128,0.35) 0%, transparent 60%), radial-gradient(ellipse at 80% 10%, rgba(6,182,212,0.3) 0%, transparent 55%), linear-gradient(180deg, #132238 0%, #0d1527 100%); border: 1px solid rgba(74,222,128,0.4); color: #86efac;', html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:6px;">🌌 Lighter Aurora</span><span style="font-size:10px;padding:2px 6px;background:rgba(74,222,128,0.25);color:#86efac;border-radius:6px;font-weight:600;">Northern Glow</span></div><div style="font-size:10.5px;color:#cbd5e1;line-height:1.35;">Lighter ambient glow with luminous emerald &amp; cyan sky curtains</div>' },
  stars:    { style: 'background-color: #05070f; background-image: radial-gradient(rgba(255,255,255,0.5) 1px, transparent 0), radial-gradient(rgba(255,255,255,0.3) 1px, transparent 0); background-size: 36px 36px, 52px 52px; background-position: 0 0, 18px 18px; border: 1px solid rgba(255,255,255,0.25); color: #e2e8f0;', html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:6px;">⭐ 8-Bit Starfield</span><span style="font-size:10px;padding:2px 6px;background:rgba(255,255,255,0.15);color:#e2e8f0;border-radius:6px;font-weight:600;">Retro Night</span></div><div style="font-size:10.5px;color:#94a3b8;line-height:1.35;">Twinkling retro starfield night sky with gentle animation</div>' },
  summit:   { style: 'background: linear-gradient(180deg, #0b1220 0%, #152238 100%); border: 1px solid rgba(6,182,212,0.4); color: #7dd3fc;', html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:6px;">🏔️ Summit Peaks</span><span style="font-size:10px;padding:2px 6px;background:rgba(6,182,212,0.25);color:#22d3ee;border-radius:6px;font-weight:600;">Expedition</span></div><div style="font-size:10.5px;color:#94a3b8;line-height:1.35;">Distant range silhouettes with contour peak markers</div>' },
  cyber:    { style: 'background-color: #060913; background-image: linear-gradient(rgba(6,182,212,0.22) 1px, transparent 1px), linear-gradient(90deg, rgba(6,182,212,0.22) 1px, transparent 1px), radial-gradient(circle at 50% 100%, rgba(6,182,212,0.25), transparent 70%); background-size: 20px 20px, 20px 20px, 100% 100%; border: 1px solid rgba(6,182,212,0.5); color: #06b6d4;', html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:6px;">🌐 Cyber Perspective Grid</span><span style="font-size:10px;padding:2px 6px;background:rgba(6,182,212,0.25);color:#22d3ee;border-radius:6px;font-weight:600;">Neon Wireframe</span></div><div style="font-size:10.5px;color:#94a3b8;line-height:1.35;">Tron-style luminous neon grid horizon overlay</div>' }
};

var RENDER_MODE_PREVIEWS = {
  standard: {
    style: 'background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.18); color: #f8fafc; font-family: Inter, sans-serif; border-radius: 10px;',
    html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:5px;">🏔️ Sierra Trail</span><span style="font-size:10px;padding:2px 6px;background:rgba(6,182,212,0.2);color:#06b6d4;border-radius:6px;font-weight:600;">4.8 kg · 12 km</span></div><div style="display:flex;align-items:center;gap:8px;"><button type="button" style="padding:4px 10px;background:#06b6d4;color:#0b1021;border:none;border-radius:6px;font-size:10px;font-weight:700;cursor:pointer;">⚡ OPTIMIZE</button><span style="font-size:10.5px;color:#94a3b8;">Weather: Clear 18°C</span></div>'
  },
  pixel: {
    style: 'background: #0b1021; border: 2px solid #06b6d4; color: #06b6d4; font-family: "Pixelify Sans", cursive; font-size: 13px; box-shadow: 3px 3px 0 #000; border-radius: 0px;',
    html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:13px;">👾 SIERRA_TRAIL.EXE</span><span style="font-size:11px;padding:1px 5px;background:#06b6d4;color:#0b1021;font-weight:700;box-shadow:2px 2px 0 #000;">4.8KG</span></div><div style="display:flex;align-items:center;gap:8px;"><button type="button" style="padding:3px 8px;background:#06b6d4;color:#0b1021;border:1px solid #000;font-size:11px;font-weight:700;box-shadow:2px 2px 0 #000;cursor:pointer;">[START]</button><span style="font-size:11px;">18°C CLEAR</span></div>'
  },
  monochrome: {
    style: 'background: #0d0d0d; border: 1px solid #94a3b8; color: #e2e8f0; filter: grayscale(100%); font-family: Inter, sans-serif; border-radius: 8px;',
    html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:5px;">🎬 Sierra Trail</span><span style="font-size:10px;padding:2px 6px;background:rgba(255,255,255,0.2);color:#fff;border-radius:4px;font-weight:600;">4.8 kg · 12 km</span></div><div style="display:flex;align-items:center;gap:8px;"><button type="button" style="padding:4px 10px;background:#fff;color:#000;border:none;border-radius:4px;font-size:10px;font-weight:700;">OPTIMIZE</button><span style="font-size:10.5px;color:#888;">Noir Mode</span></div>'
  },
  sepia: {
    style: 'background: #1a1610; border: 1px solid #d4a359; color: #d4a359; filter: sepia(70%); font-family: Inter, sans-serif; border-radius: 8px;',
    html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:5px;">📜 Sierra Expedition</span><span style="font-size:10px;padding:2px 6px;background:rgba(212,163,89,0.2);color:#d4a359;border-radius:4px;font-weight:600;">4.8 kg · 12 km</span></div><div style="display:flex;align-items:center;gap:8px;"><button type="button" style="padding:4px 10px;background:#d4a359;color:#1a1610;border:none;border-radius:4px;font-size:10px;font-weight:700;">INSPECT</button><span style="font-size:10.5px;color:#a88548;">Parchment View</span></div>'
  },
  'crt-green': {
    style: 'background: #031405; border: 1px solid #33ff33; color: #33ff33; font-family: "VT323", monospace; font-size: 15px; text-shadow: 0 0 5px #33ff33; border-radius: 0px;',
    html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:4px;"><span style="font-weight:700;font-size:15px;">📟 > SIERRA_LOG.SYS</span><span style="font-size:13px;padding:1px 4px;border:1px solid #33ff33;">[4.8KG]</span></div><div style="display:flex;align-items:center;gap:8px;"><button type="button" style="padding:2px 6px;background:#33ff33;color:#031405;border:none;font-size:13px;font-weight:700;">> EXECUTE</button><span style="font-size:13px;opacity:0.8;">[SYS_OK]</span></div>'
  },
  retro: {
    style: 'background: #1a1410; border: 1px solid #d4a373; color: #d4a373; font-family: Georgia, serif; font-size: 13px; filter: sepia(35%) contrast(105%); border-radius: 10px;',
    html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:5px;">📺 Sierra Retro</span><span style="font-size:10px;padding:2px 6px;background:rgba(212,163,115,0.2);color:#d4a373;border-radius:6px;font-weight:600;">VHS Glow</span></div><div style="display:flex;align-items:center;gap:8px;"><button type="button" style="padding:4px 10px;background:#d4a373;color:#1a1410;border:none;border-radius:6px;font-size:10px;font-weight:700;">PLAY ▶</button><span style="font-size:10.5px;color:#a88548;">Warm 70s television warmth</span></div>'
  }
};

var BACKDROP_BG_PRESETS = [
  { color: '#0b0f19', label: 'Deep Navy (Default)' },
  { color: '#050508', label: 'Pure Obsidian' },
  { color: '#000000', label: 'True Black' },
  { color: '#0f172a', label: 'Slate Charcoal' },
  { color: '#07150c', label: 'Dark Pine' },
  { color: '#0e0918', label: 'Midnight Purple' },
  { color: '#18080f', label: 'Deep Wine' },
  { color: '#15120f', label: 'Warm Espresso' },
  { color: '#04111f', label: 'Ocean Depths' },
  { color: '#141414', label: 'Graphite' }
];

function _tintGetCurrent() {
  try {
    var saved = localStorage.getItem('pref_color_tint') || 'default';
    if (saved === 'tod') saved = 'default'; // Legacy ToD migration to backdrop mode
    if (TINT_MIGRATIONS[saved]) {
      saved = TINT_MIGRATIONS[saved];
      try { localStorage.setItem('pref_color_tint', saved); } catch (_) { }
    }
    return saved;
  } catch (e) { return 'default'; }
}

function _backdropGetCurrent() {
  try {
    var saved = localStorage.getItem('pref_backdrop_mode');
    if (!saved) {
      var tint = localStorage.getItem('pref_color_tint');
      saved = (tint === 'tod') ? 'tod' : 'none';
    }
    return saved;
  } catch (e) { return 'none'; }
}

function _backdropGetCustomColor() {
  try {
    return localStorage.getItem('pref_backdrop_custom_color') || '#0b0f19';
  } catch (e) { return '#0b0f19'; }
}

function _renderGetCurrent() {
  try {
    return localStorage.getItem('pref_render_mode') || 'standard';
  } catch (e) { return 'standard'; }
}

function _ensureGoogleFonts() {
  if (typeof document === 'undefined') return;
  if (!document.getElementById('td-custom-render-fonts')) {
    var link = document.createElement('link');
    link.id = 'td-custom-render-fonts';
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Pixelify+Sans:wght@500;700&family=VT323&display=swap';
    document.head.appendChild(link);
  }
}

function _buildSpaceInvadersGameHtml() {
  return ''
    + '<div class="space-invaders-game">'
    + '<div class="si-hud">'
    + '<div class="si-hud-col"><span class="si-hud-label">SCORE &lt;1&gt;</span><span class="si-hud-val">00980</span></div>'
    + '<div class="si-hud-col"><span class="si-hud-label">HI-SCORE</span><span class="si-hud-val">09990</span></div>'
    + '<div class="si-hud-col"><span class="si-hud-label">SCORE &lt;2&gt;</span><span class="si-hud-val">00000</span></div>'
    + '</div>'
    + '<div class="si-ufo-lane">'
    + '<div class="si-ufo">'
    + '<svg class="si-sprite si-sprite-ufo" viewBox="0 0 16 8" width="44" height="22"><path fill="#ef4444" d="M5,0h6v1h-6z M3,1h10v1h-10z M2,2h12v1h-12z M1,3h3v1h-3z M5,3h2v1h-2z M8,3h2v1h-2z M11,3h4v1h-4z M0,4h16v1h-16z M2,5h3v1h-3z M7,5h2v1h-2z M11,5h3v1h-3z M3,6h1v1h-1z M6,6h1v1h-1z M9,6h1v1h-1z M12,6h1v1h-1z M1,7h1v1h-1z M14,7h1v1h-1z"/></svg>'
    + '<span class="si-ufo-score">?300?</span>'
    + '</div>'
    + '</div>'
    + '<div class="si-fleet">'
    + '<div class="si-row si-row-squid">'
    + '<span class="si-alien si-squid"></span><span class="si-alien si-squid"></span><span class="si-alien si-squid"></span><span class="si-alien si-squid"></span><span class="si-alien si-squid"></span><span class="si-alien si-squid"></span><span class="si-alien si-squid"></span><span class="si-alien si-squid"></span><span class="si-alien si-squid"></span><span class="si-alien si-squid"></span>'
    + '</div>'
    + '<div class="si-row si-row-crab">'
    + '<span class="si-alien si-crab"></span><span class="si-alien si-crab"></span><span class="si-alien si-crab"></span><span class="si-alien si-crab"></span><span class="si-alien si-crab"></span><span class="si-alien si-crab"></span><span class="si-alien si-crab"></span><span class="si-alien si-crab"></span><span class="si-alien si-crab"></span><span class="si-alien si-crab"></span>'
    + '</div>'
    + '<div class="si-row si-row-crab">'
    + '<span class="si-alien si-crab"></span><span class="si-alien si-crab"></span><span class="si-alien si-crab"></span><span class="si-alien si-crab"></span><span class="si-alien si-crab"></span><span class="si-alien si-crab"></span><span class="si-alien si-crab"></span><span class="si-alien si-crab"></span><span class="si-alien si-crab"></span><span class="si-alien si-crab"></span>'
    + '</div>'
    + '<div class="si-row si-row-octopus">'
    + '<span class="si-alien si-octopus"></span><span class="si-alien si-octopus"></span><span class="si-alien si-octopus"></span><span class="si-alien si-octopus"></span><span class="si-alien si-octopus"></span><span class="si-alien si-octopus"></span><span class="si-alien si-octopus"></span><span class="si-alien si-octopus"></span><span class="si-alien si-octopus"></span><span class="si-alien si-octopus"></span>'
    + '</div>'
    + '<div class="si-row si-row-octopus">'
    + '<span class="si-alien si-octopus"></span><span class="si-alien si-octopus"></span><span class="si-alien si-octopus"></span><span class="si-alien si-octopus"></span><span class="si-alien si-octopus"></span><span class="si-alien si-octopus"></span><span class="si-alien si-octopus"></span><span class="si-alien si-octopus"></span><span class="si-alien si-octopus"></span><span class="si-alien si-octopus"></span>'
    + '</div>'
    + '</div>'
    + '<div class="si-lasers">'
    + '<div class="si-laser-player"></div>'
    + '<div class="si-laser-alien si-bomb-1"></div>'
    + '<div class="si-laser-alien si-bomb-2"></div>'
    + '<div class="si-laser-alien si-bomb-3"></div>'
    + '</div>'
    + '<div class="si-bunkers">'
    + '<div class="si-bunker"></div><div class="si-bunker"></div><div class="si-bunker"></div><div class="si-bunker"></div>'
    + '</div>'
    + '<div class="si-ground">'
    + '<div class="si-cannon">'
    + '<svg class="si-sprite" viewBox="0 0 13 8" width="40" height="24"><path fill="#22c55e" d="M6,0h1v1h-1z M5,1h3v1h-3z M5,2h3v1h-3z M1,3h11v1h-11z M0,4h13v1h-13z M0,5h13v1h-13z M0,6h13v1h-13z M0,7h13v1h-13z"/></svg>'
    + '</div>'
    + '<div class="si-footer-bar">'
    + '<div class="si-lives"><span>3</span><div class="si-mini-cannon"></div><div class="si-mini-cannon"></div></div>'
    + '<div class="si-credit">CREDIT 00</div>'
    + '</div>'
    + '</div>'
    + '</div>';
}

function _applyAllVisualSettings(tintId, backdropMode, renderMode, customBgColor) {
  customBgColor = customBgColor || _backdropGetCustomColor();
  try {
    localStorage.setItem('pref_color_tint', tintId);
    localStorage.setItem('pref_backdrop_mode', backdropMode);
    localStorage.setItem('pref_render_mode', renderMode);
    if (customBgColor) {
      localStorage.setItem('pref_backdrop_custom_color', customBgColor);
    }
  } catch (_) { }

  var doc = document.documentElement;
  doc.setAttribute('data-color-tint', tintId);
  doc.setAttribute('data-backdrop', backdropMode);
  doc.setAttribute('data-render-mode', renderMode);

  if (backdropMode === 'none' && customBgColor) {
    doc.style.setProperty('--bg', customBgColor);
  } else {
    doc.style.removeProperty('--bg');
  }

  if (renderMode === 'pixel' || renderMode === 'crt-green' || backdropMode === 'invaders') {
    _ensureGoogleFonts();
  }

  // Handle Dynamic Time of Day backdrop
  if (typeof window.globalRenderTimeOfDayBackdrop === 'function') {
    window.globalRenderTimeOfDayBackdrop(new Date().getHours(), backdropMode === 'tod');
  }

  // Handle SVG Backdrops (topo, stars, cyber, invaders)
  var existingBg = document.getElementById('td-svg-backdrop-container');
  if (backdropMode !== 'tod' && backdropMode !== 'none') {
    if (!existingBg) {
      existingBg = document.createElement('div');
      existingBg.id = 'td-svg-backdrop-container';
      existingBg.className = 'td-svg-backdrop-layer';
      document.body.prepend(existingBg);
    }
    existingBg.setAttribute('data-svg-mode', backdropMode);
    existingBg.style.display = 'block';

    if (backdropMode === 'invaders') {
      existingBg.innerHTML = _buildSpaceInvadersGameHtml();
    } else {
      existingBg.innerHTML = '';
    }
  } else if (existingBg) {
    existingBg.style.display = 'none';
    existingBg.innerHTML = '';
  }
}

function _tintBuildHtml(activeSubTab) {
  activeSubTab = activeSubTab || 'tint';
  var currentTint = _tintGetCurrent();
  var currentBackdrop = _backdropGetCurrent();
  var currentRender = _renderGetCurrent();

  var subnavTabs = ''
    + '<div class="tint-subnav-bar">'
    + '<button type="button" class="tint-tab-btn' + (activeSubTab === 'tint' ? ' active' : '') + '" data-subtab="tint">🖼️ Color Tint</button>'
    + '<button type="button" class="tint-tab-btn' + (activeSubTab === 'backdrop' ? ' active' : '') + '" data-subtab="backdrop">🌤️ Backdrop</button>'
    + '<button type="button" class="tint-tab-btn' + (activeSubTab === 'render' ? ' active' : '') + '" data-subtab="render">🖥️ Render Mode</button>'
    + '</div>';

  var bodyContent = '';

  if (activeSubTab === 'tint') {
    var swatches = COLOR_TINTS.map(function (t) {
      var active = t.id === currentTint;
      var badgeHtml = t.isDefault ? '<span class="tint-badge-default">DEFAULT</span>' : '';
      return ''
        + '<button type="button" class="tint-btn" data-tint-id="' + t.id + '" aria-pressed="' + (active ? 'true' : 'false') + '">'
        + '<span class="tint-swatch" style="background: ' + t.color + ';' + (active ? ' box-shadow: 0 0 0 3px var(--accent, #06b6d4), 0 0 16px rgba(6,182,212,0.3);' : '') + '">'
        + '<span class="tint-swatch-icon">' + t.icon + '</span>'
        + (active ? '<span class="tint-swatch-check">✓</span>' : '')
        + '</span>'
        + '<span class="tint-info">'
        + '<span class="tint-label">' + t.label + ' ' + badgeHtml + '</span>'
        + '<span class="tint-desc">' + t.desc + '</span>'
        + '</span>'
        + '</button>';
    }).join('');

    bodyContent = ''
      + '<div class="tint-subtab-view">'
      + '<div class="tint-intro">Choose an accent color wash for surface cards and highlights.</div>'
      + '<div class="tint-list">' + swatches + '</div>'
      + '</div>';
  } else if (activeSubTab === 'backdrop') {
    var currentCustomBg = _backdropGetCustomColor();
    var bgSwatches = BACKDROP_BG_PRESETS.map(function (preset) {
      var isActive = preset.color.toLowerCase() === currentCustomBg.toLowerCase();
      return '<button type="button" class="tint-bg-swatch-btn' + (isActive ? ' active' : '') + '" data-bg-color="' + preset.color + '" title="' + preset.label + '" style="background: ' + preset.color + ';">'
        + (isActive ? '<span class="tint-bg-check">✓</span>' : '')
        + '</button>';
    }).join('');

    var bgColorPickerSection = '<div class="tint-bg-picker-section" id="tint-bg-picker-section">'
      + '<div class="tint-bg-picker-header">'
      + '<span class="tint-bg-picker-title">Canvas Background Color</span>'
      + '<span class="tint-bg-picker-subtitle" id="tint-bg-hex-preview" style="font-size:10px;color:var(--text-secondary,#94a3b8);font-family:monospace;">' + currentCustomBg + '</span>'
      + '</div>'
      + '<div class="tint-bg-presets-grid">' + bgSwatches + '</div>'
      + '<div class="tint-bg-custom-row">'
      + '<div class="tint-bg-color-wrapper" title="Pick custom color" style="background: ' + currentCustomBg + ';">'
      + '<input type="color" class="tint-bg-color-input" id="tint-custom-bg-input" value="' + currentCustomBg + '" aria-label="Pick background color" />'
      + '</div>'
      + '<input type="text" class="tint-bg-hex-input" id="tint-custom-bg-hex" value="' + currentCustomBg + '" placeholder="#0b0f19" maxlength="7" spellcheck="false" aria-label="Hex color code" />'
      + '<button type="button" class="tint-bg-reset-btn" id="tint-custom-bg-reset" title="Reset to default background">Reset</button>'
      + '</div>'
      + '</div>';

    var sectionsHtml = BACKDROP_SECTIONS.map(function (sec) {
      var innerHtml = '';
      if (sec.isCustomOnly) {
        innerHtml = bgColorPickerSection;
      } else {
        var itemsHtml = sec.items.map(function (b) {
          var active = b.id === currentBackdrop;
          var badgeHtml = b.badge ? '<span class="tint-pill-badge">' + b.badge + '</span>' : '';
          return '<button type="button" class="tint-pill-btn' + (active ? ' active' : '') + '" data-backdrop-id="' + b.id + '">'
            + '<span class="tint-pill-title">' + b.icon + ' ' + b.label + ' ' + badgeHtml + '</span>'
            + '<span class="tint-pill-desc">' + b.desc + '</span>'
            + '</button>';
        }).join('');
        innerHtml = '<div class="tint-pills-row">' + itemsHtml + '</div>';
      }

      return '<div class="tint-backdrop-section" data-section-id="' + sec.id + '">'
        + '<div class="tint-backdrop-section-header">'
        + '<div class="tint-backdrop-section-title">' + sec.title + '</div>'
        + '<div class="tint-backdrop-section-desc">' + sec.desc + '</div>'
        + '</div>'
        + innerHtml
        + '</div>';
    }).join('');

    var initialBackdropPrev = (currentBackdrop === 'none')
      ? { style: 'background: ' + currentCustomBg + '; border: 1px solid rgba(255,255,255,0.12); color: #f8fafc;', html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:6px;">🎨 Canvas Background Color</span><span style="font-size:10px;padding:2px 6px;background:rgba(255,255,255,0.08);color:#94a3b8;border-radius:6px;font-weight:600;">Clean Tint</span></div><div style="font-size:10.5px;color:#94a3b8;line-height:1.35;">Solid canvas with selected custom background: <code style="color:var(--accent,#06b6d4);">' + currentCustomBg + '</code></div>' }
      : (BACKDROP_MODE_PREVIEWS[currentBackdrop] || BACKDROP_MODE_PREVIEWS.none);

    var backdropPreviewCard = '<div class="tod-buckets"><div class="tod-buckets-title">Atmosphere Live Preview</div>'
      + '<div class="tint-single-preview" id="tint-single-preview" style="' + initialBackdropPrev.style + '">'
      + initialBackdropPrev.html
      + '</div></div>';

    bodyContent = ''
      + '<div class="tint-subtab-view">'
      + '<div class="tint-intro">Select ambient background atmosphere and dynamic sky effects grouped by type.</div>'
      + sectionsHtml
      + backdropPreviewCard
      + '</div>';
  } else if (activeSubTab === 'render') {
    var renderPills = RENDER_MODES.map(function (r) {
      var active = r.id === currentRender;
      return '<button type="button" class="tint-pill-btn' + (active ? ' active' : '') + '" data-render-id="' + r.id + '">'
        + '<span class="tint-pill-title">' + r.icon + ' ' + r.label + '</span>'
        + '<span class="tint-pill-desc">' + r.desc + '</span>'
        + '</button>';
    }).join('');

    var initialRenderPrev = RENDER_MODE_PREVIEWS[currentRender] || RENDER_MODE_PREVIEWS.standard;
    var renderPreviewCard = '<div class="tod-buckets"><div class="tod-buckets-title">Render Mode Live Preview</div>'
      + '<div class="tint-single-preview" id="tint-single-preview" style="' + initialRenderPrev.style + '">'
      + initialRenderPrev.html
      + '</div></div>';

    bodyContent = ''
      + '<div class="tint-subtab-view">'
      + '<div class="tint-intro">Select global visual engine rendering mode and filter effects.</div>'
      + '<div class="tint-pills-row">' + renderPills + '</div>'
      + renderPreviewCard
      + '</div>';
  }

  return ''
    + '<div class="tint-panel">'
    + subnavTabs
    + bodyContent
    + '</div>';
}

function colorTintPanelMount(slotEl) {
  if (!slotEl) return;
  var activeTab = slotEl.getAttribute('data-active-subtab') || 'tint';
  slotEl.innerHTML = _tintBuildHtml(activeTab);

  // Apply saved initial values
  _applyAllVisualSettings(_tintGetCurrent(), _backdropGetCurrent(), _renderGetCurrent(), _backdropGetCustomColor());

  // Wire Sub-Tab Bar
  slotEl.querySelectorAll('[data-subtab]').forEach(function (tabBtn) {
    tabBtn.addEventListener('click', function () {
      var targetTab = tabBtn.getAttribute('data-subtab');
      slotEl.setAttribute('data-active-subtab', targetTab);
      colorTintPanelMount(slotEl);
    });
  });

  // Wire Tint Clicks
  slotEl.querySelectorAll('[data-tint-id]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var tintId = btn.getAttribute('data-tint-id');
      var curBackdrop = _backdropGetCurrent();
      var curRender = _renderGetCurrent();
      var curCustomBg = _backdropGetCustomColor();
      _applyAllVisualSettings(tintId, curBackdrop, curRender, curCustomBg);

      slotEl.querySelectorAll('[data-tint-id]').forEach(function (b) {
        b.setAttribute('aria-pressed', 'false');
        var swatch = b.querySelector('.tint-swatch');
        if (swatch) {
          var check = swatch.querySelector('.tint-swatch-check');
          if (check) check.remove();
          swatch.style.boxShadow = '';
        }
      });
      btn.setAttribute('aria-pressed', 'true');
      var activeSwatch = btn.querySelector('.tint-swatch');
      if (activeSwatch) {
        activeSwatch.style.boxShadow = '0 0 0 3px var(--accent, #06b6d4), 0 0 16px rgba(6,182,212,0.3)';
        var checkEl = document.createElement('span');
        checkEl.className = 'tint-swatch-check';
        checkEl.textContent = '✓';
        activeSwatch.appendChild(checkEl);
      }
    });
  });

  // Helper to update the single preview card
  function _updateSinglePreview(prevData) {
    var prevEl = slotEl.querySelector('#tint-single-preview');
    if (!prevEl || !prevData) return;
    prevEl.setAttribute('style', prevData.style);
    prevEl.innerHTML = prevData.html;
  }

  // Wire Custom Background Color Controls
  var bgSection = slotEl.querySelector('#tint-bg-picker-section');
  var colorInput = slotEl.querySelector('#tint-custom-bg-input');
  var hexInput = slotEl.querySelector('#tint-custom-bg-hex');
  var hexPreview = slotEl.querySelector('#tint-bg-hex-preview');
  var resetBtn = slotEl.querySelector('#tint-custom-bg-reset');

  function _applyBgColor(newColor) {
    if (!newColor || !newColor.startsWith('#')) return;
    var curTint = _tintGetCurrent();
    var curRender = _renderGetCurrent();
    _applyAllVisualSettings(curTint, 'none', curRender, newColor);

    if (colorInput) colorInput.value = newColor;
    if (hexInput) hexInput.value = newColor;
    if (hexPreview) hexPreview.textContent = newColor;
    var colorWrapper = slotEl.querySelector('.tint-bg-color-wrapper');
    if (colorWrapper) colorWrapper.style.background = newColor;

    // Update preset swatches
    slotEl.querySelectorAll('[data-bg-color]').forEach(function (swatch) {
      var swatchColor = swatch.getAttribute('data-bg-color');
      var isAct = swatchColor.toLowerCase() === newColor.toLowerCase();
      swatch.classList.toggle('active', isAct);
      swatch.innerHTML = isAct ? '<span class="tint-bg-check">✓</span>' : '';
    });

    // Update preview if in none mode
    var prevEl = slotEl.querySelector('#tint-single-preview');
    if (prevEl && _backdropGetCurrent() === 'none') {
      prevEl.setAttribute('style', 'background: ' + newColor + '; border: 1px solid rgba(255,255,255,0.12); color: #f8fafc;');
      prevEl.innerHTML = '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:6px;">⬛ Static Ambient Canvas</span><span style="font-size:10px;padding:2px 6px;background:rgba(255,255,255,0.08);color:#94a3b8;border-radius:6px;font-weight:600;">Custom Tint</span></div><div style="font-size:10.5px;color:#94a3b8;line-height:1.35;">Obsidian canvas with selected custom background: <code style="color:var(--accent,#06b6d4);">' + newColor + '</code></div>';
    }
  }

  slotEl.querySelectorAll('[data-bg-color]').forEach(function (swatch) {
    swatch.addEventListener('click', function () {
      var col = swatch.getAttribute('data-bg-color');
      _applyBgColor(col);
    });
  });

  if (colorInput) {
    colorInput.addEventListener('input', function () {
      _applyBgColor(colorInput.value);
    });
  }

  if (hexInput) {
    hexInput.addEventListener('input', function () {
      var val = hexInput.value.trim();
      if (/^#[0-9a-fA-F]{6}$/.test(val) || /^#[0-9a-fA-F]{3}$/.test(val)) {
        _applyBgColor(val);
      }
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener('click', function () {
      _applyBgColor('#0b0f19');
    });
  }

  // Wire Backdrop Clicks & Hover
  slotEl.querySelectorAll('[data-backdrop-id]').forEach(function (btn) {
    var bId = btn.getAttribute('data-backdrop-id');
    btn.addEventListener('click', function () {
      var curTint = _tintGetCurrent();
      var curRender = _renderGetCurrent();
      var curCustomBg = _backdropGetCustomColor();
      _applyAllVisualSettings(curTint, bId, curRender, curCustomBg);

      slotEl.querySelectorAll('[data-backdrop-id]').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');

      if (bgSection) {
        bgSection.style.display = (bId === 'none') ? 'block' : 'none';
      }

      if (bId === 'none') {
        _updateSinglePreview({
          style: 'background: ' + curCustomBg + '; border: 1px solid rgba(255,255,255,0.12); color: #f8fafc;',
          html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:6px;">⬛ Static Ambient Canvas</span><span style="font-size:10px;padding:2px 6px;background:rgba(255,255,255,0.08);color:#94a3b8;border-radius:6px;font-weight:600;">Custom Tint</span></div><div style="font-size:10.5px;color:#94a3b8;line-height:1.35;">Obsidian canvas with selected custom background: <code style="color:var(--accent,#06b6d4);">' + curCustomBg + '</code></div>'
        });
      } else {
        _updateSinglePreview(BACKDROP_MODE_PREVIEWS[bId]);
      }
    });

    btn.addEventListener('mouseenter', function () {
      if (bId === 'none') {
        var curCustomBg = _backdropGetCustomColor();
        _updateSinglePreview({
          style: 'background: ' + curCustomBg + '; border: 1px solid rgba(255,255,255,0.12); color: #f8fafc;',
          html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:6px;">⬛ Static Ambient Canvas</span><span style="font-size:10px;padding:2px 6px;background:rgba(255,255,255,0.08);color:#94a3b8;border-radius:6px;font-weight:600;">Custom Tint</span></div><div style="font-size:10.5px;color:#94a3b8;line-height:1.35;">Obsidian canvas with selected custom background: <code style="color:var(--accent,#06b6d4);">' + curCustomBg + '</code></div>'
        });
      } else {
        _updateSinglePreview(BACKDROP_MODE_PREVIEWS[bId]);
      }
    });
  });

  var backdropPillsRow = slotEl.querySelector('.tint-pills-row');
  if (backdropPillsRow && activeTab === 'backdrop') {
    backdropPillsRow.addEventListener('mouseleave', function () {
      var curB = _backdropGetCurrent();
      if (curB === 'none') {
        var curCustomBg = _backdropGetCustomColor();
        _updateSinglePreview({
          style: 'background: ' + curCustomBg + '; border: 1px solid rgba(255,255,255,0.12); color: #f8fafc;',
          html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:6px;">⬛ Static Ambient Canvas</span><span style="font-size:10px;padding:2px 6px;background:rgba(255,255,255,0.08);color:#94a3b8;border-radius:6px;font-weight:600;">Custom Tint</span></div><div style="font-size:10.5px;color:#94a3b8;line-height:1.35;">Obsidian canvas with selected custom background: <code style="color:var(--accent,#06b6d4);">' + curCustomBg + '</code></div>'
        });
      } else {
        _updateSinglePreview(BACKDROP_MODE_PREVIEWS[curB]);
      }
    });
  }

  // Wire Render Mode Clicks & Hover
  slotEl.querySelectorAll('[data-render-id]').forEach(function (btn) {
    var rId = btn.getAttribute('data-render-id');
    btn.addEventListener('click', function () {
      var curTint = _tintGetCurrent();
      var curBackdrop = _backdropGetCurrent();
      var curCustomBg = _backdropGetCustomColor();
      _applyAllVisualSettings(curTint, curBackdrop, rId, curCustomBg);

      slotEl.querySelectorAll('[data-render-id]').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      _updateSinglePreview(RENDER_MODE_PREVIEWS[rId]);
    });

    btn.addEventListener('mouseenter', function () {
      _updateSinglePreview(RENDER_MODE_PREVIEWS[rId]);
    });
  });

  if (backdropPillsRow && activeTab === 'render') {
    backdropPillsRow.addEventListener('mouseleave', function () {
      var curR = _renderGetCurrent();
      _updateSinglePreview(RENDER_MODE_PREVIEWS[curR]);
    });
  }
}

function colorTintPanelUnmount() { /* no-op */ }
function colorTintPanelRefresh(slotEl) { colorTintPanelMount(slotEl); }

var ColorTintPanel = {
  mount: colorTintPanelMount,
  unmount: colorTintPanelUnmount,
  refresh: colorTintPanelRefresh,
  getContent: function () { return _tintBuildHtml('tint'); }
};

if (typeof window !== 'undefined') {
  window.ColorTintPanel = ColorTintPanel;
  try {
    var initialRender = _renderGetCurrent();
    var initialTint = _tintGetCurrent();
    var initialBackdrop = _backdropGetCurrent();
    _applyAllVisualSettings(initialTint, initialBackdrop, initialRender);
  } catch (_) { }
}
