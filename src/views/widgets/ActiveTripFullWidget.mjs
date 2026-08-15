/**
 * ActiveTripFullWidget.mjs — Active Trip & Launch Inspector Companion.
 * ==============================================================================
 * Matches proposal/depart_scenario_right_panel_mockup.html 1:1.
 *
 * Implements the full-featured Active Trip & Trailhead Launch Inspector:
 *   1. Pre-Trail Go / No-Go Radar (4 verification pillars + telemetry explainers)
 *   2. Enhanced Solar Horizon & Departure/Arrival Timeline Gauge (time-bands + split cards)
 *   3. Interactive Route Map Preview (SVG topo canvas) & 5-Point Waypoints Table
 *   4. Interactive 🎒 Gear Pack verification with dynamic live weight recalculation
 *   5. High-contrast 🚀 START TRIP · LAUNCH TIMER primary launch trigger
 *
 * Mount contract:
 *   window.mountActiveTripFull(slotEl, props) -> fills slot.innerHTML + wires handlers
 *   window.unmountActiveTripFull(slotEl) -> clears slot
 */

'use strict';

// ── Shared Helpers ─────────────────────────────────────────────────────────

function _esc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _getDraft() {
  try {
    if (typeof window !== 'undefined' && window.atReadTripDraft) {
      return window.atReadTripDraft();
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_shell_designer_draft');
      if (raw) return JSON.parse(raw);
    }
  } catch (_) {}
  return null;
}

function _getTripState() {
  try {
    if (typeof window !== 'undefined' && window.atDeriveTripState) {
      return window.atDeriveTripState();
    }
  } catch (_) {}
  return 'pre-deploy';
}

// ── Inject CSS ─────────────────────────────────────────────────────────────

var _cssInjected = false;

