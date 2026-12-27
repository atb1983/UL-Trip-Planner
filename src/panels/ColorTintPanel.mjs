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

var _t = function _t(key, fallback) {
  if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
    return window.globalT(key) || fallback || key;
  }
  return fallback || key;
}

/** Map of removed tint IDs → nearest alternative for migration. */
var TINT_MIGRATIONS = {
  plum: 'violet', lavender: 'midnight', amethyst: 'violet',
  blush: 'rose', peony: 'rose',
  honey: 'golden', saffron: 'golden',
  pearl: 'fog', cream: 'warm',
  unsplash: 'default'
};


function _ctSvg(name, fallback) {
  var paths = {
    tint: '<rect x="3" y="4" width="18" height="14" rx="2"></rect><circle cx="8.5" cy="10.5" r="1.6"></circle><path d="M21 14l-4.5-4.5L10 16"></path>',
    backdrop: '<path d="M12 3v2"></path><path d="M12 19v2"></path><path d="M4.2 4.2l1.4 1.4"></path><path d="M18.4 18.4l1.4 1.4"></path><path d="M1 12h2"></path><path d="M21 12h2"></path><path d="M4.2 19.8l1.4-1.4"></path><path d="M18.4 5.6l1.4-1.4"></path><path d="M16 12.5a4.5 4.5 0 0 1-4.5 4.5H8a3.5 3.5 0 1 1 .8-6.9A5 5 0 0 1 16 12.5z"></path>',
    render: '<rect x="3" y="4" width="18" height="12" rx="2"></rect><path d="M8 20h8"></path><path d="M12 16v4"></path>',
    palette: '<path d="M12 3a9 9 0 1 0 0 18h1.2a2.3 2.3 0 0 0 0-4.6h-1a2 2 0 1 1 0-4h1.8A4 4 0 0 0 12 3z"></path><circle cx="7.5" cy="10" r="1"></circle><circle cx="10" cy="7.5" r="1"></circle><circle cx="14" cy="7.5" r="1"></circle>',
    check: '<path d="M5 12.5 9.5 17 19 7.5"></path>',
    play: '<path d="M8 6l9 6-9 6z"></path>',
    mountain: '<path d="M3 18l6-8 4 5 2-2 6 5"></path><path d="M3 18h18"></path>',
    bolt: '<path d="M13 2 4 14h6l-1 8 9-12h-6z"></path>'
  };
  var p = paths[name];
  if (!p) return fallback || '';
  return '<svg class="ct-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + p + '</svg>';
}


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
      { id: 'tod', label: 'Dynamic Time of Day', icon: '🌤️', desc: 'Live solar sky cycle', badge: 'SPECIAL' }
    ]
  },
  {
    id: 'brand',
    title: '🤖 Trip Dialed Brand',
    desc: 'Trip Dialed mascot wallpaper',
    items: [
      { id: 'robot', label: 'Trip Dialed Robot', icon: '🤖', desc: 'Sky-blue wallpaper with the app robot', badge: 'BRAND' }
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
  { id: 'none',     label: 'Custom Canvas',    icon: '🎨', desc: 'Solid canvas background', isDefault: true },
  { id: 'tod',      label: 'Dynamic Time of Day', icon: '🌤️', desc: 'Live solar sky cycle' },
  // User request: the Trip Dialer app robot wallpaper (assets/svg/wallpaper 2.svg)
  // sits right after the time-of-day backdrop in the picker.
  { id: 'robot',    label: 'Trip Dialed Robot', icon: '🤖', desc: 'Sky-blue wallpaper with the app robot' },
  { id: 'invaders', label: 'Space Invaders',   icon: '👾', desc: '8-Bit arcade alien formation' },
  { id: 'stars',    label: '8-Bit Starfield',  icon: '⭐', desc: 'Twinkling retro night sky' },
  { id: 'cyber',    label: 'Cyber Grid',       icon: '🌐', desc: 'Futuristic neon grid' },
  { id: 'compass',  label: 'Compass Grid',     icon: '🧭', desc: 'Expedition azimuth lines' },
  { id: 'summit',   label: 'Summit Peaks',     icon: '🏔️', desc: 'Distant range silhouettes' },
  { id: 'aurora',   label: 'Lighter Aurora',   icon: '🌌', desc: 'Luminous ambient glow' }
];

var RENDER_MODES = [
  { id: 'standard',   label: 'Standard Glass',   icon: '✨', desc: 'Modern glassmorphism', isDefault: true },
  { id: 'pixel',      label: 'Pixel Art 8-Bit',  icon: '👾', desc: 'Chunky 8-bit styling' },
  { id: 'monochrome', label: 'Noir Film',        icon: '🎬', desc: 'High contrast B&W' },
  { id: 'sepia',      label: 'Sepia Map',        icon: '📜', desc: 'Warm vintage tone' },
  { id: 'crt-green',  label: 'CRT Matrix Green', icon: '📟', desc: 'Phosphor scanlines' },
  { id: 'retro',      label: 'Retro TV',         icon: '📺', desc: 'Warm VHS-era glow' },
  { id: 'flat',       label: 'Flat Minimal',     icon: '◻️', desc: 'No gradients, low color' }
];

var BACKDROP_MODE_PREVIEWS = {
  none:     { style: 'background: #0b0f19; border: 1px solid rgba(255,255,255,0.12); color: #f8fafc;', html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:6px;">🎨 ' + _t('preferences.colorTint.preview.backdrop.none.title', 'Canvas Background Color') + '</span><span style="font-size:10px;padding:2px 6px;background:rgba(255,255,255,0.08);color:#94a3b8;border-radius:6px;font-weight:600;">' + _t('preferences.colorTint.preview.backdrop.none.badge', 'Clean Tint') + '</span></div><div style="font-size:10.5px;color:#94a3b8;line-height:1.35;">' + _t('preferences.colorTint.preview.backdrop.none.desc', 'Solid canvas with customized background tone') + '</div>' },
  tod:      { style: 'background: radial-gradient(circle at 20% 30%, rgba(255,215,0,0.5), transparent 50%), linear-gradient(180deg, #1d1836 0%, #7d3544 100%); border: 1px solid rgba(255,215,0,0.4); color: #fff;', html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:6px;">🌤️ ' + _t('preferences.colorTint.preview.backdrop.tod.title', 'Dynamic Time of Day') + '</span><span style="font-size:10px;padding:2px 6px;background:rgba(245,158,11,0.25);color:#fbbf24;border-radius:6px;font-weight:600;">' + _t('preferences.colorTint.preview.backdrop.tod.badge', 'Live Solar Sky') + '</span></div><div style="font-size:10.5px;color:rgba(255,255,255,0.85);line-height:1.35;">' + _t('preferences.colorTint.preview.backdrop.tod.desc', 'Real-time sun & sky lighting synced to your clock') + '</div>' },
  robot:    { style: 'background: linear-gradient(180deg, #3B82F6 0%, #2563EB 45%, #1D4ED8 100%); border: 1px solid rgba(147,197,253,0.5); color: #dbeafe;', html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:6px;">🤖 ' + _t('preferences.colorTint.preview.backdrop.robot.title', 'Trip Dialed Robot') + '</span><span style="font-size:10px;padding:2px 6px;background:rgba(147,197,253,0.25);color:#dbeafe;border-radius:6px;font-weight:600;">' + _t('preferences.colorTint.preview.backdrop.robot.badge', 'Sky Wallpaper') + '</span></div><div style="font-size:10.5px;color:rgba(219,234,254,0.85);line-height:1.35;">' + _t('preferences.colorTint.preview.backdrop.robot.desc', 'Trip Dialed mascot on a bright blue-sky wallpaper') + '</div>' },
  invaders: { style: 'background-color: #050711; background-image: url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'88\' height=\'64\' viewBox=\'0 0 11 8\'%3E%3Cpath fill=\'%2306b6d4\' opacity=\'0.85\' d=\'M2,0h1v1h-1z M8,0h1v1h-1z M3,1h1v1h-1z M7,1h1v1h-1z M2,2h7v1h-7z M1,3h2v1h-2z M4,3h3v1h-3z M8,3h2v1h-2z M0,4h11v1h-11z M0,5h1v1h-1z M2,5h7v1h-7z M10,5h1v1h-1z M0,6h1v1h-1z M2,6h1v1h-1z M8,6h1v1h-1z M10,6h1v1h-1z M3,7h2v1h-2z M6,7h2v1h-2z\'/%3E%3C/svg%3E"); background-size: 88px 64px; border: 1px solid rgba(6,182,212,0.5); color: #22d3ee;', html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:6px;">👾 ' + _t('preferences.colorTint.preview.backdrop.invaders.title', 'Space Invaders 8-Bit') + '</span><span style="font-size:10px;padding:2px 6px;background:rgba(6,182,212,0.25);color:#22d3ee;border-radius:6px;font-weight:600;">' + _t('preferences.colorTint.preview.backdrop.invaders.badge', 'Arcade Pixel') + '</span></div><div style="font-size:10.5px;color:#94a3b8;line-height:1.35;">' + _t('preferences.colorTint.preview.backdrop.invaders.desc', 'Retro 8-bit space alien formation with marching arcade animation') + '</div>' },
  compass:  { style: 'background-color: #0b1220; background-image: radial-gradient(circle at center, transparent 28%, rgba(6,182,212,0.15) 29%, transparent 31%), linear-gradient(rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.06) 1px, transparent 1px); background-size: 60px 60px, 30px 30px, 30px 30px; border: 1px solid rgba(6,182,212,0.4); color: #22d3ee;', html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:6px;">🧭 ' + _t('preferences.colorTint.preview.backdrop.compass.title', 'Compass Grid') + '</span><span style="font-size:10px;padding:2px 6px;background:rgba(6,182,212,0.25);color:#22d3ee;border-radius:6px;font-weight:600;">' + _t('preferences.colorTint.preview.backdrop.compass.badge', 'Azimuth Map') + '</span></div><div style="font-size:10.5px;color:#94a3b8;line-height:1.35;">' + _t('preferences.colorTint.preview.backdrop.compass.desc', 'Navigational bearing rings, cardinal lines & azimuth markers') + '</div>' },
  aurora:   { style: 'background: radial-gradient(ellipse at 25% 0%, rgba(74,222,128,0.35) 0%, transparent 60%), radial-gradient(ellipse at 80% 10%, rgba(6,182,212,0.3) 0%, transparent 55%), linear-gradient(180deg, #132238 0%, #0d1527 100%); border: 1px solid rgba(74,222,128,0.4); color: #86efac;', html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:6px;">🌌 ' + _t('preferences.colorTint.preview.backdrop.aurora.title', 'Lighter Aurora') + '</span><span style="font-size:10px;padding:2px 6px;background:rgba(74,222,128,0.25);color:#86efac;border-radius:6px;font-weight:600;">' + _t('preferences.colorTint.preview.backdrop.aurora.badge', 'Northern Glow') + '</span></div><div style="font-size:10.5px;color:#cbd5e1;line-height:1.35;">' + _t('preferences.colorTint.preview.backdrop.aurora.desc', 'Lighter ambient glow with luminous emerald & cyan sky curtains') + '</div>' },
  stars:    { style: 'background-color: #05070f; background-image: radial-gradient(rgba(255,255,255,0.5) 1px, transparent 0), radial-gradient(rgba(255,255,255,0.3) 1px, transparent 0); background-size: 36px 36px, 52px 52px; background-position: 0 0, 18px 18px; border: 1px solid rgba(255,255,255,0.25); color: #e2e8f0;', html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:6px;">⭐ ' + _t('preferences.colorTint.preview.backdrop.stars.title', '8-Bit Starfield') + '</span><span style="font-size:10px;padding:2px 6px;background:rgba(255,255,255,0.15);color:#e2e8f0;border-radius:6px;font-weight:600;">' + _t('preferences.colorTint.preview.backdrop.stars.badge', 'Retro Night') + '</span></div><div style="font-size:10.5px;color:#94a3b8;line-height:1.35;">' + _t('preferences.colorTint.preview.backdrop.stars.desc', 'Twinkling retro starfield night sky with gentle animation') + '</div>' },
  summit:   { style: 'background: linear-gradient(180deg, #0b1220 0%, #152238 100%); border: 1px solid rgba(6,182,212,0.4); color: #7dd3fc;', html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:6px;">🏔️ ' + _t('preferences.colorTint.preview.backdrop.summit.title', 'Summit Peaks') + '</span><span style="font-size:10px;padding:2px 6px;background:rgba(6,182,212,0.25);color:#22d3ee;border-radius:6px;font-weight:600;">' + _t('preferences.colorTint.preview.backdrop.summit.badge', 'Expedition') + '</span></div><div style="font-size:10.5px;color:#94a3b8;line-height:1.35;">' + _t('preferences.colorTint.preview.backdrop.summit.desc', 'Distant range silhouettes with contour peak markers') + '</div>' },
  cyber:    { style: 'background-color: #060913; background-image: linear-gradient(rgba(6,182,212,0.22) 1px, transparent 1px), linear-gradient(90deg, rgba(6,182,212,0.22) 1px, transparent 1px), radial-gradient(circle at 50% 100%, rgba(6,182,212,0.25), transparent 70%); background-size: 20px 20px, 20px 20px, 100% 100%; border: 1px solid rgba(6,182,212,0.5); color: #06b6d4;', html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:6px;">🌐 ' + _t('preferences.colorTint.preview.backdrop.cyber.title', 'Cyber Perspective Grid') + '</span><span style="font-size:10px;padding:2px 6px;background:rgba(6,182,212,0.25);color:#22d3ee;border-radius:6px;font-weight:600;">' + _t('preferences.colorTint.preview.backdrop.cyber.badge', 'Neon Wireframe') + '</span></div><div style="font-size:10.5px;color:#94a3b8;line-height:1.35;">' + _t('preferences.colorTint.preview.backdrop.cyber.desc', 'Tron-style luminous neon grid horizon overlay') + '</div>' }
};

var RENDER_MODE_PREVIEWS = {
  standard: {
    style: 'background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.18); color: #f8fafc; font-family: Inter, sans-serif; border-radius: 10px;',
    html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:5px;">🏔️ ' + _t('preferences.colorTint.preview.render.standard.title', 'Sierra Trail') + '</span><span style="font-size:10px;padding:2px 6px;background:rgba(6,182,212,0.2);color:#06b6d4;border-radius:6px;font-weight:600;">' + _t('preferences.colorTint.preview.render.standard.badge', '4.8 kg · 12 km') + '</span></div><div style="display:flex;align-items:center;gap:8px;"><button type="button" style="padding:4px 10px;background:#06b6d4;color:#0b1021;border:none;border-radius:6px;font-size:10px;font-weight:700;cursor:pointer;">⚡ ' + _t('preferences.colorTint.preview.render.demo.optimize', 'OPTIMIZE') + '</button><span style="font-size:10.5px;color:#94a3b8;">' + _t('preferences.colorTint.preview.render.standard.weather', 'Weather: Clear 18°C') + '</span></div>'
  },
  pixel: {
    style: 'background: #0b1021; border: 2px solid #06b6d4; color: #06b6d4; font-family: "Pixelify Sans", cursive; font-size: 13px; box-shadow: 3px 3px 0 #000; border-radius: 0px;',
    html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:13px;">👾 ' + _t('preferences.colorTint.preview.render.pixel.title', 'SIERRA_TRAIL.EXE') + '</span><span style="font-size:11px;padding:1px 5px;background:#06b6d4;color:#0b1021;font-weight:700;box-shadow:2px 2px 0 #000;">' + _t('preferences.colorTint.preview.render.pixel.badge', '4.8KG') + '</span></div><div style="display:flex;align-items:center;gap:8px;"><button type="button" style="padding:3px 8px;background:#06b6d4;color:#0b1021;border:1px solid #000;font-size:11px;font-weight:700;box-shadow:2px 2px 0 #000;cursor:pointer;">' + _t('preferences.colorTint.preview.render.demo.start', '[START]') + '</button><span style="font-size:11px;">' + _t('preferences.colorTint.preview.render.pixel.temp', '18°C CLEAR') + '</span></div>'
  },
  monochrome: {
    style: 'background: #0d0d0d; border: 1px solid #94a3b8; color: #e2e8f0; filter: grayscale(100%); font-family: Inter, sans-serif; border-radius: 8px;',
    html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:5px;">🎬 ' + _t('preferences.colorTint.preview.render.monochrome.title', 'Sierra Trail') + '</span><span style="font-size:10px;padding:2px 6px;background:rgba(255,255,255,0.2);color:#fff;border-radius:4px;font-weight:600;">' + _t('preferences.colorTint.preview.render.monochrome.badge', '4.8 kg · 12 km') + '</span></div><div style="display:flex;align-items:center;gap:8px;"><button type="button" style="padding:4px 10px;background:#fff;color:#000;border:none;border-radius:4px;font-size:10px;font-weight:700;">' + _t('preferences.colorTint.preview.render.demo.optimize', 'OPTIMIZE') + '</button><span style="font-size:10.5px;color:#888;">' + _t('preferences.colorTint.preview.render.demo.noirMode', 'Noir Mode') + '</span></div>'
  },
  sepia: {
    style: 'background: #1a1610; border: 1px solid #d4a359; color: #d4a359; filter: sepia(70%); font-family: Inter, sans-serif; border-radius: 8px;',
    html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:5px;">📜 ' + _t('preferences.colorTint.preview.render.sepia.title', 'Sierra Expedition') + '</span><span style="font-size:10px;padding:2px 6px;background:rgba(212,163,89,0.2);color:#d4a359;border-radius:4px;font-weight:600;">' + _t('preferences.colorTint.preview.render.sepia.badge', '4.8 kg · 12 km') + '</span></div><div style="display:flex;align-items:center;gap:8px;"><button type="button" style="padding:4px 10px;background:#d4a359;color:#1a1610;border:none;border-radius:4px;font-size:10px;font-weight:700;">' + _t('preferences.colorTint.preview.render.demo.inspect', 'INSPECT') + '</button><span style="font-size:10.5px;color:#a88548;">' + _t('preferences.colorTint.preview.render.demo.parchmentView', 'Parchment View') + '</span></div>'
  },
  'crt-green': {
    style: 'background: #031405; border: 1px solid #33ff33; color: #33ff33; font-family: "VT323", monospace; font-size: 15px; text-shadow: 0 0 5px #33ff33; border-radius: 0px;',
    html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:4px;"><span style="font-weight:700;font-size:15px;">📟 > ' + _t('preferences.colorTint.preview.render.crtGreen.title', 'SIERRA_LOG.SYS') + '</span><span style="font-size:13px;padding:1px 4px;border:1px solid #33ff33;">' + _t('preferences.colorTint.preview.render.crtGreen.badge', '[4.8KG]') + '</span></div><div style="display:flex;align-items:center;gap:8px;"><button type="button" style="padding:2px 6px;background:#33ff33;color:#031405;border:none;font-size:13px;font-weight:700;">> ' + _t('preferences.colorTint.preview.render.demo.execute', 'EXECUTE') + '</button><span style="font-size:13px;opacity:0.8;">' + _t('preferences.colorTint.preview.render.crtGreen.sysok', '[SYS_OK]') + '</span></div>'
  },
  retro: {
    style: 'background: #1a1410; border: 1px solid #d4a373; color: #d4a373; font-family: Georgia, serif; font-size: 13px; filter: sepia(35%) contrast(105%); border-radius: 10px;',
    html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:5px;">📺 ' + _t('preferences.colorTint.preview.render.retro.title', 'Sierra Retro') + '</span><span style="font-size:10px;padding:2px 6px;background:rgba(212,163,115,0.2);color:#d4a373;border-radius:6px;font-weight:600;">' + _t('preferences.colorTint.preview.render.retro.badge', 'VHS Glow') + '</span></div><div style="display:flex;align-items:center;gap:8px;"><button type="button" style="padding:4px 10px;background:#d4a373;color:#1a1410;border:none;border-radius:6px;font-size:10px;font-weight:700;">' + _t('preferences.colorTint.preview.render.demo.play', 'PLAY ▶') + '</button><span style="font-size:10.5px;color:#a88548;">' + _t('preferences.colorTint.preview.render.demo.warm70s', 'Warm 70s television warmth') + '</span></div>'
  },
  flat: {
    style: 'background: var(--card, #111a2e); color: var(--text-primary, #f8fafc); font-family: Inter, sans-serif; border-radius: 8px; box-shadow: none; border-left: 3px solid var(--accent, #06b6d4);',
    html: '<div style="display:flex;align-items:center;justify-content:space-between;width:100%;margin-bottom:6px;"><span style="font-weight:700;font-size:12px;display:flex;align-items:center;gap:5px;">◻️ ' + _t('preferences.colorTint.preview.render.flat.title', 'Sierra Trail') + '</span><span style="font-size:10px;padding:2px 6px;background:rgba(148,163,184,0.18);color:#cbd5e1;border:1px solid rgba(148,163,184,0.32);border-radius:4px;font-weight:600;">' + _t('preferences.colorTint.preview.render.flat.badge', '4.8 kg · 12 km') + '</span></div><div style="display:flex;align-items:center;gap:8px;"><button type="button" style="padding:4px 10px;background:var(--accent, #06b6d4);color:#0b1021;border:none;border-radius:4px;font-size:10px;font-weight:700;box-shadow:none;">' + _t('preferences.colorTint.preview.render.demo.optimize', 'OPTIMIZE') + '</button><span style="font-size:10.5px;color:var(--text-secondary, #94a3b8);">' + _t('preferences.colorTint.preview.render.flat.note', 'Flat surfaces, accent only') + '</span></div>'
  }
};

// Canvas background presets split into a DARK row + a LIGHT row (user
// request: lighter elements too). Both rows share the same picker contract
// (data-bg-color swatches); light swatches carry a --light modifier so the
// active ✓ stays legible on pale backgrounds.
// Palette balance (user request): the first pass clustered every dark
// preset at near-black and every light preset at near-white, so the
// swatches within each row previewed almost identically ("too dark" /
// "too light, they almost seem the same"). The non-black darks were
// lifted to clearly visible tones and the lights were pulled down to
// mid-lights so each swatch previews distinctly.
var BACKDROP_BG_PRESETS_DARK = [
  { color: '#0b0f19', label: 'Deep Navy (Default)' },
  { color: '#050508', label: 'Pure Obsidian' },
  { color: '#000000', label: 'True Black' },
  { color: '#1e293b', label: 'Slate Charcoal' },
  { color: '#1a2e1e', label: 'Dark Pine' },
  { color: '#241a33', label: 'Midnight Purple' },
  { color: '#34141f', label: 'Deep Wine' },
  { color: '#2e2317', label: 'Warm Espresso' },
  { color: '#0f2a44', label: 'Ocean Depths' },
  { color: '#2a2a2a', label: 'Graphite' }
];

var BACKDROP_BG_PRESETS_LIGHT = [
  { color: '#e8edf2', label: 'Cloud White' },
  { color: '#cbd5e1', label: 'Slate Mist' },
  { color: '#b8b2ae', label: 'Stone Fog' },
  { color: '#ddd5c9', label: 'Warm Parchment' },
  { color: '#f2dfae', label: 'Soft Sand' },
  { color: '#bfe3f5', label: 'Sky Frost' },
  { color: '#c3ecd4', label: 'Pale Moss' },
  { color: '#e6d3f5', label: 'Lilac Haze' },
  { color: '#f4c9cf', label: 'Rose Quartz' },
  { color: '#e0e0df', label: 'Pearl' }
];

// USER REQUEST: visual theme prefs are scoped per signed-in account via
// window.getThemePrefKey (defined in Onboarding_Welcome.html, same precedent
// as getWelcomeSeenKey). Falls back to the bare legacy key when the helper
// is unavailable (early boot, anonymous, tests).
function _themeKey(baseKey) {
  if (typeof window !== 'undefined' && typeof window.getThemePrefKey === 'function') {
    return window.getThemePrefKey(baseKey);
  }
  return baseKey;
}
function _themeGetItem(baseKey) {
  try { return localStorage.getItem(_themeKey(baseKey)); } catch (e) { return null; }
}
function _themeSetItem(baseKey, value) {
  try { localStorage.setItem(_themeKey(baseKey), value); } catch (e) { /* private mode */ }
}

function _tintGetCurrent() {
  try {
    var saved = _themeGetItem('pref_color_tint') || 'default';
    if (saved === 'tod') saved = 'default'; // Legacy ToD migration to backdrop mode
    if (TINT_MIGRATIONS[saved]) {
      saved = TINT_MIGRATIONS[saved];
      _themeSetItem('pref_color_tint', saved);
    }
    return saved;
  } catch (e) { return 'default'; }
}

function _backdropGetCurrent() {
  try {
    var saved = _themeGetItem('pref_backdrop_mode');
    if (!saved) {
      var tint = _themeGetItem('pref_color_tint');
      saved = (tint === 'tod') ? 'tod' : 'none';
    }
    return saved;
  } catch (e) { return 'none'; }
}

function _backdropGetCustomColor() {
  try {
    return _themeGetItem('pref_backdrop_custom_color') || '#0b0f19';
  } catch (e) { return '#0b0f19'; }
}

function _renderGetCurrent() {
  try {
    return _themeGetItem('pref_render_mode') || 'standard';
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
    + '<div class="si-hud-col"><span class="si-hud-label">' + _t('preferences.colorTint.invaders.score', 'SCORE') + ' &lt;1&gt;</span><span class="si-hud-val">00980</span></div>'
    + '<div class="si-hud-col"><span class="si-hud-label">' + _t('preferences.colorTint.invaders.hiscore', 'HI-SCORE') + '</span><span class="si-hud-val">09990</span></div>'
    + '<div class="si-hud-col"><span class="si-hud-label">' + _t('preferences.colorTint.invaders.score', 'SCORE') + ' &lt;2&gt;</span><span class="si-hud-val">00000</span></div>'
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
    + '<div class="si-credit">' + _t('preferences.colorTint.invaders.credit', 'CREDIT') + ' 00</div>'
    + '</div>'
    + '</div>'
    + '</div>';
}

/** Relative luminance (WCAG) of a #rrggbb hex — used to decide whether the
    active canvas reads as a LIGHT background (white text over it needs the
    dark-glass surface treatment). Threshold 0.3 cleanly separates the light
    presets (#b8b2ae ≈ 0.45) from the dark ones (#2a2a2a ≈ 0.03). */
function _isLightHexColor(hex) {
  var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return false;
  var n = parseInt(m[1], 16);
  var r = (n >> 16) & 255;
  var g = (n >> 8) & 255;
  var b = n & 255;
  var lin = function (c) {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  var lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return lum > 0.3;
}

/** The backdrop LAYER — the one element that actually PAINTS a non-ToD
 *  backdrop (robot wallpaper, topo/summit/compass/aurora/stars/cyber patterns,
 *  the invaders arcade screen). `data-backdrop` on <html> only selects the
 *  CSS; without this element a saved pattern backdrop is chosen but invisible.
 *
 *  ONE owner, two callers: the Theme panel (a user pick) and the theme
 *  applier in ModalsController (`globalApplyAccountTheme`, which the shell
 *  boot runs when identity resolves — including the OFFLINE path, where the
 *  dashboard would otherwise come up with the neutral default background).
 *  Both go through here, so whichever path applied the theme last is the one
 *  on screen and the layer can never be left behind or duplicated. Exposed on
 *  the panel bridge (window.ColorTintPanel) for the non-panel caller — no new
 *  global.
 *
 *  A falsy mode is 'none' (nothing selected yet reads as the default canvas). */
function _syncBackdropLayer(backdropMode) {
  backdropMode = backdropMode || 'none';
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

function _applyAllVisualSettings(tintId, backdropMode, renderMode, customBgColor) {
  customBgColor = customBgColor || _backdropGetCustomColor();
  try {
    _themeSetItem('pref_color_tint', tintId);
    _themeSetItem('pref_backdrop_mode', backdropMode);
    _themeSetItem('pref_render_mode', renderMode);
    if (customBgColor) {
      _themeSetItem('pref_backdrop_custom_color', customBgColor);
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

  // Light-canvas detection (user request): when the active canvas is a light
  // tone — a light custom color, or a TOD day sky (the renderer above just
  // stamped data-is-day) — mark html[data-bg-tone="light"] so scoped CSS in
  // ColorTintPanel.css can re-darken every surface placed over the bg
  // (topbar, footer, rail, widget cards, inspector sheets, menus, dialogs).
  // Everything else (pattern backdrops, dark colors, TOD night) stays dark.
  var tone = 'dark';
  if (backdropMode === 'none' && customBgColor && _isLightHexColor(customBgColor)) {
    tone = 'light';
  } else if (backdropMode === 'tod') {
    var todWrap = document.getElementById('tod-backdrop');
    if (todWrap && todWrap.getAttribute('data-is-day') === 'true') tone = 'light';
  } else if (backdropMode === 'robot') {
    // The robot wallpaper is a bright sky-blue scene — treat it as a light
    // canvas so the chrome/section-head light-tone rules keep text readable.
    tone = 'light';
  }
  doc.setAttribute('data-bg-tone', tone);

  // Handle SVG Backdrops (topo, stars, cyber, invaders)
  _syncBackdropLayer(backdropMode);

  // Easter egg hit-target sync (invaders backdrop active → cannon tappable).
  try { _syncInvadersLaunchHit(); } catch (_) { /* best-effort */ }
}

/* ── Easter egg: tapping the animated backdrop's player cannon opens the
   playable Trail Invaders game (src/panels/SpaceInvadersPanel.mjs). The
   backdrop layer itself is pointer-events:none + z-index:0 behind the shell,
   so a small fixed hit-target is layered over the cannon's patrol lane ONLY
   while the invaders backdrop is active. Created/removed by
   _syncInvadersLaunchHit (called from _applyAllVisualSettings). */
var _siLaunchHit = null;

function _openSpaceInvadersGame() {
  try {
    if (typeof window === 'undefined') return;
    if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
      window.globalRightInspector.mountPanel('space-invaders', null, { fullscreen: true });
    }
  } catch (_) { /* best-effort easter egg */ }
}

function _siLaunchOpen() {
  _openSpaceInvadersGame();
}

function _syncInvadersLaunchHit() {
  if (typeof document === 'undefined') return;
  var isInvaders = _backdropGetCurrent() === 'invaders';
  if (!isInvaders) {
    if (_siLaunchHit && _siLaunchHit.parentNode) _siLaunchHit.parentNode.removeChild(_siLaunchHit);
    _siLaunchHit = null;
    return;
  }
  if (_siLaunchHit) return;
  var hit = document.createElement('div');
  hit.id = 'si-cannon-hit';
  hit.setAttribute('role', 'button');
  hit.setAttribute('tabindex', '0');
  hit.setAttribute('aria-label', _t('preferences.colorTint.invaders.play', 'Play Trail Invaders'));
  hit.setAttribute('title', _t('preferences.colorTint.invaders.play', 'Play Trail Invaders'));
  var hint = document.createElement('span');
  hint.className = 'si-hit-play-hint';
  hint.innerHTML = _ctSvg('play','▶') + ' ' + _t('preferences.colorTint.invaders.play', 'PLAY');
  hit.appendChild(hint);
  hit.addEventListener('click', _siLaunchOpen);
  hit.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); _siLaunchOpen(); }
  });
  document.body.appendChild(hit);
  _siLaunchHit = hit;
}

function _tintBuildHtml(activeSubTab) {
  activeSubTab = activeSubTab || 'tint';
  var currentTint = _tintGetCurrent();
  var currentBackdrop = _backdropGetCurrent();
  var currentRender = _renderGetCurrent();

  var subnavTabs = ''
    + '<div class="tint-subnav-bar">'
    + '<button type="button" class="tint-tab-btn' + (activeSubTab === 'tint' ? ' active' : '') + '" data-subtab="tint">' + _ctSvg('tint','🖼️') + ' ' + _t('preferences.colorTint.tab.tint', 'Color Tint') + '</button>'
    + '<button type="button" class="tint-tab-btn' + (activeSubTab === 'backdrop' ? ' active' : '') + '" data-subtab="backdrop">' + _ctSvg('backdrop','🌤️') + ' ' + _t('preferences.colorTint.tab.backdrop', 'Backdrop') + '</button>'
    + '<button type="button" class="tint-tab-btn' + (activeSubTab === 'render' ? ' active' : '') + '" data-subtab="render">' + _ctSvg('render','🖥️') + ' ' + _t('preferences.colorTint.tab.render', 'Render Mode') + '</button>'
    + '</div>';

  var bodyContent = '';

  if (activeSubTab === 'tint') {
    var swatches = COLOR_TINTS.map(function (t) {
      var active = t.id === currentTint;
      var badgeHtml = t.isDefault ? '<span class="tint-badge-default">' + _t('preferences.colorTint.badge.default', 'DEFAULT') + '</span>' : '';
      // The whole card takes the tint color (user request) so each button
      // previews the ACTUAL tinted surface — the tint is the card's
      // background, not a tiny swatch. The inner swatch becomes a neutral
      // icon tile (the active ring + ✓ still live there).
      return ''
        + '<button type="button" class="tint-btn" data-tint-id="' + t.id + '" aria-pressed="' + (active ? 'true' : 'false') + '" style="background: ' + t.color + ';">'
        + '<span class="tint-swatch">'
        + '<span class="tint-swatch-icon">' + t.icon + '</span>'
        + (active ? '<span class="tint-swatch-check">' + _ctSvg('check','✓') + '</span>' : '')
        + '</span>'
        + '<span class="tint-info">'
        + '<span class="tint-label">' + _t('preferences.colorTint.tint.' + t.id, t.label) + ' ' + badgeHtml + '</span>'
        + '<span class="tint-desc">' + _t('preferences.colorTint.tint.' + t.id + '.desc', t.desc) + '</span>'
        + '</span>'
        + '</button>';
    }).join('');

    bodyContent = ''
      + '<div class="tint-subtab-view">'
      + '<div class="tint-intro">' + _t('preferences.colorTint.intro.tint', 'Choose an accent color wash for surface cards and highlights.') + '</div>'
      + '<div class="tint-list">' + swatches + '</div>'
      + '</div>';
  } else if (activeSubTab === 'backdrop') {
    var currentCustomBg = _backdropGetCustomColor();
    // Two preset tone rows (user request): row 1 dark, row 2 light. Light
    // swatches get a --light modifier so the active ✓ stays legible.
    function _bgSwatchHtml(preset, light) {
      var isActive = preset.color.toLowerCase() === currentCustomBg.toLowerCase();
      return '<button type="button" class="tint-bg-swatch-btn' + (light ? ' tint-bg-swatch-btn--light' : '') + (isActive ? ' active' : '') + '" data-bg-color="' + preset.color + '" title="' + preset.label + '" style="background: ' + preset.color + ';">'
        + (isActive ? '<span class="tint-bg-check">' + _ctSvg('check','✓') + '</span>' : '')
        + '</button>';
    }
    var darkSwatches = BACKDROP_BG_PRESETS_DARK.map(function (p) { return _bgSwatchHtml(p, false); }).join('');
    var lightSwatches = BACKDROP_BG_PRESETS_LIGHT.map(function (p) { return _bgSwatchHtml(p, true); }).join('');

    // The custom color controls (picker + hex + reset) live in a popover
    // toggled by the 🎨 icon in the header (user request) instead of a
    // permanent inline row.
    var bgColorPickerSection = '<div class="tint-bg-picker-section" id="tint-bg-picker-section">'
      + '<div class="tint-bg-picker-header">'
      + '<span class="tint-bg-picker-title">' + _t('preferences.colorTint.bgPicker.title', 'Canvas Background Color') + '</span>'
      // The hex readout was removed from the header (user request) — the
      // current color is visible on the toggle's mini swatch + the Custom
      // Canvas pill preview, so the extra monospace text is noise.
      + '<span class="tint-bg-picker-actions">'
      + '<button type="button" class="tint-bg-custom-toggle" id="tint-custom-bg-toggle" aria-expanded="false" aria-haspopup="dialog" title="Pick a custom background color" data-i18n-title="preferences.colorTint.pickCustomBg">'
      + '<span class="tint-bg-custom-swatch" style="background: ' + currentCustomBg + ';"></span>'
      + _ctSvg('palette','🎨') + ' ' + _t('preferences.colorTint.bgPicker.custom', 'Custom')
      + '</button>'
      + '</span>'
      + '</div>'
      + '<div class="tint-bg-tone-row">'
      + '<span class="tint-bg-tone-label">' + _t('preferences.colorTint.tone.dark', 'Dark tones') + '</span>'
      + '<div class="tint-bg-presets-grid">' + darkSwatches + '</div>'
      + '</div>'
      + '<div class="tint-bg-tone-row">'
      + '<span class="tint-bg-tone-label">' + _t('preferences.colorTint.tone.light', 'Light tones') + '</span>'
      + '<div class="tint-bg-presets-grid">' + lightSwatches + '</div>'
      + '</div>'
      + '<div class="tint-bg-popover" id="tint-bg-custom-popover" hidden>'
      + '<div class="tint-bg-custom-row">'
      + '<div class="tint-bg-color-wrapper" title="' + _t('preferences.colorTint.pickCustom', 'Pick custom color') + '" style="background: ' + currentCustomBg + ';">'
      + '<input type="color" class="tint-bg-color-input" id="tint-custom-bg-input" value="' + currentCustomBg + '" aria-label="' + _t('panel.colorTint.pickBg', 'Pick background color') + '" />'
      + '</div>'
      + '<input type="text" class="tint-bg-hex-input" id="tint-custom-bg-hex" value="' + currentCustomBg + '" placeholder="#0b0f19" maxlength="7" spellcheck="false" aria-label="' + _t('panel.colorTint.hexAria', 'Hex color code') + '" />'
      + '<button type="button" class="tint-bg-reset-btn" id="tint-custom-bg-reset" title="Reset to default background" data-i18n-title="preferences.colorTint.resetDefaultBg">' + _t('preferences.colorTint.reset', 'Reset') + '</button>'
      + '</div>'
      + '</div>'
      + '</div>';

    // Flat pill row of EVERY backdrop mode — mirrors the Render Mode tab
    // (user request: simplify the Backdrop tab without losing features).
    // The old grouped-section layout (BACKDROP_SECTIONS) is retired from
    // rendering; BACKDROP_SECTIONS stays as the data catalogue.
    // Each pill carries its OWN mini live preview (user request) so the
    // dedicated Atmosphere Live Preview card is unnecessary. 'none' shows
    // the user's chosen custom canvas color; the rest reuse the same
    // preview style data the old card used (border stripped so the pill
    // thumb border + active ring stay consistent).
    var backdropPills = BACKDROP_MODES.map(function (b) {
      var active = b.id === currentBackdrop;
      var badgeHtml = b.isDefault ? '<span class="tint-badge-default">' + _t('preferences.colorTint.badge.default', 'DEFAULT') + '</span>' : '';
      var pillPrevStyle = (b.id === 'none')
        ? 'background: ' + currentCustomBg + ';'
        : (BACKDROP_MODE_PREVIEWS[b.id] || BACKDROP_MODE_PREVIEWS.none).style.replace(/border:[^;]+;/g, '');
      return '<button type="button" class="tint-pill-btn' + (active ? ' active' : '') + '" data-backdrop-id="' + b.id + '">'
        + badgeHtml
        + '<span class="tint-pill-preview" style="' + pillPrevStyle + '" aria-hidden="true"></span>'
        + '<span class="tint-pill-title">' + b.icon + ' ' + _t('preferences.colorTint.backdrop.' + b.id, b.label) + '</span>'
        + '<span class="tint-pill-desc">' + _t('preferences.colorTint.backdrop.' + b.id + '.desc', b.desc) + '</span>'
        + '</button>';
    }).join('');

    bodyContent = ''
      + '<div class="tint-subtab-view">'
      + '<div class="tint-intro">' + _t('preferences.colorTint.intro.backdrop', 'Choose an ambient background atmosphere \u2014 or keep a solid custom canvas color.') + '</div>'
      + '<div class="tint-pills-row">' + backdropPills + '</div>'
      // Custom canvas color picker — only relevant for the Custom Canvas
      // (none) mode; the click handler toggles its visibility.
      + bgColorPickerSection
      + '</div>';
  } else if (activeSubTab === 'render') {
    // Each pill carries its own mini live preview (user request) so the
    // dedicated Render Mode Live Preview card is unnecessary. Border is
    // stripped so the pill thumb border + active ring stay consistent.
    var renderPills = RENDER_MODES.map(function (r) {
      var active = r.id === currentRender;
      var badgeHtml = r.isDefault ? '<span class="tint-badge-default">' + _t('preferences.colorTint.badge.default', 'DEFAULT') + '</span>' : '';
      var pillPrevStyle = (RENDER_MODE_PREVIEWS[r.id] || RENDER_MODE_PREVIEWS.standard).style.replace(/border:[^;]+;/g, '');
      return '<button type="button" class="tint-pill-btn' + (active ? ' active' : '') + '" data-render-id="' + r.id + '">'
        + badgeHtml
        + '<span class="tint-pill-preview" style="' + pillPrevStyle + '" aria-hidden="true"></span>'
        + '<span class="tint-pill-title">' + r.icon + ' ' + _t('preferences.colorTint.render.' + r.id, r.label) + '</span>'
        + '<span class="tint-pill-desc">' + _t('preferences.colorTint.render.' + r.id + '.desc', r.desc) + '</span>'
        + '</button>';
    }).join('');

    bodyContent = ''
      + '<div class="tint-subtab-view">'
      + '<div class="tint-intro">' + _t('preferences.colorTint.intro.render', 'Select global visual engine rendering mode and filter effects.') + '</div>'
      + '<div class="tint-pills-row">' + renderPills + '</div>'
      + '</div>';
  }

  return ''
    + '<div class="tint-panel">'
    // Combined live preview (user request): at the top of the panel, on
    // every tab, a mini app surface composited from the CURRENT color tint
    // (card background) + selected backdrop (stage background) + selected
    // render mode (treatment via data-combo-render). The wrapper survives
    // tab re-mounts so _updateComboPreview can swap its innerHTML in place.
    + '<div class="tint-combo-wrap" id="tint-combo-wrap">' + _comboPreviewHtml() + '</div>'
    + subnavTabs
    + bodyContent
    + '</div>';
}

// ── Combined live preview (color tint + backdrop + render mode) ────────
// Reuses the same preview data the pills use (BACKDROP_MODE_PREVIEWS
// styles for the stage backdrop), so the combined view always matches the
// per-pill mini previews. The tint card is a skeleton app surface so you
// see how the actual tinted card looks over the selected backdrop.
function _comboPreviewHtml() {
  var tint = _tintGetCurrent();
  var backdrop = _backdropGetCurrent();
  var render = _renderGetCurrent();
  var customBg = _backdropGetCustomColor();

  var tintDef = null;
  for (var i = 0; i < COLOR_TINTS.length; i += 1) {
    if (COLOR_TINTS[i].id === tint) { tintDef = COLOR_TINTS[i]; break; }
  }
  var tintColor = tintDef ? tintDef.color : 'var(--bg, #0b0f19)';
  var tintLabel = tintDef ? tintDef.label : tint;

  var backdropDef = null;
  for (var j = 0; j < BACKDROP_MODES.length; j += 1) {
    if (BACKDROP_MODES[j].id === backdrop) { backdropDef = BACKDROP_MODES[j]; break; }
  }
  var backdropLabel = backdropDef ? backdropDef.label : backdrop;
  // Stage backdrop: the pill preview style (border + color stripped — the
  // frame and text colors belong to the pills; here the tint card + caption
  // own the foreground). Custom Canvas uses the user's chosen color.
  var stageStyle = (backdrop === 'none')
    ? 'background: ' + customBg + ';'
    : ((BACKDROP_MODE_PREVIEWS[backdrop] || BACKDROP_MODE_PREVIEWS.none).style
        .replace(/border:[^;]+;/g, '')
        .replace(/color:[^;]+;/g, ''));

  var renderDef = null;
  for (var k = 0; k < RENDER_MODES.length; k += 1) {
    if (RENDER_MODES[k].id === render) { renderDef = RENDER_MODES[k]; break; }
  }
  var renderLabel = renderDef ? renderDef.label : render;

  return ''
    + '<div class="tint-combo-preview" data-combo-render="' + render + '">'
    + '<div class="tint-combo-stage" style="' + stageStyle + '">'
    + '<div class="tint-combo-card" style="background: ' + tintColor + ';">'
    + '<div class="tint-combo-card-head">'
    + '<span class="tint-combo-card-title">' + _ctSvg('mountain','🏔️') + ' ' + _t('preferences.colorTint.combo.cardTitle', 'Sierra Trail') + '</span>'
    + '<span class="tint-combo-card-chip">' + _t('preferences.colorTint.combo.metric', '4.8 kg · 12 km') + '</span>'
    + '</div>'
    + '<div class="tint-combo-card-lines">'
    + '<span class="tint-combo-line" style="width:82%;"></span>'
    + '<span class="tint-combo-line" style="width:64%;"></span>'
    + '<span class="tint-combo-line tint-combo-line-accent" style="width:71%;"></span>'
    + '</div>'
    + '<div class="tint-combo-card-btn">' + _ctSvg('bolt','⚡') + ' ' + _t('preferences.colorTint.combo.optimize', 'OPTIMIZE') + '</div>'
    + '</div>'
    + '</div>'
    + '<div class="tint-combo-caption">'
    + '<span class="tint-combo-caption-item">' + _ctSvg('tint','🖼️') + ' ' + _t('preferences.colorTint.tint.' + tint, tintLabel) + '</span>'
    + '<span class="tint-combo-caption-sep">·</span>'
    + '<span class="tint-combo-caption-item">' + _ctSvg('backdrop','🌤️') + ' ' + _t('preferences.colorTint.backdrop.' + backdrop, backdropLabel) + '</span>'
    + '<span class="tint-combo-caption-sep">·</span>'
    + '<span class="tint-combo-caption-item">' + _ctSvg('render','🖥️') + ' ' + _t('preferences.colorTint.render.' + render, renderLabel) + '</span>'
    + '</div>'
    + '</div>';
}

function _updateComboPreview(slotEl) {
  var wrap = slotEl.querySelector('#tint-combo-wrap');
  if (wrap) wrap.innerHTML = _comboPreviewHtml();
}

// The custom-color popover's open state, owned by the most recent mount.
// Document-level dismiss listeners wire once per slot (data-bg-popover-wired)
// and read this — no window global, no listener growth across remounts.
var _activeBgPopover = null;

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
      _updateComboPreview(slotEl);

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
        checkEl.innerHTML = _ctSvg('check','✓');
        activeSwatch.appendChild(checkEl);
      }
    });
  });

  // Wire Custom Background Color Controls
  var bgSection = slotEl.querySelector('#tint-bg-picker-section');
  var colorInput = slotEl.querySelector('#tint-custom-bg-input');
  var hexInput = slotEl.querySelector('#tint-custom-bg-hex');
  var resetBtn = slotEl.querySelector('#tint-custom-bg-reset');
  var customToggle = slotEl.querySelector('#tint-custom-bg-toggle');
  var customPopover = slotEl.querySelector('#tint-bg-custom-popover');

  function _setPopoverOpen(open) {
    // Attribute-based toggle (setAttribute/removeAttribute) so the hidden
    // state reflects in both the real DOM and the sandbox DOM.
    if (customPopover) {
      if (open) customPopover.removeAttribute('hidden');
      else customPopover.setAttribute('hidden', '');
    }
    if (customToggle) {
      customToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      customToggle.classList.toggle('active', open);
    }
  }

  _activeBgPopover = {
    popover: customPopover,
    toggle: customToggle,
    close: function () { _setPopoverOpen(false); }
  };

  if (customToggle && customPopover) {
    customToggle.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      _setPopoverOpen(customPopover.hasAttribute('hidden'));
    });
    customToggle.addEventListener('keydown', function (e) {
      if (e && e.key === 'Escape' && !customPopover.hasAttribute('hidden')) _setPopoverOpen(false);
    });
  }

  // Outside-click / Escape dismiss, wired ONCE per slot (the slot survives
  // tab re-mounts; innerHTML does not). The handlers read the module-level
  // _activeBgPopover so they always target the current popover instance.
  if (!slotEl.getAttribute('data-bg-popover-wired')) {
    slotEl.setAttribute('data-bg-popover-wired', '1');
    document.addEventListener('click', function (e) {
      var api = _activeBgPopover;
      if (!api || !api.popover || api.popover.hidden) return;
      if (e && e.target && e.target.closest) {
        if (e.target.closest('#tint-bg-custom-popover')) return;
        if (e.target.closest('#tint-custom-bg-toggle')) return;
      }
      api.close();
    });
    document.addEventListener('keydown', function (e) {
      if (e && e.key === 'Escape' && _activeBgPopover) _activeBgPopover.close();
    });
  }

  function _applyBgColor(newColor) {
    if (!newColor || !newColor.startsWith('#')) return;
    var curTint = _tintGetCurrent();
    var curRender = _renderGetCurrent();
    _applyAllVisualSettings(curTint, 'none', curRender, newColor);

    if (colorInput) colorInput.value = newColor;
    if (hexInput) hexInput.value = newColor;
    var colorWrapper = slotEl.querySelector('.tint-bg-color-wrapper');
    if (colorWrapper) colorWrapper.style.background = newColor;
    var toggleSwatch = slotEl.querySelector('.tint-bg-custom-swatch');
    if (toggleSwatch) toggleSwatch.style.background = newColor;

    // Picking a color is a commit — close the popover.
    _setPopoverOpen(false);

    // Update preset swatches
    slotEl.querySelectorAll('[data-bg-color]').forEach(function (swatch) {
      var swatchColor = swatch.getAttribute('data-bg-color');
      var isAct = swatchColor.toLowerCase() === newColor.toLowerCase();
      swatch.classList.toggle('active', isAct);
      swatch.innerHTML = isAct ? '<span class="tint-bg-check">' + _ctSvg('check','✓') + '</span>' : '';
    });

    // Keep the Custom Canvas pill's mini preview in sync with the new color.
    var nonePill = slotEl.querySelector('[data-backdrop-id="none"]');
    if (nonePill) {
      var nonePrev = nonePill.querySelector('.tint-pill-preview');
      if (nonePrev) nonePrev.style.background = newColor;
    }

    // The combined top preview shows the chosen canvas color on the stage
    // (only matters when the Custom Canvas backdrop is active).
    _updateComboPreview(slotEl);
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

  // Wire Backdrop Clicks
  slotEl.querySelectorAll('[data-backdrop-id]').forEach(function (btn) {
    var bId = btn.getAttribute('data-backdrop-id');
    btn.addEventListener('click', function () {
      var curTint = _tintGetCurrent();
      var curRender = _renderGetCurrent();
      var curCustomBg = _backdropGetCustomColor();
      _applyAllVisualSettings(curTint, bId, curRender, curCustomBg);
      _updateComboPreview(slotEl);

      slotEl.querySelectorAll('[data-backdrop-id]').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');

      if (bgSection) {
        bgSection.style.display = (bId === 'none') ? 'block' : 'none';
      }
    });
  });

  // Wire Render Mode Clicks
  slotEl.querySelectorAll('[data-render-id]').forEach(function (btn) {
    var rId = btn.getAttribute('data-render-id');
    btn.addEventListener('click', function () {
      var curTint = _tintGetCurrent();
      var curBackdrop = _backdropGetCurrent();
      var curCustomBg = _backdropGetCustomColor();
      _applyAllVisualSettings(curTint, curBackdrop, rId, curCustomBg);
      _updateComboPreview(slotEl);

      slotEl.querySelectorAll('[data-render-id]').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
    });
  });
}

function colorTintPanelUnmount() { /* no-op */ }
function colorTintPanelRefresh(slotEl) { colorTintPanelMount(slotEl); }

var ColorTintPanel = {
  mount: colorTintPanelMount,
  unmount: colorTintPanelUnmount,
  refresh: colorTintPanelRefresh,
  getContent: function () { return _tintBuildHtml('tint'); },
  // The backdrop layer seam (see _syncBackdropLayer): the theme applier in
  // ModalsController applies a saved backdrop through this, so a pattern
  // backdrop is PAINTED on boot (online and offline) instead of only after the
  // Theme panel is opened.
  syncBackdropLayer: _syncBackdropLayer
};

if (typeof window !== 'undefined') {
  window.ColorTintPanel = ColorTintPanel;
  // First paint is owned by globalApplyAccountTheme once identity resolves.
  // Theme prefs are per-account; this classic include evaluates before
  // /api/auth/check answers, so reading the unscoped keys here would paint a
  // previous account's theme (and write it back under the bare keys) before
  // the real account's theme lands. Apply only when identity is already known
  // (e.g. offline snapshot hydration mounted the module late).
  try {
    var _bootIdentity = (typeof window.__userIdentity === 'object' && window.__userIdentity) ? window.__userIdentity : null;
    if (_bootIdentity && _bootIdentity.email) {
      var initialRender = _renderGetCurrent();
      var initialTint = _tintGetCurrent();
      var initialBackdrop = _backdropGetCurrent();
      _applyAllVisualSettings(initialTint, initialBackdrop, initialRender);
    }
  } catch (_) { }
}
