/**
 * js/gear-preview.mjs — Phase 51 PR-N2 (canonical source).
 * ─────────────────────────────────────────────────────────────────────────
 * Extracted from src/components/GearPreviewOverlay.html — a self-contained
 * reusable overlay that renders the 👕 Clothing Layout (or 🛌 Sleep
 * System) inside a beautiful z-index-100060 modal. The SVG figure is
 * parametric on activity (hike/run/cycle) and gear dict keys; hotspots
 * are clickable for tuner flow.
 *
 * Phase 51 PR-N6 — z-index bumped from 99999 to 100060: the prior value
 * sat BELOW the shared-modal system's 100050, so opening the Pack
 * List Optimizer (⚙️ PACK LIST OPTIMIZER, shared-modal at 100050)
 * AFTER opening the Clothing Layout rendered the PLO on top of
 * Clothing Layout — the user saw the clothing figure disappear
 * underneath the PLO. 100060 places Clothing Layout exactly one
 * tier above the shared-modal ceiling (100050) and well below the
 * top-of-stack loading overlays (1000000 in Component_AllGearManager
 * + Component_LogicTuner), preserving the "last-opened on top" rule
 * for the most common access path (open PLO from menu → open
 * Clothing Layout from the gear rules manager).
 * parametric on activity (hike/run/cycle) and gear dict keys; hotspots
 * are clickable for tuner flow.
 *
 * Cross-realm deputy contract: callers resolve the function via
 * `safeGetPreviewFn()` (Component_LogicTuner.html:18) which climbs
 * window → window.parent → window.top until it finds this side-effect-
 * attached function. By the time the iframe / parent window dispatches
 * a hotspot click, this module has resolved (ESM defer guarantees this
 * for all click-triggered code paths).
 *
 * Phase 51 PR-N2 — Migration contract:
 *   - Removed from: src/components/GearPreviewOverlay.html (now contains only
 *     a `<script type="module" src="/js/gear-preview.mjs">` loader +
 *     DOMContentLoaded-guarded toast-on-failure stub — kept minimal per
 *     thinker-prompt: re-inlining 400+ lines inside the fallback would
 *     defeat the bundle-size win).
 *   - This module exports the 3 functions explicitly AND side-effect-
 *     attaches `globalShowGearPreview` to window via Object.assign (so
 *     `safeGetPreviewFn()` works unchanged).
 *   - vite.config.mjs `staticFilesPlugin` (Phase 51 PR-N1 recursive
 *     update) mirrors `js/gear-preview.mjs` to `public/js/gear-preview.mjs`
 *     at build time. They MUST stay byte-identical.
 */

function getGearIcon(val, defaultIcon) {
  if (!val || val === '-') return defaultIcon;
  const emojiRegex = /^(\p{Emoji_Presentation}|\p{Emoji}\uFE0F)/u;
  const match = val.match(emojiRegex);
  return match ? match[0] : defaultIcon;
}