function _injectActiveTripStyles() {
  if (_cssInjected) return;
  _cssInjected = true;

  var css =
    '.atf-widget { font-family:var(--font-sans, "Inter", sans-serif); color:var(--text-primary, #f8fafc); display:flex; flex-direction:column; background:rgba(7, 10, 19, 0.95); height:100%; }' +
    '.atf-head { display:flex; align-items:center; justify-content:space-between; padding:14px 18px; border-bottom:1px solid rgba(255, 255, 255, 0.08); background:rgba(15, 23, 42, 0.6); backdrop-filter:blur(12px); }' +
    '.atf-title { font-family:var(--font-display, "Sora", sans-serif); font-size:14px; font-weight:800; color:#fff; display:flex; align-items:center; gap:8px; }' +
    '.atf-badge { display:inline-flex; align-items:center; gap:6px; color:var(--success, #10b981); border:1px solid rgba(16, 185, 129, 0.35); background:rgba(16, 185, 129, 0.12); font-size:10.5px; font-weight:800; padding:3px 9px; border-radius:99px; }' +
    '.atf-badge .dot { width:6px; height:6px; border-radius:50%; background:var(--success, #10b981); box-shadow:0 0 8px var(--success, #10b981); animation:atfPulse 1.8s infinite ease-in-out; }' +
    '@keyframes atfPulse { 0%, 100% { opacity:1; transform:scale(1); } 50% { opacity:0.35; transform:scale(0.85); } }' +
    
    // Tabs Bar
    '.atf-tabs-bar { display:flex; padding:8px 12px; background:rgba(2, 6, 23, 0.6); border-bottom:1px solid rgba(255, 255, 255, 0.08); gap:4px; overflow-x:auto; }' +
    '.atf-tab { flex:1; padding:7px 6px; border-radius:8px; font-size:10.5px; font-weight:700; color:var(--text-secondary, #94a3b8); background:transparent; border:1px solid transparent; display:flex; align-items:center; justify-content:center; gap:4px; cursor:pointer; white-space:nowrap; transition:all 0.15s ease; }' +
    '.atf-tab:hover { background:rgba(255, 255, 255, 0.05); color:#fff; }' +
    '.atf-tab.active { background:rgba(16, 185, 129, 0.15); color:#6ee7b7; border-color:rgba(16, 185, 129, 0.35); box-shadow:0 2px 8px rgba(16, 185, 129, 0.15); }' +
    
    // Body & Cards
    '.atf-body { flex:1; overflow-y:auto; padding:14px 16px; display:flex; flex-direction:column; gap:12px; }' +
    '.atf-tab-pane { display:none; flex-direction:column; gap:12px; animation:atfFade 0.2s ease; }' +
    '.atf-tab-pane.active { display:flex; }' +
    '@keyframes atfFade { from { opacity:0; transform:translateY(4px); } to { opacity:1; transform:translateY(0); } }' +
    
    // Cards (.br-card styling)
    '.atf-card { position:relative; overflow:hidden; background:linear-gradient(180deg, rgba(255, 255, 255, 0.05), rgba(255, 255, 255, 0.01)), rgba(15, 23, 42, 0.66); border:1px solid rgba(255, 255, 255, 0.12); border-radius:14px; padding:12px 14px; box-shadow:0 8px 32px rgba(0, 0, 0, 0.3); backdrop-filter:blur(12px); }' +
    '.atf-card::before { content:""; position:absolute; top:0; left:14px; right:14px; height:2px; border-radius:0 0 4px 4px; background:linear-gradient(90deg, var(--atf-acc, #10b981) 0%, transparent 100%); opacity:0.8; }' +
    '.atf-card-head { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:10px; }' +
    '.atf-card-title { display:flex; align-items:center; gap:6px; font-size:10px; font-weight:800; color:var(--text-secondary, #94a3b8); text-transform:uppercase; letter-spacing:0.8px; }' +
    '.atf-card-action { font-size:10px; color:var(--atf-acc, #06b6d4); cursor:pointer; font-weight:700; white-space:nowrap; }' +
    '.atf-card-action:hover { text-decoration:underline; }' +
    '.atf-chip { display:inline-flex; align-items:center; justify-content:center; width:22px; height:22px; border-radius:7px; font-size:12px; background:rgba(255, 255, 255, 0.05); border:1px solid rgba(255, 255, 255, 0.1); }' +

    // Go/No-Go Pillars
    '.atf-gonogo-grid { display:grid; grid-template-columns:repeat(4, 1fr); gap:6px; }' +
    '.atf-pillar { background:rgba(0, 0, 0, 0.35); border:1px solid rgba(255, 255, 255, 0.05); border-radius:8px; padding:8px 4px; text-align:center; cursor:pointer; transition:all 0.15s ease; }' +
    '.atf-pillar:hover { border-color:rgba(16, 185, 129, 0.4); background:rgba(16, 185, 129, 0.08); transform:translateY(-1px); }' +
    '.atf-p-icon { font-size:14px; }' +
    '.atf-p-title { font-size:9px; font-weight:700; color:var(--text-secondary, #94a3b8); margin:2px 0 1px; }' +
    '.atf-p-val { font-size:10px; font-weight:800; color:#6ee7b7; font-family:var(--font-mono, monospace); }' +
    '.atf-info-box { background:rgba(15, 23, 42, 0.9); border:1px solid rgba(6, 182, 212, 0.35); border-radius:8px; padding:10px 12px; font-size:11px; color:#cbd5e1; line-height:1.5; display:none; margin-top:8px; }' +

    // Solar Horizon Hero & Timeline
    '.atf-solar-hero { background:linear-gradient(180deg, rgba(15, 23, 42, 0.95) 0%, rgba(2, 6, 23, 0.85) 100%); border:1px solid rgba(245, 158, 11, 0.3); border-radius:14px; padding:14px; display:flex; flex-direction:column; gap:12px; position:relative; overflow:hidden; box-shadow:0 8px 24px rgba(0, 0, 0, 0.4); }' +
    '.atf-solar-hero::before { content:""; position:absolute; top:0; left:0; right:0; height:2px; background:linear-gradient(90deg, #f59e0b, #06b6d4, #10b981, #a855f7); }' +
    '.atf-solar-bar { position:relative; height:28px; background:rgba(0, 0, 0, 0.5); border:1px solid rgba(255, 255, 255, 0.08); border-radius:8px; overflow:hidden; display:flex; }' +
    '.atf-band-dawn { width:12%; background:linear-gradient(90deg, rgba(15, 23, 42, 0.9), rgba(245, 158, 11, 0.3)); border-right:1px dashed rgba(255, 255, 255, 0.2); }' +
    '.atf-band-depart { width:16%; background:linear-gradient(90deg, rgba(16, 185, 129, 0.35), rgba(16, 185, 129, 0.2)); border-right:1px solid #10b981; box-shadow:0 0 14px rgba(16, 185, 129, 0.25) inset; }' +
    '.atf-band-day { flex:1; background:linear-gradient(90deg, rgba(6, 182, 212, 0.2), rgba(245, 158, 11, 0.2) 60%, rgba(168, 85, 247, 0.25)); border-right:1px solid #f59e0b; }' +
    '.atf-band-dusk { width:14%; background:linear-gradient(90deg, rgba(168, 85, 247, 0.3), rgba(15, 23, 42, 0.9)); }' +
    '.atf-solar-markers { display:flex; justify-content:space-between; font-size:9px; font-family:var(--font-mono, monospace); color:var(--text-secondary, #94a3b8); font-weight:700; padding:0 2px; }' +
    
    // Split Action Cards
    '.atf-adv-grid { display:grid; grid-template-columns:1fr 1fr; gap:10px; }' +
    '.atf-adv-card { border-radius:10px; padding:12px 10px; display:flex; flex-direction:column; gap:6px; }' +
    '.atf-adv-card.depart { background:linear-gradient(145deg, rgba(16, 185, 129, 0.15) 0%, rgba(6, 182, 212, 0.05) 100%); border:1px solid rgba(16, 185, 129, 0.4); }' +
    '.atf-adv-card.camp { background:linear-gradient(145deg, rgba(245, 158, 11, 0.15) 0%, rgba(168, 85, 247, 0.08) 100%); border:1px solid rgba(245, 158, 11, 0.4); }' +
    '.atf-adv-badge { display:inline-flex; align-items:center; gap:4px; font-size:9px; font-weight:800; text-transform:uppercase; letter-spacing:0.5px; width:fit-content; padding:2px 6px; border-radius:4px; }' +
    '.atf-adv-card.depart .atf-adv-badge { background:rgba(16, 185, 129, 0.25); color:#6ee7b7; border:1px solid #10b981; }' +
    '.atf-adv-card.camp .atf-adv-badge { background:rgba(245, 158, 11, 0.25); color:#fde68a; border:1px solid #f59e0b; }' +
    '.atf-adv-time { font-family:var(--font-display, "Sora", sans-serif); font-weight:850; font-size:15px; letter-spacing:-0.02em; color:#fff; }' +
    '.atf-adv-pill { font-size:10px; color:var(--text-secondary, #94a3b8); display:flex; align-items:center; gap:5px; }' +
    '.atf-adv-pill strong { color:#f8fafc; }' +

    // Route & Waypoints
    '.atf-map-wrap { position:relative; height:130px; border-radius:10px; overflow:hidden; border:1px solid rgba(255, 255, 255, 0.08); background:#0b1329; margin-bottom:8px; }' +
    '.atf-map-svg { width:100%; height:100%; }' +
    '.atf-map-badge { position:absolute; top:8px; right:8px; background:rgba(0, 0, 0, 0.65); border:1px solid rgba(255, 255, 255, 0.15); border-radius:6px; padding:2px 7px; font-size:9.5px; font-family:var(--font-mono, monospace); color:#6ee7b7; backdrop-filter:blur(8px); }' +
    '.atf-wp-row { display:flex; align-items:center; justify-content:space-between; padding:7px 9px; background:rgba(0, 0, 0, 0.25); border:1px solid rgba(255, 255, 255, 0.04); border-radius:8px; font-size:11px; margin-bottom:5px; }' +
    '.atf-wp-left { display:flex; align-items:center; gap:8px; }' +
    '.atf-wp-elev { font-family:var(--font-mono, monospace); font-size:10.5px; color:#06b6d4; font-weight:700; }' +

    // Gear Checklist
    '.atf-gear-metrics { display:grid; grid-template-columns:repeat(4, 1fr); gap:6px; }' +
    '.atf-gear-box { background:rgba(0, 0, 0, 0.35); border:1px solid rgba(255, 255, 255, 0.08); border-radius:8px; padding:8px 4px; text-align:center; }' +
    '.atf-gear-box .lbl { font-size:8.5px; color:var(--text-muted, #64748b); font-weight:700; text-transform:uppercase; }' +
    '.atf-gear-box .val { font-size:12.5px; font-weight:800; margin-top:2px; }' +
    '.atf-gear-progress-track { width:100%; height:6px; background:rgba(255, 255, 255, 0.08); border-radius:99px; overflow:hidden; }' +
    '.atf-gear-progress-fill { height:100%; background:linear-gradient(90deg, #06b6d4, #10b981); border-radius:99px; transition:width 0.25s ease; }' +
    '.atf-gear-group { background:rgba(15, 23, 42, 0.6); border:1px solid rgba(255, 255, 255, 0.08); border-radius:10px; overflow:hidden; }' +
    '.atf-gear-group-hd { padding:8px 12px; background:rgba(2, 6, 23, 0.45); display:flex; justify-content:space-between; align-items:center; font-size:11.5px; font-weight:800; }' +
    '.atf-gear-item { display:flex; align-items:center; justify-content:space-between; padding:8px 12px; border-top:1px solid rgba(255, 255, 255, 0.04); font-size:11px; cursor:pointer; }' +
    '.atf-gear-chk { width:16px; height:16px; border:1.5px solid rgba(255, 255, 255, 0.2); border-radius:4px; background:rgba(0, 0, 0, 0.4); display:grid; place-content:center; transition:all 0.15s ease; }' +
    '.atf-gear-chk.checked { background:#10b981; border-color:#10b981; }' +
    '.atf-gear-chk.checked::before { content:"✓"; color:#fff; font-size:10.5px; font-weight:800; }' +

    // Launch CTA Footer
    '.atf-footer { padding:14px 18px; background:rgba(15, 23, 42, 0.95); border-top:1px solid rgba(255, 255, 255, 0.08); display:flex; flex-direction:column; gap:8px; backdrop-filter:blur(16px); }' +
    '.atf-launch-btn { width:100%; padding:12px 16px; border-radius:10px; font-family:var(--font-display, "Sora", sans-serif); font-size:13.5px; font-weight:800; color:#fff; background:linear-gradient(135deg, #10b981 0%, #059669 100%); border:1px solid #34d399; box-shadow:0 4px 20px rgba(16, 185, 129, 0.25); display:flex; align-items:center; justify-content:center; gap:8px; cursor:pointer; transition:all 0.2s cubic-bezier(0.16, 1, 0.3, 1); letter-spacing:0.01em; }' +
    '.atf-launch-btn:hover { filter:brightness(1.12); transform:translateY(-1.5px); }' +
    '.atf-sub-btn { flex:1; padding:7px 10px; border-radius:6px; font-size:11px; font-weight:700; background:rgba(255, 255, 255, 0.05); border:1px solid rgba(255, 255, 255, 0.08); color:var(--text-secondary, #94a3b8); cursor:pointer; display:flex; align-items:center; justify-content:center; gap:4px; }' +
    '.atf-sub-btn:hover { background:rgba(255, 255, 255, 0.1); color:#fff; }';

  var styleEl = document.createElement('style');
  styleEl.textContent = css;
  styleEl.setAttribute('data-atf-css', '');
  document.head.appendChild(styleEl);
}

