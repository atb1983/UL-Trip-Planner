/**
 * NearEventsWidget.mjs — dashboard "Near Events" widget.
 * ======================================================
 * Shows interesting things happening today or soon:
 *   - Sunset/sunrise times
 *   - Upcoming celestial events (eclipses, meteor showers, etc.)
 *   - Seasonal markers (solstice, equinox)
 *   - Golden hour windows
 *
 * Showcase format (2026-08): the card leads with the next MAIN event on a
 * cinematic night-sky stage (per-type hover art — meteor streak, eclipse
 * sequence, sun rays, moon phase, NEO radar, planet orbit, season leaf),
 * followed by ONE "Next up" row for the chronologically-nearest other
 * event. Mini preview carries the main event + when. Public contract:
 *   window.mountNearEventsWidget(slotEl, props) → fills slot.innerHTML
 *   window.unmountNearEventsWidget(slotEl)     → clears slot
 *   data-binds: ne-first-event / ne-first-when / ne-mini-when /
 *               ne-mini-visual / ne-list / ne-empty / ne-next-up-*
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 */

  'use strict';

  // ── Self-contained widget CSS (declared BEFORE the template so the
  //    <style> tag never receives `undefined` — the original file had
  //    TEMPLATE reference NE_CSS before its var declaration) ──────────
  var NE_CSS = ''
    // ── Mini preview (collapsed) — compact teaser with a live scene tile ──
    + '.ne-mini{display:flex;align-items:center;gap:9px;padding:6px 8px;border:1px solid rgba(255,255,255,0.08);border-radius:var(--radius-sm,10px);background:linear-gradient(105deg,rgba(167,139,250,0.10),rgba(255,255,255,0.03));transition:border-color 0.18s ease,background 0.18s ease,transform 0.18s ease}'
    + '.ne-mini:hover{border-color:rgba(167,139,250,0.45);background:linear-gradient(105deg,rgba(167,139,250,0.16),rgba(255,255,255,0.04));transform:translateY(-1px)}'
    + '.ne-mini-visual{position:relative;display:flex;align-items:center;justify-content:center;width:32px;height:32px;flex:0 0 32px;border-radius:10px;font-size:16px;background:rgba(167,139,250,0.16);border:1px solid rgba(167,139,250,0.4);overflow:hidden;transition:transform 0.18s ease,box-shadow 0.18s ease}'
    + '.ne-mini:hover .ne-mini-visual{transform:scale(1.07)}'
    // per-type tint for the mini tile
    + '.ne-mini-visual[data-mode="sun"],.ne-mini-visual[data-mode="golden"]{color:var(--warning,#f59e0b);background:radial-gradient(circle at 50% 40%,rgba(251,191,36,0.4),rgba(245,158,11,0.08));border-color:rgba(245,158,11,0.45)}'
    + '.ne-mini-visual[data-mode="moon"]{color:var(--accent,#06b6d4);background:radial-gradient(circle at 50% 40%,rgba(56,189,248,0.35),rgba(6,182,212,0.08));border-color:rgba(56,189,248,0.45)}'
    + '.ne-mini-visual[data-mode="meteor"],.ne-mini-visual[data-mode="neo"]{color:var(--accent-purple,#a78bfa);background:radial-gradient(circle at 50% 40%,rgba(167,139,250,0.4),rgba(167,139,250,0.08));border-color:rgba(167,139,250,0.5)}'
    + '.ne-mini-visual[data-mode="eclipse"]{color:var(--text-secondary,#94a3b8);background:radial-gradient(circle at 50% 40%,rgba(148,163,184,0.4),rgba(148,163,184,0.08));border-color:rgba(148,163,184,0.45)}'
    + '.ne-mini-visual[data-mode="planet"]{color:var(--accent-blue,#3b82f6);background:radial-gradient(circle at 50% 40%,rgba(59,130,246,0.4),rgba(59,130,246,0.08));border-color:rgba(59,130,246,0.45)}'
    + '.ne-mini-visual[data-mode="season"]{color:var(--success,#10b981);background:radial-gradient(circle at 50% 40%,rgba(16,185,129,0.4),rgba(16,185,129,0.08));border-color:rgba(16,185,129,0.45)}'
    // mini hover micro-animations (meteor streak / eclipse sequence / glow)
    + '.ne-mini:hover .ne-mini-visual[data-mode="meteor"]{animation:ne-mini-streak 0.9s ease-in-out infinite}'
    + '.ne-mini:hover .ne-mini-visual[data-mode="eclipse"]{animation:ne-mini-eclipse 1.6s ease-in-out infinite}'
    + '.ne-mini:hover .ne-mini-visual[data-mode="sun"],.ne-mini:hover .ne-mini-visual[data-mode="golden"]{animation:ne-mini-pulse 1.2s ease-in-out infinite}'
    + '.ne-mini:hover .ne-mini-visual[data-mode="moon"]{animation:ne-mini-pulse 1.4s ease-in-out infinite}'
    + '.ne-mini:hover .ne-mini-visual[data-mode="planet"]{animation:ne-mini-pulse 1.3s ease-in-out infinite}'
    + '.ne-mini:hover .ne-mini-visual[data-mode="neo"]{animation:ne-mini-pulse 0.8s ease-in-out infinite}'
    + '.ne-mini:hover .ne-mini-visual[data-mode="season"]{animation:ne-mini-pulse 1.5s ease-in-out infinite}'
    + '@keyframes ne-mini-streak{0%,100%{transform:translateX(-4px);opacity:0.7}50%{transform:translateX(4px);opacity:1}}'
    + '@keyframes ne-mini-eclipse{50%{box-shadow:inset 8px 0 0 rgba(15,23,42,0.5)}}'
    + '@keyframes ne-mini-pulse{50%{transform:scale(1.08);box-shadow:0 0 12px currentColor}}'
    + '.ne-mini-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}'
    + '.ne-mini-first{font-size:10.5px;font-weight:800;color:var(--text-primary,#f8fafc);line-height:1.2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    + '.ne-mini-when{font-size:8.5px;color:var(--text-tertiary,#64748b);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    // ── Hero — the next MAIN event on a cinematic night-sky stage ──
    + '.ne-hero{position:relative;display:flex;align-items:center;gap:14px;padding:16px 16px 18px;border-radius:var(--radius-lg,18px);border:1px solid rgba(167,139,250,0.35);background:linear-gradient(150deg,#0b1024 0%,#131c3d 52%,#0d1526 100%);overflow:hidden;margin-bottom:10px;min-height:118px;box-shadow:inset 0 1px 0 rgba(255,255,255,0.08),0 10px 26px rgba(0,0,0,0.28);cursor:default;transition:border-color 0.22s ease,box-shadow 0.22s ease,transform 0.22s ease}'
    + '.ne-hero:hover{border-color:rgba(167,139,250,0.55);box-shadow:inset 0 1px 0 rgba(255,255,255,0.1),0 14px 32px rgba(0,0,0,0.34),0 0 26px rgba(167,139,250,0.16);transform:translateY(-1px)}'
    // Scene canvas: layered night sky; per-type art animates on hover
    + '.ne-hero-scene{position:absolute;inset:0;pointer-events:none;overflow:hidden}'
    + '.ne-hero-scene::before,.ne-hero-scene::after{content:"";position:absolute;display:block}'
    + '.ne-hero-stars{position:absolute;inset:0;background-image:radial-gradient(1px 1px at 20% 30%,rgba(255,255,255,0.9),transparent),radial-gradient(1px 1px at 65% 20%,rgba(255,255,255,0.7),transparent),radial-gradient(1.5px 1.5px at 82% 55%,rgba(255,255,255,0.6),transparent),radial-gradient(1px 1px at 38% 75%,rgba(255,255,255,0.5),transparent),radial-gradient(1px 1px at 12% 62%,rgba(255,255,255,0.5),transparent)}'
    // default: soft purple nebula
    + '.ne-hero[data-mode="default"] .ne-hero-scene{background:radial-gradient(circle at 82% 26%,rgba(167,139,250,0.3),transparent 46%)}'
    + '.ne-hero[data-mode="default"] .ne-hero-scene::before{right:8%;top:10%;width:110px;height:110px;border-radius:50%;background:radial-gradient(circle,rgba(167,139,250,0.4),transparent 65%)}'
    + '.ne-hero[data-mode="default"]:hover .ne-hero-scene::before{animation:ne-glow-pulse 2.4s ease-in-out infinite}'
    // Sun scene — rotating conic rays + warm glow on hover
    + '.ne-hero[data-mode="sun"] .ne-hero-scene{background:radial-gradient(circle at 84% 24%,rgba(251,191,36,0.5),rgba(245,158,11,0.1) 34%,transparent 55%)}'
    + '.ne-hero[data-mode="sun"] .ne-hero-scene::before{right:-10px;top:-10px;width:130px;height:130px;border-radius:50%;background:conic-gradient(from 0deg,rgba(251,191,36,0.85) 0deg,rgba(251,146,60,0.12) 24deg,rgba(251,191,36,0.85) 48deg,rgba(251,146,60,0.12) 72deg,rgba(251,191,36,0.85) 96deg,rgba(251,146,60,0.12) 120deg,rgba(251,191,36,0.85) 144deg,rgba(251,146,60,0.12) 168deg,rgba(251,191,36,0.85) 192deg,rgba(251,146,60,0.12) 216deg,rgba(251,191,36,0.85) 240deg,rgba(251,146,60,0.12) 264deg,rgba(251,191,36,0.85) 288deg,rgba(251,146,60,0.12) 312deg,rgba(251,191,36,0.85) 336deg,rgba(251,146,60,0.12) 360deg);filter:blur(4px)}'
    + '.ne-hero[data-mode="sun"] .ne-hero-scene::after{right:28px;top:28px;width:52px;height:52px;border-radius:50%;background:radial-gradient(circle,#fde68a 0%,rgba(251,191,36,0.9) 55%,transparent 80%);box-shadow:0 0 26px rgba(251,191,36,0.8)}'
    + '.ne-hero[data-mode="sun"]:hover .ne-hero-scene::before{animation:ne-scene-spin 8s linear infinite}'
    + '.ne-hero[data-mode="sun"]:hover .ne-hero-scene::after{animation:ne-glow-pulse 1.8s ease-in-out infinite}'
    // Golden scene — deeper orange, slower spin
    + '.ne-hero[data-mode="golden"] .ne-hero-scene{background:radial-gradient(circle at 84% 24%,rgba(251,146,60,0.55),rgba(245,158,11,0.12) 32%,transparent 55%)}'
    + '.ne-hero[data-mode="golden"] .ne-hero-scene::before{right:-10px;top:-10px;width:130px;height:130px;border-radius:50%;background:conic-gradient(from 0deg,rgba(251,146,60,0.85) 0deg,rgba(251,146,60,0.12) 24deg,rgba(251,146,60,0.85) 48deg,rgba(251,146,60,0.12) 72deg,rgba(251,146,60,0.85) 96deg,rgba(251,146,60,0.12) 120deg,rgba(251,146,60,0.85) 144deg,rgba(251,146,60,0.12) 168deg,rgba(251,146,60,0.85) 192deg,rgba(251,146,60,0.12) 216deg,rgba(251,146,60,0.85) 240deg,rgba(251,146,60,0.12) 264deg,rgba(251,146,60,0.85) 288deg,rgba(251,146,60,0.12) 312deg,rgba(251,146,60,0.85) 336deg,rgba(251,146,60,0.12) 360deg);filter:blur(4px)}'
    + '.ne-hero[data-mode="golden"] .ne-hero-scene::after{right:28px;top:28px;width:52px;height:52px;border-radius:50%;background:radial-gradient(circle,#fef3c7 0%,rgba(251,146,60,0.9) 55%,transparent 80%);box-shadow:0 0 26px rgba(251,146,60,0.8)}'
    + '.ne-hero[data-mode="golden"]:hover .ne-hero-scene::before{animation:ne-scene-spin 11s linear infinite}'
    // Moon scene — half-disc phase rotation on hover
    + '.ne-hero[data-mode="moon"] .ne-hero-scene{background:radial-gradient(circle at 84% 26%,rgba(56,189,248,0.35),transparent 50%)}'
    + '.ne-hero[data-mode="moon"] .ne-hero-scene::before{right:10px;top:10px;width:90px;height:90px;border-radius:50%;background:linear-gradient(90deg,var(--card,#111a2e) 0%,var(--card,#111a2e) 50%,rgba(186,230,253,0.8) 50%,rgba(186,230,253,0.8) 100%);box-shadow:inset -12px 0 24px -10px rgba(15,23,42,0.95),0 0 30px rgba(56,189,248,0.5)}'
    + '.ne-hero[data-mode="moon"]:hover .ne-hero-scene::before{animation:ne-scene-moon-spin 4.5s ease-in-out infinite}'
    // Meteor scene — comet streak sweeps across on hover
    + '.ne-hero[data-mode="meteor"] .ne-hero-scene{background:radial-gradient(circle at 20% 80%,rgba(167,139,250,0.35),transparent 50%)}'
    + '.ne-hero[data-mode="meteor"] .ne-hero-scene::before{left:8%;top:60%;width:150px;height:4px;border-radius:99px;background:linear-gradient(90deg,transparent,rgba(167,139,250,0.95) 60%,rgba(255,255,255,0.98));box-shadow:0 0 14px 2px rgba(167,139,250,0.55);transform:rotate(-22deg);transform-origin:left center;opacity:0}'
    + '.ne-hero[data-mode="meteor"]:hover .ne-hero-scene::before{animation:ne-scene-meteor 2.6s ease-in-out infinite}'
    + '.ne-hero[data-mode="meteor"] .ne-hero-scene::after{left:22%;top:24%;width:6px;height:6px;border-radius:50%;background:#e9d5ff;box-shadow:0 0 12px 3px rgba(167,139,250,0.9);opacity:0.85}'
    + '.ne-hero[data-mode="meteor"]:hover .ne-hero-scene::after{animation:ne-star-twinkle 1.6s ease-in-out infinite}'
    // Eclipse scene — corona + sliding occlusion sequence on hover
    + '.ne-hero[data-mode="eclipse"] .ne-hero-scene{background:radial-gradient(circle at 84% 26%,rgba(148,163,184,0.4),transparent 50%)}'
    + '.ne-hero[data-mode="eclipse"] .ne-hero-scene::before{right:10px;top:10px;width:96px;height:96px;border-radius:50%;background:radial-gradient(circle,rgba(248,250,252,0.95) 0%,rgba(186,199,211,0.4) 38%,transparent 68%);box-shadow:0 0 32px rgba(148,163,184,0.5)}'
    + '.ne-hero[data-mode="eclipse"] .ne-hero-scene::after{right:10px;top:10px;width:96px;height:96px;border-radius:50%;background:radial-gradient(circle at 40% 45%,rgba(15,23,42,0.92) 0%,rgba(15,23,42,0.92) 34%,transparent 40%);transform:translateX(-46px);opacity:0.4}'
    + '.ne-hero[data-mode="eclipse"]:hover .ne-hero-scene::before{animation:ne-eclipse-glow 2.2s ease-in-out infinite}'
    + '.ne-hero[data-mode="eclipse"]:hover .ne-hero-scene::after{animation:ne-eclipse-seq 3.4s ease-in-out infinite}'
    // NEO scene — radar sweep + ping on hover
    + '.ne-hero[data-mode="neo"] .ne-hero-scene{background:radial-gradient(circle at 84% 26%,rgba(239,68,68,0.32),transparent 50%)}'
    + '.ne-hero[data-mode="neo"] .ne-hero-scene::before{right:-24px;top:-16px;width:150px;height:150px;background:conic-gradient(from 0deg,rgba(239,68,68,0.75) 0deg,rgba(239,68,68,0.45) 26deg,transparent 58deg);border-radius:50%;filter:blur(1px);opacity:0.8}'
    + '.ne-hero[data-mode="neo"] .ne-hero-scene::after{right:26px;top:26px;width:14px;height:14px;border-radius:50%;background:rgba(248,250,252,0.95);box-shadow:0 0 16px rgba(239,68,68,0.95)}'
    + '.ne-hero[data-mode="neo"]:hover .ne-hero-scene::before{animation:ne-scene-radar-spin 1.6s linear infinite}'
    + '.ne-hero[data-mode="neo"]:hover .ne-hero-scene::after{animation:ne-scene-radar-ping 1.6s ease-in-out infinite}'
    // Planet scene — orbit arc + traveling planet on hover
    + '.ne-hero[data-mode="planet"] .ne-hero-scene{background:radial-gradient(ellipse at 72% 44%,rgba(59,130,246,0.32),transparent 52%)}'
    + '.ne-hero[data-mode="planet"] .ne-hero-scene::before{left:6%;right:6%;top:52%;height:1px;background:linear-gradient(90deg,transparent,rgba(59,130,246,0.45),transparent)}'
    + '.ne-hero[data-mode="planet"] .ne-hero-scene::after{left:8%;top:52%;width:15px;height:15px;margin-top:-7px;border-radius:50%;background:radial-gradient(circle,rgba(248,250,252,0.95) 0%,rgba(59,130,246,0.5) 68%,transparent 100%);box-shadow:0 0 18px rgba(59,130,246,0.7)}'
    + '.ne-hero[data-mode="planet"]:hover .ne-hero-scene::after{animation:ne-scene-planet-orbit 4s linear infinite}'
    // Season scene — falling leaf + hue shift on hover
    + '.ne-hero[data-mode="season"] .ne-hero-scene{background:radial-gradient(ellipse at 78% 28%,rgba(16,185,129,0.3),transparent 50%)}'
    + '.ne-hero[data-mode="season"] .ne-hero-scene::before{right:44px;top:22px;width:18px;height:12px;background:radial-gradient(ellipse,rgba(16,185,129,0.9) 0%,rgba(16,185,129,0.45) 70%,transparent 100%);transform:rotate(-24deg);transform-origin:center;opacity:0.9}'
    + '.ne-hero[data-mode="season"]:hover .ne-hero-scene{animation:ne-scene-season-shift 5s ease-in-out infinite}'
    + '.ne-hero[data-mode="season"]:hover .ne-hero-scene::before{animation:ne-scene-leaf 3.4s ease-in-out infinite}'
    // Scene keyframes (per-type 2D motion)
    + '@keyframes ne-scene-spin{to{transform:rotate(360deg)}}'
    + '@keyframes ne-scene-moon-spin{0%,100%{transform:rotate(0deg)}50%{transform:rotate(180deg)}}'
    + '@keyframes ne-scene-meteor{0%{transform:translate(-60px,0) rotate(-22deg);opacity:0}12%{opacity:1}70%{opacity:1}100%{transform:translate(240px,70px) rotate(-22deg);opacity:0}}'
    + '@keyframes ne-eclipse-glow{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(1.06);opacity:0.9}}'
    + '@keyframes ne-eclipse-seq{0%,12%{transform:translateX(-46px);opacity:0.4}30%{transform:translateX(-10px);opacity:1}55%{transform:translateX(6px);opacity:1}80%{transform:translateX(44px);opacity:0.4}100%{transform:translateX(46px);opacity:0.4}}'
    + '@keyframes ne-scene-radar-spin{to{transform:rotate(360deg)}}'
    + '@keyframes ne-scene-radar-ping{0%,100%{transform:scale(0.6);opacity:0.5}50%{transform:scale(1.15);opacity:1}}'
    + '@keyframes ne-scene-planet-orbit{0%{left:8%;top:52%}22%{left:44%;top:28%}50%{left:80%;top:52%}78%{left:44%;top:76%}100%{left:8%;top:52%}}'
    + '@keyframes ne-scene-season-shift{50%{filter:hue-rotate(22deg)}}'
    + '@keyframes ne-scene-leaf{0%,100%{transform:rotate(-24deg) translateY(0);opacity:0.9}50%{transform:rotate(-6deg) translateY(16px);opacity:1}}'
    + '@keyframes ne-glow-pulse{0%,100%{transform:scale(1);opacity:0.85}50%{transform:scale(1.07);opacity:1}}'
    + '@keyframes ne-star-twinkle{0%,100%{opacity:0.5;transform:scale(0.85)}50%{opacity:1;transform:scale(1.15)}}'
    + '@keyframes ne-stars-twinkle{0%,100%{opacity:1}50%{opacity:.65}}'
    // Next-up tile micro-animations (hover): the same motion vocabulary as
    // the hero stage so the whole card feels alive, not just the stage.
    + '.ne-next:hover .ne-next-tile[data-mode="meteor"],.ne-next:hover .ne-next-tile[data-mode="neo"]{animation:ne-mini-streak 1s ease-in-out infinite}'
    + '.ne-next:hover .ne-next-tile[data-mode="eclipse"]{animation:ne-mini-eclipse 1.8s ease-in-out infinite}'
    + '.ne-next:hover .ne-next-tile[data-mode="sun"],.ne-next:hover .ne-next-tile[data-mode="golden"],.ne-next:hover .ne-next-tile[data-mode="planet"]{animation:ne-mini-pulse 1.2s ease-in-out infinite}'
    + '.ne-next:hover .ne-next-tile[data-mode="moon"]{animation:ne-mini-pulse 1.4s ease-in-out infinite}'
    + '.ne-next:hover .ne-next-tile[data-mode="season"]{animation:ne-mini-pulse 1.5s ease-in-out infinite}'
    + '.ne-hero:hover .ne-hero-stars{animation:ne-stars-twinkle 2.8s ease-in-out infinite}'
    // ── Hero content (above the scene) ──
    + '.ne-medal{position:relative;z-index:2;display:flex;align-items:center;justify-content:center;width:56px;height:56px;flex-shrink:0;border-radius:17px;font-size:27px;background:rgba(167,139,250,0.18);border:1px solid rgba(167,139,250,0.5);box-shadow:inset 0 1px 0 rgba(255,255,255,0.12),0 0 22px rgba(167,139,250,0.35);transition:transform 0.2s ease,box-shadow 0.2s ease}'
    + '.ne-hero:hover .ne-medal{transform:scale(1.05) rotate(-3deg);box-shadow:inset 0 1px 0 rgba(255,255,255,0.14),0 0 30px rgba(167,139,250,0.5)}'
    + '.ne-hero-body{position:relative;z-index:2;flex:1;min-width:0}'
    + '.ne-hero-tag{display:inline-flex;align-items:center;gap:5px;font-size:8px;font-weight:850;letter-spacing:1.4px;text-transform:uppercase;color:var(--accent-purple,#a78bfa);margin-bottom:5px}'
    + '.ne-hero-tag::before{content:"";width:5px;height:5px;border-radius:50%;background:var(--accent,#06b6d4);box-shadow:0 0 8px rgba(6,182,212,0.8)}'
    + '.ne-hero-name{font-family:Sora,sans-serif;font-weight:800;font-size:16px;line-height:1.25;color:var(--text-primary,#f8fafc);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    + '.ne-hero-when{position:relative;z-index:2;margin-top:4px;font-size:10px;font-weight:750;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    // ── Visibility score (weather + light pollution aware) ──
    + '.ne-visibility{display:inline-flex;align-items:center;gap:4px;margin-top:6px}'
    + '.ne-visibility-label{font-size:7.5px;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.8px;font-weight:800}'
    + '.ne-visibility-track{width:44px;height:3px;background:rgba(255,255,255,0.08);border-radius:2px;overflow:hidden}'
    + '.ne-visibility-fill{height:100%;border-radius:2px;transition:width 0.3s ease}'
    + '.ne-visibility-fill.excellent{background:linear-gradient(90deg,#10b981,#34d399)}'
    + '.ne-visibility-fill.good{background:linear-gradient(90deg,#22d3ee,#67e8f9)}'
    + '.ne-visibility-fill.moderate{background:linear-gradient(90deg,#f59e0b,#fbbf24)}'
    + '.ne-visibility-fill.poor{background:linear-gradient(90deg,#ef4444,#f87171)}'
    + '.ne-visibility-value{font-size:8px;font-weight:800;color:var(--text-secondary,#94a3b8);min-width:22px;text-align:right}'
    // ── Next-up card (the single row below the hero) ──
    + '.ne-list{display:flex;flex-direction:column;gap:8px}'
    + '.ne-next{display:flex;align-items:center;gap:11px;padding:9px 11px;background:linear-gradient(105deg,rgba(255,255,255,0.05),rgba(255,255,255,0.02));border:1px solid rgba(255,255,255,0.08);border-radius:var(--radius,12px);box-shadow:inset 0 1px 0 rgba(255,255,255,0.04);transition:background 0.18s ease,border-color 0.18s ease,transform 0.18s ease,box-shadow 0.18s ease}'
    + '.ne-next:hover{background:linear-gradient(105deg,rgba(167,139,250,0.1),rgba(255,255,255,0.03));border-color:rgba(167,139,250,0.42);transform:translateY(-1px);box-shadow:0 8px 20px rgba(0,0,0,0.2)}'
    + '.ne-next-tile{position:relative;display:flex;align-items:center;justify-content:center;width:38px;height:38px;flex-shrink:0;border-radius:12px;font-size:18px;border:1px solid rgba(255,255,255,0.1);background:rgba(255,255,255,0.045);overflow:hidden;transition:transform 0.18s ease}'
    + '.ne-next:hover .ne-next-tile{transform:scale(1.08)}'
    + '.ne-next-tile[data-mode="sun"],.ne-next-tile[data-mode="golden"]{background:rgba(245,158,11,0.16);border-color:rgba(245,158,11,0.32)}'
    + '.ne-next-tile[data-mode="moon"]{background:rgba(6,182,212,0.16);border-color:rgba(6,182,212,0.32)}'
    + '.ne-next-tile[data-mode="meteor"],.ne-next-tile[data-mode="neo"]{background:rgba(167,139,250,0.18);border-color:rgba(167,139,250,0.34)}'
    + '.ne-next-tile[data-mode="eclipse"]{background:rgba(148,163,184,0.16);border-color:rgba(148,163,184,0.3)}'
    + '.ne-next-tile[data-mode="planet"]{background:rgba(59,130,246,0.16);border-color:rgba(59,130,246,0.32)}'
    + '.ne-next-tile[data-mode="season"]{background:rgba(16,185,129,0.16);border-color:rgba(16,185,129,0.32)}'
    // thumbnail fill for the next tile (EventImageHelper chain)
    + '.ne-next-tile.has-img{overflow:hidden;padding:0}'
    + '.ne-next-tile-img{display:block;width:100%;height:100%;object-fit:cover;border-radius:inherit}'
    + '.ne-next-body{flex:1;min-width:0}'
    + '.ne-next-kicker{font-size:7.5px;font-weight:850;letter-spacing:1.2px;text-transform:uppercase;color:var(--text-tertiary,#64748b);margin-bottom:2px}'
    + '.ne-next-name{font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:Sora,sans-serif;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.ne-next-when{font-size:9px;color:var(--text-secondary,#94a3b8);margin-top:1px}'
    // ── Empty / loading states ──
    + '.ne-empty{display:flex;align-items:center;justify-content:center;min-height:54px;padding:12px;border:1px dashed rgba(255,255,255,0.12);border-radius:var(--radius,12px);background:rgba(255,255,255,0.02);color:var(--text-tertiary,#64748b);font-size:10.5px}'
    + '.ne-loading{color:var(--text-tertiary,#64748b)}'
    + '.ne-loading::before{content:"";width:7px;height:7px;margin-right:7px;border-radius:50%;background:var(--accent,#06b6d4);box-shadow:0 0 12px rgba(6,182,212,0.75);animation:ne-loading-pulse 1.2s ease-in-out infinite}'
    + '@keyframes ne-loading-pulse{0%,100%{opacity:.35;transform:scale(.8)}50%{opacity:1;transform:scale(1.15)}}'
    + '@media (max-width:420px){.ne-hero{padding:14px 14px 16px;min-height:104px}.ne-medal{width:48px;height:48px;font-size:23px}.ne-hero-name{font-size:14px}.ne-next{padding:8px 10px}.ne-next-tile{width:34px;height:34px}}'
    + '@media (prefers-reduced-motion:reduce){.ne-hero .ne-hero-scene,.ne-hero .ne-hero-scene::before,.ne-hero .ne-hero-scene::after,.ne-hero-stars,.ne-mini-visual,.ne-next-tile,.ne-loading::before{animation:none!important;transform:none!important}.ne-hero,.ne-next,.ne-mini,.ne-medal,.ne-next-tile,.ne-mini-visual{transition:none!important}}'
    // ── Observation targets section ──
    + '.ne-obs-section{display:block;margin-top:8px}'
    + '.ne-obs-controls{display:flex;align-items:center;gap:6px}'
    + '.ne-toggle{display:flex;gap:2px}'
    + '.ne-toggle-btn{font-size:8px;padding:2px 6px;border-radius:4px;border:1px solid rgba(255,255,255,0.1);background:transparent;color:var(--text-tertiary,#64748b);cursor:pointer}'
    + '.ne-toggle-btn.active{background:rgba(255,255,255,0.08);color:var(--text-secondary,#94a3b8)}'
    + '.ne-obs-preset{font-size:8px;padding:2px 6px;border-radius:4px;border:1px solid rgba(255,255,255,0.1);background:transparent;color:var(--text-tertiary,#64748b);cursor:pointer}'
    + '.ne-obs-preset.active{background:rgba(255,255,255,0.05);color:var(--text-secondary,#94a3b8)}'
    + '.ne-obs-row{position:relative;display:flex;align-items:center;gap:8px;padding:6px 8px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:8px}'
    + '.ne-obs-trigger{position:relative;flex:0 0 auto;font-size:8px;padding:2px 6px;border-radius:4px;border:1px solid rgba(255,255,255,0.1);background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);cursor:pointer}'
    + '.ne-obs-trigger:hover{background:rgba(255,255,255,0.06);color:var(--text-primary,#f8fafc)}'
    + '.ne-obs-popover{display:none;position:absolute;right:0;top:calc(100% + 4px);z-index:50;min-width:160px;padding:6px;background:rgba(15,23,42,0.98);border:1px solid rgba(255,255,255,0.12);border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,0.4)}'
    + '.ne-obs-trigger.open .ne-obs-popover{display:block}'
    + '.ne-obs-popover a,.ne-obs-popover button{display:flex;align-items:center;gap:6px;width:100%;padding:5px 7px;border-radius:5px;color:var(--text-secondary,#94a3b8);font-size:8px;font-weight:800;text-decoration:none;background:transparent;border:none;cursor:pointer;text-align:left}'
    + '.ne-obs-popover a:hover,.ne-obs-popover button:hover{background:rgba(255,255,255,0.06);color:var(--text-primary,#f8fafc)}'
    + '.ne-obs-popover a strong,.ne-obs-popover button strong{color:var(--accent,#06b6d4);font-weight:800}'
    + '.ne-obs-popover .ne-obs-divider{height:1px;background:rgba(255,255,255,0.06);margin:3px 5px}';

  var TEMPLATE = (function () {
    var h = window.BaseWidget.header('🔭', 'Near Events', null, {
      titleId: 'ne-widget-title',
      i18nKey: 'widget.title.nearEvents'
    });
    return '<style>' + NE_CSS + '</style>' + window.BaseWidget.container(
      h +
      // Showcase format (2026-08 user request): the card shows ONLY the
      // next MAIN event on a cinematic night-sky stage plus a single
      // "Next up" row for the chronologically-nearest other event — even
      // when it is a routine sunrise/full moon. Nothing else renders (no
      // 3-card list, no events-ahead count badge). The collapsed (mini)
      // preview is a compact teaser for the main event with its when line.
      '<div class="widget-mini-preview ne-mini">' +
        '<span class="ne-mini-visual" data-bind="ne-mini-visual" data-mode="default" aria-hidden="true">🔭</span>' +
        '<span class="ne-mini-body">' +
          '<span class="ne-mini-first" data-bind="ne-first-event">--</span>' +
          '<span class="ne-mini-when" data-bind="ne-mini-when"></span>' +
        '</span>' +
      '</div>' +
      '<div class="ne-hero" data-mode="default">' +
        '<div class="ne-hero-scene" aria-hidden="true"><div class="ne-hero-stars"></div></div>' +
        '<span class="ne-medal" aria-hidden="true">🔭</span>' +
        '<div class="ne-hero-body">' +
          '<div class="ne-hero-tag" data-i18n="widget.nearEvents.mainEvent">Next main event</div>' +
          '<div class="ne-hero-name" data-bind="ne-first-event">--</div>' +
          '<div class="ne-hero-when" data-bind="ne-first-when">--</div>' +
          '<div class="ne-visibility" data-bind="ne-visibility" style="display:none;">' +
            '<span class="ne-visibility-label">Visibility</span>' +
            '<div class="ne-visibility-track"><div class="ne-visibility-fill" style="width:0%"></div></div>' +
            '<span class="ne-visibility-value">--%</span>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="ne-list" data-bind="ne-list" role="list" aria-live="polite" aria-busy="true">' +
        '<div class="ne-empty ne-loading" data-bind="ne-empty" data-i18n="widget.nearEvents.loading">Loading events…</div>' +
      '</div>' +
      '<div class="ne-obs-section" data-bind="ne-obs-section" style="display:none;">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">' +
          '<span style="font-size:8px;font-weight:800;letter-spacing:1px;text-transform:uppercase;color:var(--text-tertiary,#64748b);">Observation targets</span>' +
          '<span class="ne-obs-controls" style="display:flex;align-items:center;gap:6px;">' +
            '<span class="ne-toggle" style="display:flex;gap:2px;">' +
              '<button class="ne-toggle-btn active" data-mode="now" type="button" style="font-size:8px;padding:2px 6px;border-radius:4px;border:1px solid rgba(255,255,255,0.1);background:rgba(255,255,255,0.08);color:var(--text-secondary,#94a3b8);cursor:pointer;">Now</button>' +
              '<button class="ne-toggle-btn" data-mode="tonight" type="button" style="font-size:8px;padding:2px 6px;border-radius:4px;border:1px solid rgba(255,255,255,0.1);background:transparent;color:var(--text-tertiary,#64748b);cursor:pointer;">Tonight</button>' +
            '</span>' +
            '<span class="ne-obs-presets" style="display:flex;gap:2px;">' +
              '<button class="ne-obs-preset active" data-preset="naked-eye" type="button" style="font-size:8px;padding:2px 6px;border-radius:4px;border:1px solid rgba(255,255,255,0.1);background:rgba(255,255,255,0.05);color:var(--text-secondary,#94a3b8);cursor:pointer;">Naked eye</button>' +
              '<button class="ne-obs-preset" data-preset="binoculars" type="button" style="font-size:8px;padding:2px 6px;border-radius:4px;border:1px solid rgba(255,255,255,0.1);background:transparent;color:var(--text-tertiary,#64748b);cursor:pointer;">Binoculars</button>' +
              '<button class="ne-obs-preset" data-preset="telescope" type="button" style="font-size:8px;padding:2px 6px;border-radius:4px;border:1px solid rgba(255,255,255,0.1);background:transparent;color:var(--text-tertiary,#64748b);cursor:pointer;">Telescope</button>' +
            '</span>' +
          '</span>' +
        '</div>' +
        '<div data-bind="ne-obs-list" role="list" style="display:flex;flex-direction:column;gap:6px;">' +
          '<div class="ne-obs-empty" style="text-align:center;padding:8px;font-size:9px;color:var(--text-tertiary,#64748b);">Loading targets…</div>' +
        '</div>' +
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

  // Format RA in decimal degrees to "HHh MMm SSs".
  function _formatRA(raDeg) {
    if (raDeg == null || isNaN(raDeg)) return '—';
    var ra = ((raDeg % 360) + 360) % 360;
    var h = Math.floor(ra / 15);
    var m = Math.floor((ra / 15 - h) * 60);
    var s = Math.floor(((ra / 15 - h) * 60 - m) * 60);
    return h + 'h ' + m + 'm ' + s + 's';
  }

  // Format Dec in decimal degrees to "+DD° MM′ SS″".
  function _formatDec(decDeg) {
    if (decDeg == null || isNaN(decDeg)) return '—';
    var sign = decDeg >= 0 ? '+' : '-';
    var d = Math.abs(decDeg);
    var deg = Math.floor(d);
    var min = Math.floor((d - deg) * 60);
    var sec = Math.floor(((d - deg) * 60 - min) * 60);
    return sign + deg + '° ' + min + '′ ' + sec + '″';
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

  // Parse a time value that may be a full ISO datetime OR a bare "HH:MM"
  // clock string (the weather provider hands sun times as "HH:MM" on the
  // same day as the payload, which `new Date('19:45')` cannot parse). For
  // bare clock strings the time is anchored to the payload's date (or
  // today) so golden-hour ±30min windows stay consistent.
  function _parseTime(value, anchor) {
    if (!value) return null;
    try {
      if (typeof value === 'string' && /^\d{1,2}:\d{2}(:\d{2})?$/.test(value.trim())) {
        var parts = value.trim().split(':');
        var base = anchor ? new Date(anchor) : new Date();
        if (isNaN(base.getTime())) base = new Date();
        base.setHours(Number(parts[0]), Number(parts[1]), parts.length > 2 ? Number(parts[2]) : 0, 0);
        return base;
      }
      var d = new Date(value);
      if (isNaN(d.getTime())) return null;
      return d;
    } catch (_) { return null; }
  }

  // Format a time value as a short "HH:MM" display. Handles bare "HH:MM"
  // clock strings as well as full ISO datetimes.
  function _fmtShortTime(value) {
    var d = _parseTime(value);
    if (!d) return '';
    var h = d.getHours(); var m = d.getMinutes();
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }

  // Friendly "when" label with the DATE (user request: hero + events were
  // missing the date, only a bare time or "In X days"). Examples:
  //   "Today · 05:32"   "Tomorrow · 18:04"   "Sep 12 · 22:00"
  // opts.withTime controls whether the clock time is appended — daily sun
  // events + astro events carry a real clock time; moon phases / seasonal
  // markers are date-only (their Date objects have synthetic noon/midnight
  // times that would be noise). Falls back to '' when unparseable.
  function _fmtWhen(dateOrIso, opts) {
    opts = opts || {};
    if (!dateOrIso) return '';
    try {
      var d = (typeof dateOrIso === 'string') ? _parseTime(dateOrIso) : dateOrIso;
      if (!d || isNaN(d.getTime())) return '';
      var now = new Date();
      var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      var day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      var diffDays = Math.round((day - today) / (1000 * 60 * 60 * 24));
      var dayLbl;
      if (diffDays === 0) dayLbl = _t('widget.nearEvents.today', 'Today');
      else if (diffDays === 1) dayLbl = _t('widget.nearEvents.tomorrow', 'Tomorrow');
      else dayLbl = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      var t = '';
      if (opts.withTime) {
        var h = d.getHours(); var m = d.getMinutes();
        if (h !== 0 || m !== 0) t = ' · ' + (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
      }
      return dayLbl + t;
    } catch (_) { return ''; }
  }

  function getGoldenHour(sunrise, sunset) {
    var events = [];
    if (sunrise) {
      var sunriseTime = _fmtShortTime(sunrise);
      events.push({
        name: 'Sunrise',
        time: sunrise,
        emoji: '🌅',
        type: 'sun',
        urgency: 'today',
        bestTime: sunriseTime,
        when: _fmtWhen(sunrise, { withTime: true })
      });
      // Best golden hour window: ~30 min before sunrise until sunrise.
      var ghMorningStart = '';
      var sd = _parseTime(sunrise);
      if (sd) { sd.setMinutes(sd.getMinutes() - 30); ghMorningStart = _fmtShortTime(sd); }
      events.push({
        name: 'Golden Hour (morning)',
        time: sunrise,
        emoji: '🌄',
        type: 'golden',
        urgency: 'today',
        bestTime: ghMorningStart ? ghMorningStart + '–' + _fmtShortTime(sunrise) : '',
        desc: ghMorningStart ? ghMorningStart + '–' + _fmtShortTime(sunrise) : '',
        when: _fmtWhen(sunrise, { withTime: true })
      });
    }
    if (sunset) {
      // Best golden hour window: sunset until ~30 min after sunset.
      var ghEveningEnd = '';
      var ed = _parseTime(sunset);
      if (ed) { ed.setMinutes(ed.getMinutes() + 30); ghEveningEnd = _fmtShortTime(ed); }
      events.push({
        name: 'Golden Hour (evening)',
        time: sunset,
        emoji: '🌇',
        type: 'golden',
        urgency: 'today',
        bestTime: _fmtShortTime(sunset) + '–' + ghEveningEnd,
        desc: _fmtShortTime(sunset) + '–' + ghEveningEnd,
        when: _fmtWhen(sunset, { withTime: true })
      });
      var sunsetTime = _fmtShortTime(sunset);
      events.push({
        name: 'Sunset',
        time: sunset,
        emoji: '🌇',
        type: 'sun',
        urgency: 'today',
        bestTime: sunsetTime,
        when: _fmtWhen(sunset, { withTime: true })
      });
    }
    return events;
  }

  function formatTime(isoStr) {
    if (!isoStr) return null;
    try {
      var d = _parseTime(isoStr);
      if (!d || isNaN(d.getTime())) return null;
      var h = d.getHours();
      var m = d.getMinutes();
      return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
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

  // ── Category registry (significance + filter keys) ──────────────────
  // Lower value = more significant. Rare, high-signal events deliberately
  // outrank routine daily events even when they are weeks or months away.
  // Proximity remains the tie-breaker within a category.
  var CATEGORY_PRIORITY = {
    eclipse: 10,
    meteor: 20,
    planet: 30,
    neo: 40,
    // Satellites sit between a close-approach NEO and a routine moon phase:
    // a re-entry fireball is worth leading the card with, a routine pass is not.
    satellite: 45,
    moon: 50,
    season: 60,
    sun: 70,
    golden: 80
  };
  var EVENT_LOOKAHEAD_DAYS = 180;

  function _eventPriority(type) {
    return CATEGORY_PRIORITY[type] != null ? CATEGORY_PRIORITY[type] : 99;
  }

  /**
   * Compact inline SVG altitude curve for a major solar-system object
   * (planet/sun/moon) over tonight. Uses ObservationMath.
   * getPlanetAltitudeCurve (local low-precision astronomy — no API key).
   * Returns '' when the curve can't be computed or the body is a deep-sky
   * catalog object (curves are only meaningful for the Sun/Moon/planets).
   */
  function _planetCurveHtml(ob, fetchLoc) {
    try {
      if (!ob || (ob.type !== 'sun' && ob.type !== 'moon' && ob.type !== 'planet')) return '';
      if (typeof window === 'undefined' || !window.ObservationMath ||
          typeof window.ObservationMath.getPlanetAltitudeCurve !== 'function') return '';
      var lat = Number(fetchLoc.lat);
      var lon = Number(fetchLoc.lon);
      if (!isFinite(lat) || !isFinite(lon)) return '';
      var curve = window.ObservationMath.getPlanetAltitudeCurve(ob.name, lat, lon, new Date());
      if (!curve || !curve.points || curve.points.length < 2) return '';
      var W = 96, H = 26, pad = 2;
      var alts = [];
      for (var i = 0; i < curve.points.length; i++) alts.push(curve.points[i].alt);
      var min = Math.min.apply(null, alts), max = Math.max.apply(null, alts);
      if (max - min < 2) { min -= 5; max += 5; }
      var span = (max - min) || 1;
      var pts = [];
      var steps = Math.max(2, Math.min(curve.points.length - 1, 48));
      for (var s = 0; s <= steps; s++) {
        var idx = Math.round(s * (curve.points.length - 1) / steps);
        var x = pad + (s / steps) * (W - 2 * pad);
        var y = H - pad - ((curve.points[idx].alt - min) / span) * (H - 2 * pad);
        pts.push(x.toFixed(1) + ',' + y.toFixed(1));
      }
      var horizonY = H - pad - ((0 - min) / span) * (H - 2 * pad);
      var peakLabel = '▲' + Math.round(curve.maxAlt) + '°';
      var sunBg = 'rgba(59,130,246,0.16)';
      return '<div class="ne-planet-curve" title="' + _esc(ob.name + ' tonight · peak ' + curve.maxAlt + '°') + '" aria-label="' + _esc(ob.name + ' altitude curve, peak ' + curve.maxAlt + '°') + '" role="img">'
        + '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">'
        +   '<line x1="0" y1="' + horizonY.toFixed(1) + '" x2="' + W + '" y2="' + horizonY.toFixed(1) + '" stroke="rgba(255,255,255,0.25)" stroke-width="1" stroke-dasharray="3 3"/>'
        +   '<polyline points="' + pts.join(' ') + '" fill="none" stroke="#38bdf8" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/>'
        +   '<circle cx="' + pts[pts.length - 1].split(',')[0] + '" cy="' + pts[pts.length - 1].split(',')[1] + '" r="2" fill="#38bdf8"/>'
        + '</svg>'
        + '<span class="ne-planet-curve-peak">' + peakLabel + '</span>'
        + '</div>';
    } catch (_) {
      return '';
    }
  }

  function _renderObservationTargets(slotEl, fetchLoc, preset, mode) {
    if (!slotEl) return;
    var obsSectionEl = slotEl.querySelector('[data-bind="ne-obs-section"]');
    var obsListEl = slotEl.querySelector('[data-bind="ne-obs-list"]');
    if (!obsSectionEl || !obsListEl) return;

    try {
      var enriched = null;
      if (typeof window !== 'undefined' && window.AstroEventsService &&
          typeof window.AstroEventsService.getEnrichedSkyData === 'function') {
        enriched = window.AstroEventsService.getEnrichedSkyData(fetchLoc);
      }

      var utcTimestamp = Math.floor(Date.now() / 1000);
      if (mode === 'tonight') {
        try {
          if (typeof window !== 'undefined' && window.ObservationMath &&
              typeof window.ObservationMath.getNextDarkWindow === 'function') {
            var darkWindow = window.ObservationMath.getNextDarkWindow(fetchLoc.lat, fetchLoc.lon, Math.floor(Date.now() / 1000));
            if (darkWindow && darkWindow.start && darkWindow.end) {
              utcTimestamp = Math.floor((darkWindow.start + darkWindow.end) / 2);
            } else {
              var tonightMidnight = new Date();
              tonightMidnight.setHours(0, 0, 0, 0);
              utcTimestamp = Math.floor(tonightMidnight.getTime() / 1000) + 12 * 3600;
            }
          }
        } catch (_) {}
      }

      var recs = [];
      if (typeof window !== 'undefined' && window.ObservationMath &&
          typeof window.ObservationMath.buildObservationRecommendations === 'function') {
        recs = window.ObservationMath.buildObservationRecommendations({
          lat: fetchLoc.lat,
          lon: fetchLoc.lon,
          preset: preset || 'naked-eye',
          enriched: enriched,
          utcTimestamp: utcTimestamp,
          limit: 5
        });
      }
      if (recs.length > 0) {
        obsSectionEl.style.display = 'block';
        var html = '';
        for (var i = 0; i < recs.length; i++) {
          var ob = recs[i];
          var vis = ob.visibilityScore || {};
          var band = vis.band || 'moderate';
          var score = vis.score != null ? vis.score : 0;
          var typeLabel = ob.type === 'sun' ? 'Sun' : (ob.type === 'moon' ? 'Moon' : (ob.type === 'planet' ? 'Planet' : (ob.type === 'galaxy' ? 'Galaxy' : (ob.type === 'nebula' ? 'Nebula' : (ob.type === 'star' ? 'Star' : ob.type)))));
          var meta = [];
          if (ob._alt != null) meta.push('Alt ' + Math.round(ob._alt) + '°');
          if (ob._az != null) meta.push('Az ' + Math.round(ob._az) + '°');
          if (ob.magnitude != null) meta.push(ob.magnitude + ' mag');
          if (ob._airmass != null && ob._airmass < 99) meta.push('Airmass ' + ob._airmass.toFixed(1));
          if (ob.type === 'sun' || ob.type === 'moon' || ob.type === 'planet') {
            if (ob.ra != null) meta.push('RA ' + _formatRA(ob.ra));
            if (ob.dec != null) meta.push('Dec ' + _formatDec(ob.dec));
            if (ob.angularSize != null) meta.push('Ø ' + ob.angularSize + '″');
          }
          meta.push(typeLabel + (ob.constellation ? ' · ' + ob.constellation : ''));
          html += '<div class="ne-obs-row" style="display:flex;align-items:center;gap:8px;padding:6px 8px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:8px;">' +
            '<span style="font-size:14px;flex:0 0 auto;">' + (ob.emoji || '✨') + '</span>' +
            '<div style="flex:1;min-width:0;">' +
              '<div style="font-size:10px;font-weight:800;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _esc(ob.displayName || ob.name) + '</div>' +
              '<div style="font-size:8px;color:var(--text-tertiary,#64748b);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _esc(meta.join(' · ')) + '</div>' +
              '<div style="display:inline-flex;align-items:center;gap:3px;margin-top:2px;">' +
                '<span style="font-size:7px;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.6px;font-weight:800;">Visibility</span>' +
                '<div style="width:28px;height:2px;background:rgba(255,255,255,0.08);border-radius:1px;overflow:hidden;">' +
                  '<div style="width:' + score + '%;height:100%;border-radius:1px;background:' +
                    (band === 'excellent' ? 'linear-gradient(90deg,#10b981,#34d399)' :
                     band === 'good' ? 'linear-gradient(90deg,#22d3ee,#67e8f9)' :
                     band === 'moderate' ? 'linear-gradient(90deg,#f59e0b,#fbbf24)' :
                     'linear-gradient(90deg,#ef4444,#f87171)') + '"></div>' +
                '</div>' +
                '<span style="font-size:7px;font-weight:800;color:var(--text-secondary,#94a3b8);">' + score + '%</span>' +
              '</div>' +
              (_planetCurveHtml(ob, fetchLoc) ? '<div style="margin-top:3px;">' + _planetCurveHtml(ob, fetchLoc) + '</div>' : '') +
            '</div>' +
            '<button class="ne-obs-trigger" type="button" data-target="' + _esc(ob.displayName || ob.name) + '" data-lat="' + _esc(String(fetchLoc.lat)) + '" data-lon="' + _esc(String(fetchLoc.lon)) + '">Open ▾</button>' +
            '<div class="ne-obs-popover">' +
              '<a href="https://theskylive.com/planetarium?lat=' + _esc(String(fetchLoc.lat)) + '&lng=' + _esc(String(fetchLoc.lon)) + '&date=' + _esc(new Date().toISOString().slice(0,10)) + '" target="_blank" rel="noopener">🌍 <strong>Sky Map</strong></a>' +
              '<a href="https://stellarium-web.org/" target="_blank" rel="noopener">🔭 <strong>Stellarium Web</strong></a>' +
              '<div class="ne-obs-divider"></div>' +
              '<button type="button">📅 <strong>Add to Calendar</strong></button>' +
              '<button type="button">🔔 <strong>Set Reminder</strong></button>' +
            '</div>' +
          '</div>';
        }
        obsListEl.innerHTML = html;
      } else {
        obsSectionEl.style.display = 'none';
      }
    } catch (_) {
      if (obsSectionEl) obsSectionEl.style.display = 'none';
    }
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
      // The reference epoch is a known full moon, so shift the cycle to the
      // canonical LunarUtils convention (0 = new, 0.5 = full).
      phase = (phase + 0.5) % 1;
      if (phase < 0.025 || phase > 0.975) {
        out.push({ name: _t('widget.nearEvents.newMoon', 'New Moon'), emoji: '🌑', type: 'moon', date: d });
      } else if (Math.abs(phase - 0.5) < 0.025) {
        out.push({ name: _t('widget.nearEvents.fullMoon', 'Full Moon'), emoji: '🌕', type: 'moon', date: d });
      }
    }
    return out;
  }

  // Swap the next-up tile's emoji for a resolved thumbnail when the shared
  // EventImageHelper chain finds one (cache → Wikipedia → Unsplash).
  // Silent no-op when the helper is missing, when the DOM is unavailable
  // (node test sandbox), or when no image resolves — the emoji stays.
  function _wireNextThumbnail(listEl) {
    try {
      if (typeof window === 'undefined' || !window.EventImageHelper ||
          typeof window.EventImageHelper.resolveEventImage !== 'function') return;
      if (!listEl || typeof listEl.querySelectorAll !== 'function') return;
      var tiles = listEl.querySelectorAll('.ne-next-tile[data-img-name]');
      for (var i = 0; i < tiles.length; i++) {
        (function (tile) {
          var name = tile.getAttribute('data-img-name') || '';
          var q = tile.getAttribute('data-img-q') || name;
          if (!name) return;
          window.EventImageHelper.resolveEventImage(name, q).then(function (url) {
            if (!url || !tile || !tile.parentNode) return;
            var origEmoji = tile.textContent || '';
            tile.innerHTML = '';
            tile.classList.add('has-img');
            var img = document.createElement('img');
            img.className = 'ne-next-tile-img';
            img.src = url;
            img.alt = '';
            img.loading = 'lazy';
            img.onerror = function () { tile.classList.remove('has-img'); tile.innerHTML = origEmoji; };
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
    slotEl.__neListeners = [];

    var listEl = slotEl.querySelector('[data-bind="ne-list"]');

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
          desc: 'In ' + days + ' day' + (days !== 1 ? 's' : ''),
          when: _fmtWhen(season.next.date, { withTime: false })
        });
      }
    }

    var fresh = _snapshotFresh(_recent, fetchLocKey);
    // Diagnostic (dev only): makes the guard's engagement visible in the
    // console so it's easy to confirm a remount is NOT re-firing RPCs.
    if (fresh && typeof window !== 'undefined' && window.__bootLog) {
      try { window.__bootLog('NE-GUARD', 'served from snapshot/cache (0 RPCs) @' + fetchLocKey); } catch (_) {}
    }

    // Starlink passes / re-entries. Only fetched when the Satellites category
    // is on, because the server sweep is the most expensive call of the three
    // (CelesTrak + SGP4 over the whole fleet) — a disabled category must not
    // pay for it. StarlinkDataService owns transport, snapshot + cache key.
    var starlinkPromise = Promise.resolve(null);
    try {
      if (isCategoryEnabled('satellite') && typeof window !== 'undefined' &&
          window.StarlinkDataService &&
          typeof window.StarlinkDataService.getStarlinkData === 'function') {
        starlinkPromise = Promise.resolve(
          window.StarlinkDataService.getStarlinkData({ lat: fetchLoc.lat, lon: fetchLoc.lon })
        ).then(function (res) {
          if (!res || res.error) return null;
          return res;
        }).catch(function () { return null; });
      }
    } catch (_) { starlinkPromise = Promise.resolve(null); }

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

    Promise.all([weatherPromise, astroPromise, starlinkPromise]).then(function (results) {
      var weather = results[0];
      var astro = results[1];
      var starlink = results[2];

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
          else if (ev.type === 'satellite') typeEmoji = ev.reEntry ? '🔥' : '🛰️';

          events.push({
            name: ev.name,
            emoji: typeEmoji,
            type: ev.type,
            urgency: urgency2,
            daysUntil: days2,
            desc: days2 === 0 ? 'Today' : 'In ' + days2 + ' day' + (days2 !== 1 ? 's' : ''),
            when: _fmtWhen(ev.date, { withTime: true })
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
          desc: meLabel,
          when: _fmtWhen(me.date, { withTime: false })
        });
      }

      // Starlink passes (next 24h from the caller's location) and re-entry
      // fireballs — the `satellite` category. These used to be a no-op toggle:
      // the config panel offered "Satellites" but no producer ever emitted a
      // satellite event, so flipping it changed nothing (2026-09 audit).
      if (starlink && isCategoryEnabled('satellite')) {
        var slPasses = (starlink.passes && Array.isArray(starlink.passes.passes))
          ? starlink.passes.passes : [];
        for (var spi = 0; spi < slPasses.length && spi < 3; spi++) {
          var slPass = slPasses[spi];
          var slWhen = new Date(slPass.timeMs != null ? slPass.timeMs : slPass.time);
          if (isNaN(slWhen.getTime())) continue;
          var slDays = daysUntil(slWhen);
          events.push({
            name: slPass.name,
            emoji: '🛰️',
            type: 'satellite',
            urgency: slDays <= 0 ? 'today' : (slDays === 1 ? 'tomorrow' : 'future'),
            daysUntil: slDays,
            desc: _t('widget.nearEvents.starlinkPassDetail', 'Passes over your location — {d} peak, visible about {m} min.')
              .replace('{d}', slPass.maxElev != null ? slPass.maxElev + '°' : '—')
              .replace('{m}', slPass.durationMin != null ? slPass.durationMin : '—'),
            when: _fmtWhen(slWhen, { withTime: true })
          });
        }
        var slReEntries = Array.isArray(starlink.reEntries) ? starlink.reEntries : [];
        for (var sri = 0; sri < slReEntries.length && sri < 2; sri++) {
          var slRe = slReEntries[sri];
          var slReWhen = new Date(slRe.epoch || slRe.date);
          if (isNaN(slReWhen.getTime())) continue;
          events.push({
            name: slRe.name,
            emoji: '🔥',
            type: 'satellite',
            reEntry: true,
            urgency: 'future',
            daysUntil: daysUntil(slReWhen),
            desc: _t('widget.nearEvents.starlinkReentryDetail', 'Deorbiting — re-entry fireball possible. Watch the horizon.'),
            when: _fmtWhen(slReWhen, { withTime: false })
          });
        }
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

      // Showcase format (2026-08 user request): the card leads with the
      // next MAIN event on a cinematic night-sky stage (data-mode drives the
      // per-type hover art), followed by ONE "Next up" row for the
      // chronologically-nearest other event — even when that is a routine
      // sunrise or full moon. Nothing else renders (no 3-card list, no
      // events-ahead count badge). The events array stays intact so the
      // significance-ranked main event and the nearest-by-time next-up can
      // be picked independently.
      var mainEvent = events.length ? events[0] : null;
      var nextUp = null;
      if (events.length > 1) {
        for (var nu = 1; nu < events.length; nu++) {
          var cand = events[nu];
          if (!nextUp) { nextUp = cand; continue; }
          var cDays = typeof cand.daysUntil === 'number' ? cand.daysUntil : EVENT_LOOKAHEAD_DAYS + 1;
          var nDays = typeof nextUp.daysUntil === 'number' ? nextUp.daysUntil : EVENT_LOOKAHEAD_DAYS + 1;
          if (cDays < nDays ||
              (cDays === nDays && String(cand.name || '').localeCompare(String(nextUp.name || '')) < 0)) {
            nextUp = cand;
          }
        }
      }

      // Point the hero stage at the next main event (type-tinted art + medal).
      var heroEl = slotEl.querySelector('.ne-hero');
      if (heroEl) {
        heroEl.setAttribute('data-mode', mainEvent ? (mainEvent.type || 'default') : 'default');
        var medalEl = heroEl.querySelector('.ne-medal');
        if (medalEl) medalEl.textContent = mainEvent ? (mainEvent.emoji || '🔭') : '🔭';
      }
      // Mini preview: leading-event visual tile (same type-driven tint).
      var miniVisualEl = slotEl.querySelector('[data-bind="ne-mini-visual"]');
      if (miniVisualEl) {
        miniVisualEl.setAttribute('data-mode', mainEvent ? (mainEvent.type || 'default') : 'default');
        miniVisualEl.textContent = mainEvent ? (mainEvent.emoji || '🔭') : '🔭';
      }

      var firstEls = slotEl.querySelectorAll('[data-bind="ne-first-event"]');
      for (var fe = 0; fe < firstEls.length; fe++) {
        firstEls[fe].textContent = (mainEvent && mainEvent.name) ? mainEvent.name : '--';
      }
      var whenEls = slotEl.querySelectorAll('[data-bind="ne-first-when"]');
      for (var wi = 0; wi < whenEls.length; wi++) {
        whenEls[wi].textContent = mainEvent ? (mainEvent.when || mainEvent.bestTime || mainEvent.desc || '') : '';
      }
      var miniWhenEls = slotEl.querySelectorAll('[data-bind="ne-mini-when"]');
      for (var mw = 0; mw < miniWhenEls.length; mw++) {
        miniWhenEls[mw].textContent = mainEvent ? (mainEvent.when || mainEvent.bestTime || mainEvent.desc || '') : '';
      }

      // Rotation state (user request): cycle through significance-ranked
      // events on a SLOW tick (18s) so the hero stage isn't stuck on the #1
      // pick and the user can actually read each event (the 9s tick felt
      // rushed — user asked for more seconds between rotations). The MAIN
      // event and the "Next up" row rotate TOGETHER on this ONE timer
      // (user request: "both elements should rotate at the same time" — a
      // second timer used to fight this one over the same hero, so it was
      // removed). The interval is stored on the slot so unmount can clear it.
      var _neRenderNextUpRow = function (nextEv) {
        var nuType = String(nextEv.type || 'default').replace(/[^a-z0-9_-]/gi, '');
        return '<div class="ne-next" data-bind="ne-next-up" role="listitem">' +
          '<span class="ne-next-tile ne-next-tile-' + nuType + '" data-mode="' + _esc(nextEv.type || 'default') + '" data-img-name="' + _esc(nextEv.name || '') + '" data-img-q="' + _esc((nextEv.name || '') + ' astronomy') + '" aria-hidden="true">' + (nextEv.emoji || '✨') + '</span>' +
          '<div class="ne-next-body">' +
            '<div class="ne-next-kicker">' + _esc(_t('widget.nearEvents.nextUp', 'Next up')) + '</div>' +
            '<div class="ne-next-name" data-bind="ne-next-up-name">' + _esc(nextEv.name || '') + '</div>' +
            '<div class="ne-next-when" data-bind="ne-next-up-when">' + _esc(nextEv.when || nextEv.desc || '') + '</div>' +
          '</div>' +
        '</div>';
      };
      slotEl._neEvents = events;
      slotEl._neRotationIndex = 0;
      if (slotEl._neRotationTimer) { window.clearInterval(slotEl._neRotationTimer); slotEl._neRotationTimer = null; }
      if (events.length > 1 && typeof window !== 'undefined' && typeof window.setInterval === 'function') {
        slotEl._neRotationTimer = window.setInterval(function () {
          if (!slotEl._neEvents || !slotEl._neEvents.length) return;
          var rotEvents = slotEl._neEvents;
          slotEl._neRotationIndex = (slotEl._neRotationIndex + 1) % rotEvents.length;
          var rotMain = rotEvents[slotEl._neRotationIndex];
          // Next-up shows the event FOLLOWING the current main event so the
          // two surfaces advance in lock-step on the same tick.
          var rotNext = rotEvents[(slotEl._neRotationIndex + 1) % rotEvents.length];
          var rotHero = slotEl.querySelector('.ne-hero');
          if (rotHero) {
            rotHero.setAttribute('data-mode', rotMain ? (rotMain.type || 'default') : 'default');
            var rotMedal = rotHero.querySelector('.ne-medal');
            if (rotMedal) rotMedal.textContent = rotMain ? (rotMain.emoji || '🔭') : '🔭';
          }
          var rotMini = slotEl.querySelector('[data-bind="ne-mini-visual"]');
          if (rotMini) {
            rotMini.setAttribute('data-mode', rotMain ? (rotMain.type || 'default') : 'default');
            rotMini.textContent = rotMain ? (rotMain.emoji || '🔭') : '🔭';
          }
          var rotNameEls = slotEl.querySelectorAll('[data-bind="ne-first-event"]');
          for (var rn = 0; rn < rotNameEls.length; rn++) {
            rotNameEls[rn].textContent = rotMain ? (rotMain.name || '--') : '--';
          }
          var rotWhenEls = slotEl.querySelectorAll('[data-bind="ne-first-when"]');
          for (var rw = 0; rw < rotWhenEls.length; rw++) {
            rotWhenEls[rw].textContent = rotMain ? (rotMain.when || rotMain.bestTime || rotMain.desc || '') : '';
          }
          var rotMiniWhen = slotEl.querySelectorAll('[data-bind="ne-mini-when"]');
          for (var rmw = 0; rmw < rotMiniWhen.length; rmw++) {
            rotMiniWhen[rmw].textContent = rotMain ? (rotMain.when || rotMain.bestTime || rotMain.desc || '') : '';
          }
          // Next-up row — rebuilt with the following event on the SAME tick.
          var rotList = slotEl.querySelector('.ne-list, [data-bind="ne-list"]');
          if (rotList && rotNext) {
            rotList.innerHTML = _neRenderNextUpRow(rotNext);
            if (typeof _wireNextThumbnail === 'function') _wireNextThumbnail(rotList);
          }
        }, 18000);
        slotEl.__neListeners.push({ el: slotEl, type: 'timer', fn: slotEl._neRotationTimer, timer: slotEl._neRotationTimer });
      }

      // Visibility score (weather + light pollution aware).
      var visEl = slotEl.querySelector('[data-bind="ne-visibility"]');
      if (visEl && mainEvent) {
        try {
          var enriched = null;
          if (typeof window !== 'undefined' && window.AstroEventsService &&
              typeof window.AstroEventsService.getEnrichedSkyData === 'function') {
            enriched = window.AstroEventsService.getEnrichedSkyData(fetchLoc);
          }
          var visScore = null;
          if (enriched && typeof window !== 'undefined' && window.ObservationMath &&
              typeof window.ObservationMath.computeVisibilityScore === 'function') {
            var moonAlt = (enriched.moon && typeof enriched.moon.altitude === 'number') ? enriched.moon.altitude : 0;
            var moonIllum = (enriched.moon && typeof enriched.moon.illumination === 'number') ? enriched.moon.illumination : 0;
            visScore = window.ObservationMath.computeVisibilityScore({
              altDeg: 60,
              cloudCoverPct: (enriched.conditions && typeof enriched.conditions.cloudCoverPct === 'number') ? enriched.conditions.cloudCoverPct : 0,
              humidityPct: (enriched.conditions && typeof enriched.conditions.humidityPct === 'number') ? enriched.conditions.humidityPct : 0,
              bortleClass: (enriched.conditions && typeof enriched.conditions.bortleClass === 'number') ? enriched.conditions.bortleClass : 5,
              moonIllumPct: moonIllum,
              moonAltDeg: moonAlt
            });
          }
          if (visScore) {
            visEl.style.display = 'inline-flex';
            var fillEl = visEl.querySelector('.ne-visibility-fill');
            var valEl = visEl.querySelector('.ne-visibility-value');
            if (fillEl) {
              fillEl.style.width = visScore.score + '%';
              fillEl.className = 'ne-visibility-fill ' + visScore.band;
            }
            if (valEl) valEl.textContent = visScore.score + '%';
          }
        } catch (_) {}
      }

      if (listEl) {
        listEl.setAttribute('aria-busy', 'false');
        if (!mainEvent) {
          listEl.innerHTML = '<div class="ne-empty" data-bind="ne-empty" data-i18n="widget.nearEvents.empty">' + _esc(_t('widget.nearEvents.empty', 'No upcoming events')) + '</div>';
        } else if (nextUp) {
          var nuType = String(nextUp.type || 'default').replace(/[^a-z0-9_-]/gi, '');
          listEl.innerHTML =
            '<div class="ne-next" data-bind="ne-next-up" role="listitem">' +
              '<span class="ne-next-tile ne-next-tile-' + nuType + '" data-mode="' + _esc(nextUp.type || 'default') + '" data-img-name="' + _esc(nextUp.name || '') + '" data-img-q="' + _esc((nextUp.name || '') + ' astronomy') + '" aria-hidden="true">' + (nextUp.emoji || '✨') + '</span>' +
              '<div class="ne-next-body">' +
                '<div class="ne-next-kicker">' + _esc(_t('widget.nearEvents.nextUp', 'Next up')) + '</div>' +
                '<div class="ne-next-name" data-bind="ne-next-up-name">' + _esc(nextUp.name || '') + '</div>' +
                '<div class="ne-next-when" data-bind="ne-next-up-when">' + _esc(nextUp.when || nextUp.desc || '') + '</div>' +
              '</div>' +
            '</div>';
          _wireNextThumbnail(listEl);
        } else {
          // Only one event is in the horizon — the hero already shows it.
          listEl.innerHTML = '';
        }
      }

      // Observation targets (catalog-based recommendations).
      _renderObservationTargets(slotEl, fetchLoc, 'naked-eye', 'now');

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
        // User request: clicking the Near Events card opens the Celestial
        // Outlook inspector panel. This used to open the dedicated
        // NearEventsFull widget, which was retired (its content and the
        // consolidated sky surfaces now live in the Celestial panels).
        var heroClickHandler = function (e) {
          // Don't interfere with observation target popovers or toggles.
          if (e.target.closest('.ne-obs-trigger') || e.target.closest('.ne-toggle-btn') || e.target.closest('.ne-obs-preset')) return;
          // Stop propagation so the grid-level widget-click delegate (which
          // also opens the Full panel on any non-interactive card tap) does
          // not double-mount the panel for hero taps. The delegate still
          // covers the rest of the widget body (mini preview, next-up row,
          // observation section header) for the whole-card-open behavior.
          if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
          if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
            try { window.globalShowPanel('celestial'); } catch (_) {}
          }
        };
        heroEl.addEventListener('click', heroClickHandler);
        slotEl.__neListeners.push({ el: heroEl, type: 'click', fn: heroClickHandler });
      }
      // Observation mode toggle (Now / Tonight).
      var modeButtons = slotEl.querySelectorAll('.ne-toggle-btn');
      var currentMode = 'now';
      for (var mi = 0; mi < modeButtons.length; mi++) {
        (function (btn) {
          var mode = btn.getAttribute('data-mode') || 'now';
          var clickHandler = function () {
            if (mode === currentMode) return;
            currentMode = mode;
            for (var mj = 0; mj < modeButtons.length; mj++) {
              modeButtons[mj].classList.toggle('active', modeButtons[mj] === btn);
              modeButtons[mj].style.background = modeButtons[mj] === btn ? 'rgba(255,255,255,0.08)' : 'transparent';
              modeButtons[mj].style.color = modeButtons[mj] === btn ? 'var(--text-secondary,#94a3b8)' : 'var(--text-tertiary,#64748b)';
            }
            _renderObservationTargets(slotEl, fetchLoc, currentPreset, currentMode);
          };
          btn.addEventListener('click', clickHandler);
          slotEl.__neListeners.push({ el: btn, type: 'click', fn: clickHandler });
        })(modeButtons[mi]);
      }
      // Observation preset buttons (naked-eye / binoculars / telescope).
      var presetButtons = slotEl.querySelectorAll('.ne-obs-preset');
      var currentPreset = 'naked-eye';
      for (var pi = 0; pi < presetButtons.length; pi++) {
        (function (btn) {
          var preset = btn.getAttribute('data-preset') || 'naked-eye';
          var clickHandler = function () {
            if (preset === currentPreset) return;
            currentPreset = preset;
            for (var pj = 0; pj < presetButtons.length; pj++) {
              presetButtons[pj].classList.toggle('active', presetButtons[pj] === btn);
              presetButtons[pj].style.background = presetButtons[pj] === btn ? 'rgba(255,255,255,0.08)' : 'transparent';
              presetButtons[pj].style.color = presetButtons[pj] === btn ? 'var(--text-secondary,#94a3b8)' : 'var(--text-tertiary,#64748b)';
            }
            _renderObservationTargets(slotEl, fetchLoc, currentPreset, currentMode);
          };
          btn.addEventListener('click', clickHandler);
          slotEl.__neListeners.push({ el: btn, type: 'click', fn: clickHandler });
        })(presetButtons[pi]);
      }

      // Observation target popover toggle.
      var obsTriggers = slotEl.querySelectorAll('.ne-obs-trigger');
      for (var ti = 0; ti < obsTriggers.length; ti++) {
        (function (trigger) {
          var clickHandler = function (e) {
            e.stopPropagation();
            var popover = trigger.querySelector('.ne-obs-popover');
            if (!popover) return;
            var isOpen = trigger.classList.contains('open');
            if (isOpen) {
              trigger.classList.remove('open');
            } else {
              for (var t2 = 0; t2 < obsTriggers.length; t2++) {
                obsTriggers[t2].classList.remove('open');
              }
              trigger.classList.add('open');
            }
          };
          trigger.addEventListener('click', clickHandler);
          slotEl.__neListeners.push({ el: trigger, type: 'click', fn: clickHandler });
        })(obsTriggers[ti]);
      }

      // Close observation popovers when clicking outside the widget.
      var outsideHandler = function () {
        for (var t3 = 0; t3 < obsTriggers.length; t3++) {
          obsTriggers[t3].classList.remove('open');
        }
      };
      if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('click', outsideHandler);
        slotEl.__neListeners.push({ el: document, type: 'click', fn: outsideHandler });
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
    // Remove interactive listeners and clear rotation timers added during mount.
    if (slotEl.__neListeners && Array.isArray(slotEl.__neListeners)) {
      for (var i = 0; i < slotEl.__neListeners.length; i++) {
        var entry = slotEl.__neListeners[i];
        if (entry && entry.timer) { window.clearInterval(entry.timer); }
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