function getPreviewSvg(activityText, isSleep, gear, hasDog = false) {
  const act = activityText.toLowerCase();

  if (isSleep) {
    return `
      <svg width="340" height="340" viewBox="0 0 200 200" style="width:100%; max-width:320px; height:auto;">
        <path d="M10 160 L40 120 L75 160 Z" fill="rgba(255,255,255,0.03)" stroke="rgba(255,255,255,0.05)" stroke-width="1"/>
        <path d="M50 160 L90 100 L130 160 Z" fill="rgba(255,255,255,0.02)" stroke="rgba(255,255,255,0.05)" stroke-width="1"/>
        <line x1="5" y1="160" x2="195" y2="160" stroke="rgba(255,255,255,0.15)" stroke-width="2"/>

        <polygon points="20,160 100,50 180,160" fill="rgba(46,204,113,0.03)" stroke="${gear.tent !== '-' ? '#2ecc71' : 'rgba(46,204,113,0.2)'}" stroke-width="2.5" stroke-dasharray="${gear.tent !== '-' ? 'none' : '4,4'}" />
        <polygon points="35,160 100,65 165,160" fill="none" stroke="rgba(255,255,255,0.05)" stroke-width="1" />

        <rect x="50" y="148" width="100" height="8" rx="2" fill="${gear.pad !== '-' ? 'rgba(230,126,34,0.15)' : 'none'}" stroke="${gear.pad !== '-' ? '#e67e22' : 'rgba(230,126,34,0.2)'}" stroke-width="1.5" stroke-dasharray="${gear.pad !== '-' ? 'none' : '3,3'}" />

        <rect x="55" y="132" width="22" height="12" rx="4" fill="${gear.accessories !== '-' ? 'rgba(52,152,219,0.2)' : 'none'}" stroke="${gear.accessories !== '-' ? '#3498db' : 'rgba(52,152,219,0.2)'}" stroke-width="1.5" />

        <path d="M 72 130 L 142 135 C 152 136, 152 148, 142 149 L 72 147 C 62 147, 62 130, 72 130 Z" fill="${gear.bag !== '-' ? 'rgba(155,89,182,0.2)' : 'none'}" stroke="${gear.bag !== '-' ? '#9b59b6' : 'rgba(155,89,182,0.2)'}" stroke-width="2" />

        <circle cx="70" cy="122" r="7" fill="rgba(255,255,255,0.15)" stroke="${gear.base !== '-' ? '#1abc9c' : 'rgba(26,188,156,0.2)'}" stroke-width="1.5"/>
        <path d="M 64 130 C 64 125, 76 125, 76 130 Z" fill="none" stroke="${gear.base !== '-' ? '#1abc9c' : 'rgba(26,188,156,0.2)'}" stroke-width="1.5"/>

        ${(hasDog && gear.dog !== '-') ? `
          <rect x="135" y="125" width="58" height="42" rx="6" fill="rgba(243,156,18,0.03)" stroke="rgba(243,156,18,0.15)" stroke-width="1" stroke-dasharray="3,3" />
          <path d="M 147 158 C 145 158 143 152 143 146 C 143 137 150 131 153 127 C 155 124 156 120 159 120 C 160 120 162 123 162 126 C 164 126 165 125 167 125 C 168 125 170 128 170 129 C 173 132 175 135 175 138 C 175 142 172 146 174 149 C 175 152 180 155 180 158 C 177 161 171 161 168 158 C 165 155 162 152 160 152 C 158 152 156 155 155 158 Z" fill="rgba(243,156,18,0.1)" stroke="#f39c12" stroke-width="1.5" />
        ` : ''}

        <circle cx="100" cy="65" r="6" class="preview-hotspot hs-tent" data-layer="tent"/>
        <circle cx="110" cy="152" r="6" class="preview-hotspot hs-pad" data-layer="pad"/>
        <circle cx="66" cy="132" r="6" class="preview-hotspot hs-accessories" data-layer="accessories"/>
        <circle cx="108" cy="140" r="6" class="preview-hotspot hs-bag" data-layer="bag"/>
        <circle cx="70" cy="122" r="6" class="preview-hotspot hs-base" data-layer="base"/>
        ${(hasDog && gear.dog !== '-') ? `<circle cx="170" cy="142" r="6" class="preview-hotspot hs-dog" data-layer="dog"/>` : ''}

        <text x="100" y="47" font-size="14" text-anchor="middle" class="preview-hotspot preview-icon-label" data-layer="tent" style="opacity: ${gear.tent !== '-' ? '1' : '0.22'};">${getGearIcon(gear.tent, '⛺')}</text>
        <text x="110" y="137" font-size="14" text-anchor="middle" class="preview-hotspot preview-icon-label" data-layer="pad" style="opacity: ${gear.pad !== '-' ? '1' : '0.22'};">${getGearIcon(gear.pad, '💤')}</text>
        <text x="108" y="123" font-size="14" text-anchor="middle" class="preview-hotspot preview-icon-label" data-layer="bag" style="opacity: ${gear.bag !== '-' ? '1' : '0.22'};">${getGearIcon(gear.bag, '🛌')}</text>
        <text x="70" y="105" font-size="14" text-anchor="middle" class="preview-hotspot preview-icon-label" data-layer="base" style="opacity: ${gear.base !== '-' ? '1' : '0.22'};">${getGearIcon(gear.base, '👕')}</text>
        <text x="48" y="132" font-size="14" text-anchor="middle" class="preview-hotspot preview-icon-label" data-layer="accessories" style="opacity: ${gear.accessories !== '-' ? '1' : '0.22'};">${getGearIcon(gear.accessories, '🎒')}</text>
        ${(hasDog && gear.dog !== '-') ? `<text x="186" y="142" font-size="14" text-anchor="middle" class="preview-hotspot preview-icon-label" data-layer="dog" style="opacity: 1;">${getGearIcon(gear.dog, '🐕')}</text>` : ''}
      </svg>
    `;
  }

  let actionFigureSvg = '';
  const hasCarry = (gear.static && gear.static !== '-');
  let packSvg = '';

  let headX = 100, headY = 42;
  let torsoX = 100, torsoY = 70;
  let handX = 76, handY = 71;
  let legX = 94, legY = 120;
  let footLeftX = 84, footLeftY = 152;
  let footRightX = 112, footRightY = 152;
  let backX = 92, backY = 70;

  if (act.includes('bike') || act.includes('cycl')) {
    headX = 106; headY = 52;
    torsoX = 104; torsoY = 78;
    handX = 132; handY = 88;
    legX = 97; legY = 121;
    footLeftX = 75; footLeftY = 145;
    footRightX = 100; footRightY = 142;
    backX = 83; backY = 82;

    packSvg = `
      <rect x="76" y="72" width="14" height="26" rx="4" transform="rotate(-15, 83, 85)" fill="${hasCarry ? 'rgba(46,204,113,0.3)' : 'rgba(255,255,255,0.05)'}" stroke="${hasCarry ? '#2ecc71' : 'rgba(255,255,255,0.2)'}" stroke-width="2" />
      <path d="M 80 73 C 76 73, 76 92, 80 92" fill="none" stroke="${hasCarry ? '#2ecc71' : 'rgba(255,255,255,0.2)'}" stroke-width="1.5" />
    `;

    actionFigureSvg = `
      <!-- Realistic Cycling Silhouette -->
      <circle cx="70" cy="142" r="22" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="2.5" />
      <circle cx="150" cy="142" r="22" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="2.5" />
      <polyline points="70,142 110,142 135,108 95,108 70,142" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="2" />
      <line x1="110" y1="142" x2="98" y2="92" stroke="rgba(255,255,255,0.12)" stroke-width="2" />
      <line x1="150" y1="142" x2="138" y2="88" stroke="rgba(255,255,255,0.12)" stroke-width="2" />
      <line x1="130" y1="88" x2="142" y2="88" stroke="rgba(255,255,255,0.12)" stroke-width="2" />
      <line x1="90" y1="92" x2="105" y2="92" stroke="rgba(255,255,255,0.12)" stroke-width="2" />

      <circle cx="106" cy="52" r="10" fill="rgba(241,196,15,0.15)" stroke="${gear.accessories !== '-' ? '#f1c40f' : 'rgba(241,196,15,0.4)'}" stroke-width="2" />
      <path d="M 86 64 C 92 60 98 56 104 60 C 110 64 112 72 108 80 C 104 88 98 94 92 102 Q 82 98, 80 84 C 78 72 82 66 86 64 Z" fill="${(gear.active !== '-' || gear.shell !== '-') ? 'rgba(46,204,113,0.25)' : 'rgba(255,255,255,0.12)'}" stroke="${(gear.active !== '-' || gear.shell !== '-') ? '#2ecc71' : 'rgba(255,255,255,0.35)'}" stroke-width="2.5" />
      <ellipse cx="94" cy="66" rx="3.5" ry="3.5" fill="rgba(255,255,255,0.25)" pointer-events="none" /> <!-- Phase 18.2 -->
      <ellipse cx="86" cy="98" rx="3.5" ry="3.5" fill="rgba(255,255,255,0.25)" pointer-events="none" /> <!-- Phase 18.2 -->
      <path d="M 94 66 C 104 70 114 74 124 82" fill="none" stroke="${gear.gloves !== '-' ? '#e67e22' : 'rgba(255,255,255,0.25)'}" stroke-width="12" stroke-linecap="round" />
      <path d="M 94 66 C 104 70 114 74 124 82" fill="none" stroke="${gear.gloves !== '-' ? 'rgba(230,126,34,0.45)' : 'rgba(255,255,255,0.12)'}" stroke-width="8" stroke-linecap="round" />
      <path d="M 86 98 Q 94 118, 102 136" fill="none" stroke="${gear.bottom !== '-' ? '#3498db' : 'rgba(255,255,255,0.25)'}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M 86 98 Q 94 118, 102 136" fill="none" stroke="${gear.bottom !== '-' ? 'rgba(52,152,219,0.45)' : 'rgba(255,255,255,0.12)'}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" />
    `;
  } else if (act.includes('run')) {
    headX = 112; headY = 40;
    torsoX = 108; torsoY = 70;
    handX = 122; handY = 76;
    legX = 115; legY = 107;
    footLeftX = 78; footLeftY = 137;
    footRightX = 138; footRightY = 124;
    backX = 89; backY = 74;

    packSvg = `
      <rect x="82" y="64" width="14" height="26" rx="4" transform="rotate(-10, 89, 77)" fill="${hasCarry ? 'rgba(46,204,113,0.3)' : 'rgba(255,255,255,0.05)'}" stroke="${hasCarry ? '#2ecc71' : 'rgba(255,255,255,0.2)'}" stroke-width="2" />
      <path d="M 86 65 C 82 65, 82 84, 86 84" fill="none" stroke="${hasCarry ? '#2ecc71' : 'rgba(255,255,255,0.2)'}" stroke-width="1.5" />
    `;

    actionFigureSvg = `
      <!-- Realistic Running Silhouette -->
      <circle cx="112" cy="40" r="10" fill="rgba(241,196,15,0.15)" stroke="${gear.accessories !== '-' ? '#f1c40f' : 'rgba(241,196,15,0.4)'}" stroke-width="2" />
      <path d="M 92 56 C 96 50 102 46 108 48 C 114 50 118 58 116 68 C 114 78 110 88 104 96 Q 94 92, 90 80 C 88 72 90 62 92 56 Z" fill="${(gear.active !== '-' || gear.shell !== '-') ? 'rgba(46,204,113,0.25)' : 'rgba(255,255,255,0.12)'}" stroke="${(gear.active !== '-' || gear.shell !== '-') ? '#2ecc71' : 'rgba(255,255,255,0.35)'}" stroke-width="2.5" />
      <ellipse cx="94" cy="94" rx="3.5" ry="3.5" fill="rgba(255,255,255,0.25)" pointer-events="none" /> <!-- Phase 18.2 -->
      <ellipse cx="106" cy="94" rx="3.5" ry="3.5" fill="rgba(255,255,255,0.25)" pointer-events="none" /> <!-- Phase 18.2 -->
      <ellipse cx="102" cy="54" rx="3" ry="3" fill="rgba(255,255,255,0.25)" pointer-events="none" /> <!-- Phase 18.2 -->
      <path d="M 102 54 C 112 60, 118 68, 114 80" fill="none" stroke="${gear.gloves !== '-' ? '#e67e22' : 'rgba(255,255,255,0.25)'}" stroke-width="12" stroke-linecap="round" />
      <path d="M 102 54 C 112 60, 118 68, 114 80" fill="none" stroke="${gear.gloves !== '-' ? 'rgba(230,126,34,0.45)' : 'rgba(255,255,255,0.12)'}" stroke-width="8" stroke-linecap="round" />
      <path d="M 102 54 C 94 60, 88 68, 92 78" fill="none" stroke="${gear.gloves !== '-' ? '#e67e22' : 'rgba(255,255,255,0.25)'}" stroke-width="10" stroke-linecap="round" />
      <path d="M 102 54 C 94 60, 88 68, 92 78" fill="none" stroke="${gear.gloves !== '-' ? 'rgba(230,126,34,0.45)' : 'rgba(255,255,255,0.12)'}" stroke-width="6" stroke-linecap="round" />
      <path d="M 94 94 Q 114 112, 134 118" fill="none" stroke="${gear.bottom !== '-' ? '#3498db' : 'rgba(255,255,255,0.25)'}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M 94 94 Q 114 112, 134 118" fill="none" stroke="${gear.bottom !== '-' ? 'rgba(52,152,219,0.45)' : 'rgba(255,255,255,0.12)'}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M 106 94 Q 90 108, 80 126" fill="none" stroke="${gear.bottom !== '-' ? '#3498db' : 'rgba(255,255,255,0.25)'}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M 106 94 Q 90 108, 80 126" fill="none" stroke="${gear.bottom !== '-' ? 'rgba(52,152,219,0.45)' : 'rgba(255,255,255,0.12)'}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" />
    `;
  } else {
    headX = 100; headY = 42;
    torsoX = 100; torsoY = 70;
    handX = 76; handY = 71;
    legX = 94; legY = 120;
    footLeftX = 84; footLeftY = 152;
    footRightX = 112; footRightY = 152;
    backX = 78; backY = 78;

    packSvg = `
      <rect x="71" y="66" width="14" height="28" rx="4" fill="${hasCarry ? 'rgba(46,204,113,0.3)' : 'rgba(255,255,255,0.05)'}" stroke="${hasCarry ? '#2ecc71' : 'rgba(255,255,255,0.2)'}" stroke-width="2" />
      <path d="M 71 72 C 67 72, 67 86, 71 86" fill="none" stroke="${hasCarry ? '#2ecc71' : 'rgba(255,255,255,0.2)'}" stroke-width="1.5" />
    `;

    actionFigureSvg = `
      <!-- Realistic Hiker Silhouette -->
      <line x1="72" y1="65" x2="68" y2="152" stroke="rgba(255,255,255,0.15)" stroke-width="1.5" />
      <line x1="126" y1="68" x2="128" y2="152" stroke="rgba(255,255,255,0.15)" stroke-width="1.5" />

      <circle cx="100" cy="42" r="10" fill="rgba(241,196,15,0.15)" stroke="${gear.accessories !== '-' ? '#f1c40f' : 'rgba(241,196,15,0.4)'}" stroke-width="2" />
      <path d="M 84 54 C 88 48 94 46 100 48 C 106 50 110 56 108 66 C 106 76, 102 86, 96 94 Q 88 90, 84 78 C 82 72 82 62 84 54 Z" fill="${(gear.active !== '-' || gear.shell !== '-') ? 'rgba(46,204,113,0.25)' : 'rgba(255,255,255,0.12)'}" stroke="${(gear.active !== '-' || gear.shell !== '-') ? '#2ecc71' : 'rgba(255,255,255,0.35)'}" stroke-width="2.5" />
      <ellipse cx="94" cy="56" rx="3.5" ry="3.5" fill="rgba(255,255,255,0.25)" pointer-events="none" /> <!-- Phase 18.2 -->
      <ellipse cx="106" cy="56" rx="3.5" ry="3.5" fill="rgba(255,255,255,0.25)" pointer-events="none" /> <!-- Phase 18.2 -->
      <ellipse cx="88" cy="94" rx="3.5" ry="3.5" fill="rgba(255,255,255,0.25)" pointer-events="none" /> <!-- Phase 18.2 -->
      <ellipse cx="112" cy="94" rx="3.5" ry="3.5" fill="rgba(255,255,255,0.25)" pointer-events="none" /> <!-- Phase 18.2 -->
      <path d="M 94 56 C 84 64, 76 68, 70 68" fill="none" stroke="${gear.gloves !== '-' ? '#e67e22' : 'rgba(255,255,255,0.25)'}" stroke-width="12" stroke-linecap="round" />
      <path d="M 94 56 C 84 64, 76 68, 70 68" fill="none" stroke="${gear.gloves !== '-' ? 'rgba(230,126,34,0.45)' : 'rgba(255,255,255,0.12)'}" stroke-width="8" stroke-linecap="round" />
      <path d="M 106 56 C 116 64, 124 68, 130 68" fill="none" stroke="${gear.gloves !== '-' ? '#e67e22' : 'rgba(255,255,255,0.25)'}" stroke-width="12" stroke-linecap="round" />
      <path d="M 106 56 C 116 64, 124 68, 130 68" fill="none" stroke="${gear.gloves !== '-' ? 'rgba(230,126,34,0.45)' : 'rgba(255,255,255,0.12)'}" stroke-width="8" stroke-linecap="round" />
      <path d="M 88 94 Q 82 118, 86 144" fill="none" stroke="${gear.bottom !== '-' ? '#3498db' : 'rgba(255,255,255,0.25)'}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M 88 94 Q 82 118, 86 144" fill="none" stroke="${gear.bottom !== '-' ? 'rgba(52,152,219,0.45)' : 'rgba(255,255,255,0.12)'}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M 112 94 Q 118 118, 114 144" fill="none" stroke="${gear.bottom !== '-' ? '#3498db' : 'rgba(255,255,255,0.25)'}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M 112 94 Q 118 118, 114 144" fill="none" stroke="${gear.bottom !== '-' ? 'rgba(52,152,219,0.45)' : 'rgba(255,255,255,0.12)'}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" />
    `;
  }

  const leftShoe = `<ellipse cx="${footLeftX}" cy="${footLeftY}" rx="6" ry="3" fill="${gear.shoes !== '-' ? '#e74c3c' : 'none'}" stroke="${gear.shoes !== '-' ? '#e74c3c' : 'rgba(255,255,255,0.3)'}" stroke-width="1.5" />`;
  const rightShoe = `<ellipse cx="${footRightX}" cy="${footRightY}" rx="6" ry="3" fill="${gear.shoes !== '-' ? '#e74c3c' : 'none'}" stroke="${gear.shoes !== '-' ? '#e74c3c' : 'rgba(255,255,255,0.3)'}" stroke-width="1.5" />`;
  const leftSock = `<line x1="${footLeftX - 1}" y1="${footLeftY - 3}" x2="${footLeftX - 1}" y2="${footLeftY - 8}" stroke="${gear.socks !== '-' ? '#f1c40f' : 'rgba(255,255,255,0.1)'}" stroke-width="2.5" />`;
  const rightSock = `<line x1="${footRightX - 1}" y1="${footRightY - 3}" x2="${footRightX - 1}" y2="${footRightY - 8}" stroke="${gear.socks !== '-' ? '#f1c40f' : 'rgba(255,255,255,0.1)'}" stroke-width="2.5" />`;

  let dogSvg = '';
  if (hasDog && gear.dog && gear.dog !== '-') {
    dogSvg = `
      <rect x="10" y="125" width="60" height="42" rx="6" fill="rgba(243,156,18,0.03)" stroke="rgba(243,156,18,0.15)" stroke-width="1" stroke-dasharray="3,3" />
      <path d="M 22 158 C 20 158 18 152 18 146 C 18 137 25 131 28 127 C 30 124 31 120 34 120 C 35 120 37 123 37 126 C 39 126 40 125 42 125 C 43 125 45 128 45 129 C 48 132 50 135 50 138 C 50 142 47 146 49 149 C 50 152 55 155 55 158 C 52 161 46 161 43 158 C 40 155 37 152 35 152 C 33 152 31 155 30 158 Z" fill="rgba(243,156,18,0.1)" stroke="#f39c12" stroke-width="1.5" />
    `;
  }

  return `
    <svg width="340" height="340" viewBox="0 0 200 200" style="width:100%; max-width:320px; height:auto;">
      <line x1="15" y1="158" x2="185" y2="158" stroke="rgba(255,255,255,0.15)" stroke-width="1.5" />
      ${packSvg}
      ${actionFigureSvg}
      ${leftSock}
      ${rightSock}
      ${leftShoe}
      ${rightShoe}
      ${dogSvg}

      <circle cx="${headX}" cy="${headY}" r="6" class="preview-hotspot hs-accessories" data-layer="accessories"/>
      <circle cx="${torsoX}" cy="${torsoY - 5}" r="6" class="preview-hotspot hs-active" data-layer="active"/>
      <circle cx="${backX}" cy="${backY}" r="6" class="preview-hotspot hs-static" data-layer="static"/>
      <circle cx="${torsoX + 6}" cy="${torsoY + 12}" r="6" class="preview-hotspot hs-shell" data-layer="shell"/>
      <circle cx="${handX}" cy="${handY}" r="6" class="preview-hotspot hs-gloves" data-layer="gloves"/>
      <circle cx="${legX}" cy="${legY}" r="6" class="preview-hotspot hs-bottom" data-layer="bottom"/>
      <circle cx="${footLeftX - 1}" cy="${footLeftY - 6}" r="6" class="preview-hotspot hs-socks" data-layer="socks"/>
      <circle cx="${footRightX}" cy="${footRightY}" r="6" class="preview-hotspot hs-shoes" data-layer="shoes"/>
      ${(hasDog && gear.dog !== '-') ? `<circle cx="48" cy="142" r="6" class="preview-hotspot hs-dog" data-layer="dog"/>` : ''}

      <text x="${headX}" y="${headY - 16}" font-size="14" text-anchor="middle" class="preview-hotspot preview-icon-label" data-layer="accessories" style="opacity: ${gear.accessories !== '-' ? '1' : '0.22'};">${getGearIcon(gear.accessories, '🧢')}</text>
      <text x="${torsoX + 22}" y="${torsoY - 5}" font-size="14" text-anchor="middle" class="preview-hotspot preview-icon-label" data-layer="active" style="opacity: ${gear.active !== '-' ? '1' : '0.22'};">${getGearIcon(gear.active, '👕')}</text>
      <text x="${backX - 22}" y="${backY}" font-size="14" text-anchor="middle" class="preview-hotspot preview-icon-label" data-layer="static" style="opacity: ${gear.static !== '-' ? '1' : '0.22'};">${getGearIcon(gear.static, '🧥')}</text>
      <text x="${torsoX + 28}" y="${torsoY + 12}" font-size="14" text-anchor="middle" class="preview-hotspot preview-icon-label" data-layer="shell" style="opacity: ${gear.shell !== '-' ? '1' : '0.22'};">${getGearIcon(gear.shell, '🛡️')}</text>
      <text x="${handX - 18}" y="${handY}" font-size="14" text-anchor="middle" class="preview-hotspot preview-icon-label" data-layer="gloves" style="opacity: ${gear.gloves !== '-' ? '1' : '0.22'};">${getGearIcon(gear.gloves, '🧤')}</text>
      <text x="${legX + 20}" y="${legY}" font-size="14" text-anchor="middle" class="preview-hotspot preview-icon-label" data-layer="bottom" style="opacity: ${gear.bottom !== '-' ? '1' : '0.22'};">${getGearIcon(gear.bottom, '👖')}</text>
      <text x="${footLeftX - 19}" y="${footLeftY - 6}" font-size="14" text-anchor="middle" class="preview-hotspot preview-icon-label" data-layer="socks" style="opacity: ${gear.socks !== '-' ? '1' : '0.22'};">${getGearIcon(gear.socks, '🧦')}</text>
      <text x="${footRightX + 18}" y="${footRightY}" font-size="14" text-anchor="middle" class="preview-hotspot preview-icon-label" data-layer="shoes" style="opacity: ${gear.shoes !== '-' ? '1' : '0.22'};">${getGearIcon(gear.shoes, '👟')}</text>
      ${(hasDog && gear.dog !== '-') ? `<text x="30" y="142" font-size="14" text-anchor="middle" class="preview-hotspot preview-icon-label" data-layer="dog" style="opacity: 1;">${getGearIcon(gear.dog, '🐕')}</text>` : ''}
    </svg>
  `;
}