// ── Mount Function ─────────────────────────────────────────────────────────

function mountActiveTripFull(slotEl, props) {
  if (!slotEl) return;
  props = props || {};
  _injectActiveTripStyles();

  var draft = props.draft || _getDraft();
  var state = props.state || _getTripState();
  var tripName = (draft && (draft.name || draft.title || draft.destination)) || 'Pacific Crest Trail — Section J';

  var html =
    '<div class="atf-widget">' +
      
      // Header
      '<div class="atf-head">' +
        '<div class="atf-title"><span class="emoji">🚀</span> ' + _esc(tripName) + '</div>' +
        '<span class="atf-badge"><span class="dot" aria-hidden="true"></span> ' + (state === 'active' ? 'Active Trail' : 'Step 2c Depart') + '</span>' +
      '</div>' +

      // Tabs Bar
      '<div class="atf-tabs-bar">' +
        '<button type="button" class="atf-tab active" data-atf-tab="briefing">📋 Briefing</button>' +
        '<button type="button" class="atf-tab" data-atf-tab="gear">🎒 Gear Pack</button>' +
        '<button type="button" class="atf-tab" data-atf-tab="route">🌍 Route &amp; Waypoints</button>' +
        '<button type="button" class="atf-tab" data-atf-tab="sun">🌤️ Weather &amp; Sun</button>' +
      '</div>' +

      // Body Panes
      '<div class="atf-body">' +

        // TAB 1: BRIEFING COMPOSITE
        '<div class="atf-tab-pane active" id="atf-pane-briefing">' +
          
          // Go / No-Go Radar
          '<div class="atf-card" style="--atf-acc:#10b981;">' +
            '<div class="atf-card-head">' +
              '<span class="atf-card-title"><span class="atf-chip">🟢</span> Pre-Trail Go / No-Go</span>' +
              '<span class="atf-card-action" style="color:#10b981;">100% All Go ✓</span>' +
            '</div>' +
            '<div class="atf-gonogo-grid">' +
              '<div class="atf-pillar" data-pillar="weather"><div class="atf-p-icon">🌤️</div><div class="atf-p-title">Weather</div><div class="atf-p-val">Clear (0%)</div></div>' +
              '<div class="atf-pillar" data-pillar="gear"><div class="atf-p-icon">🎒</div><div class="atf-p-title">Gear</div><div class="atf-p-val" id="atf-p-gear-val">100% Pkd</div></div>' +
              '<div class="atf-pillar" data-pillar="safety"><div class="atf-p-icon">👥</div><div class="atf-p-title">Safety</div><div class="atf-p-val">SOS Active</div></div>' +
              '<div class="atf-pillar" data-pillar="battery"><div class="atf-p-icon">🔋</div><div class="atf-p-title">Battery</div><div class="atf-p-val">96% Maps</div></div>' +
            '</div>' +
            '<div class="atf-info-box" id="atf-pillar-info-box"></div>' +
          '</div>' +

          // Solar Horizon & Departure Window Hero
          '<div class="atf-solar-hero">' +
            '<div style="display:flex; justify-content:space-between; align-items:center;">' +
              '<span style="font-size:11px; font-weight:800; color:#fff; display:flex; align-items:center; gap:6px;"><span>☀️</span> Optimal Daylight &amp; Departure Window</span>' +
              '<span style="font-size:10px; font-family:var(--font-mono,monospace); color:#f59e0b; font-weight:700;">14h 42m Daylight</span>' +
            '</div>' +
            '<div class="solar-timeline-track-wrap">' +
              '<div class="atf-solar-bar">' +
                '<div class="atf-band-dawn" title="Dawn (05:14 - 05:42)"></div>' +
                '<div class="atf-band-depart" title="Optimal Departure (07:15 - 08:00 AM)"></div>' +
                '<div class="atf-band-day" title="Prime Daylight"></div>' +
                '<div class="atf-band-dusk" title="Sunset (20:24)"></div>' +
              '</div>' +
              '<div class="atf-solar-markers">' +
                '<span>05:14 Dawn</span>' +
                '<span style="color:#6ee7b7; font-weight:800;">07:30 Start</span>' +
                '<span>12:00 Noon</span>' +
                '<span style="color:#fde68a; font-weight:800;">18:30 Camp</span>' +
                '<span>20:24 Sunset</span>' +
              '</div>' +
            '</div>' +
            '<div class="atf-adv-grid">' +
              '<div class="atf-adv-card depart">' +
                '<div class="atf-adv-badge">🎯 BEST DEPARTURE</div>' +
                '<div class="atf-adv-time">07:15 – 08:00 AM</div>' +
                '<div class="adv-pills-list">' +
                  '<span class="atf-adv-pill">🌡️ <strong>14°C</strong> Cool &amp; crisp</span>' +
                  '<span class="atf-adv-pill">💨 <strong>6 km/h</strong> Calm winds</span>' +
                  '<span class="atf-adv-pill">🛡️ <strong>13h 10m</strong> Daylight buffer</span>' +
                '</div>' +
              '</div>' +
              '<div class="atf-adv-card camp">' +
                '<div class="atf-adv-badge">⏰ TARGET CAMP</div>' +
                '<div class="atf-adv-time">Before 18:30 PM</div>' +
                '<div class="adv-pills-list">' +
                  '<span class="atf-adv-pill">⛺ <strong>Deep Lake</strong> (Mile 21.4)</span>' +
                  '<span class="atf-adv-pill">🌅 <strong>1h 54m</strong> Before sunset</span>' +
                  '<span class="atf-adv-pill">📸 <strong>19:15</strong> Golden hour</span>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</div>' +

          // Route Map Mini Preview Card
          '<div class="atf-card" style="--atf-acc:#06b6d4;">' +
            '<div class="atf-card-head">' +
              '<span class="atf-card-title"><span class="atf-chip">🌍</span> Route Map &amp; Leg 1 Itinerary</span>' +
              '<span class="atf-card-action" data-jump-tab="route">Waypoints (5) →</span>' +
            '</div>' +
            '<div class="atf-map-wrap">' +
              '<svg class="atf-map-svg" viewBox="0 0 400 130" preserveAspectRatio="none">' +
                '<defs>' +
                  '<linearGradient id="atfMapGrad" x1="0%" y1="100%" x2="100%" y2="0%">' +
                    '<stop offset="0%" stop-color="#10b981"/>' +
                    '<stop offset="50%" stop-color="#06b6d4"/>' +
                    '<stop offset="100%" stop-color="#a855f7"/>' +
                  '</linearGradient>' +
                '</defs>' +
                '<path d="M 30,105 C 90,90 130,40 190,50 S 290,105 370,30" fill="none" stroke="url(#atfMapGrad)" stroke-width="3.5" stroke-linecap="round"/>' +
                '<circle cx="30" cy="105" r="5" fill="#10b981" stroke="#fff" stroke-width="2"/>' +
                '<circle cx="150" cy="45" r="4.5" fill="#06b6d4" stroke="#fff" stroke-width="1.5"/>' +
                '<circle cx="230" cy="80" r="4.5" fill="#f59e0b" stroke="#fff" stroke-width="1.5"/>' +
                '<circle cx="370" cy="30" r="5" fill="#a855f7" stroke="#fff" stroke-width="2"/>' +
                '<text x="38" y="108" fill="#fff" font-size="9" font-weight="700">Trailhead</text>' +
                '<text x="156" y="42" fill="#06b6d4" font-size="9" font-weight="700">Katwalk (8.4k)</text>' +
                '<text x="238" y="88" fill="#6ee7b7" font-size="9" font-weight="700">Camp (21.4k)</text>' +
              '</svg>' +
              '<div class="atf-map-badge">📍 114.5 km · 7 Creeks Active</div>' +
            '</div>' +
          '</div>' +

        '</div>' +

        // TAB 2: INTERACTIVE GEAR PACK
        '<div class="atf-tab-pane" id="atf-pane-gear">' +
          
          '<div class="atf-gear-metrics">' +
            '<div class="atf-gear-box"><div class="lbl">Total Pack</div><div class="val" id="atf-g-tot" style="color:#06b6d4;">9.35 kg</div></div>' +
            '<div class="atf-gear-box"><div class="lbl">Base Wt</div><div class="val" id="atf-g-base" style="color:#10b981;">5.40 kg</div></div>' +
            '<div class="atf-gear-box"><div class="lbl">Worn</div><div class="val" id="atf-g-worn" style="color:#f59e0b;">1.85 kg</div></div>' +
            '<div class="atf-gear-box"><div class="lbl">Consumables</div><div class="val" id="atf-g-cons" style="color:#a855f7;">2.10 kg</div></div>' +
          '</div>' +

          '<div style="background:rgba(0,0,0,0.4); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:8px 12px; display:flex; flex-direction:column; gap:6px;">' +
            '<div style="display:flex; justify-content:space-between; align-items:center; font-size:11px;">' +
              '<span style="font-weight:700; color:#fff;">Pack Verification</span>' +
              '<span style="font-weight:800; color:#10b981;" id="atf-gear-pack-status">100% Packed (10/10)</span>' +
            '</div>' +
            '<div class="atf-gear-progress-track"><div class="atf-gear-progress-fill" id="atf-gear-prog-fill" style="width:100%;"></div></div>' +
          '</div>' +

          // Clothing
          '<div class="atf-gear-group">' +
            '<div class="atf-gear-group-hd"><span>🧥 Clothing &amp; Layers</span><span style="color:#64748b; font-size:10px;">1.42 kg</span></div>' +
            '<div class="atf-gear-item" data-weight="380" data-type="base"><div style="display:flex; align-items:center; gap:8px;"><div class="atf-gear-chk checked"></div><span>Montbell Plasma 1000 Down</span></div><span style="background:rgba(244,63,94,0.15); border:1px solid rgba(244,63,94,0.35); color:#fda4af; font-size:9px; font-weight:800; padding:1px 5px; border-radius:4px;">MUST (-2°C)</span></div>' +
            '<div class="atf-gear-item" data-weight="180" data-type="base"><div style="display:flex; align-items:center; gap:8px;"><div class="atf-gear-chk checked"></div><span>OR Helium Rain Shell</span></div><span style="background:rgba(245,158,11,0.15); border:1px solid rgba(245,158,11,0.35); color:#fde68a; font-size:9px; font-weight:800; padding:1px 5px; border-radius:4px;">AUTO (Rain)</span></div>' +
            '<div class="atf-gear-item" data-weight="450" data-type="worn"><div style="display:flex; align-items:center; gap:8px;"><div class="atf-gear-chk checked"></div><span>Patagonia Capilene Set</span></div><span style="font-size:9.5px; color:#f59e0b; font-weight:700;">Worn (450g)</span></div>' +
          '</div>' +

          // Shelter & Sleep
          '<div class="atf-gear-group">' +
            '<div class="atf-gear-group-hd"><span>⛺ Shelter &amp; Sleep</span><span style="color:#64748b; font-size:10px;">1.85 kg</span></div>' +
            '<div class="atf-gear-item" data-weight="595" data-type="base"><div style="display:flex; align-items:center; gap:8px;"><div class="atf-gear-chk checked"></div><span>Zpacks Duplex Zip Tent</span></div><span style="font-family:monospace; font-size:10px; color:#94a3b8;">595 g</span></div>' +
            '<div class="atf-gear-item" data-weight="440" data-type="base"><div style="display:flex; align-items:center; gap:8px;"><div class="atf-gear-chk checked"></div><span>Therm-a-Rest NeoAir XTherm</span></div><span style="font-family:monospace; font-size:10px; color:#94a3b8;">440 g</span></div>' +
          '</div>' +

          // Cook & Consumables
          '<div class="atf-gear-group">' +
            '<div class="atf-gear-group-hd"><span>🍳 Cook &amp; Nutrition</span><span style="color:#64748b; font-size:10px;">2.45 kg</span></div>' +
            '<div class="atf-gear-item" data-weight="2100" data-type="cons"><div style="display:flex; align-items:center; gap:8px;"><div class="atf-gear-chk checked"></div><span>3-Day Trail Rations</span></div><span style="font-size:9.5px; color:#a855f7; font-weight:700;">Consumable</span></div>' +
            '<div class="atf-gear-item" data-weight="75" data-type="base"><div style="display:flex; align-items:center; gap:8px;"><div class="atf-gear-chk checked"></div><span>Katadyn BeFree 1.0L</span></div><span style="font-family:monospace; font-size:10px; color:#94a3b8;">75 g</span></div>' +
          '</div>' +

          '<div style="display:flex; gap:8px; margin-top:4px;">' +
            '<button type="button" class="atf-sub-btn" id="atf-pack-all">✓ Pack All Items</button>' +
            '<button type="button" class="atf-sub-btn" id="atf-reset-pack">⟳ Reset</button>' +
          '</div>' +

        '</div>' +

        // TAB 3: ROUTE & WAYPOINTS
        '<div class="atf-tab-pane" id="atf-pane-route">' +
          '<div class="atf-map-wrap">' +
            '<svg class="atf-map-svg" viewBox="0 0 400 130" preserveAspectRatio="none">' +
              '<path d="M 30,105 C 90,90 130,40 190,50 S 290,105 370,30" fill="none" stroke="url(#atfMapGrad)" stroke-width="3.5" stroke-linecap="round"/>' +
              '<circle cx="30" cy="105" r="5" fill="#10b981" stroke="#fff" stroke-width="2"/>' +
              '<circle cx="150" cy="45" r="4.5" fill="#06b6d4" stroke="#fff" stroke-width="1.5"/>' +
              '<circle cx="230" cy="80" r="4.5" fill="#f59e0b" stroke="#fff" stroke-width="1.5"/>' +
              '<circle cx="370" cy="30" r="5" fill="#a855f7" stroke="#fff" stroke-width="2"/>' +
            '</svg>' +
            '<div class="atf-map-badge">Cascades Quad (Cached Offline)</div>' +
          '</div>' +

          '<div style="font-size:11.5px; font-weight:700; color:#fff; margin-bottom:2px;">📍 Key Waypoints &amp; Water Flow</div>' +
          
          '<div class="atf-wp-row"><div class="atf-wp-left"><span style="color:#10b981;">🅰️</span><div><strong>Snoqualmie North Trailhead</strong><div style="font-size:9.5px; color:#94a3b8;">Mile 0.0 · NW Forest Pass</div></div></div><div style="text-align:right;"><div class="atf-wp-elev">915 m</div><span style="font-size:9px; color:#10b981; font-weight:700;">Start</span></div></div>' +
          '<div class="atf-wp-row"><div class="atf-wp-left"><span style="color:#06b6d4;">💧</span><div><strong>Kendall Katwalk Spring</strong><div style="font-size:9.5px; color:#94a3b8;">Mile 8.4 · Flow 4.2 L/min</div></div></div><div style="text-align:right;"><div class="atf-wp-elev">1,640 m</div><span style="font-size:9px; color:#06b6d4; font-weight:700;">Water</span></div></div>' +
          '<div class="atf-wp-row"><div class="atf-wp-left"><span style="color:#f59e0b;">🏞️</span><div><strong>Ridge Crest Viewpoint</strong><div style="font-size:9.5px; color:#94a3b8;">Mile 16.2 · Panorama</div></div></div><div style="text-align:right;"><div class="atf-wp-elev">1,920 m</div><span style="font-size:9px; color:#f59e0b; font-weight:700;">Photo</span></div></div>' +
          '<div class="atf-wp-row"><div class="atf-wp-left"><span style="color:#6ee7b7;">⛺</span><div><strong>Deep Lake Camp</strong><div style="font-size:9.5px; color:#94a3b8;">Mile 21.4 · 6 Sites</div></div></div><div style="text-align:right;"><div class="atf-wp-elev">1,350 m</div><span style="font-size:9px; color:#6ee7b7; font-weight:700;">Target Camp 1</span></div></div>' +
          '<div class="atf-wp-row"><div class="atf-wp-left"><span style="color:#a855f7;">🏁</span><div><strong>Stevens Pass Ski Area</strong><div style="font-size:9.5px; color:#94a3b8;">Mile 114.5 · Final Finish</div></div></div><div style="text-align:right;"><div class="atf-wp-elev">1,230 m</div><span style="font-size:9px; color:#a855f7; font-weight:700;">Finish</span></div></div>' +
        '</div>' +

        // TAB 4: WEATHER & SUN
        '<div class="atf-tab-pane" id="atf-pane-sun">' +
          '<div class="atf-card" style="--atf-acc:#f59e0b;">' +
            '<div class="atf-card-head"><span class="atf-card-title"><span class="atf-chip">☀️</span> Solar Cycle &amp; Horizon</span></div>' +
            '<div style="display:flex; gap:8px;">' +
              '<div style="flex:1; text-align:center; padding:10px 8px; border-radius:10px; background:rgba(245,158,11,0.15); border:1px solid rgba(245,158,11,0.3);"><div style="font-size:8px; font-weight:800; color:#94a3b8;">🌅 FIRST LIGHT</div><div style="font-size:17px; font-weight:850; color:#f59e0b;">05:14</div></div>' +
              '<div style="flex:1; text-align:center; padding:10px 8px; border-radius:10px; background:rgba(168,85,247,0.15); border:1px solid rgba(168,85,247,0.3);"><div style="font-size:8px; font-weight:800; color:#94a3b8;">🌇 LAST LIGHT</div><div style="font-size:17px; font-weight:850; color:#a855f7;">20:58</div></div>' +
            '</div>' +
          '</div>' +
        '</div>' +

      '</div>' +

      // Footer CTA
      '<div class="atf-footer">' +
        '<button type="button" class="atf-launch-btn" id="atf-launch-btn">' +
          '<span>🚀</span>' +
          '<span>START TRIP · LAUNCH TIMER</span>' +
        '</button>' +
        '<div style="display:flex; gap:8px;">' +
          '<button type="button" class="atf-sub-btn" id="atf-share-btn">📤 Share Plan</button>' +
          '<button type="button" class="atf-sub-btn" id="atf-sos-btn">🚨 Emergency SOS</button>' +
        '</div>' +
      '</div>' +

    '</div>';

  slotEl.innerHTML = html;

  // ── Wiring Interactions ──────────────────────────────────────────────────

  // Tabs switching
  var tabs = slotEl.querySelectorAll('.atf-tab');
  var panes = slotEl.querySelectorAll('.atf-tab-pane');
  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      tabs.forEach(function (t) { t.classList.remove('active'); });
      panes.forEach(function (p) { p.classList.remove('active'); });

      tab.classList.add('active');
      var target = tab.getAttribute('data-atf-tab');
      var pane = slotEl.querySelector('#atf-pane-' + target);
      if (pane) pane.classList.add('active');
    });
  });

  // Jump tab link
  var jumpTab = slotEl.querySelector('[data-jump-tab]');
  if (jumpTab) {
    jumpTab.addEventListener('click', function () {
      var t = slotEl.querySelector('[data-atf-tab="route"]');
      if (t) t.click();
    });
  }

  // Go/No-Go Pillar Tooltips
  var pillarTexts = {
    weather: '🌤️ Weather (0% Precip): Live sync clear skies across Section J. Wind calm at 6 km/h.',
    gear: '🎒 Gear (100% Packed): 10/10 items checked. Base weight 5.40 kg, total pack 9.35 kg.',
    safety: '👥 Safety (SOS Active): Garmin inReach Mini 2 ID:TD-WA-09 connected. Sarah Miller notified.',
    battery: '🔋 Battery (96% Maps): Cascades Quad v4 topo cached locally (142 MB). 14h GPS runtime.'
  };

  var infoBox = slotEl.querySelector('#atf-pillar-info-box');
  var pillars = slotEl.querySelectorAll('.atf-pillar');
  pillars.forEach(function (pil) {
    pil.addEventListener('click', function () {
      var key = pil.getAttribute('data-pillar');
      if (infoBox && pillarTexts[key]) {
        infoBox.textContent = pillarTexts[key];
        infoBox.style.display = 'block';
      }
    });
  });

  // Interactive Gear Checklist Math
  var gearItems = slotEl.querySelectorAll('.atf-gear-item');
  var packStatus = slotEl.querySelector('#atf-gear-pack-status');
  var progFill = slotEl.querySelector('#atf-gear-prog-fill');
  var pillarGearVal = slotEl.querySelector('#atf-p-gear-val');
  var gTot = slotEl.querySelector('#atf-g-tot');
  var gBase = slotEl.querySelector('#atf-g-base');
  var gWorn = slotEl.querySelector('#atf-g-worn');
  var gCons = slotEl.querySelector('#atf-g-cons');

  function updateGearMath() {
    var total = gearItems.length;
    var packed = 0;
    var baseG = 0;
    var wornG = 0;
    var consG = 0;

    gearItems.forEach(function (row) {
      var chk = row.querySelector('.atf-gear-chk');
      var wt = parseFloat(row.getAttribute('data-weight')) || 0;
      var type = row.getAttribute('data-type');
      var isChecked = chk && chk.classList.contains('checked');

      if (isChecked) {
        packed++;
        if (type === 'worn') wornG += wt;
        else if (type === 'cons') consG += wt;
        else baseG += wt;
      }
    });

    var totalG = baseG + wornG + consG;
    var pct = Math.round((packed / total) * 100);

    if (packStatus) packStatus.textContent = pct + '% Packed (' + packed + '/' + total + ')';
    if (progFill) progFill.style.width = pct + '%';
    if (pillarGearVal) pillarGearVal.textContent = pct + '% Pkd';

    if (gTot) gTot.textContent = (totalG / 1000).toFixed(2) + ' kg';
    if (gBase) gBase.textContent = (baseG / 1000).toFixed(2) + ' kg';
    if (gWorn) gWorn.textContent = (wornG / 1000).toFixed(2) + ' kg';
    if (gCons) gCons.textContent = (consG / 1000).toFixed(2) + ' kg';
  }

  gearItems.forEach(function (row) {
    row.addEventListener('click', function () {
      var chk = row.querySelector('.atf-gear-chk');
      if (chk) {
        chk.classList.toggle('checked');
        updateGearMath();
      }
    });
  });

  var packAllBtn = slotEl.querySelector('#atf-pack-all');
  if (packAllBtn) {
    packAllBtn.addEventListener('click', function () {
      gearItems.forEach(function (row) {
        var chk = row.querySelector('.atf-gear-chk');
        if (chk) chk.classList.add('checked');
      });
      updateGearMath();
    });
  }

  var resetPackBtn = slotEl.querySelector('#atf-reset-pack');
  if (resetPackBtn) {
    resetPackBtn.addEventListener('click', function () {
      gearItems.forEach(function (row) {
        var chk = row.querySelector('.atf-gear-chk');
        if (chk) chk.classList.remove('checked');
      });
      updateGearMath();
    });
  }

  // Launch Trip CTA Action
  var launchBtn = slotEl.querySelector('#atf-launch-btn');
  if (launchBtn) {
    launchBtn.addEventListener('click', function () {
      if (typeof window.globalDeployMission === 'function') {
        window.globalDeployMission();
      }
    });
  }
}

function unmountActiveTripFull(slotEl) {
  if (slotEl) slotEl.innerHTML = '';
}

var TEMPLATE = '<div id="at-insp-activetrip"></div>';

if (typeof window !== 'undefined') {
  window.ActiveTripFullTemplate = TEMPLATE;
  window.mountActiveTripFull = mountActiveTripFull;
  window.unmountActiveTripFull = unmountActiveTripFull;
  window.mountActiveTripFullWidget = mountActiveTripFull;
  window.unmountActiveTripFullWidget = unmountActiveTripFull;

  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('ActiveTripFull', {
      name: 'Active Trip Companion',
      category: 'trips',
      icon: '🚀',
      mount: mountActiveTripFull,
      unmount: unmountActiveTripFull
    });
  }
}

export { mountActiveTripFull, unmountActiveTripFull, TEMPLATE };
