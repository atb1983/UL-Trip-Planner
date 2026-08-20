/**
 * NearEventsWidget.mjs — dashboard "Near Events" widget.
 * ======================================================
 * Shows interesting things happening today or soon:
 *   - Sunset/sunrise times
 *   - Upcoming celestial events (eclipses, meteor showers, etc.)
 *   - Seasonal markers (solstice, equinox)
 *   - Golden hour windows
 *
 * Reskin (2026-07): design-token pass — night-sky hero banner with a
 * starfield medallion, per-event-type tinted icon tiles, hover-lift cards,
 * and prefers-reduced-motion respect. Public contract unchanged:
 *   window.mountNearEventsWidget(slotEl, props) → fills slot.innerHTML
 *   window.unmountNearEventsWidget(slotEl)     → clears slot
 *   data-binds: ne-count / ne-first-event / ne-list / ne-empty
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 */

  'use strict';

  // ── Self-contained widget CSS (declared BEFORE the template so the
  //    <style> tag never receives `undefined` — the original file had
  //    TEMPLATE reference NE_CSS before its var declaration) ──────────
  var NE_CSS = ''
    // ── Hero banner — flat event summary (no grid or random starfield) ──
    + '.ne-hero{position:relative;display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:var(--radius,12px);border:1px solid rgba(167,139,250,0.22);background:linear-gradient(135deg,rgba(167,139,250,0.12),rgba(6,182,212,0.07)),var(--card,#111a2e);overflow:hidden;margin-bottom:10px}'
    + '.ne-medal{position:relative;z-index:1;display:flex;align-items:center;justify-content:center;width:44px;height:44px;flex-shrink:0;border-radius:12px;font-size:22px;background:rgba(167,139,250,0.16);border:1px solid rgba(167,139,250,0.4);box-shadow:inset 0 1px 0 rgba(255,255,255,0.08)}'
    + '.ne-hero-body{position:relative;z-index:1;flex:1;min-width:0}'
    + '.ne-hero-tag{font-size:8.5px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase;color:var(--accent-purple,#a78bfa);margin-bottom:2px}'
    + '.ne-hero-name{font-family:Outfit,sans-serif;font-weight:800;font-size:13.5px;color:var(--text-primary,#f8fafc);line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    + '.ne-hero-when{position:relative;z-index:1;margin-top:3px;font-size:9.5px;font-weight:700;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.ne-hero-count{position:relative;z-index:1;flex-shrink:0;font-family:Outfit,sans-serif;font-weight:800;font-size:11px;color:var(--warning,#f59e0b);background:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.3);padding:3px 9px;border-radius:999px}'
    // ── Event list + cards ──
    + '.ne-list{display:flex;flex-direction:column;gap:8px}'
    + '.ne-card{display:flex;align-items:center;gap:10px;padding:9px 11px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);border-radius:var(--radius-sm,8px);cursor:default;transition:background 0.18s ease,border-color 0.18s ease,transform 0.18s ease,box-shadow 0.18s ease}'
    + '.ne-card:hover{background:rgba(255,255,255,0.055);border-color:rgba(255,255,255,0.14);transform:translateY(-1px);box-shadow:0 8px 20px rgba(0,0,0,0.28)}'
    + '.ne-card.is-today{border-color:rgba(6,182,212,0.45);background:linear-gradient(90deg,rgba(6,182,212,0.12),rgba(255,255,255,0.03));animation:ne-today-glow 2.6s ease-in-out infinite}'
    + '@keyframes ne-today-glow{0%,100%{box-shadow:0 0 0 0 rgba(6,182,212,0)}50%{box-shadow:0 0 0 5px rgba(6,182,212,0.10)}}'
    // Per-type icon tiles (design-token tints)
    + '.ne-tile{display:flex;align-items:center;justify-content:center;width:34px;height:34px;flex-shrink:0;border-radius:10px;font-size:16px;border:1px solid rgba(255,255,255,0.09);background:rgba(255,255,255,0.04)}'
    + '.ne-tile-sun{background:rgba(245,158,11,0.16);border-color:rgba(245,158,11,0.3)}'
    + '.ne-tile-golden{background:rgba(251,146,60,0.16);border-color:rgba(251,146,60,0.3)}'
    + '.ne-tile-season{background:rgba(16,185,129,0.16);border-color:rgba(16,185,129,0.3)}'
    + '.ne-tile-meteor{background:rgba(167,139,250,0.18);border-color:rgba(167,139,250,0.32)}'
    + '.ne-tile-eclipse{background:rgba(148,163,184,0.16);border-color:rgba(148,163,184,0.28)}'
    + '.ne-tile-neo{background:rgba(239,68,68,0.14);border-color:rgba(239,68,68,0.28)}'
    + '.ne-tile-planet{background:rgba(59,130,246,0.16);border-color:rgba(59,130,246,0.3)}'
    + '.ne-tile-moon{background:rgba(6,182,212,0.16);border-color:rgba(6,182,212,0.3)}'
    + '.ne-tile-default{background:rgba(245,158,11,0.12);border-color:rgba(245,158,11,0.22)}'
    // Thumbnail fill — the shared EventImageHelper chain resolves a photo
    // (Wikipedia/Unsplash) and swaps it in place of the emoji tile.
    + '.ne-tile.has-img{overflow:hidden;padding:0}'
    + '.ne-tile-img{display:block;width:100%;height:100%;object-fit:cover;border-radius:inherit}'
    + '.ne-body{flex:1;min-width:0}'
    + '.ne-title{font-size:11.5px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:Outfit,sans-serif;line-height:1.3;margin-bottom:2px}'
    + '.ne-desc{font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.4}'
    // Urgency pills
    + '.ne-urgency{font-size:8.5px;font-weight:800;padding:3px 8px;border-radius:999px;flex-shrink:0;letter-spacing:0.3px;text-transform:uppercase}'
    + '.ne-urgency.today{color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.28)}'
    + '.ne-urgency.tomorrow{color:var(--warning,#f59e0b);background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.28)}'
    + '.ne-urgency.future{color:var(--text-secondary,#94a3b8);background:rgba(148,163,184,0.10);border:1px solid rgba(148,163,184,0.18)}'
    // Empty state
    + '.ne-empty{text-align:center;padding:14px 8px;font-size:10.5px;color:var(--text-tertiary,#64748b)}'
    // Mini preview — compact, opaque, and tied to the leading event.
    + '.ne-mini{display:flex;align-items:center;gap:9px;padding:6px 8px;border:1px solid rgba(255,255,255,0.08);border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.035)}'
    + '.ne-mini-visual{position:relative;display:flex;align-items:center;justify-content:center;width:30px;height:30px;flex:0 0 30px;border-radius:9px;font-size:16px;background:rgba(167,139,250,0.16);border:1px solid rgba(167,139,250,0.32);overflow:hidden}'
    + '.ne-mini-visual::after{content:"";position:absolute;left:5px;right:5px;bottom:4px;height:2px;border-radius:2px;background:currentColor;opacity:.35;transform-origin:left center}'
    + '.ne-mini-visual[data-mode="sun"]{color:var(--warning,#f59e0b);background:rgba(245,158,11,0.16);border-color:rgba(245,158,11,0.35);animation:ne-mini-sun 2.8s ease-in-out infinite}'
    + '.ne-mini-visual[data-mode="meteor"],.ne-mini-visual[data-mode="neo"]{color:var(--accent-purple,#a78bfa);animation:ne-mini-flight 1.8s ease-in-out infinite}'
    + '.ne-mini-visual[data-mode="eclipse"]{color:var(--text-secondary,#94a3b8);background:rgba(148,163,184,0.14);border-color:rgba(148,163,184,0.32);animation:ne-mini-eclipse 3s ease-in-out infinite}'
    + '.ne-mini-visual[data-mode="moon"]{color:var(--accent,#06b6d4);background:rgba(6,182,212,0.14);border-color:rgba(6,182,212,0.32);animation:ne-mini-moon 3.2s ease-in-out infinite}'
    + '.ne-mini-visual[data-mode="planet"]{color:var(--accent-blue,#3b82f6);background:rgba(59,130,246,0.14);border-color:rgba(59,130,246,0.32);animation:ne-mini-planet 3.2s ease-in-out infinite}'
    + '.ne-mini-visual[data-mode="season"]{color:var(--success,#10b981);background:rgba(16,185,129,0.14);border-color:rgba(16,185,129,0.32);animation:ne-mini-season 3.4s ease-in-out infinite}'
    + '@keyframes ne-mini-sun{50%{transform:scale(1.06);box-shadow:0 0 12px rgba(245,158,11,0.42)}}'
    + '@keyframes ne-mini-flight{0%,100%{transform:translate(0,0)}50%{transform:translate(2px,-2px)}}'
    + '@keyframes ne-mini-eclipse{50%{box-shadow:inset 7px 0 0 rgba(15,23,42,0.38)}}'
    + '@keyframes ne-mini-moon{50%{transform:translateY(-1px);box-shadow:0 0 10px rgba(6,182,212,0.35)}}'
    + '@keyframes ne-mini-planet{50%{transform:rotate(4deg);box-shadow:0 0 10px rgba(59,130,246,0.35)}}'
    + '@keyframes ne-mini-season{50%{transform:translateY(-1px)}}'
    + '.ne-mini-first{font-size:10px;color:var(--text-secondary,#94a3b8);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0}'
    // Reduced-motion: keep the event cue static when requested.
    // Hero animation reflects the NEAREST event (data-mode set at mount):
    // each event type gets its own medallion glow pulse + border tint.
    + '.ne-hero[data-mode="sun"]{border-color:rgba(245,158,11,0.45)}'
    + '.ne-hero[data-mode="sun"] .ne-medal{animation:ne-glow-sun 2.6s ease-in-out infinite}'
    + '@keyframes ne-glow-sun{0%,100%{box-shadow:0 0 10px rgba(245,158,11,0.35),inset 0 1px 0 rgba(255,255,255,0.08)}50%{box-shadow:0 0 26px rgba(245,158,11,0.8),inset 0 1px 0 rgba(255,255,255,0.08)}}'
    + '.ne-hero[data-mode="golden"]{border-color:rgba(251,146,60,0.45)}'
    + '.ne-hero[data-mode="golden"] .ne-medal{animation:ne-glow-golden 2.8s ease-in-out infinite}'
    + '@keyframes ne-glow-golden{0%,100%{box-shadow:0 0 10px rgba(251,146,60,0.35),inset 0 1px 0 rgba(255,255,255,0.08)}50%{box-shadow:0 0 24px rgba(251,146,60,0.75),inset 0 1px 0 rgba(255,255,255,0.08)}}'
    + '.ne-hero[data-mode="season"]{border-color:rgba(16,185,129,0.45)}'
    + '.ne-hero[data-mode="season"] .ne-medal{animation:ne-glow-season 3.4s ease-in-out infinite}'
    + '@keyframes ne-glow-season{0%,100%{box-shadow:0 0 10px rgba(16,185,129,0.3),inset 0 1px 0 rgba(255,255,255,0.08);transform:translateY(0)}50%{box-shadow:0 0 22px rgba(16,185,129,0.7),inset 0 1px 0 rgba(255,255,255,0.08);transform:translateY(-2px)}}'
    + '.ne-hero[data-mode="meteor"]{border-color:rgba(167,139,250,0.5)}'
    + '.ne-hero[data-mode="meteor"] .ne-medal{animation:ne-glow-meteor 1.8s ease-in-out infinite}'
    + '@keyframes ne-glow-meteor{0%,100%{box-shadow:0 0 8px rgba(167,139,250,0.4),inset 0 1px 0 rgba(255,255,255,0.08)}50%{box-shadow:0 0 28px rgba(167,139,250,0.9),inset 0 1px 0 rgba(255,255,255,0.08)}}'
    + '.ne-hero[data-mode="eclipse"]{border-color:rgba(148,163,184,0.5)}'
    + '.ne-hero[data-mode="eclipse"] .ne-medal{animation:ne-glow-eclipse 3s ease-in-out infinite}'
    + '@keyframes ne-glow-eclipse{0%,100%{box-shadow:0 0 6px rgba(148,163,184,0.3),inset 0 1px 0 rgba(255,255,255,0.08)}50%{box-shadow:0 0 20px rgba(148,163,184,0.65),inset 0 1px 0 rgba(255,255,255,0.08)}}'
    + '.ne-hero[data-mode="neo"]{border-color:rgba(239,68,68,0.5)}'
    + '.ne-hero[data-mode="neo"] .ne-medal{animation:ne-glow-neo 1.2s ease-in-out infinite}'
    + '@keyframes ne-glow-neo{0%,100%{box-shadow:0 0 6px rgba(239,68,68,0.35),inset 0 1px 0 rgba(255,255,255,0.08)}50%{box-shadow:0 0 26px rgba(239,68,68,0.85),inset 0 1px 0 rgba(255,255,255,0.08)}}'
    + '.ne-hero[data-mode="planet"]{border-color:rgba(59,130,246,0.5)}'
    + '.ne-hero[data-mode="planet"] .ne-medal{animation:ne-glow-planet 3.2s ease-in-out infinite}'
    + '@keyframes ne-glow-planet{0%,100%{box-shadow:0 0 10px rgba(59,130,246,0.35),inset 0 1px 0 rgba(255,255,255,0.08)}50%{box-shadow:0 0 26px rgba(59,130,246,0.8),inset 0 1px 0 rgba(255,255,255,0.08)}}'
    + '.ne-hero[data-mode="moon"]{border-color:rgba(6,182,212,0.5)}'
    + '.ne-hero[data-mode="moon"] .ne-medal{animation:ne-glow-moon 3s ease-in-out infinite}'
    + '@keyframes ne-glow-moon{0%,100%{box-shadow:0 0 12px rgba(6,182,212,0.35),inset 0 1px 0 rgba(255,255,255,0.08)}50%{box-shadow:0 0 28px rgba(6,182,212,0.85),inset 0 1px 0 rgba(255,255,255,0.08)}}'
    // Reduced-motion: kill decorative animation + hover lift
    + '@media (prefers-reduced-motion:reduce){.ne-hero .ne-medal,.ne-mini-visual,.ne-card.is-today{animation:none!important}.ne-card{transition:none!important}.ne-hero .ne-hero-scene,.ne-hero .ne-hero-scene::before,.ne-hero .ne-hero-scene::after{animation:none!important;transform:none!important}}'
    // ── Reskin polish: stronger hierarchy, compact metadata, and state cues ──
    + '.ne-hero{padding:14px 15px;border-radius:var(--radius-lg,16px);gap:13px;margin-bottom:12px;min-height:108px;box-shadow:inset 0 1px 0 rgba(255,255,255,0.08),0 8px 22px rgba(0,0,0,0.18)}'
    + '.ne-medal{width:46px;height:46px;font-size:23px;box-shadow:0 0 18px rgba(167,139,250,0.28),inset 0 1px 0 rgba(255,255,255,0.12)}'
    + '.ne-hero-tag{display:inline-flex;align-items:center;gap:5px;font-size:8px;letter-spacing:1.4px;color:var(--accent-purple,#a78bfa);margin-bottom:4px}'
    + '.ne-hero-tag::before{content:"";width:5px;height:5px;border-radius:50%;background:var(--accent,#06b6d4);box-shadow:0 0 8px rgba(6,182,212,0.8)}'
    + '.ne-hero-name{font-size:14px;line-height:1.25}'
    + '.ne-hero-count{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;min-width:42px;padding:5px 8px;border-radius:12px;line-height:1}'
    + '.ne-hero-count-value{font-family:Outfit,sans-serif;font-size:16px;line-height:1;color:var(--text-primary,#f8fafc)}'
    + '.ne-hero-count-label{font-size:7px;font-weight:800;letter-spacing:.7px;text-transform:uppercase;color:var(--warning,#f59e0b)}'
    + '.ne-card.ne-card-featured{background:linear-gradient(105deg,rgba(167,139,250,0.13),rgba(255,255,255,0.025));border-color:rgba(167,139,250,0.36);box-shadow:inset 3px 0 0 rgba(167,139,250,0.85),inset 0 1px 0 rgba(255,255,255,0.06)}'
    + '.ne-card.ne-card-featured:hover{border-color:rgba(167,139,250,0.58);box-shadow:inset 3px 0 0 rgba(167,139,250,0.95),0 9px 22px rgba(0,0,0,0.24)}'
    + '.ne-priority{display:inline-flex;align-items:center;gap:3px;width:max-content;margin-bottom:2px;padding:2px 5px;border-radius:999px;color:var(--accent-purple,#a78bfa);background:rgba(167,139,250,0.14);border:1px solid rgba(167,139,250,0.25);font-size:7px;font-weight:850;letter-spacing:.55px;text-transform:uppercase;line-height:1}'
    + '.ne-card-featured .ne-title{color:var(--accent-purple,#a78bfa)}'
     + '.ne-list{gap:7px}'
     + '.ne-card{position:relative;gap:11px;padding:10px 11px;border-radius:var(--radius,12px);min-height:52px;background:linear-gradient(105deg,rgba(255,255,255,0.045),rgba(255,255,255,0.018));box-shadow:inset 0 1px 0 rgba(255,255,255,0.035);cursor:pointer;transition:background 0.18s ease,border-color 0.18s ease,transform 0.18s ease,box-shadow 0.18s ease,padding 0.18s ease}'
     + '.ne-card:hover{transform:translateY(-2px);box-shadow:0 9px 22px rgba(0,0,0,0.24),inset 0 1px 0 rgba(255,255,255,0.06)}'
     + '.ne-card.expanded{min-height:auto;padding:12px 13px;background:linear-gradient(105deg,rgba(255,255,255,0.06),rgba(255,255,255,0.03));box-shadow:inset 0 1px 0 rgba(255,255,255,0.05),0 6px 18px rgba(0,0,0,0.22)}'
     + '.ne-card.expanded .ne-tile{transform:scale(1.08);box-shadow:0 0 14px rgba(167,139,250,0.25)}'
     + '.ne-card.expanded .ne-desc{white-space:normal;overflow:visible;text-overflow:clip;color:var(--text-secondary,#94a3b8);font-size:10px;line-height:1.45;max-height:60px;opacity:1}'
     + '.ne-card .ne-desc{transition:all 0.2s ease}'
     + '.ne-card:not(.expanded) .ne-desc{max-height:14px;opacity:0.85}'
     + '.ne-card .ne-expand-hint{font-size:8px;font-weight:700;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.4px;margin-top:4px;opacity:0;transition:opacity 0.15s ease}'
     + '.ne-card:hover .ne-expand-hint{opacity:1}'
     + '.ne-card.expanded .ne-expand-hint::after{content:" (click to collapse)"}'
     + '.ne-card:not(.expanded) .ne-expand-hint::after{content:" (click to expand)"}'
     + '.ne-card-main{display:flex;align-items:center;gap:11px;flex:1;min-width:0}'
    + '.ne-card.ne-card-meteor{border-left:2px solid rgba(167,139,250,0.7)}'
    + '.ne-card.ne-card-eclipse{border-left:2px solid rgba(148,163,184,0.7)}'
    + '.ne-card.ne-card-moon{border-left:2px solid rgba(6,182,212,0.7)}'
    + '.ne-card.ne-card-neo{border-left:2px solid rgba(239,68,68,0.7)}'
    + '.ne-card.ne-card-planet{border-left:2px solid rgba(59,130,246,0.7)}'
    + '.ne-card.ne-card-season{border-left:2px solid rgba(16,185,129,0.7)}'
    + '.ne-card.ne-card-sun,.ne-card.ne-card-golden{border-left:2px solid rgba(245,158,11,0.7)}'
    + '.ne-tile{width:36px;height:36px;border-radius:11px;font-size:17px;box-shadow:inset 0 1px 0 rgba(255,255,255,0.1)}'
    + '.ne-body{display:flex;flex-direction:column;gap:2px}'
    + '.ne-title{font-size:11.5px;line-height:1.25;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.ne-desc{font-size:9.5px;line-height:1.3;color:var(--text-tertiary,#64748b);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.ne-urgency{font-size:8px;padding:4px 7px;letter-spacing:.45px}'
    + '.ne-empty{display:flex;align-items:center;justify-content:center;min-height:54px;padding:12px;border:1px dashed rgba(255,255,255,0.12);border-radius:var(--radius,12px);background:rgba(255,255,255,0.02)}'
    + '.ne-loading{color:var(--text-tertiary,#64748b)}'
    + '.ne-loading::before{content:"";width:7px;height:7px;margin-right:7px;border-radius:50%;background:var(--accent,#06b6d4);box-shadow:0 0 12px rgba(6,182,212,0.75);animation:ne-loading-pulse 1.2s ease-in-out infinite}'
    + '@keyframes ne-loading-pulse{0%,100%{opacity:.35;transform:scale(.8)}50%{opacity:1;transform:scale(1.15)}}'
    + '@media (max-width:420px){.ne-card{padding:9px}.ne-hero-count{min-width:38px}.ne-hero-count-label{font-size:6.5px}.ne-urgency{padding-inline:6px}.ne-title{font-size:11px}}'
    // ── Per-type 2D scenes layered behind the hero content (CSS-only, GPU-light) ──
    + '.ne-hero-scene{position:absolute;inset:0;pointer-events:none;overflow:hidden}'
    + '.ne-hero[data-mode="default"] .ne-hero-scene{background:radial-gradient(circle at 78% 28%,rgba(167,139,250,0.20) 0%,transparent 45%)}'
    + // Sun scene — rotating conic-gradient rays + warm-glow pulse
    + '.ne-hero[data-mode="sun"] .ne-hero-scene{background:radial-gradient(circle at 82% 30%,var(--text-warning,rgba(251,191,36,0.4)) 0%,rgba(245,158,11,0.10) 30%,transparent 60%)}'
    + '.ne-hero[data-mode="sun"] .ne-hero-scene::before{content:"";position:absolute;right:-6px;top:-6px;width:88px;height:88px;border-radius:50%;background:conic-gradient(from 0deg,rgba(251,191,36,0.7) 0deg,rgba(251,146,60,0.18) 30deg,rgba(251,191,36,0.7) 60deg,rgba(251,146,60,0.18) 90deg,rgba(251,191,36,0.7) 120deg,rgba(251,146,60,0.18) 150deg,rgba(251,191,36,0.7) 180deg,rgba(251,146,60,0.18) 210deg,rgba(251,191,36,0.7) 240deg,rgba(251,146,60,0.18) 270deg,rgba(251,191,36,0.7) 300deg,rgba(251,146,60,0.18) 330deg,rgba(251,191,36,0.7) 360deg);filter:blur(4px);animation:ne-scene-spin 9s linear infinite}'
    + // Golden scene — same conic technique, slower spin, deeper orange corona (token-tinted via existing rgba(251,146,60,...) convention)
    + '.ne-hero[data-mode="golden"] .ne-hero-scene{background:radial-gradient(circle at 82% 30%,rgba(251,146,60,0.5) 0%,rgba(245,158,11,0.12) 28%,transparent 55%)}'
    + '.ne-hero[data-mode="golden"] .ne-hero-scene::before{content:"";position:absolute;right:-6px;top:-6px;width:88px;height:88px;border-radius:50%;background:conic-gradient(from 0deg,rgba(251,146,60,0.7) 0deg,rgba(251,146,60,0.18) 30deg,rgba(251,146,60,0.7) 60deg,rgba(251,146,60,0.18) 90deg,rgba(251,146,60,0.7) 120deg,rgba(251,146,60,0.18) 150deg,rgba(251,146,60,0.7) 180deg,rgba(251,146,60,0.18) 210deg,rgba(251,146,60,0.7) 240deg,rgba(251,146,60,0.18) 270deg,rgba(251,146,60,0.7) 300deg,rgba(251,146,60,0.18) 330deg,rgba(251,146,60,0.7) 360deg);filter:blur(5px);animation:ne-scene-spin 11s linear infinite}'
    + // Moon scene — half-disc rotating 0→180° simulates phase change; the dark side uses --card so the moon "night" reads as the existing card surface
    + '.ne-hero[data-mode="moon"] .ne-hero-scene{background:radial-gradient(circle at 82% 30%,rgba(6,182,212,0.32) 0%,transparent 55%)}'
    + '.ne-hero[data-mode="moon"] .ne-hero-scene::before{content:"";position:absolute;right:8px;top:8px;width:84px;height:84px;border-radius:50%;background:linear-gradient(90deg,var(--card,#111a2e) 0%,var(--card,#111a2e) 50%,rgba(186,230,253,0.75) 50%,rgba(186,230,253,0.75) 100%);box-shadow:inset -12px 0 24px -10px rgba(15,23,42,0.95),0 0 28px rgba(6,182,212,0.5);animation:ne-scene-moon-spin 4.5s ease-in-out infinite}'
    + // Meteor scene — 4px comet trail + radial head via linear-gradient + box-shadow glow (avoids sub-pixel aliasing on 2px lines)
    + '.ne-hero[data-mode="meteor"] .ne-hero-scene{background:radial-gradient(circle at 18% 80%,rgba(167,139,250,0.32) 0%,transparent 55%)}'
    + '.ne-hero[data-mode="meteor"] .ne-hero-scene::before{content:"";position:absolute;left:6%;top:62%;width:120px;height:4px;border-radius:4px;background:linear-gradient(90deg,transparent 0%,rgba(167,139,250,0.95) 65%,rgba(255,255,255,0.98) 100%);box-shadow:0 0 14px 2px rgba(167,139,250,0.55);transform:rotate(-22deg);transform-origin:left center;animation:ne-scene-meteor 2.6s ease-in infinite}'
    + // Eclipse scene — single corona element with a sliding occluding-shadow layer via background-position (avoids browser keyframe desync from synchronizing two pseudo-elements)
    + '.ne-hero[data-mode="eclipse"] .ne-hero-scene{background:radial-gradient(circle at 82% 30%,rgba(148,163,184,0.32) 0%,transparent 55%)}'
    + '.ne-hero[data-mode="eclipse"] .ne-hero-scene::before{content:"";position:absolute;right:8px;top:8px;width:84px;height:84px;border-radius:50%;background:radial-gradient(circle at 35% 50%,rgba(15,23,42,0.85) 0%,rgba(15,23,42,0.85) 28%,transparent 32%),radial-gradient(circle at center,rgba(248,250,252,0.45) 0%,rgba(186,199,211,0.2) 30%,transparent 65%);box-shadow:0 0 24px rgba(148,163,184,0.5);animation:ne-scene-eclipse 3.4s ease-in-out infinite}'
    + // NEO scene — rotating radar wedge + ping dot (uses ::before + ::after on the scene element)
    + '.ne-hero[data-mode="neo"] .ne-hero-scene{background:radial-gradient(circle at 82% 30%,rgba(239,68,68,0.3) 0%,transparent 55%)}'
    + '.ne-hero[data-mode="neo"] .ne-hero-scene::before{content:"";position:absolute;right:-22px;top:-14px;width:130px;height:130px;background:conic-gradient(from 0deg,rgba(239,68,68,0.7) 0deg,rgba(239,68,68,0.5) 30deg,transparent 60deg);border-radius:50%;filter:blur(1px);animation:ne-scene-radar-spin 1.6s linear infinite}'
    + '.ne-hero[data-mode="neo"] .ne-hero-scene::after{content:"";position:absolute;right:22px;top:22px;width:14px;height:14px;border-radius:50%;background:rgba(248,250,252,0.95);box-shadow:0 0 16px rgba(239,68,68,0.95);animation:ne-scene-radar-ping 1.6s ease-in-out infinite}'
    + // Planet scene — 5-point translate arc (avoids `calc()` in `@keyframes`)
    + '.ne-hero[data-mode="planet"] .ne-hero-scene{background:radial-gradient(ellipse at 70% 50%,rgba(59,130,246,0.28) 0%,transparent 55%)}'
    + '.ne-hero[data-mode="planet"] .ne-hero-scene::before{content:"";position:absolute;left:8%;right:8%;top:54%;height:1px;background:linear-gradient(90deg,transparent,rgba(59,130,246,0.30),transparent)}'
    + '.ne-hero[data-mode="planet"] .ne-hero-scene::after{content:"";position:absolute;top:54%;width:14px;height:14px;margin-top:-7px;border-radius:50%;background:radial-gradient(circle,rgba(248,250,252,0.95) 0%,rgba(59,130,246,0.4) 70%,transparent 100%);box-shadow:0 0 18px rgba(59,130,246,0.7);animation:ne-scene-planet-orbit 4.2s linear infinite}'
    + // Season scene — gentle hue-rotate on the scene canvas + a falling-leaf-shaped ::before
    + '.ne-hero[data-mode="season"] .ne-hero-scene{background:radial-gradient(ellipse at 70% 50%,rgba(16,185,129,0.26) 0%,transparent 55%);animation:ne-scene-season-shift 5s ease-in-out infinite}'
    + '.ne-hero[data-mode="season"] .ne-hero-scene::before{content:"";position:absolute;right:36px;top:24px;width:18px;height:12px;background:radial-gradient(ellipse,rgba(16,185,129,0.85) 0%,rgba(16,185,129,0.45) 70%,transparent 100%);transform:rotate(-25deg);transform-origin:center;animation:ne-scene-leaf 3.6s ease-in-out infinite}'
    + // Scene keyframes (per-type 2D motion)
    + '@keyframes ne-scene-spin{to{transform:rotate(360deg)}}'
    + '@keyframes ne-scene-moon-spin{0%,100%{transform:rotate(0deg)}50%{transform:rotate(180deg)}}'
    + '@keyframes ne-scene-meteor{0%{transform:translate(-30px,0) rotate(-22deg);opacity:0}15%{opacity:1}70%{opacity:1}100%{transform:translate(220px,-58px) rotate(-22deg);opacity:0}}'
    + '@keyframes ne-scene-eclipse{0%,100%{background-position:30% 50%,center;opacity:1}50%{background-position:50% 50%,center;opacity:0.95}}'
    + '@keyframes ne-scene-radar-spin{to{transform:rotate(360deg)}}'
    + '@keyframes ne-scene-radar-ping{0%,100%{transform:scale(0.6);opacity:0.5}50%{transform:scale(1);opacity:1}}'
    + '@keyframes ne-scene-planet-orbit{0%{left:8%;top:54%}25%{left:50%;top:34%}50%{left:92%;top:54%}75%{left:50%;top:74%}100%{left:8%;top:54%}}'
    + '@keyframes ne-scene-season-shift{50%{filter:hue-rotate(20deg)}}'
    + '@keyframes ne-scene-leaf{0%,100%{transform:rotate(-25deg) translateY(0)}50%{transform:rotate(-12deg) translateY(10px)}}'
    + '@media (prefers-reduced-motion:reduce){.ne-loading::before{animation:none!important;opacity:.55}.ne-mini-visual::after{transform:none}.ne-hero .ne-hero-scene,.ne-hero .ne-hero-scene::before,.ne-hero .ne-hero-scene::after{animation:none!important;transform:none!important}}';

  var TEMPLATE = (function () {
    var h = window.BaseWidget.header('🔭', 'Near Events', null, {
      titleId: 'ne-widget-title',
      i18nKey: 'widget.title.nearEvents'
    });
    return '<style>' + NE_CSS + '</style>' + window.BaseWidget.container(
      h +
      // Collapsed (mini) preview is a teaser for the LEADING event only —
      // the total "events ahead" count lives in the expanded hero where it
      // carries its "events ahead" label (user report: the bare number
      // rendered as "52Total Solar Eclipse" and read as one phrase).
      '<div class="widget-mini-preview ne-mini">' +
        '<span class="ne-mini-visual" data-bind="ne-mini-visual" data-mode="default" aria-hidden="true">🔭</span>' +
        '<span class="ne-mini-first" data-bind="ne-first-event">--</span>' +
      '</div>' +
      '<div class="ne-hero" data-mode="default">' +
        '<div class="ne-hero-scene" aria-hidden="true"></div>' +
        '<span class="ne-medal" aria-hidden="true">🔭</span>' +
        '<div class="ne-hero-body">' +
          '<div class="ne-hero-tag" data-i18n="dashboard.widget.nearEvents.hero">Sky Watch</div>' +
          '<div class="ne-hero-name" data-bind="ne-first-event">--</div>' +
          '<div class="ne-hero-when" data-bind="ne-first-when">--</div>' +
        '</div>' +
        '<span class="ne-hero-count" aria-label="Events in the planning horizon"><strong class="ne-hero-count-value" data-bind="ne-count">0</strong><small class="ne-hero-count-label" data-i18n="widget.nearEvents.eventsAhead">events ahead</small></span>' +
      '</div>' +
      '<div class="ne-list" data-bind="ne-list" role="list" aria-live="polite" aria-busy="true">' +
        '<div class="ne-empty ne-loading" data-bind="ne-empty" data-i18n="widget.nearEvents.loading">Loading events…</div>' +
      '</div>',
      'near-events-widget',
      { labelledBy: 'ne-widget-title' }
    );
  })();

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      var s = window.localStorage && window.localStorage.getItem('td_locale');
      if (s === 'en' || s === 'es') return s;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      var l = String(navigator.language).slice(0, 2).toLowerCase();
      if (l === 'en' || l === 'es') return l;
    }
    return 'en';
  }

  // Small i18n lookup for dynamic strings built after mount (event names,
  // urgency labels). Falls back to the supplied default when the key or
  // locale is missing — mirrors the applyI18n fallback semantics.
  function _t(key, fallback) {
    try {
      if (typeof window !== 'undefined' && window.i18nDict && window.i18nDict[key]) {
        var v = window.i18nDict[key][detectLocale()] || window.i18nDict[key].en;
        if (v != null && v !== '') return v;
      }
    } catch (_) {}
    return fallback || key;
  }

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
  }

  function getLocation() {
    try {
      if (typeof window !== 'undefined' && window.appDataStore && window.appDataStore.getHomeLocation) {
        var loc = window.appDataStore.getHomeLocation();
        if (loc && loc.lat != null && loc.lon != null) return loc;
      }
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('user_location_coords');
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed.lat === 'number' && typeof parsed.lon === 'number') return parsed;
        }
      }
    } catch (_) {}
    return { lat: 40.41, lon: -3.70, name: 'Current Location' };
  }

  function getSeasonInfo(date) {
    var m = date.getMonth();
    var d = date.getDate();
    var y = date.getFullYear();

    var seasons = {
      spring: { name: 'Spring Equinox', date: new Date(y, 2, 20), emoji: '🌱' },
      summer: { name: 'Summer Solstice', date: new Date(y, 5, 20), emoji: '☀️' },
      autumn: { name: 'Autumn Equinox', date: new Date(y, 8, 22), emoji: '🍂' },
      winter: { name: 'Winter Solstice', date: new Date(y, 11, 21), emoji: '❄️' }
    };

    var current = null;
    var next = null;
    var seasonNames = Object.keys(seasons);
    for (var i = 0; i < seasonNames.length; i++) {
      var s = seasons[seasonNames[i]];
      if (s.date <= date) current = s;
      if (!next && s.date > date) next = s;
    }
    // BUGFIX (2026-08): the year bump below used to run UNCONDITIONALLY, so
    // a season already found inside the current year (e.g. Autumn Equinox on
    // Aug 4) got pushed a full year ahead — the dashboard showed "In 415 days"
    // for the equinox that was actually ~49 days away. Only roll to next
    // year's spring when the current year has no upcoming season left.
    if (!next) {
      next = seasons.spring;
      next.date = new Date(next.date.getFullYear() + 1, next.date.getMonth(), next.date.getDate());
    }

    return { current: current, next: next };
  }

  function getGoldenHour(sunrise, sunset) {
    var events = [];
    if (sunrise) {
      events.push({
        name: 'Sunrise',
        time: sunrise,
        emoji: '🌅',
        type: 'sun',
        urgency: 'today'
      });
      events.push({
        name: 'Golden Hour (morning)',
        time: sunrise,
        emoji: '🌄',
        type: 'golden',
        urgency: 'today'
      });
    }
    if (sunset) {
      events.push({
        name: 'Golden Hour (evening)',
        time: sunset,
        emoji: '🌇',
        type: 'golden',
        urgency: 'today'
      });
      events.push({
        name: 'Sunset',
        time: sunset,
        emoji: '🌇',
        type: 'sun',
        urgency: 'today'
      });
    }
    return events;
  }

  function formatTime(isoStr) {
    if (!isoStr) return null;
    try {
      var d = new Date(isoStr);
      if (isNaN(d.getTime())) return null;
      var h = d.getHours();
      var m = d.getMinutes();
      var ampm = h >= 12 ? 'PM' : 'AM';
      h = h % 12 || 12;
      return h + ':' + (m < 10 ? '0' : '') + m + ' ' + ampm;
    } catch (_) { return null; }
  }

  function daysUntil(targetDate) {
    var now = new Date();
    now.setHours(0, 0, 0, 0);
    var target = new Date(targetDate);
    target.setHours(0, 0, 0, 0);
    var diff = Math.ceil((target - now) / (1000 * 60 * 60 * 24));
    return diff;
  }

  // Map an event type to its tinted tile modifier class.
  function _tileClass(type) {
    var t = String(type || '');
    if (t === 'sun') return 'ne-tile-sun';
    if (t === 'golden') return 'ne-tile-golden';
    if (t === 'season') return 'ne-tile-season';
    if (t === 'meteor') return 'ne-tile-meteor';
    if (t === 'eclipse') return 'ne-tile-eclipse';
    if (t === 'neo') return 'ne-tile-neo';
    if (t === 'planet') return 'ne-tile-planet';
    if (t === 'moon') return 'ne-tile-moon';
    return 'ne-tile-default';
  }

  // ── Category registry (significance + filter keys) ──────────────────
  // Lower value = more significant. Rare, high-signal events deliberately
  // outrank routine daily events even when they are weeks or months away.
  // Proximity remains the tie-breaker within a category.
  var CATEGORY_PRIORITY = {
    eclipse: 10,
    meteor: 20,
    planet: 30,
    neo: 40,
    moon: 50,
    season: 60,
    sun: 70,
    golden: 80
  };
  var EVENT_LOOKAHEAD_DAYS = 180;

  function _eventPriority(type) {
    return CATEGORY_PRIORITY[type] != null ? CATEGORY_PRIORITY[type] : 99;
  }

  function _isFeaturedEvent(event) {
    var type = event && event.type;
    return type === 'eclipse' || type === 'meteor' || type === 'planet' || type === 'neo';
  }

  // A category is enabled unless the user explicitly disabled it in the
  // Near Events config panel (localStorage key `ne_cat_<key>` = 'false').
  function isCategoryEnabled(catKey) {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return true;
      return window.localStorage.getItem('ne_cat_' + catKey) !== 'false';
    } catch (_) { return true; }
  }

  // ── Moon phase computation (new / full moon dates) ──────────────────
  // The astro API only reports named moon events (Supermoon, Blue Moon);
  // the plain new/full moon cycle is computed locally from a known full
  // moon epoch (2000-01-21 04:40 UTC) + the synodic month (29.5306 days).
  function getMoonEvents(startDate, daysAhead) {
    var SYNODIC = 29.530588853;
    var KNOWN_FULL = Date.UTC(2000, 0, 21, 4, 40);
    var out = [];
    for (var i = 0; i <= daysAhead; i++) {
      var d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i, 12, 0, 0);
      var elapsed = (d.getTime() - KNOWN_FULL) / 86400000;
      var phase = (((elapsed % SYNODIC) + SYNODIC) % SYNODIC) / SYNODIC; // 0 = new, 0.5 = full
      if (phase < 0.025 || phase > 0.975) {
        out.push({ name: _t('widget.nearEvents.newMoon', 'New Moon'), emoji: '🌑', type: 'moon', date: d });
      } else if (Math.abs(phase - 0.5) < 0.025) {
        out.push({ name: _t('widget.nearEvents.fullMoon', 'Full Moon'), emoji: '🌕', type: 'moon', date: d });
      }
    }
    return out;
  }

  function buildEventCard(event) {
    var urgencyLabel = '';
    if (event.urgency === 'today') urgencyLabel = _t('widget.nearEvents.today', 'Today');
    else if (event.urgency === 'tomorrow') urgencyLabel = _t('widget.nearEvents.tomorrow', 'Tomorrow');
    else if (event.daysUntil != null) {
      urgencyLabel = _t('widget.nearEvents.inDays', 'In {n} days').replace('{n}', event.daysUntil);
    }

    var timeStr = event.time || '';
    var title = event.name;
    if (timeStr) title += ' · ' + timeStr;

    var isTodayClass = event.urgency === 'today' ? ' is-today' : '';
    var featuredClass = _isFeaturedEvent(event) ? ' ne-card-featured' : '';
    var featuredBadge = _isFeaturedEvent(event) ? '<span class="ne-priority">✦ Featured</span>' : '';
    // data-img-name / data-img-q feed the shared EventImageHelper chain:
    // cache → Wikipedia thumbnail (key-less) → Unsplash → emoji fallback.
    var typeClass = String(event.type || 'default').replace(/[^a-z0-9_-]/gi, '');
    return '<div class="ne-card ne-card-' + typeClass + featuredClass + isTodayClass + '" role="listitem">' +
      '<div class="ne-card-main">' +
        '<span class="ne-tile ' + _tileClass(event.type) + '" data-img-name="' + _esc(event.name || '') + '" data-img-q="' + _esc((event.name || '') + ' astronomy') + '" aria-hidden="true">' + event.emoji + '</span>' +
        '<div class="ne-body">' +
          featuredBadge +
          '<div class="ne-title">' + _esc(title) + '</div>' +
          '<div class="ne-desc">' + _esc(event.desc || '') + '</div>' +
          '<div class="ne-expand-hint" aria-hidden="true"></div>' +
        '</div>' +
      '</div>' +
      (urgencyLabel ? '<span class="ne-urgency ' + _esc(event.urgency) + '" aria-label="' + _esc(urgencyLabel) + '">' + _esc(urgencyLabel) + '</span>' : '') +
    '</div>';
  }

  // Swap a card's emoji tile for a resolved thumbnail when the shared
  // EventImageHelper chain finds one (cache → Wikipedia → Unsplash).
  // Silent no-op when the helper is missing, when the DOM is unavailable
  // (node test sandbox), or when no image resolves — the emoji stays.
  function _wireCardThumbnails(listEl) {
    try {
      if (typeof window === 'undefined' || !window.EventImageHelper ||
          typeof window.EventImageHelper.resolveEventImage !== 'function') return;
      if (!listEl || typeof listEl.querySelectorAll !== 'function') return;
      var tiles = listEl.querySelectorAll('.ne-tile[data-img-name]');
      for (var i = 0; i < tiles.length; i++) {
        (function (tile) {
          var name = tile.getAttribute('data-img-name') || '';
          var q = tile.getAttribute('data-img-q') || name;
          if (!name) return;
          window.EventImageHelper.resolveEventImage(name, q).then(function (url) {
            if (!url || !tile || !tile.parentNode) return;
            var origEmoji = tile.textContent || '';
            tile.innerHTML = '';
            var img = document.createElement('img');
            img.className = 'ne-tile-img';
            img.src = url;
            img.alt = '';
            img.loading = 'lazy';
            img.onerror = function () { tile.innerHTML = origEmoji; };
            tile.appendChild(img);
          }).catch(function () { /* keep emoji */ });
        })(tiles[i]);
      }
    } catch (_) { /* never break the widget */ }
  }

  // ── Recent-fetch guard (2026-08) ─────────────────────────────────
  // The dashboard re-mounts every widget on each render/arrange (mode
  // flips back to dashboard, plugin toggles, widget visibility changes,
  // config panel toggles), and every mount used to re-fire
  // getCurrentWeather + getAstroEventsData. cachedRpc dedups the network
  // within its TTL (6h weather / 12h astro), but the redundant invocations
  // + cache reads on rapid re-mounts were still wasteful. When a mount
  // happens within FRESH_WINDOW_MS of the last REAL fetch (same location),
  // render from the snapshot instead of re-firing the RPCs. The window is
  // deliberately short so anything older still falls through to cachedRpc's
  // normal TTL semantics.
  //
  // Two additions (2026-08 hardening, from dev-server cache logs):
  //  - The snapshot is ALSO persisted to sessionStorage, so a page reload
  //    (which resets module state) within the fresh window re-renders from
  //    the snapshot instead of re-firing both RPCs on every reload.
  //  - An in-flight flag lets two mounts in the same tick share ONE fetch
  //    instead of both firing (cachedRpc would otherwise just dedup the
  //    log — the invocation itself was still doubled).
  var _recent = { locKey: null, weather: null, astro: null, fetchedAt: 0 };
  var _inflight = null;
  // FRESH_WINDOW_MS is the FALLBACK freshness window for snapshots written
  // before the TTL-aligned guard (legacy sessionStorage blobs without ttl
  // metadata). New snapshots store the cache TTLs they were fetched under and
  // are considered fresh for as long as the AppCache entry they mirror would
  // still be served. This is what actually stopped the redundant cachedRpc
  // invocations: the 5-minute window expired between dashboard re-mounts
  // (mode flips, plugin toggles, config toggles), so every remount re-fired
  // BOTH RPCs even though AppCache had valid data.
  var FRESH_WINDOW_MS = 5 * 60 * 1000;
  var SNAPSHOT_KEY = 'td_ne_recent_snapshot';

  // Cache TTLs come from the cachedRpc policy registry when available (the
  // single source of truth in js/cached-rpc.mjs) — the hardcoded fallbacks
  // mirror METHOD_POLICIES only when the registry is absent (test sandbox).
  var _policyTtls = { weather: 21600, astro: 43200 };
  try {
    if (typeof window !== 'undefined' && window.cachedRpc &&
        typeof window.cachedRpc.getCachePolicies === 'function') {
      var pol = window.cachedRpc.getCachePolicies();
      if (pol && pol.getCurrentWeather && typeof pol.getCurrentWeather.ttl === 'number') {
        _policyTtls.weather = pol.getCurrentWeather.ttl;
      }
      if (pol && pol.getAstroEventsData && typeof pol.getAstroEventsData.ttl === 'number') {
        _policyTtls.astro = pol.getAstroEventsData.ttl;
      }
    }
  } catch (_) { /* sandbox/registry-less environments keep the fallbacks */ }
  var WEATHER_TTL_S = _policyTtls.weather;
  var ASTRO_TTL_S = _policyTtls.astro;

  function _readCacheSnapshot(fetchLoc, fetchLocKey) {
    // AppCache is the canonical freshness authority for weather/astro data.
    // When both payloads are still cached (unexpired), a mount can render
    // straight from the cache without touching cachedRpc at all. Returns the
    // snapshot-shaped object, or null when either payload is missing/expired.
    // NOTE: the cache-derived snapshot is fresh BY DEFINITION (fetchedAt is
    // set to now) — the AppCache TTL check happens inside AppCache.get, so a
    // returned payload is always within its TTL window.
    try {
      if (typeof window === 'undefined' || !window.AppCache ||
          typeof window.AppCache.get !== 'function') return null;
      fetchLoc = fetchLoc || getLocation();
      var params = { lat: fetchLoc.lat, lon: fetchLoc.lon, name: fetchLoc.name || '' };
      var weather = window.AppCache.get('getCurrentWeather', params);
      if (!weather || typeof weather !== 'object') return null;
      var astro = window.AppCache.get('getAstroEventsData', params);
      if (!astro || typeof astro !== 'object') return null;
      return {
        locKey: fetchLocKey || _locationKey(fetchLoc),
        weather: weather, astro: astro, fetchedAt: Date.now()
      };
    } catch (_) { return null; }
  }

  function _locationKey(loc) {
    loc = loc || {};
    return String(loc.lat) + ',' + String(loc.lon);
  }

  function _readSnapshot() {
    try {
      if (typeof window === 'undefined' || !window.sessionStorage) return null;
      var raw = window.sessionStorage.getItem(SNAPSHOT_KEY);
      if (!raw) return null;
      var snap = JSON.parse(raw);
      if (snap && typeof snap === 'object' && snap.locKey
          && snap.weather && snap.astro && typeof snap.fetchedAt === 'number') {
        return snap;
      }
    } catch (_) {}
    return null;
  }

  function _writeSnapshot(snap) {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snap));
      }
    } catch (_) { /* sessionStorage full/unavailable — module state still covers this session */ }
  }

  function _snapshotFresh(snap, locKey) {
    if (!snap || snap.locKey !== locKey || !snap.weather || !snap.astro) return false;
    var age = Date.now() - snap.fetchedAt;
    // Snapshots written by the TTL-aligned guard carry the AppCache TTLs;
    // they stay fresh exactly as long as the mirrored cache entries would
    // be served. Legacy snapshots fall back to the short 5-minute window.
    var weatherTtl = (typeof snap.weatherTtl === 'number') ? snap.weatherTtl : FRESH_WINDOW_MS / 1000;
    var astroTtl = (typeof snap.astroTtl === 'number') ? snap.astroTtl : FRESH_WINDOW_MS / 1000;
    return age < (weatherTtl * 1000) && age < (astroTtl * 1000);
  }

  // ── Boot anti-flicker guard (2026-08) ────────────────────────────
  // The dashboard grid is re-arranged several times in the first seconds
  // of boot (shell mount → mountProfile, the async server-prefs restore →
  // globalApplyPlugins → arrange, favourites preload), and every arrange
  // re-mounts this widget. The snapshot guard below already stops
  // redundant RPCs, but each re-mount still wiped the slot and re-flashed
  // the loading template. When the slot ALREADY shows a freshly-rendered
  // widget for the SAME location, skip the re-render entirely — the data
  // can't have changed. Config/category toggles bypass the skip via
  // props.force (globalRegenerateNearEvents), so explicit re-renders
  // always run. The marker is only set after a full render pass, so a
  // mid-render re-mount still re-renders (same-tick duplicates are
  // invisible anyway).
  function _neMountedLoc(slotEl) {
    try {
      return (typeof slotEl.getAttribute === 'function')
        ? slotEl.getAttribute('data-ne-mounted')
        : null;
    } catch (_) { return null; }
  }
  function _neMarkMounted(slotEl, locKey) {
    try {
      if (typeof slotEl.setAttribute === 'function') {
        slotEl.setAttribute('data-ne-mounted', locKey);
      }
    } catch (_) { /* non-DOM slot (test mock) — skip */ }
  }
  function _neClearMounted(slotEl) {
    try {
      if (typeof slotEl.removeAttribute === 'function') {
        slotEl.removeAttribute('data-ne-mounted');
      }
    } catch (_) { /* non-DOM slot (test mock) — skip */ }
  }
  // The skip may only reuse the existing DOM when the slot actually still
  // holds a rendered Near Events widget (not foreign content that replaced
  // it without a proper unmount). Real DOM: query for the template's root
  // nodes. Non-DOM mocks without querySelector fall back to a cheap probe.
  function _neHasWidgetDom(slotEl) {
    try {
      if (typeof slotEl.querySelector === 'function') {
        return !!(slotEl.querySelector('.ne-hero') || slotEl.querySelector('[data-bind="ne-empty"]'));
      }
      return typeof slotEl.innerHTML === 'string' && slotEl.innerHTML.length > 0;
    } catch (_) { return false; }
  }

  function mountNearEventsWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();

    var fetchLoc = getLocation();
    var fetchLocKey = _locationKey(fetchLoc);

    // Hydrate module state from the persisted snapshot on a reload — the
    // module-level _recent starts empty after every page load. When AppCache
    // still holds BOTH payloads, that is the freshest source of truth — it
    // mirrors the 6h/12h TTLs, so a mount within the cache window renders
    // from the cache instead of re-invoking cachedRpc (the dev-log pattern
    // this guard eliminates: repeated MISS cachedRpc lines for data that was
    // still valid in AppCache).
    var cacheSnap = _readCacheSnapshot(fetchLoc, fetchLocKey);
    var persisted = _readSnapshot();
    if (cacheSnap) {
      _recent = cacheSnap;
    } else if (!_snapshotFresh(_recent, fetchLocKey) && persisted) {
      _recent = persisted;
    }

    // Boot anti-flicker: a fully-rendered widget for this location AND
    // locale is already in the slot and the snapshot is still fresh — keep
    // the DOM. Locale is part of the key so a language switch never serves
    // stale-language strings; the widget-DOM probe guards against foreign
    // content that replaced the card without a proper unmount.
    if (!props.force && _snapshotFresh(_recent, fetchLocKey)
        && _neMountedLoc(slotEl) === fetchLocKey + ':' + locale
        && _neHasWidgetDom(slotEl)) {
      return;
    }

    slotEl.innerHTML = applyI18n(TEMPLATE, locale);

    var listEl = slotEl.querySelector('[data-bind="ne-list"]');
    var countEls = slotEl.querySelectorAll('[data-bind="ne-count"]');

    var events = [];
    var now = new Date();

    var season = getSeasonInfo(now);
    if (season.next) {
      var days = daysUntil(season.next.date);
      // Horizon guard: the next seasonal marker (solstice/equinox) is always
      // within ~92 days, but keep it consistent with EVENT_LOOKAHEAD_DAYS so
      // a date-edge case can never surface a far-future card in the widget.
      if (days <= EVENT_LOOKAHEAD_DAYS) {
        var urgency = days <= 0 ? 'today' : (days === 1 ? 'tomorrow' : 'future');
        events.push({
          name: season.next.name,
          emoji: season.next.emoji,
          type: 'season',
          urgency: urgency,
          daysUntil: days,
          desc: 'In ' + days + ' day' + (days !== 1 ? 's' : '')
        });
      }
    }

    var fresh = _snapshotFresh(_recent, fetchLocKey);
    // Diagnostic (dev only): makes the guard's engagement visible in the
    // console so it's easy to confirm a remount is NOT re-firing RPCs.
    if (fresh && typeof window !== 'undefined' && window.__bootLog) {
      try { window.__bootLog('NE-GUARD', 'served from snapshot/cache (0 RPCs) @' + fetchLocKey); } catch (_) {}
    }

    var weatherPromise, astroPromise;
    if (fresh) {
      // Rapid re-mount (or reload) within the fresh window at the same
      // location — render from the snapshot, fire NO RPCs.
      weatherPromise = Promise.resolve(_recent.weather);
      astroPromise = Promise.resolve(_recent.astro);
    } else if (_inflight && _inflight.locKey === fetchLocKey) {
      // A concurrent mount already started this fetch — share its promises
      // instead of firing the RPCs a second time.
      weatherPromise = _inflight.weather;
      astroPromise = _inflight.astro;
    } else {
      weatherPromise = Promise.resolve(null);
      astroPromise = Promise.resolve(null);
      try {
        if (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') {
          weatherPromise = Promise.resolve(
            window.cachedRpc('getCurrentWeather', { lat: fetchLoc.lat, lon: fetchLoc.lon, name: fetchLoc.name || '' }, 'live', false)
          ).then(function (res) {
            if (res === null || typeof res !== 'object' || res.error) return null;
            return res;
          }).catch(function () { return null; });
          astroPromise = Promise.resolve(
            window.cachedRpc('getAstroEventsData', { lat: fetchLoc.lat, lon: fetchLoc.lon, name: fetchLoc.name || '' }, 'live', false)
          ).then(function (res) {
            if (res === null || typeof res !== 'object' || res.error) return null;
            return res;
          }).catch(function () { return null; });
          _inflight = { locKey: fetchLocKey, weather: weatherPromise, astro: astroPromise };
        }
      } catch (_) {}
    }

    Promise.all([weatherPromise, astroPromise]).then(function (results) {
      var weather = results[0];
      var astro = results[1];

      // Snapshot the REAL fetch (fresh path never reaches here with new
      // data) so the next rapid re-mount renders from memory AND survives
      // a reload via sessionStorage. A null payload keeps the snapshot
      // non-fresh, so a failed provider call retries on the next mount
      // instead of being served stale-empty. The TTLs mirror AppCache's
      // policy so freshness stays aligned with the shared cache.
      if (!fresh) {
        _recent = {
          locKey: fetchLocKey, weather: weather, astro: astro, fetchedAt: Date.now(),
          weatherTtl: WEATHER_TTL_S, astroTtl: ASTRO_TTL_S
        };
        _writeSnapshot(_recent);
        if (_inflight && _inflight.locKey === fetchLocKey) _inflight = null;
      }

      if (weather) {
        var goldenEvents = getGoldenHour(weather.sunrise, weather.sunset);
        events = events.concat(goldenEvents);
      }

      if (astro && astro.events && Array.isArray(astro.events)) {
        var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

        for (var i = 0; i < astro.events.length; i++) {
          var ev = astro.events[i];
          var evDate = new Date(ev.date);
          if (isNaN(evDate.getTime())) continue;

          var days2 = Math.ceil((evDate - today) / (1000 * 60 * 60 * 24));
          if (days2 < 0 || days2 > EVENT_LOOKAHEAD_DAYS) continue;

          var urgency2 = days2 === 0 ? 'today' : (days2 === 1 ? 'tomorrow' : 'future');
          var typeEmoji = '✨';
          if (ev.type === 'meteor') typeEmoji = '🌠';
          else if (ev.type === 'eclipse') typeEmoji = '🌑';
          else if (ev.type === 'neo') typeEmoji = '☄️';
          else if (ev.type === 'planet') typeEmoji = '🪐';
          else if (ev.type === 'moon') typeEmoji = '🌙';

          events.push({
            name: ev.name,
            emoji: typeEmoji,
            type: ev.type,
            urgency: urgency2,
            daysUntil: days2,
            desc: days2 === 0 ? 'Today' : 'In ' + days2 + ' day' + (days2 !== 1 ? 's' : '')
          });
        }
      }

      // Full & new moon phases in the 7-day window (computed locally —
      // the astro API only reports named events like Supermoon/Blue Moon).
      // Skip a computed moon date that already has an API moon event
      // (e.g. Supermoon on a full-moon day) to avoid duplicate cards.
      var moonEvents = getMoonEvents(now, 7);
      for (var mi = 0; mi < moonEvents.length; mi++) {
        var me = moonEvents[mi];
        var meDays = daysUntil(me.date);
        var dup = false;
        for (var di = 0; di < events.length; di++) {
          if (events[di].type === 'moon' && events[di].daysUntil === meDays) { dup = true; break; }
        }
        if (dup) continue;
        var meUrgency = meDays <= 0 ? 'today' : (meDays === 1 ? 'tomorrow' : 'future');
        var meLabel = meDays === 0 ? _t('widget.nearEvents.today', 'Today')
          : _t('widget.nearEvents.inDays', 'In {n} days').replace('{n}', meDays);
        events.push({
          name: me.name,
          emoji: me.emoji,
          type: 'moon',
          urgency: meUrgency,
          daysUntil: meDays,
          desc: meLabel
        });
      }

      // Category visibility filter (ne_cat_* localStorage keys, default on)
      events = events.filter(function (ev) {
        return isCategoryEnabled(ev.type);
      });

      // Significance first: a rare eclipse or meteor shower should lead the
      // card even when a routine sunrise happens today. Proximity breaks ties
      // within the same significance tier, keeping the list predictable.
      events.sort(function (a, b) {
        var pa = _eventPriority(a.type);
        var pb = _eventPriority(b.type);
        if (pa !== pb) return pa - pb;
        var da = typeof a.daysUntil === 'number' ? a.daysUntil : EVENT_LOOKAHEAD_DAYS + 1;
        var db = typeof b.daysUntil === 'number' ? b.daysUntil : EVENT_LOOKAHEAD_DAYS + 1;
        if (da !== db) return da - db;
        return String(a.name || '').localeCompare(String(b.name || ''));
      });

      var totalEventCount = events.length;
      // Trim to 3 cards per the user-facing spec: the hero carries the
      // featured 2D animation, and the inspector carries anything deeper.
      events = events.slice(0, 3);

      // Point the hero animation at the most significant event (type-tinted glow).
      var heroEl = slotEl.querySelector('.ne-hero');
      if (heroEl) {
        heroEl.setAttribute('data-mode', events.length ? (events[0].type || 'default') : 'default');
        var medalEl = heroEl.querySelector('.ne-medal');
        if (medalEl) medalEl.textContent = events.length ? (events[0].emoji || '🔭') : '🔭';
      }
      var miniVisualEl = slotEl.querySelector('[data-bind="ne-mini-visual"]');
      if (miniVisualEl) {
        var leadingEvent = events.length ? events[0] : null;
        miniVisualEl.setAttribute('data-mode', leadingEvent ? (leadingEvent.type || 'default') : 'default');
        miniVisualEl.textContent = leadingEvent ? (leadingEvent.emoji || '🔭') : '🔭';
      }

      for (var ci = 0; ci < countEls.length; ci++) countEls[ci].textContent = String(totalEventCount);
      var firstEls = slotEl.querySelectorAll('[data-bind="ne-first-event"]');
      for (var fe = 0; fe < firstEls.length; fe++) {
        firstEls[fe].textContent = (events.length > 0 && events[0].name) ? events[0].name : '--';
      }
      var whenEls = slotEl.querySelectorAll('[data-bind="ne-first-when"]');
      for (var wi = 0; wi < whenEls.length; wi++) {
        whenEls[wi].textContent = events.length > 0 ? (events[0].desc || '') : '';
      }

      if (listEl) {
        listEl.setAttribute('aria-busy', 'false');
        if (events.length === 0) {
          listEl.innerHTML = '<div class="ne-empty" data-bind="ne-empty" data-i18n="widget.nearEvents.empty">' + _esc(_t('widget.nearEvents.empty', 'No upcoming events')) + '</div>';
        } else {
          var html = '';
          for (var j = 0; j < events.length; j++) {
            html += buildEventCard(events[j]);
          }
          listEl.innerHTML = html;
          _wireCardThumbnails(listEl);
          // Interactive: click-to-expand cards + hero medal parallax.
          slotEl.__neListeners = slotEl.__neListeners || [];
          var cards = listEl.querySelectorAll('.ne-card');
          for (var ci = 0; ci < cards.length; ci++) {
            (function (card) {
              var handler = function () {
                var isExpanded = card.classList.contains('expanded');
                if (isExpanded) {
                  card.classList.remove('expanded');
                } else {
                  var siblings = listEl.querySelectorAll('.ne-card.expanded');
                  for (var si = 0; si < siblings.length; si++) siblings[si].classList.remove('expanded');
                  card.classList.add('expanded');
                }
              };
              card.addEventListener('click', handler);
              slotEl.__neListeners.push({ el: card, type: 'click', fn: handler });
            })(cards[ci]);
          }
        }
      }
      // Hero medal parallax: subtle tilt toward the cursor inside the widget.
      slotEl.__neListeners = slotEl.__neListeners || [];
      var heroEl = slotEl.querySelector('.ne-hero');
      if (heroEl) {
        var moveHandler = function (e) {
          var rect = heroEl.getBoundingClientRect();
          var x = (e.clientX - rect.left) / rect.width - 0.5;
          var y = (e.clientY - rect.top) / rect.height - 0.5;
          var medal = heroEl.querySelector('.ne-medal');
          if (medal) {
            medal.style.transform = 'translate(' + (x * 8) + 'px,' + (y * 8) + 'px)';
          }
        };
        var leaveHandler = function () {
          var medal = heroEl.querySelector('.ne-medal');
          if (medal) medal.style.transform = '';
        };
        heroEl.addEventListener('mousemove', moveHandler);
        heroEl.addEventListener('mouseleave', leaveHandler);
        slotEl.__neListeners.push({ el: heroEl, type: 'mousemove', fn: moveHandler });
        slotEl.__neListeners.push({ el: heroEl, type: 'mouseleave', fn: leaveHandler });
      }
      // A full render pass completed — record location + locale so a
      // redundant boot re-arrange can skip re-rendering (see the guard
      // above). Locale is included so a language switch re-renders.
      _neMarkMounted(slotEl, fetchLocKey + ':' + locale);
    });
  }

  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    return rootHtml.replace(
      /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_m, tag, b, key, a, inner) {
        var value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + b + a + '>' + value + '</' + tag + '>';
      }
    );
  }

  function unmountNearEventsWidget(slotEl) {
    if (!slotEl) return;
    // Clear the boot anti-flicker marker so a later mount of the SAME slot
    // re-renders (an empty slot must never be skipped as "already fresh").
    _neClearMounted(slotEl);
    // Remove interactive listeners added during mount.
    if (slotEl.__neListeners && Array.isArray(slotEl.__neListeners)) {
      for (var i = 0; i < slotEl.__neListeners.length; i++) {
        var entry = slotEl.__neListeners[i];
        if (entry && entry.el && typeof entry.el.removeEventListener === 'function') {
          entry.el.removeEventListener(entry.type, entry.fn);
        }
      }
      slotEl.__neListeners = [];
    }
    slotEl.innerHTML = '';
  }

  // Re-render the dashboard Near Events card (called by the config panel
  // after a category toggle). Prefers a TARGETED slot re-mount (light, no
  // full-dashboard re-render), then re-attaches the WAM ⋯ menu and re-applies
  // the persisted mini/collapsed state so the card keeps its layout. Only if
  // the targeted path found nothing to re-mount does it fall back to the
  // canonical global arrange path.
  function globalRegenerateNearEvents() {
    var handled = false;
    try {
      if (typeof document === 'undefined' || typeof window === 'undefined') return;
      var slots = document.querySelectorAll('[data-widget="NearEvents"]');
      for (var i = 0; i < slots.length; i++) {
        var slot = slots[i];
        if (typeof window.mountNearEventsWidget === 'function') {
          handled = true;
          // force: an explicit config/category toggle must always re-render
          // even when the boot anti-flicker guard would otherwise skip.
          window.mountNearEventsWidget(slot, { locale: detectLocale(), force: true });
          // Re-attach WAM ⋯ menu — the re-mount wipes it.
          try {
            if (window.widgetActionMenu && typeof window.widgetActionMenu.attach === 'function') {
              slot.removeAttribute('data-wam-wired');
              window.widgetActionMenu.attach(slot, 'NearEvents', 'celestial', slot.id || null);
            }
          } catch (_) {}
          // Re-apply persisted mini/collapsed state.
          try {
            if (window.WidgetRegistry && typeof window.WidgetRegistry.setWidgetState === 'function') {
              var raw = window.localStorage.getItem('td_widget_state');
              if (raw) {
                var st = JSON.parse(raw);
                if (st && st.NearEvents === 'mini') window.WidgetRegistry.setWidgetState(slot, 'mini');
              }
            }
          } catch (_) {}
        }
      }
    } catch (_) {}
    if (!handled) {
      try {
        if (typeof window !== 'undefined' && typeof window.globalArrangeDashboardWidgets === 'function') {
          window.globalArrangeDashboardWidgets();
        }
      } catch (_) {}
    }
  }

  if (typeof window !== 'undefined') {
    window.mountNearEventsWidget = mountNearEventsWidget;
    window.unmountNearEventsWidget = unmountNearEventsWidget;
    window.globalRegenerateNearEvents = globalRegenerateNearEvents;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('NearEvents', {
        mount: mountNearEventsWidget,
        unmount: unmountNearEventsWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { globalRegenerateNearEvents, mountNearEventsWidget, unmountNearEventsWidget };