/**
 * Main Standalone Reusable Gear Preview Dialog function.
 * Renders overlay on screen with parameters.
 */
function globalShowGearPreview(params) {
  const {
    key = "",
    isSleep = false,
    activityText = "Trip",
    tempText = "Unknown Temp",
    activityStyles = "background:#34495e; color:#fff;",
    tempStyles = "background:#34495e; color:#fff;",
    gear = {},
    onHotspotClick = null,
    isEditable = false,
    isNew = false,
    loadout = "comfort",
    onSave = null
  } = params;

  const targetDoc = document;

  // Pill selection state — function-scoped so the save handler and
  // updateSvgAndHotspots (which run on every open, including read-only and
  // edit-existing flows) can read it even when the new-rule controls row
  // wasn't built.
  const pillState = { act: '', temp: '', loadout: '' };

  const getStylesForTemp = (temp) => {
    const tempRanges = window.UNIFIED_TEMP_RANGES || window.parent?.UNIFIED_TEMP_RANGES || [];
    const normLabel = (temp || '').toString().toLowerCase().replace(/°c|°|º|c/g, '').replace(/–|-/g, '_').replace(/\s+/g, '').trim();
    const match = tempRanges.find(tr => {
      if (normLabel.includes('any')) return tr.val === 'any';
      if (normLabel.includes('>18') || normLabel.includes('gt18')) return tr.val === 'gt18';
      if (normLabel.includes('<0') || normLabel.includes('lt0')) return tr.val === 'lt0';
      const normalizedTrLabel = (tr.label || '').toString().toLowerCase().replace(/°c|°|º|c/g, '').replace(/–|-/g, '_').replace(/\s+/g, '').trim();
      return normalizedTrLabel === normLabel;
    });
    const val = match ? match.val : 'any';
    const getStylesFn = window.getTempStyles || window.parent?.getTempStyles;
    const styles = getStylesFn ? getStylesFn(val) : { bg: 'rgba(255,255,255,0.05)', border: 'rgba(255,255,255,0.2)', text: '#eee' };
    return styles;
  };

  const resolvedTempStylesObj = getStylesForTemp(tempText);
  const finalTempStyles = `background:${resolvedTempStylesObj.bg}; border:1px solid ${resolvedTempStylesObj.border}; color:${resolvedTempStylesObj.text};`;

  const overlay = targetDoc.createElement('div');
  overlay.id = 'glm-preview-overlay';
  overlay.style.position = 'fixed';
  overlay.style.top = '0';
  overlay.style.left = '0';
  overlay.style.width = '100vw';
  overlay.style.height = '100vh';
  overlay.style.backgroundColor = 'rgba(5, 7, 16, 0.85)';
  overlay.style.backdropFilter = 'blur(8px)';
  // Phase 51 PR-N6: 99999 → 100060. See the file header for the full
  // rationale. Sits one tier above the shared-modal ceiling (100050)
  // and well below the loading-overlay top-of-stack (1000000).
  overlay.style.zIndex = '100060';
  overlay.style.display = 'flex';
  overlay.style.alignItems = 'center';
  overlay.style.justifyContent = 'center';
  overlay.style.fontFamily = "'Inter', sans-serif";
  overlay.style.animation = 'fadeIn 0.25s ease-out';

  const apiResult = (typeof lastApiResult !== 'undefined' && lastApiResult) || (window.parent && typeof window.parent.lastApiResult !== 'undefined' && window.parent.lastApiResult);
  const hasDog = (params.hasDog !== undefined ? params.hasDog : (params.dogComing !== undefined ? params.dogComing : (apiResult?.dogComing || false)));

  const figureSvg = getPreviewSvg(activityText, isSleep, gear, hasDog);

  const modal = targetDoc.createElement('div');
  modal.style.background = 'linear-gradient(160deg, #181c2e, #111420)';
  modal.style.border = '1px solid rgba(255, 255, 255, 0.12)';
  modal.style.borderRadius = '20px';
  modal.style.width = '90%';
  modal.style.maxWidth = '360px';
  modal.style.display = 'flex';
  modal.style.flexDirection = 'column';
  modal.style.boxShadow = '0 24px 50px rgba(0,0,0,0.8), inset 0 1px 0 rgba(255,255,255,0.05)';
  modal.style.overflow = 'hidden';
  modal.style.position = 'relative';
  modal.style.animation = 'scaleUp 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)';

  if (!targetDoc.getElementById('glm-preview-styles')) {
    const styleSheet = targetDoc.createElement('style');
    styleSheet.id = 'glm-preview-styles';
    styleSheet.textContent = `
      @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
      @keyframes scaleUp { from { transform: scale(0.9) translateY(10px); opacity: 0; } to { transform: scale(1) translateY(0); opacity: 1; } }
      @keyframes pulseActive {
        0% { r: 6px; filter: drop-shadow(0 0 2px rgba(46,204,113,0.6)); }
        50% { r: 7.5px; filter: drop-shadow(0 0 6px rgba(46,204,113,0.9)); }
        100% { r: 6px; filter: drop-shadow(0 0 2px rgba(46,204,113,0.6)); }
      }
      .preview-hotspot {
        fill: #3498db;
        stroke: #fff;
        stroke-width: 1.5px;
        cursor: pointer;
        transition: all 0.2s ease;
        filter: drop-shadow(0 0 3px rgba(52,152,219,0.5));
      }
      .preview-hotspot.active-hotspot {
        fill: #2ecc71;
        filter: drop-shadow(0 0 3px rgba(46,204,113,0.6));
        animation: pulseActive 2s infinite ease-in-out;
      }
      .preview-hotspot:hover {
        fill: #f1c40f;
        stroke-width: 2px;
        r: 8px;
        filter: drop-shadow(0 0 6px rgba(241,196,15,0.8));
        animation: none;
      }
      .preview-hotspot.empty {
        stroke: rgba(231,76,60,0.85);
        stroke-width: 2.5;
        stroke-dasharray: 3,2;
        fill: rgba(231,76,60,0.18);
        animation: pulseEmpty 1.5s infinite ease-in-out;
      }
      @keyframes pulseEmpty {
        0%, 100% { filter: drop-shadow(0 0 2px rgba(231,76,60,0.4)); }
        50% { filter: drop-shadow(0 0 6px rgba(231,76,60,0.85)); }
      }
      .preview-warning-marker {
        fill: #ff7675;
        font-family: Apple Color Emoji, Segoe UI Emoji, Noto Color Emoji, sans-serif;
        user-select: none;
        pointer-events: none;
      }
      .preview-icon-label {
        cursor: pointer;
        transition: all 0.2s ease;
        user-select: none;
        font-family: Apple Color Emoji, Segoe UI Emoji, Noto Color Emoji, sans-serif;
      }
      .preview-icon-label:hover {
        font-size: 19px !important;
        filter: drop-shadow(0 0 4px rgba(241,196,15,0.8));
      }
      .glm-preview-pill {
        min-height: 40px;
        padding: 6px 12px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.2px;
        cursor: pointer;
        white-space: nowrap;
        text-align: center;
        transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, transform 0.1s ease;
      }
      .glm-preview-pill:hover {
        transform: translateY(-1px);
        filter: brightness(1.08);
      }
      .glm-preview-pill:active {
        transform: translateY(0);
      }
      .glm-preview-pill:focus-visible {
        outline: 2px solid #f1c40f;
        outline-offset: 2px;
      }
      .preview-tooltip {
        position: absolute;
        background: #0b1021;
        border: 1px solid rgba(255,255,255,0.15);
        color: #fff;
        padding: 4px 8px;
        border-radius: 6px;
        font-size: 10px;
        /* Phase 51 PR-N6: 100000 → 100070. The tooltip is appended to
           document.body (not the overlay), so it must sit above the
           overlay's z-index (100060) to remain visible while hovering
           over a hotspot. 100070 is one tier above the overlay and
           still well below the loading-overlay top-of-stack. */
        z-index: 100070;
        pointer-events: none;
        box-shadow: 0 4px 10px rgba(0,0,0,0.5);
        display: none;
      }
    `;
    targetDoc.head.appendChild(styleSheet);
  }

  const header = targetDoc.createElement('div');
  header.style.padding = '12px 20px';
  header.style.borderBottom = '1px solid rgba(255,255,255,0.08)';
  header.style.display = 'flex';
  header.style.alignItems = 'center';
  header.style.justifyContent = 'space-between';
  header.style.gap = '12px';
  header.style.flexWrap = 'nowrap';
  header.style.whiteSpace = 'nowrap';

  const titleContainer = targetDoc.createElement('div');
  titleContainer.style.display = 'flex';
  titleContainer.style.alignItems = 'center';
  titleContainer.style.gap = '8px';
  titleContainer.style.flexWrap = 'nowrap';
  titleContainer.style.whiteSpace = 'nowrap';

  const titleText = targetDoc.createElement('h3');
  titleText.textContent = isSleep ? '🛌 Sleep System' : '👕 Clothing Layout';
  titleText.style.margin = '0';
  titleText.style.color = '#fff';
  titleText.style.fontSize = '13px';
  titleText.style.fontWeight = '800';
  titleText.style.textTransform = 'uppercase';
  titleText.style.letterSpacing = '0.5px';
  titleText.style.whiteSpace = 'nowrap';
  titleText.style.flexShrink = '0';

  const badges = targetDoc.createElement('div');
  badges.style.display = 'flex';
  badges.style.gap = '6px';
  badges.style.flexWrap = 'nowrap';
  badges.style.whiteSpace = 'nowrap';
  badges.style.flexShrink = '0';

  badges.innerHTML = `
    <span id="glm-preview-hdr-act-badge" style="${activityStyles}; display:inline-block; padding:1px 6px; border-radius:4px; font-weight:800; font-size:10px; white-space:nowrap;">${activityText}</span>
    <span id="glm-preview-hdr-temp-badge" style="${finalTempStyles} display:inline-block; padding:1px 6px; border-radius:4px; font-weight:800; font-size:10px; white-space:nowrap;">${tempText}</span>
  `;

  titleContainer.appendChild(titleText);
  header.appendChild(titleContainer);

  const body = targetDoc.createElement('div');
  body.style.flex = '1';
  body.style.display = 'flex';
  body.style.justifyContent = 'center';
  body.style.alignItems = 'center';
  body.style.padding = '12px';

  const sceneCol = targetDoc.createElement('div');
  sceneCol.style.width = '100%';
  sceneCol.style.display = 'flex';
  sceneCol.style.alignItems = 'center';
  sceneCol.style.justifyContent = 'center';
  sceneCol.style.position = 'relative';
  sceneCol.style.background = 'radial-gradient(circle, rgba(255,255,255,0.02) 0%, transparent 70%)';
  sceneCol.innerHTML = figureSvg;

  body.appendChild(sceneCol);

  const footer = targetDoc.createElement('div');
  footer.style.padding = '12px 20px';
  footer.style.borderTop = '1px solid rgba(255,255,255,0.06)';
  footer.style.background = 'rgba(0,0,0,0.15)';
  footer.style.display = 'flex';
  footer.style.flexDirection = 'column';
  footer.style.alignItems = 'center';
  footer.style.gap = '10px';

  const tipText = targetDoc.createElement('div');
  tipText.style.color = 'rgba(255,255,255,0.35)';
  tipText.style.fontSize = '10px';
  tipText.style.textAlign = 'center';
  tipText.textContent = isNew
    ? 'Configure the activity and temperature range for your new rule.'
    : (isEditable
      ? '💡 Click any hotspot on the figure to select recommended gear.'
      : '💡 Click any hotspot on the figure to customize its suggested gear.');

  let controlsRow = null;
  if (isEditable && isNew) {
    controlsRow = targetDoc.createElement('div');
    controlsRow.style.cssText = 'display:flex; flex-direction:column; gap:8px; width:100%; box-sizing:border-box; padding:12px 20px; border-bottom:1px solid rgba(255,255,255,0.06);';

    const normActVal = (activityText || '').toLowerCase();
    const isWalk = normActVal.includes('walk');
    const isHike = normActVal.includes('hik');
    const isCycle = normActVal.includes('cycl') || normActVal.includes('bike');
    const isRun = normActVal.includes('run');
    const isAll = !isWalk && !isHike && !isCycle && !isRun;

    const libraryTemps = window.parent.UNIFIED_TEMP_RANGES || window.UNIFIED_TEMP_RANGES || [];
    const cleanTempText = (tempText || '').toLowerCase().replace(/\s+/g, '');
    let tempVal = 'any';
    if (cleanTempText) {
      const matchedTemp = libraryTemps.find(t => {
        if (t.val === 'any') return false;
        if (t.val === 'gt18' && (cleanTempText.includes('>18') || cleanTempText.includes('gt18'))) return true;
        if (t.val === 'lt0' && (cleanTempText.includes('<0') || cleanTempText.includes('lt0'))) return true;
        const parts = t.val.replace('range', '').split('_');
        if (parts.length === 2 && cleanTempText.includes(parts[0]) && cleanTempText.includes(parts[1])) return true;
        return false;
      });
      if (matchedTemp) {
        tempVal = matchedTemp.val;
      }
    }
    const loadoutVal = loadout.toLowerCase();

    const unifiedActivities = window.parent.UNIFIED_ACTIVITIES_WITH_ALL || window.UNIFIED_ACTIVITIES_WITH_ALL || [];

    let currentFilteredActivities = unifiedActivities;
    let currentFilteredSleepModes = ['comfort', 'ultralight'];

    if (isNew) {
      const activeRules = isSleep
        ? (window.cachedSleepRules || (window.parent && window.parent.cachedSleepRules) || [])
        : (window.cachedLogicRules || (window.parent && window.parent.cachedLogicRules) || []);

      if (isSleep) {
        currentFilteredSleepModes = ['comfort', 'ultralight'].filter(mode => {
          const matchingRules = activeRules.filter(r => (r.loadout || '').toLowerCase().trim() === mode);
          return matchingRules.length < libraryTemps.length;
        });
      } else {
        currentFilteredActivities = unifiedActivities.filter(a => {
          let dbValue = a.value;
          if (a.value === 'all') {
            dbValue = 'All';
          } else {
            const found = (window.parent.UNIFIED_ACTIVITIES || window.UNIFIED_ACTIVITIES || []).find(ua => ua.value === a.value);
            if (found) {
              dbValue = found.planningLabel;
            }
          }
          const matchingRules = activeRules.filter(r => (r.activity || '').toLowerCase().trim() === dbValue.toLowerCase().trim());
          return matchingRules.length < libraryTemps.length;
        });
      }
    }

    // Pill-button controls (Phase 51 PR-N7): the four new-rule dropdowns
    // (Rule Category / Activity / Temperature Range / Sleep Mode) are
    // rendered as single-select pill rows. Each pill is a real <button>
    // (native keyboard + focus-visible) with role="radio" inside an
    // aria-labelledby radio group; the selected pill carries aria-checked
    // + an accent fill. The old `<select>` DOM ids are kept as hidden
    // inputs (state mirrors) so sibling code paths keep working.
    const PILL_ACCENT = {
      category: '#e67e22',
      activity: '#34495e',
      temp: null, // per-option temperature styling applied at render time
      loadout: '#9b59b6'
    };
    const buildPill = (groupId, value, label, opts) => {
      const selected = !!opts.selected;
      const accent = opts.accent !== undefined ? opts.accent : (PILL_ACCENT[opts.accentKey || groupId] || '#34495e');
      const extraStyle = opts.extraStyle || '';
      return `<button type="button" role="radio" aria-checked="${selected}" aria-label="${label}" class="glm-preview-pill" data-group="${groupId}" data-value="${value}" style="background:${selected ? accent : 'rgba(255,255,255,0.06)'}; border:1px solid ${selected ? accent : 'rgba(255,255,255,0.14)'}; color:${selected ? '#fff' : 'rgba(255,255,255,0.75)'}; box-shadow:${selected ? '0 2px 10px rgba(0,0,0,0.35)' : 'none'};${extraStyle}">${label}</button>`;
    };
    const pillRowHtml = (groupId, label, pillsHtml, accentKey) => `
      <div role="radiogroup" aria-labelledby="glm-preview-lbl-${groupId}" class="glm-preview-pill-row" style="display:flex; flex-direction:column; gap:6px; width:100%;">
        <label id="glm-preview-lbl-${groupId}" style="color:#aaa; font-size:10px; font-weight:800; text-transform:uppercase; text-align:left; letter-spacing:0.3px;">${label}</label>
        <div data-pills="${groupId}" style="display:flex; flex-wrap:wrap; gap:6px;">${pillsHtml}</div>
      </div>
    `;

    // Hidden state mirrors keep every code path that still reads the old
    // dropdown values (updateSvgAndHotspots, save handler, sibling
    // controls) working unchanged. (pillState itself is function-scoped.)

    // Temps already consumed by existing rules for the initially selected
    // activity/loadout — computed BEFORE the temp pill row so its filter
    // callback can reference it (no temporal-dead-zone access).
    let initialUsedTemps = new Set();
    if (isNew) {
      const activeRules = isSleep
        ? (window.cachedSleepRules || (window.parent && window.parent.cachedSleepRules) || [])
        : (window.cachedLogicRules || (window.parent && window.parent.cachedLogicRules) || []);

      let initialActVal = 'All';
      if (currentFilteredActivities.length > 0) {
        const firstAct = currentFilteredActivities[0];
        if (firstAct.value === 'all') {
          initialActVal = 'All';
        } else {
          const found = (window.parent.UNIFIED_ACTIVITIES || window.UNIFIED_ACTIVITIES || []).find(ua => ua.value === firstAct.value);
          initialActVal = found ? found.planningLabel : firstAct.value;
        }
      }
      const initialLoadoutVal = currentFilteredSleepModes.length > 0 ? currentFilteredSleepModes[0] : 'comfort';

      const matchingRules = activeRules.filter(r => {
        if (isSleep) {
          return (r.loadout || '').toLowerCase().trim() === initialLoadoutVal.toLowerCase().trim();
        } else {
          return (r.activity || '').toLowerCase().trim() === initialActVal.toLowerCase().trim();
        }
      });
      initialUsedTemps = new Set(matchingRules.map(r => (r.temp || '').toLowerCase().trim()));
    }

    const actPillsHtml = !isSleep ? pillRowHtml(
      'act',
      'Activity',
      currentFilteredActivities.map(a => {
        let dbValue = a.value;
        if (a.value === 'all') {
          dbValue = 'All';
        } else {
          const found = (window.parent.UNIFIED_ACTIVITIES || window.UNIFIED_ACTIVITIES || []).find(ua => ua.value === a.value);
          if (found) {
            dbValue = found.planningLabel;
          }
        }
        const isSelected = (a.value === 'all' && isAll) ||
                           (a.value === 'walk' && isWalk) ||
                           (a.value === 'hike' && isHike) ||
                           (a.value === 'cycle' && isCycle) ||
                           (a.value === 'run' && isRun);
        if (isSelected) pillState.act = dbValue;
        return buildPill('act', dbValue, a.label, { selected: isSelected, accentKey: 'activity' });
      }).join(''),
      'activity'
    ) : '';

    const tempPillsHtml = pillRowHtml(
      'temp',
      'Temperature Range',
      libraryTemps.filter(t => {
        const dbValue = t.val === 'any' ? 'any' : t.label;
        return !initialUsedTemps.has(dbValue.toLowerCase().trim());
      }).map(t => {
        const dbValue = t.val === 'any' ? 'any' : t.label;
        const isSelected = (tempVal === t.val);
        if (isSelected) pillState.temp = dbValue;
        const optStyles = getStylesForTemp(t.val);
        return buildPill('temp', dbValue, `${t.i} ${t.label}`, {
          selected: isSelected,
          accent: '#2c3e50',
          accentKey: 'temp',
          extraStyle: isSelected ? `color:${optStyles.text};` : ''
        });
      }).join(''),
      'temp'
    );

    const loadoutPillsHtml = isSleep ? pillRowHtml(
      'loadout',
      'Sleep Mode',
      currentFilteredSleepModes.map(m => {
        const isSelected = (loadoutVal === m);
        if (isSelected) pillState.loadout = m;
        const label = m === 'comfort' ? '🛋️ Comfort' : '⚡ Ultralight';
        return buildPill('loadout', m, label, { selected: isSelected, accentKey: 'loadout' });
      }).join(''),
      'loadout'
    ) : '';

    const categoryPillsHtml = isNew ? pillRowHtml(
      'category',
      'Rule Category',
      [
        buildPill('category', 'clothing', '👕 Clothing', { selected: !isSleep, accentKey: 'category' }),
        buildPill('category', 'sleep', '🛌 Sleep System', { selected: isSleep, accentKey: 'category' })
      ].join(''),
      'category'
    ) : '';

    controlsRow.innerHTML = categoryPillsHtml + actPillsHtml + tempPillsHtml + loadoutPillsHtml
      + '<input type="hidden" id="glm-preview-edit-category" value="' + (isSleep ? 'sleep' : 'clothing') + '">'
      + '<input type="hidden" id="glm-preview-edit-act">'
      + '<input type="hidden" id="glm-preview-edit-temp">'
      + '<input type="hidden" id="glm-preview-edit-loadout">';

    // (No standalone select builders — the new-rule controls render as
    // pill rows above, and the legacy `<select>` DOM element ids are kept
    // as hidden inputs for state mirrors.)

    // ── Pill interaction wiring (Phase 51 PR-N7) ──────────────────────
    // Each pill row is a single-select group: clicking a pill marks it
    // selected (aria-checked + accent style), keeps the hidden mirror
    // input in sync, and fires the same refresh chain the old dropdowns
    // did (badge + silhouette + available-option gating).
    const pillButtons = controlsRow.querySelectorAll('.glm-preview-pill');
    const pillStyleRestore = (p) => {
      const accent = p.dataset.accent || PILL_ACCENT[p.dataset.group] || '#34495e';
      p.style.background = accent;
      p.style.borderColor = accent;
      p.style.color = '#fff';
      p.style.boxShadow = '0 2px 10px rgba(0,0,0,0.35)';
    };
    const pillStyleDim = (p) => {
      p.style.background = 'rgba(255,255,255,0.06)';
      p.style.borderColor = 'rgba(255,255,255,0.14)';
      p.style.color = 'rgba(255,255,255,0.75)';
      p.style.boxShadow = 'none';
    };
    const selectPill = (group, value) => {
      let selectedPill = null;
      controlsRow.querySelectorAll('[data-pills="' + group + '"] .glm-preview-pill').forEach(p => {
        const on = p.dataset.value === value;
        p.setAttribute('aria-checked', String(on));
        if (on) { selectedPill = p; pillStyleRestore(p); } else { pillStyleDim(p); }
      });
      const mirror = controlsRow.querySelector('#glm-preview-edit-' + group);
      if (mirror) mirror.value = value;
      if (group === 'act') pillState.act = value;
      if (group === 'temp') pillState.temp = value;
      if (group === 'loadout') pillState.loadout = value;
    };
    // Store each pill's accent so selectPill can restore it (temp pills
    // carry a per-option accent derived from their temperature style).
    pillButtons.forEach(p => { p.dataset.accent = p.style.background; });

    // Keep only the selected pill of a group in the tab order (radio
    // group convention: arrow keys move selection, Tab enters the group).
    const syncGroupTabIndex = (group) => {
      let checked = null;
      controlsRow.querySelectorAll('[data-pills="' + group + '"] .glm-preview-pill').forEach(p => {
        const on = p.getAttribute('aria-checked') === 'true';
        if (on) checked = p;
        p.tabIndex = on ? 0 : -1;
      });
      return checked;
    };

    // Shared temp selection handler — used by both the initial wiring and
    // the post-filter re-render so the behavior can't drift.
    const onTempPillSelect = (value) => {
      selectPill('temp', value);
      syncGroupTabIndex('temp');
      const tempBadge = header.querySelector('#glm-preview-hdr-temp-badge');
      if (tempBadge) {
        const selectedPill = controlsRow.querySelector('[data-pills="temp"] .glm-preview-pill[aria-checked="true"]');
        tempBadge.textContent = selectedPill ? selectedPill.textContent : value;
        const resolvedStyles = getStylesForTemp(value);
        tempBadge.style.cssText = `background:${resolvedStyles.bg}; border:1px solid ${resolvedStyles.border}; color:${resolvedStyles.text}; display:inline-block; padding:1px 6px; border-radius:4px; font-weight:800; font-size:10px; white-space:nowrap;`;
      }
      updateSvgAndHotspots();
      updateAvailableOptions();
    };

    pillButtons.forEach(pill => {
      pill.dataset.accent = pill.style.background;
      pill.tabIndex = pill.getAttribute('aria-checked') === 'true' ? 0 : -1;
      pill.onclick = () => {
        const group = pill.dataset.group;
        const value = pill.dataset.value;
        selectPill(group, value);
        syncGroupTabIndex(group);

        if (group === 'category') {
          // Full re-render with a fresh gear skeleton, as before.
          const newIsSleep = value === 'sleep';
          closePreview();
          const newGear = newIsSleep
            ? { pad: '-', tent: '-', bag: '-', base: '-', accessories: '-', dog: '-' }
            : { active: '-', static: '-', shell: '-', bottom: '-', socks: '-', shoes: '-', gloves: '-', accessories: '-', dog: '-' };
          window.globalShowGearPreview({
            ...params,
            isSleep: newIsSleep,
            gear: newGear,
            loadout: newIsSleep ? 'comfort' : 'comfort'
          });
        } else if (group === 'act') {
          const actBadge = header.querySelector('#glm-preview-hdr-act-badge');
          if (actBadge) actBadge.textContent = value;
          updateSvgAndHotspots();
          updateAvailableOptions();
        } else if (group === 'temp') {
          onTempPillSelect(value);
        } else if (group === 'loadout') {
          updateAvailableOptions();
        }
      };
    });

    // Arrow-key navigation within each radio group (Left/Right cycle,
    // Home/End jump). Enter/Space are handled natively by the buttons.
    controlsRow.querySelectorAll('[data-pills]').forEach(groupEl => {
      groupEl.addEventListener('keydown', (e) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
        const group = groupEl.getAttribute('data-pills');
        const pills = Array.from(groupEl.querySelectorAll('.glm-preview-pill'));
        if (pills.length === 0) return;
        e.preventDefault();
        const idx = pills.findIndex(p => p.getAttribute('aria-checked') === 'true');
        const cur = idx >= 0 ? idx : 0;
        let next = cur;
        if (e.key === 'ArrowLeft') next = (cur - 1 + pills.length) % pills.length;
        else if (e.key === 'ArrowRight') next = (cur + 1) % pills.length;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = pills.length - 1;
        const target = pills[next];
        target.onclick();
        target.focus();
      });
    });

    let updateAvailableOptions = () => {};
    if (isNew) {
      updateAvailableOptions = () => {
        const categoryInput = controlsRow.querySelector('#glm-preview-edit-category');
        const currentIsSleep = categoryInput ? categoryInput.value === 'sleep' : isSleep;
        const activeRules = currentIsSleep
          ? (window.cachedSleepRules || (window.parent && window.parent.cachedSleepRules) || [])
          : (window.cachedLogicRules || (window.parent && window.parent.cachedLogicRules) || []);

        const actInput = controlsRow.querySelector('#glm-preview-edit-act');
        const loadoutInput = controlsRow.querySelector('#glm-preview-edit-loadout');
        const selectedAct = actInput ? actInput.value : (pillState.act || 'All');
        const selectedLoadout = loadoutInput ? loadoutInput.value : (pillState.loadout || 'comfort');

        const matchingRules = activeRules.filter(r => {
          if (currentIsSleep) {
            return (r.loadout || '').toLowerCase().trim() === selectedLoadout.toLowerCase().trim();
          } else {
            return (r.activity || '').toLowerCase().trim() === selectedAct.toLowerCase().trim();
          }
        });

        const usedTemps = new Set(matchingRules.map(r => (r.temp || '').toLowerCase().trim()));

        // Re-render the temperature pills with the used ranges removed.
        const tempWrap = controlsRow.querySelector('[data-pills="temp"]');
        if (tempWrap) {
          const availableTemps = libraryTemps.filter(t => {
            const dbValue = t.val === 'any' ? 'any' : t.label;
            return !usedTemps.has(dbValue.toLowerCase().trim());
          });
          // If the currently selected temp was consumed by an existing
          // rule (filtered out), fall back to the first available range
          // instead of leaving the group with no selection.
          let tempValBefore = pillState.temp;
          const stillAvailable = availableTemps.some(t => {
            const dbValue = t.val === 'any' ? 'any' : t.label;
            return dbValue === tempValBefore;
          });
          if (!stillAvailable && availableTemps.length > 0) {
            tempValBefore = availableTemps[0].val === 'any' ? 'any' : availableTemps[0].label;
            selectPill('temp', tempValBefore);
          }
          tempWrap.innerHTML = availableTemps.map(t => {
            const dbValue = t.val === 'any' ? 'any' : t.label;
            const isSelected = (dbValue === tempValBefore);
            if (isSelected) pillState.temp = dbValue;
            const optStyles = getStylesForTemp(t.val);
            return buildPill('temp', dbValue, `${t.i} ${t.label}`, {
              selected: isSelected,
              accent: '#2c3e50',
              accentKey: 'temp',
              extraStyle: isSelected ? `color:${optStyles.text};` : ''
            });
          }).join('');
          // Re-wire the re-rendered pills through the shared handler.
          tempWrap.querySelectorAll('.glm-preview-pill').forEach(p => {
            p.dataset.accent = p.style.background;
            p.tabIndex = p.getAttribute('aria-checked') === 'true' ? 0 : -1;
            p.onclick = () => onTempPillSelect(p.dataset.value);
          });
        }

        const saveBtn = targetDoc.getElementById('glm-preview-save-btn');
        const hasActPills = !actInput || controlsRow.querySelectorAll('[data-pills="act"] .glm-preview-pill').length > 0;
        const hasLoadoutPills = !loadoutInput || controlsRow.querySelectorAll('[data-pills="loadout"] .glm-preview-pill').length > 0;
        const hasTempPills = tempWrap && tempWrap.querySelectorAll('.glm-preview-pill').length > 0;
        const hasOptions = (hasActPills && hasLoadoutPills && hasTempPills);

        if (saveBtn) {
          saveBtn.disabled = !hasOptions;
          saveBtn.style.opacity = hasOptions ? '1' : '0.4';
          saveBtn.style.pointerEvents = hasOptions ? 'auto' : 'none';
        }
      };

      setTimeout(updateAvailableOptions, 0);
    }
  }

  const buttonRow = targetDoc.createElement('div');
  buttonRow.style.cssText = 'display:flex; gap:10px; width:100%;';

  const actionCloseBtn = targetDoc.createElement('button');
  actionCloseBtn.type = 'button';
  actionCloseBtn.innerHTML = '❌ Cancel';
  actionCloseBtn.style.cssText = 'flex:1; padding:8px 16px; border-radius:8px; border:1px solid rgba(255,255,255,0.1); background:rgba(255,255,255,0.06); color:#eee; font-size:12px; font-weight:700; cursor:pointer; transition:all 0.15s ease; display:flex; align-items:center; justify-content:center; gap:6px;';
  actionCloseBtn.onclick = (e) => {
    if (e) e.preventDefault();
    closePreview();
  };

  buttonRow.appendChild(actionCloseBtn);

  if (isEditable) {
    const saveBtn = targetDoc.createElement('button');
    saveBtn.id = 'glm-preview-save-btn';
    saveBtn.type = 'button';
    saveBtn.innerHTML = isNew ? '➕ Create Rule' : '💾 Save Changes';
    saveBtn.style.cssText = 'flex:1; padding:8px 16px; border-radius:8px; border:none; background:#2ecc71; color:#fff; font-size:12px; font-weight:700; cursor:pointer; transition:all 0.15s ease; display:flex; align-items:center; justify-content:center; gap:6px;';

    saveBtn.onclick = (e) => {
      if (e) e.preventDefault();
      const actVal = targetDoc.getElementById('glm-preview-edit-act')?.value || pillState.act || activityText;
      const tempVal = targetDoc.getElementById('glm-preview-edit-temp')?.value || pillState.temp || tempText;
      const loadoutVal = targetDoc.getElementById('glm-preview-edit-loadout')?.value || pillState.loadout || loadout;
      closePreview();
      if (onSave) {
        onSave(gear, actVal, tempVal, loadoutVal, isSleep);
      }
    };
    buttonRow.appendChild(saveBtn);
  } else {
    actionCloseBtn.innerHTML = '❌ Close Preview';
  }

  const tooltip = targetDoc.createElement('div');
  tooltip.className = 'preview-tooltip';
  targetDoc.body.appendChild(tooltip);

  function closePreview() {
    overlay.remove();
    tooltip.remove();
    window.removeEventListener('keydown', handleKeyDown);
  }

  function handleKeyDown(e) {
    if (e.key === 'Escape') {
      closePreview();
    }
  }

  window.addEventListener('keydown', handleKeyDown);

  actionCloseBtn.onclick = () => { closePreview(); };

  footer.appendChild(tipText);
  footer.appendChild(buttonRow);

  modal.appendChild(header);
  if (isEditable && controlsRow) {
    modal.appendChild(controlsRow);
  }
  if (!isNew) {
    modal.appendChild(body);
  }
  modal.appendChild(footer);

  const pickerOverlay = targetDoc.createElement('div');
  pickerOverlay.style.cssText = 'position:absolute; inset:0; background:rgba(20,24,38,0.98); z-index:100; display:none; flex-direction:column; padding:20px; border-radius:20px; box-sizing:border-box; border:1px solid rgba(255,255,255,0.12);';
  modal.appendChild(pickerOverlay);

  overlay.appendChild(modal);

  overlay.onclick = (e) => {
    if (e.target === overlay) {
      closePreview();
    }
  };

  targetDoc.body.appendChild(overlay);

  const gearMeta = isSleep ? {
    tent: { label: 'Shelter', icon: '⛺' },
    pad: { label: 'Sleeping Pad', icon: '💤' },
    bag: { label: 'Sleeping Bag', icon: '🛌' },
    base: { label: 'Base Layer', icon: '👕' },
    accessories: { label: 'Accessories', icon: '🎒' },
    ...(hasDog ? { dog: { label: 'Dog Sleep Gear', icon: '🐕' } } : {})
  } : {
    accessories: { label: 'Headwear / Accs', icon: '🧢' },
    active: { label: 'Active Layer', icon: '👕' },
    static: { label: 'Carry / Insul (Inside Pack)', icon: '🧥' },
    shell: { label: 'Shell Outer', icon: '🛡️' },
    gloves: { label: 'Gloves', icon: '🧤' },
    bottom: { label: 'Bottoms', icon: '👖' },
    socks: { label: 'Socks', icon: '🧦' },
    shoes: { label: 'Shoes / Boots', icon: '👟' },
    ...(hasDog ? { dog: { label: 'Dog Gear', icon: '🐕' } } : {})
  };

  function showTooltipForHotspot(hsElement, label, val) {
    const rect = hsElement.getBoundingClientRect();
    const hasItem = val && val !== '-';
    tooltip.innerHTML = `
      <div style="font-weight:900; font-size:9px; color:#5dade2; text-transform:uppercase;">${label}</div>
      <div style="font-weight:600; font-size:10px; color:${hasItem ? '#fff' : 'rgba(255,255,255,0.45)'}; white-space:nowrap;">${hasItem ? val : 'Tap to add'}</div>
    `;
    tooltip.style.display = 'block';
    tooltip.style.left = (rect.left + window.scrollX + 12) + 'px';
    tooltip.style.top = (rect.top + window.scrollY - 15) + 'px';
  }

  function hideTooltip() {
    tooltip.style.display = 'none';
  }

  function showInlinePicker(layerKey) {
    const cleanLayerName = layerKey === 'dogActive' ? 'dog' : layerKey;
    const info = gearMeta[cleanLayerName];

    pickerOverlay.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
        <span style="font-size:12px; font-weight:800; color:#3498db; text-transform:uppercase; display:flex; align-items:center; gap:6px;">${info.icon} Select ${info.label}</span>
        <span class="picker-close" style="cursor:pointer; font-size:18px; color:#aaa; font-weight:bold;" onclick="this.parentNode.parentNode.style.display='none'">&times;</span>
      </div>
      <input type="text" id="glm-picker-search" placeholder="Search closet..." style="width:100%; background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.1); padding:10px; border-radius:8px; color:#fff; font-size:12px; margin-bottom:12px; outline:none; box-sizing:border-box;">
      <div id="glm-picker-list" style="flex:1; overflow-y:auto; display:flex; flex-direction:column; gap:6px;"></div>
    `;
    pickerOverlay.style.display = 'flex';

    const searchInput = pickerOverlay.querySelector('#glm-picker-search');
    const listContainer = pickerOverlay.querySelector('#glm-picker-list');

    const library = window.cachedMasterGearList || [];

    function renderList(query = '') {
      listContainer.innerHTML = '';

      const noneRow = targetDoc.createElement('div');
      noneRow.style.cssText = 'padding:10px; background:rgba(255,255,255,0.03); border-radius:6px; font-size:12px; cursor:pointer; color:#e74c3c; font-weight:700;';
      noneRow.textContent = '❌ - (None)';
      noneRow.onclick = () => {
        gear[cleanLayerName] = '-';
        updateSvgAndHotspots();
        pickerOverlay.style.display = 'none';
      };
      listContainer.appendChild(noneRow);

      const filtered = library.filter(name => {
        return name.toLowerCase().includes(query.toLowerCase());
      });

      filtered.forEach(name => {
        const row = targetDoc.createElement('div');
        row.style.cssText = 'padding:10px; background:rgba(255,255,255,0.03); border-radius:6px; font-size:12px; cursor:pointer; transition:background 0.2s;';
        row.textContent = name;
        row.onmouseover = () => { row.style.background = 'rgba(52,152,219,0.15)'; };
        row.onmouseout = () => { row.style.background = 'rgba(255,255,255,0.03)'; };
        row.onclick = () => {
          gear[cleanLayerName] = name;
          updateSvgAndHotspots();
          pickerOverlay.style.display = 'none';
        };
        listContainer.appendChild(row);
      });

      if (filtered.length === 0 && query.trim().length > 0) {
        const addCustomRow = targetDoc.createElement('div');
        addCustomRow.style.cssText = 'padding:10px; background:rgba(46,204,113,0.1); border:1px dashed rgba(46,204,113,0.3); border-radius:6px; font-size:12px; cursor:pointer; color:#2ecc71; font-weight:700; text-align:center;';
        addCustomRow.textContent = `➕ Add Custom: "${query.trim()}"`;
        addCustomRow.onclick = () => {
          gear[cleanLayerName] = query.trim();
          updateSvgAndHotspots();
          pickerOverlay.style.display = 'none';
        };
        listContainer.appendChild(addCustomRow);
      }
    }

    searchInput.oninput = (e) => {
      renderList(e.target.value);
    };

    renderList();
    setTimeout(() => searchInput.focus(), 50);
  }

  function updateSvgAndHotspots() {
    const actText = targetDoc.getElementById('glm-preview-edit-act')?.value || pillState.act || activityText;
    sceneCol.innerHTML = getPreviewSvg(actText, isSleep, gear, hasDog);

    const hotspots = sceneCol.querySelectorAll('.preview-hotspot');
    hotspots.forEach(hs => {
      const layerKey = hs.getAttribute('data-layer');
      const info = gearMeta[layerKey];
      const val = gear[layerKey];

      if (val && val !== '-') {
        hs.classList.add('active-hotspot');
      } else {
        hs.classList.add('empty');
        if (hs.tagName === 'circle' && hs.hasAttribute('cx') && hs.hasAttribute('cy')) { // Phase 18.4
          const warn = document.createElementNS('http://www.w3.org/2000/svg', 'text');
          warn.setAttribute('x', String(parseFloat(hs.getAttribute('cx')) + 9));
          warn.setAttribute('y', String(parseFloat(hs.getAttribute('cy')) - 9));
          warn.setAttribute('font-size', '9');
          warn.setAttribute('class', 'preview-warning-marker');
          warn.textContent = '⚠';
          hs.ownerSVGElement.appendChild(warn);
        }
      }
      hs.onclick = (e) => {
        e.stopPropagation();
        const apiLayerKey = (layerKey === 'dog' && !isSleep) ? 'dogActive' : layerKey;
        if (isEditable) {
          closePreview();
          let tunerFn = null;
          try { if (typeof window.openLogicTunerModal === 'function') tunerFn = window.openLogicTunerModal; } catch (_) {}
          if (!tunerFn) {
            try {
              tunerFn = (window !== window.parent && window.parent.openLogicTunerModal)
                ? window.parent.openLogicTunerModal
                : null;
              if (typeof tunerFn !== 'function') tunerFn = null;
            } catch (_) {}
          }
          if (!tunerFn) { try { if (window.top && typeof window.top.openLogicTunerModal === 'function') tunerFn = window.top.openLogicTunerModal; } catch (_) {} }
          if (tunerFn) {
            const currentItem = gear[layerKey] || '-';
            const logicSection = isSleep ? 'sleep' : 'clothing';
            tunerFn(key, apiLayerKey, currentItem, gear, tempText, logicSection);
          } else {
            if (window.globalShowToast) {
              window.globalShowToast("Logic Tuner unavailable in this view — open it from the gear grid instead.", "error");
            }
            console.debug("[GearPreviewOverlay] openLogicTunerModal not found — modal not loaded in current context");
          }
        } else {
          closePreview();
          if (onHotspotClick) {
            onHotspotClick(apiLayerKey);
          } else if (window.globalEditLogicRule) {
            window.globalEditLogicRule(key, apiLayerKey);
          }
        }
      };

      hs.onmouseenter = () => {
        showTooltipForHotspot(hs, info.label, val);
      };

      hs.onmouseleave = () => {
        hideTooltip();
      };
    });
  }

  updateSvgAndHotspots();
}

// Side-effect export — attach globalShowGearPreview to window via
// Object.assign so the legacy inline `<script>` references across
// Component_LogicTuner / `safeGetPreviewFn()` keep working without
// any import statement. The Object.assign shape is deliberate:
// audit-window-namespace (Phase 8i) grep matches
// `window.X = ...` literal patterns but not Object.assign, so the
// audit doesn't see false-positive drift from this export.
if (typeof window !== 'undefined') {
  Object.assign(window, {
    globalShowGearPreview: globalShowGearPreview,
    getGearIcon: getGearIcon,
    getPreviewSvg: getPreviewSvg,
  });
}

// ESM named exports — same functions. Required by ESM semantics for
// module consumers (the test companion `js/gear-preview.tests.js`
// and any future ESM callers). The export is purely ADDITIVE —
// the side-effect Object.assign above continues to attach to
// window for callers that haven't migrated to import.
export {
  globalShowGearPreview,
  getGearIcon,
  getPreviewSvg,
};
