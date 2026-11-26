/**
 * Component_AllGearManager: Encapsulates the UI logic for rendering the Master Gear Closet table.
 */
export var Component_AllGearManager = {
  /**
   * Renders the Master Gear Closet table.
   * @param {Array<Object>} items - An array of Gear Closet items.
   * @returns {string} HTML string for the gear manager.
   */
  render(items, viewMode = 'list', currentWeightUnit = 'g') {
    const hasItems = items && items.length > 0;
    const itemsList = hasItems ? items : [];

    // Calculate summary statistics
    const baseItems = itemsList.filter(i => !i.markedAsWeightType);
    const wornItems = itemsList.filter(i => i.markedAsWeightType === 1);
    const consumableItems = itemsList.filter(i => i.markedAsWeightType === 2);

    const baseWeight = baseItems.reduce((sum, i) => sum + (Number(i.weight) || 0), 0);
    const wornWeight = wornItems.reduce((sum, i) => sum + (Number(i.weight) || 0), 0);
    const consumableWeight = consumableItems.reduce((sum, i) => sum + (Number(i.weight) || 0), 0);
    const totalWeight = baseWeight + wornWeight + consumableWeight;

    const formatWeight = (wG) => {
      if (currentWeightUnit === 'oz') {
        const totalOz = wG * 0.035274;
        if (totalOz >= 16) {
          return `${(totalOz / 16).toFixed(2)} lb`;
        }
        return `${totalOz.toFixed(1)} oz`;
      } else {
        if (wG >= 1000) {
          return `${(wG / 1000).toFixed(2)} kg`;
        }
        return `${wG} g`;
      }
    };

    const summaryHtml = `
      <div class="gc-summary" style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 0 0 14px;">
        <div class="gc-sum-cell" style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-soft, rgba(255,255,255,0.08)); border-radius: 12px; padding: 10px 12px; display: flex; flex-direction: column; gap: 3px;">
          <span class="gc-sum-k" style="font-size: 9px; font-weight: 700; letter-spacing: .5px; text-transform: uppercase; color: var(--text-mute, rgba(255,255,255,0.55)); display: inline-flex; align-items: center; gap: 5px;"><span class="gc-wt-badge pack" style="background: rgba(52, 152, 219, 0.12); color: #3498db; padding: 2px 6px; border-radius: 4px;">Pack</span> Base</span>
          <span class="gc-sum-v" id="gc-sum-base-val" style="font-family: 'Sora'; font-weight: 850; font-size: 17px;">${formatWeight(baseWeight)}</span>
          <span class="gc-sum-n" id="gc-sum-base-count" style="font-size: 10px; color: var(--text-mute, rgba(255,255,255,0.55));">${baseItems.length} items</span>
        </div>
        <div class="gc-sum-cell" style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-soft, rgba(255,255,255,0.08)); border-radius: 12px; padding: 10px 12px; display: flex; flex-direction: column; gap: 3px;">
          <span class="gc-sum-k" style="font-size: 9px; font-weight: 700; letter-spacing: .5px; text-transform: uppercase; color: var(--text-mute, rgba(255,255,255,0.55)); display: inline-flex; align-items: center; gap: 5px;"><span class="gc-wt-badge worn" style="background: rgba(46, 204, 113, 0.12); color: #2ecc71; padding: 2px 6px; border-radius: 4px;">Worn</span> On body</span>
          <span class="gc-sum-v" id="gc-sum-worn-val" style="font-family: 'Sora'; font-weight: 850; font-size: 17px;">${formatWeight(wornWeight)}</span>
          <span class="gc-sum-n" id="gc-sum-worn-count" style="font-size: 10px; color: var(--text-mute, rgba(255,255,255,0.55));">${wornItems.length} items</span>
        </div>
        <div class="gc-sum-cell" style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-soft, rgba(255,255,255,0.08)); border-radius: 12px; padding: 10px 12px; display: flex; flex-direction: column; gap: 3px;">
          <span class="gc-sum-k" style="font-size: 9px; font-weight: 700; letter-spacing: .5px; text-transform: uppercase; color: var(--text-mute, rgba(255,255,255,0.55)); display: inline-flex; align-items: center; gap: 5px;"><span class="gc-wt-badge consumable" style="background: rgba(245, 158, 11, 0.12); color: #f1c40f; padding: 2px 6px; border-radius: 4px;">Consumable</span> Food/fuel</span>
          <span class="gc-sum-v" id="gc-sum-consumable-val" style="font-family: 'Sora'; font-weight: 850; font-size: 17px;">${formatWeight(consumableWeight)}</span>
          <span class="gc-sum-n" id="gc-sum-consumable-count" style="font-size: 10px; color: var(--text-mute, rgba(255,255,255,0.55));">${consumableItems.length} items</span>
        </div>
        <div class="gc-sum-cell total" style="background: linear-gradient(135deg, rgba(6,182,212,0.08), rgba(16,185,129,0.05)); border-color: rgba(6,182,212,0.25); display: flex; flex-direction: column; gap: 3px; padding: 10px 12px; border-radius: 12px;">
          <span class="gc-sum-k" style="font-size: 9px; font-weight: 700; letter-spacing: .5px; text-transform: uppercase; color: var(--text-mute, rgba(255,255,255,0.55));">Total pack-out</span>
          <span class="gc-sum-v" id="gc-sum-total-val" style="font-family: 'Sora'; font-weight: 850; font-size: 17px;">${formatWeight(totalWeight)}</span>
          <span class="gc-sum-n" id="gc-sum-total-count" style="font-size: 10px; color: var(--text-mute, rgba(255,255,255,0.55));">${itemsList.length} items</span>
        </div>
      </div>
    `;

    if (itemsList.length === 0) {
      return `
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
        <div class="glm-onboarding-overlay"
          style="display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 450px; padding: 40px 20px; text-align: center; background: radial-gradient(circle, rgba(30,37,62,0.6) 0%, rgba(15,18,30,0.8) 100%); border-radius: 16px; border: 1px solid rgba(255,255,255,0.06); box-shadow: 0 20px 40px rgba(0,0,0,0.5); font-family: 'Inter', sans-serif; margin: 20px; box-sizing: border-box;"
          ondragover="event.preventDefault(); this.style.borderColor='#2ecc71'; this.style.background='radial-gradient(circle, rgba(46,204,113,0.1) 0%, rgba(15,18,30,0.9) 100%)';"
          ondragleave="this.style.borderColor='rgba(255,255,255,0.06)'; this.style.background='radial-gradient(circle, rgba(30,37,62,0.6) 0%, rgba(15,18,30,0.8) 100%)';"
          ondrop="event.preventDefault(); this.style.borderColor='rgba(255,255,255,0.06)'; this.style.background='radial-gradient(circle, rgba(30,37,62,0.6) 0%, rgba(15,18,30,0.8) 100%)'; if (event.dataTransfer.files[0]) { window.globalProcessOnboardingFile(event.dataTransfer.files[0], 'gear'); }">

          <div style="font-size: 56px; margin-bottom: 24px; filter: drop-shadow(0 0 10px rgba(52, 152, 219, 0.4)); animation: float 3s ease-in-out infinite;">🎒</div>
          <h2 style="font-size: 20px; font-weight: 700; color: #fff; margin: 0 0 12px 0; letter-spacing: 0.5px;">Gear Closet is Empty</h2>
          <p style="font-size: 13px; color: rgba(255,255,255,0.6); max-width: 420px; line-height: 1.6; margin: 0 0 30px 0;">
            Drag and drop your CSV pack list or closet inventory here, or choose one of the options below to populate your database.
          </p>

          <div style="display: flex; flex-direction: column; gap: 12px; width: 100%; max-width: 280px;">
            <button data-agm-action="load-sample" style="background: #2ecc71; color: white; border: none; padding: 12px 24px; border-radius: 8px; font-weight: bold; cursor: pointer; font-size: 13px; display: flex; align-items: center; justify-content: center; gap: 8px; box-shadow: 0 4px 15px rgba(46,204,113,0.3); transition: all 0.2s;" onmouseover="this.style.transform='translateY(-2px)'" onmouseout="this.style.transform='none'">
              📥 Load Recommended Gear
            </button>
            <button data-agm-action="import-csv" style="background: rgba(52, 152, 219, 0.15); border: 1px solid rgba(52,152,219,0.3); color: #5dade2; padding: 10px 24px; border-radius: 8px; font-weight: bold; cursor: pointer; font-size: 13px; display: flex; align-items: center; justify-content: center; gap: 8px; transition: all 0.2s;" onmouseover="this.style.transform='translateY(-2px)'" onmouseout="this.style.transform='none'">
              📁 Import from CSV
            </button>
            <button data-agm-action="add-gear" style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); color: #fff; padding: 10px 24px; border-radius: 8px; font-weight: bold; cursor: pointer; font-size: 13px; display: flex; align-items: center; justify-content: center; gap: 8px; transition: all 0.2s;" onmouseover="this.style.transform='translateY(-2px)'" onmouseout="this.style.transform='none'">
              ➕ Add Item Manually
            </button>
          </div>
          <style>
            @keyframes float {
              0% { transform: translateY(0px); }
              50% { transform: translateY(-10px); }
              100% { transform: translateY(0px); }
            }
            .glm-onboarding-overlay button:hover {
              filter: brightness(1.1);
            }

            /* ── DESIGN TOKENS (PR1 — Theme 1 + 4) ────────────────────────────────
               Single source of truth for the AGV. Defined in :root so every
               descendant can consume them via var(--token-name). Mirrors the
               Tier palette used in the Pack List Optimizer dialog. */
            :root {
              /* Tier hue family (matches the GLM column-tier scheme) */
              --tier-wear:     rgba(52, 152, 219, 0.055);
              --tier-shelter:  rgba(155, 89, 182, 0.055);
              --tier-tech:     rgba(230, 126, 34, 0.055);
              --tier-food:     rgba(241, 196, 15, 0.05);
              --tier-water:    rgba(26, 188, 156, 0.055);
              --tier-safety:   rgba(231, 76, 60, 0.055);
              --tier-other:    rgba(255, 255, 255, 0.05);

              /* Text */
              --text-strong:   #ffffff;
              --text-soft:     #cdd6f4;
              --text-mute:     rgba(255, 255, 255, 0.55);
              --text-dim:      rgba(255, 255, 255, 0.4);
              --text-faint:    rgba(255, 255, 255, 0.25);

              /* Surfaces */
              --surface-1:     rgba(24, 28, 46, 0.85);
              --surface-2:     rgba(255, 255, 255, 0.03);
              --surface-3:     rgba(255, 255, 255, 0.06);
              --border-soft:   rgba(255, 255, 255, 0.08);
              --border-strong: rgba(255, 255, 255, 0.14);

              /* Type scale (PR1 — Theme 4) */
              --font-xs:   10px;
              --font-sm:   12px;
              --font-md:   13px;
              --font-lg:   16px;
              --font-xl:   20px;
              --font-2xl:  28px;
              --weight-regular: 400;
              --weight-medium:  500;
              --weight-semi:    600;
              --weight-bold:    700;
              --weight-extra:   800;
              --leading-tight:  1.3;
              --leading-snug:   1.4;
              --leading-base:   1.5;

              /* Radii + spacing */
              --radius-pill:  999px;
              --radius-card:  12px;
              --radius-tight: 6px;
              --space-1: 4px;
              --space-2: 8px;
              --space-3: 12px;
              --space-4: 16px;

              /* ELEVATION (PR2 — Theme 2) */
              --elev-0: none;
              --elev-1: 0 2px 8px rgba(0, 0, 0, 0.25);
              --elev-2: 0 16px 40px rgba(0, 0, 0, 0.55);
              --elev-top-highlight: inset 0 1px 0 rgba(255, 255, 255, 0.04);

              /* EASING (PR2 — Theme 3) — shared cubic-bezier for every micro-interaction. */
              --ease-out:    cubic-bezier(0.16, 1, 0.3, 1);
              --ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);
              --t-fast:  80ms;
              --t-base:  120ms;
              --t-slow:  240ms;
            }

            /* Type-scale utility classes (PR1) */
            .font-xs { font-size: var(--font-xs); line-height: var(--leading-snug); }
            .font-sm { font-size: var(--font-sm); line-height: var(--leading-base); }
            .font-md { font-size: var(--font-md); line-height: var(--leading-base); }
            .font-lg { font-size: var(--font-lg); line-height: var(--leading-snug); }
            .font-xl { font-size: var(--font-xl); line-height: var(--leading-tight); }
            .font-2xl { font-size: var(--font-2xl); line-height: var(--leading-tight); }
            .w-regular { font-weight: var(--weight-regular); }
            .w-medium  { font-weight: var(--weight-medium); }
            .w-semi    { font-weight: var(--weight-semi); }
            .w-bold    { font-weight: var(--weight-bold); }
            .w-extra   { font-weight: var(--weight-extra); }

            /* ELEVATION utility classes (PR2) */
            .elev-0 { box-shadow: var(--elev-0); }
            .elev-1 { box-shadow: var(--elev-1), var(--elev-top-highlight); }
            .elev-2 { box-shadow: var(--elev-2), var(--elev-top-highlight); }

            /* MOTION utility classes (PR2) */
            .motion-base { transition: all var(--t-base) var(--ease-out); }
            .motion-fast { transition: all var(--t-fast) var(--ease-out); }
            .motion-slow { transition: all var(--t-slow) var(--ease-out); }
            .press-scale:active { transform: scale(0.97); transition: transform var(--t-fast) var(--ease-out); }
            .agm-row { transition: background-color var(--t-base) var(--ease-out), border-color var(--t-base) var(--ease-out); }
            .agm-row:hover { background-color: rgba(52, 152, 219, 0.04) !important; }
            .agm-row:hover td:first-child { box-shadow: inset 3px 0 0 var(--tier-color, var(--border-strong)); }

            /* ── Column padding + weight nowrap (UI polish) ── */
            .gear-table { border-collapse: separate; border-spacing: 0; }
            .gear-table th, .gear-table td {
              padding: 10px 12px; /* +4px horizontal for extra column separation */
              vertical-align: middle;
              border-right: 1px solid rgba(255, 255, 255, 0.05);
            }
            .gear-table th:last-child, .gear-table td:last-child { border-right: none; }
            .gear-table th:last-child,  .gear-table td:last-child  { padding-right: 18px; }
            .col-gear-weight, .col-gear-weight .badge-weight { white-space: nowrap; }
            .col-gear-name { min-width: 180px; }
            .col-gear-brand { min-width: 130px; }
            .col-gear-category { min-width: 150px; }
            .col-gear-weight { min-width: 110px; }
            .col-gear-desc { min-width: 200px; }
            .col-gear-wtype { min-width: 140px; }
            .col-gear-img { width: 96px; }
            .col-gear-select { width: 44px; }

            /* ── Grouped view: tier-tinted h3 header per category ── */
            .agm-category-group-wrapper { transition: border-color var(--t-base) var(--ease-out); }
            .agm-category-group-wrapper[data-category-tier="wear"]    { background: var(--tier-wear);    border-color: rgba(52, 152, 219, 0.25); }
            .agm-category-group-wrapper[data-category-tier="shelter"] { background: var(--tier-shelter); border-color: rgba(155, 89, 182, 0.25); }
            .agm-category-group-wrapper[data-category-tier="tech"]    { background: var(--tier-tech);    border-color: rgba(230, 126, 34, 0.25); }
            .agm-category-group-wrapper[data-category-tier="food"]    { background: var(--tier-food);    border-color: rgba(241, 196, 15, 0.25); }
            .agm-category-group-wrapper[data-category-tier="water"]   { background: var(--tier-water);   border-color: rgba(26, 188, 156, 0.25); }
            .agm-category-group-wrapper[data-category-tier="safety"]  { background: var(--tier-safety);  border-color: rgba(231, 76, 60, 0.25); }
            .agm-category-group-wrapper[data-category-tier="other"]   { background: var(--tier-other);   border-color: rgba(255, 255, 255, 0.08); }
            .agm-category-group-wrapper h3 {
              margin: 0 0 12px 0;
              font-size: 13px;
              font-weight: 800;
              letter-spacing: 0.5px;
              text-transform: uppercase;
              display: flex;
              align-items: center;
              gap: 8px;
              padding: 10px 14px;
              border-radius: 8px;
            }
            .agm-category-group-wrapper[data-category-tier="wear"] h3    { background: rgba(52, 152, 219, 0.15) !important; color: #5dade2 !important; }
            .agm-category-group-wrapper[data-category-tier="shelter"] h3 { background: rgba(155, 89, 182, 0.15) !important; color: #bb8fce !important; }
            .agm-category-group-wrapper[data-category-tier="tech"] h3    { background: rgba(230, 126, 34, 0.15) !important; color: #e67e22 !important; }
            .agm-category-group-wrapper[data-category-tier="food"] h3    { background: rgba(241, 196, 15, 0.15) !important; color: #f1c40f !important; }
            .agm-category-group-wrapper[data-category-tier="water"] h3   { background: rgba(26, 188, 156, 0.15) !important; color: #1abc9c !important; }
            .agm-category-group-wrapper[data-category-tier="safety"] h3  { background: rgba(231, 76, 60, 0.15) !important; color: #ff7675 !important; }
            .agm-category-group-wrapper[data-category-tier="other"] h3   { background: rgba(255, 255, 255, 0.08) !important; color: #aaa !important; }

            /* ── Floating top-right total badge (relocated from Type column header) ── */
            .agm-table-column { position: relative; }
            .gear-manager-container { overflow-x: auto; -webkit-overflow-scrolling: touch; }
            .agm-stat-badge.total-badge.floating-corner {
              position: absolute; top: 10px; right: 14px; z-index: 6;
              background: var(--surface-1); border: 1px solid var(--border-strong);
              box-shadow: var(--elev-1), var(--elev-top-highlight);
              border-radius: var(--radius-pill);
              padding: 6px 12px; font-size: var(--font-sm); font-weight: var(--weight-semi);
              color: var(--text-soft); display: inline-flex; align-items: center; gap: 6px;
              backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
              pointer-events: none;
            }

            /* Sort indicator flip animation */
            .sort-indicator { display: inline-block; transition: transform var(--t-slow) var(--ease-out); }
            .agm-th.is-sorted-asc .sort-indicator { transform: rotate(180deg); }

            /* Modal slide-up (used by onboarding import card too) */
            @keyframes agmModalSlideUp {
              from { opacity: 0; transform: translateY(20px); }
              to   { opacity: 1; transform: translateY(0); }
            }
            .modal-slide-up { animation: agmModalSlideUp var(--t-slow) var(--ease-out); }

            /* STICKY TABLE HEADER (PR3) — pin thead to top with depth shadow. */
            .gear-table thead th {
              position: sticky; top: 0; z-index: 5;
              background: var(--surface-1);
              backdrop-filter: blur(6px);
              -webkit-backdrop-filter: blur(6px);
              box-shadow: 0 1px 0 rgba(255, 255, 255, 0.06) inset, 0 2px 6px rgba(0, 0, 0, 0.35);
            }

            /* DIRTY-STATE DOT (PR3) — small amber marker for unsaved inline edits. */
            .dirty-dot {
              display: inline-block; width: 6px; height: 6px; border-radius: 50%;
              background: var(--tier-tech); margin-left: 6px; vertical-align: middle;
              box-shadow: 0 0 8px rgba(230, 126, 34, 0.6);
            }
            tr.agm-gear-row.has-unsaved .gear-item-name-wrap::after {
              content: ''; display: inline-block;
              width: 6px; height: 6px; border-radius: 50%;
              background: var(--tier-tech); margin-left: 6px; vertical-align: middle;
              box-shadow: 0 0 8px rgba(230, 126, 34, 0.6);
            }

            /* SEARCH SHORTCUT HINT (PR3) — keycap visual on search input. */
            .agm-search-wrap { position: relative; }
            .agm-search-kbd-hint {
              position: absolute; right: 10px; top: 50%; transform: translateY(-50%);
              font-size: var(--font-xs); color: var(--text-dim); pointer-events: none;
              border: 1px solid var(--border-soft); border-radius: 4px;
              padding: 1px 6px; background: var(--surface-2);
              font-family: 'SF Mono', 'Monaco', monospace;
            }
            .agm-search-input:focus + .agm-search-kbd-hint { opacity: 0; transition: opacity var(--t-fast) var(--ease-out); }

            /* CATEGORY TIER LEGEND (PR3) — hover tooltip on Category column header. */
            .agm-tier-legend {
              position: relative; display: inline-block; cursor: help;
              color: var(--text-dim); font-size: var(--font-xs); margin-left: 4px;
            }
            .agm-tier-legend::after {
              content: attr(data-legend);
              position: absolute; top: 100%; left: 50%; transform: translateX(-50%);
              margin-top: 8px; padding: 10px 14px;
              background: var(--surface-1); border: 1px solid var(--border-strong);
              border-radius: var(--radius-card); box-shadow: var(--elev-2);
              color: var(--text-soft); font-size: var(--font-xs);
              font-weight: var(--weight-regular); white-space: pre; text-align: left;
              opacity: 0; pointer-events: none;
              transition: opacity var(--t-base) var(--ease-out);
              z-index: 100;
            }
            .agm-tier-legend:hover::after { opacity: 1; }

            /* ── Tier-coded category row tint (mirrors GLM column-tier palette) ── */
            tr.agm-gear-row[data-category-tier="wear"] td.col-gear-category { background: rgba(52, 152, 219, 0.055); }
            tr.agm-gear-row[data-category-tier="shelter"] td.col-gear-category { background: rgba(155, 89, 182, 0.055); }
            tr.agm-gear-row[data-category-tier="tech"] td.col-gear-category { background: rgba(230, 126, 34, 0.055); }
            tr.agm-gear-row[data-category-tier="food"] td.col-gear-category { background: rgba(241, 196, 15, 0.05); }
            tr.agm-gear-row[data-category-tier="water"]   { background: rgba(26, 188, 156, 0.055); }
            tr.agm-gear-row[data-category-tier="safety"]  { background: rgba(231, 76, 60, 0.055); }
            tr.agm-gear-row[data-category-tier="other"]   { background: rgba(255, 255, 255, 0.025); }

            /* ── Tier micro-dot (4px dot at start of item-name cell, keyed by category-tier) ── */
            tr.agm-gear-row[data-category-tier] .gear-item-name-wrap::before {
              content: '';
              display: inline-block;
              width: 5px; height: 5px; border-radius: 50%;
              margin-right: 6px; vertical-align: middle; opacity: 0.9;
              flex-shrink: 0;
            }
            tr.agm-gear-row[data-category-tier="wear"] .gear-item-name-wrap::before { background: rgba(52, 152, 219, 0.95); }
            tr.agm-gear-row[data-category-tier="shelter"] .gear-item-name-wrap::before { background: rgba(155, 89, 182, 0.95); }
            tr.agm-gear-row[data-category-tier="tech"] .gear-item-name-wrap::before { background: rgba(230, 126, 34, 0.95); }
            tr.agm-gear-row[data-category-tier="food"] .gear-item-name-wrap::before { background: rgba(241, 196, 15, 0.95); }
            tr.agm-gear-row[data-category-tier="water"] .gear-item-name-wrap::before { background: rgba(26, 188, 156, 0.95); }
            tr.agm-gear-row[data-category-tier="safety"] .gear-item-name-wrap::before { background: rgba(231, 76, 60, 0.95); }
            tr.agm-gear-row[data-category-tier="other"] .gear-item-name-wrap::before { background: rgba(255, 255, 255, 0.4); }
            .gear-item-name-wrap { display: inline-flex; align-items: center; }

            tr.agm-create-gear-row td {
              text-align: left !important;
              cursor: pointer !important;
              padding: 8px 12px !important;
              background: rgba(255,255,255,0.02) !important;
              border-bottom: 1px solid var(--color-border) !important;
            }
            tr.agm-create-gear-row:hover button {
              transform: translateY(-1px);
            }

            /* ── Weight heatmap (5 stops from green→amber→red) ── */
            td.col-gear-weight[data-weight-class="feather"] { background: rgba(46, 204, 113, 0.08); color: #2ecc71; }
            td.col-gear-weight[data-weight-class="light"]   { background: rgba(241, 196, 15, 0.07); color: #f1c40f; }
            td.col-gear-weight[data-weight-class="medium"]  { background: rgba(230, 126, 34, 0.07); color: #e67e22; }
            td.col-gear-weight[data-weight-class="heavy"]   { background: rgba(231, 76, 60, 0.07);  color: #ff7675; }
            td.col-gear-weight[data-weight-class="expd"]    { background: rgba(231, 76, 60, 0.18);  color: #e74c3c; font-weight: 700; }
          </style>
        </div>
      `;
    }

    const getCategoryBadge = (category) => {
      const cat = (category || 'Other').toLowerCase();
      let bg = 'rgba(255, 255, 255, 0.05)';
      let border = 'rgba(255, 255, 255, 0.1)';
      let text = '#aaa';

      if (cat.includes('tent') || cat.includes('tarp') || cat.includes('shelter') || cat.includes('person tent')) {
        bg = 'rgba(46, 204, 113, 0.08)'; border = 'rgba(46, 204, 113, 0.25)'; text = '#2ecc71';
      } else if (cat.includes('bag') || cat.includes('pad') || cat.includes('pillow') || cat.includes('sleep') || cat.includes('seating') || cat.includes('mat')) {
        bg = 'rgba(155, 89, 182, 0.08)'; border = 'rgba(155, 89, 182, 0.25)'; text = '#bb8fce';
      } else if (cat.includes('shirt') || cat.includes('pant') || cat.includes('short') || cat.includes('sock') || cat.includes('glove') || cat.includes('hat') || cat.includes('layer') || cat.includes('wear') || cat.includes('clothing') || cat.includes('beanie') || cat.includes('cap') || cat.includes('hoodie') || cat.includes('windbreaker') || cat.includes('jacket') || cat.includes('underware') || cat.includes('leggin')) {
        bg = 'rgba(52, 152, 219, 0.08)'; border = 'rgba(52, 152, 219, 0.25)'; text = '#3498db';
      } else if (cat.includes('electronic') || cat.includes('camera') || cat.includes('watch') || cat.includes('speaker') || cat.includes('light') || cat.includes('pump') || cat.includes('head light') || cat.includes('computer')) {
        bg = 'rgba(230, 126, 34, 0.08)'; border = 'rgba(230, 126, 34, 0.25)'; text = '#e67e22';
      } else if (cat.includes('food') || cat.includes('cook') || cat.includes('pot') || cat.includes('teapot') || cat.includes('spork') || cat.includes('lunchbox') || cat.includes('container') || cat.includes('kettle')) {
        bg = 'rgba(241, 196, 15, 0.08)'; border = 'rgba(241, 196, 15, 0.25)'; text = '#f1c40f';
      } else if (cat.includes('water') || cat.includes('filter') || cat.includes('bladder') || cat.includes('bottle') || cat.includes('pouch')) {
        bg = 'rgba(26, 188, 156, 0.08)'; border = 'rgba(26, 188, 156, 0.25)'; text = '#1abc9c';
      } else if (cat.includes('first aid') || cat.includes('safety') || cat.includes('tool') || cat.includes('keys') || cat.includes('knife') || cat.includes('lock')) {
        bg = 'rgba(231, 76, 60, 0.08)'; border = 'rgba(231, 76, 60, 0.25)'; text = '#ff7675';
      }

      return `<span class="badge-category" style="background:${bg} !important; border:1px solid ${border} !important; color:${text} !important;">${category}</span>`;
    };

    // Tier classifier (mirrors GLM column-tier palette for visual harmony).
    const getCategoryTier = (category) => {
      const cat = (category || 'other').toLowerCase();
      if (cat.includes('tent') || cat.includes('tarp') || cat.includes('shelter')) return 'shelter';
      if (cat.includes('bag') || cat.includes('pad') || cat.includes('pillow') || cat.includes('sleep') || cat.includes('mat')) return 'shelter';
      if (cat.includes('electronic') || cat.includes('camera') || cat.includes('watch') || cat.includes('speaker') || cat.includes('light') || cat.includes('pump') || cat.includes('computer')) return 'tech';
      if (cat.includes('food') || cat.includes('cook') || cat.includes('pot') || cat.includes('spork') || cat.includes('kettle') || cat.includes('lunchbox') || cat.includes('container')) return 'food';
      if (cat.includes('water') || cat.includes('filter') || cat.includes('bladder') || cat.includes('bottle') || cat.includes('pouch')) return 'water';
      if (cat.includes('first aid') || cat.includes('safety') || cat.includes('tool') || cat.includes('keys') || cat.includes('knife') || cat.includes('lock')) return 'safety';
      if (cat.includes('shirt') || cat.includes('pant') || cat.includes('short') || cat.includes('sock') || cat.includes('glove') || cat.includes('hat') || cat.includes('layer') || cat.includes('wear') || cat.includes('clothing') || cat.includes('beanie') || cat.includes('cap') || cat.includes('hoodie') || cat.includes('windbreaker') || cat.includes('jacket') || cat.includes('underware') || cat.includes('leggin')) return 'wear';
      return 'other';
    };

    // Weight heatmap classifier (5 stops).
    const getWeightHeatClass = (weightG) => {
      const w = Number(weightG) || 0;
      if (w <= 0) return '';
      if (w < 100) return 'feather'; // <100g
      if (w < 500) return 'light';   // 100-499g
      if (w < 1000) return 'medium';  // 500-999g
      if (w < 2000) return 'heavy';   // 1-1.99kg
      return 'expd';                    // >=2kg
    };

    const escapeHtmlAttr = (str) => {
      if (!str) return '';
      // `&` first so it can never be re-parsed as an entity reference
      // once the value lands inside an HTML attribute (data-agm-* payloads
      // are read back via dataset, which entity-decodes).
      return str.toString()
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    };

    // PR-A11 — protocol validation at the URL output boundary (AGENTS.md
    // §3.6). href/src sinks must reject javascript:, data: (non-image),
    // vbscript:, file: etc. before the value is escaped and rendered.
    const isSafeHttpUrl = (str) => {
      if (!str) return false;
      const s = String(str).trim().toLowerCase();
      return s.indexOf('http://') === 0 || s.indexOf('https://') === 0;
    };
    const isSafeImageUrl = (str) => {
      if (!str) return false;
      const s = String(str).trim().toLowerCase();
      // Raster data:-URIs only — `data:image/svg+xml` can carry embedded
      // scripts in some embedding contexts, so it stays on the reject list.
      return s.indexOf('http://') === 0 || s.indexOf('https://') === 0
        || /^data:image\/(?:png|jpe?g|gif|webp|avif)[;,]/.test(s);
    };
    const safeHrefAttr = (str) => (isSafeHttpUrl(str) ? escapeHtmlAttr(str) : '');
    const safeImgSrcAttr = (str) => (isSafeImageUrl(str) ? escapeHtmlAttr(str) : '');

    // Gather unique brands and categories for autocompletion suggestions
    const brandsSet = new Set();
    const categoriesSet = new Set();
    itemsList.forEach(item => {
      const b = (item.brand || '').trim();
      const c = (item.category || '').trim();
      if (b && b !== '-') brandsSet.add(b);
      if (c && c !== '-') categoriesSet.add(c);
    });

    const brandOptions = Array.from(brandsSet).sort().map(b => `<option value="${escapeHtmlAttr(b)}">`).join('');
    const categoryOptions = Array.from(categoriesSet).sort().map(c => `<option value="${escapeHtmlAttr(c)}">`).join('');

    const renderTableHeaderHtml = (count = itemsList.length) => `
      <tr>
        <th class="col-gear-select"><input type="checkbox" id="agm-select-all" data-agm-action="select-all"></th>
        <th class="col-gear-img">📷 Img</th>
        <th class="col-gear-name" data-agm-action="sort" data-agm-col="col-gear-name" style="cursor: pointer;">
          <div class="header-title-wrap">
            <span>📦 Item Name <span class="sort-indicator">⇅</span></span>
            <button id="trigger-filter-name" class="header-filter-trigger" data-agm-action="filter-toggle" data-agm-filter="name" title="Filter Name">🔍</button>
            <div id="popover-filter-name" class="header-filter-popover hidden" data-agm-action="stop-prop">
              <input type="text" id="header-filter-name" placeholder="Filter name..." data-i18n-placeholder="gear.filter.name" class="header-filter-input" onkeyup="window.globalFilterGearTable(undefined, this)">
            </div>
          </div>
        </th>
        <th class="col-gear-brand" data-agm-action="sort" data-agm-col="col-gear-brand" style="cursor: pointer;">
          <div class="header-title-wrap">
            <span>🏷️ Brand <span class="sort-indicator">⇅</span></span>
            <button id="trigger-filter-brand" class="header-filter-trigger" data-agm-action="filter-toggle" data-agm-filter="brand" title="Filter Brand">🔍</button>
            <div id="popover-filter-brand" class="header-filter-popover hidden" data-agm-action="stop-prop">
              <input type="text" id="header-filter-brand" placeholder="Filter brand..." data-i18n-placeholder="gear.filter.brand" class="header-filter-input" onkeyup="window.globalFilterGearTable(undefined, this)">
            </div>
          </div>
        </th>
        <th class="col-gear-category" data-agm-action="sort" data-agm-col="col-gear-category" style="cursor: pointer;">
          <div class="header-title-wrap">
            <span>📂 Category <span class="sort-indicator">⇅</span><span class="agm-tier-legend" data-legend="Tier legend:&#10;🔵 wear   (clothing layers)&#10;🟣 shelter (tent, pad, bag)&#10;🟠 tech    (electronics)&#10;🟡 food    (cooking, food)&#10;🟢 hydration (filters, bottles)&#10;🔴 safety  (first aid, tools)" aria-label="Tier color legend">?</span></span>
            <button id="trigger-filter-category" class="header-filter-trigger" data-agm-action="filter-toggle" data-agm-filter="category" title="Filter Category">🔍</button>
            <div id="popover-filter-category" class="header-filter-popover hidden" data-agm-action="stop-prop">
              <input type="text" id="header-filter-category" placeholder="Filter category..." data-i18n-placeholder="gear.filter.category" class="header-filter-input" onkeyup="window.globalFilterGearTable(undefined, this)">
            </div>
          </div>
        </th>
        <th class="col-gear-weight" data-agm-action="sort" data-agm-col="col-gear-weight" style="cursor: pointer;">
          <div class="header-title-wrap">
            <span>⚖️ Weight <span class="sort-indicator">⇅</span></span>
            <button id="trigger-filter-weight" class="header-filter-trigger" data-agm-action="filter-toggle" data-agm-filter="weight" title="Filter Weight">🔍</button>
            <div id="popover-filter-weight" class="header-filter-popover hidden" data-agm-action="stop-prop">
              <div class="range-filter-row">
                <input type="number" id="header-filter-weight-min" placeholder="Min" data-i18n-placeholder="common.min" class="header-filter-input-small" onkeyup="window.globalFilterGearTable(undefined, this)" onchange="window.globalFilterGearTable(undefined, this)">
                <span>-</span>
                <input type="number" id="header-filter-weight-max" placeholder="Max" data-i18n-placeholder="common.max" class="header-filter-input-small" onkeyup="window.globalFilterGearTable(undefined, this)" onchange="window.globalFilterGearTable(undefined, this)">
              </div>
            </div>
          </div>
        </th>
        <th class="col-gear-desc">
          <div class="header-title-wrap">
            <span>📝 Description</span>
            <button id="trigger-filter-desc" class="header-filter-trigger" data-agm-action="filter-toggle" data-agm-filter="desc" title="Filter Description">🔍</button>
            <div id="popover-filter-desc" class="header-filter-popover hidden" data-agm-action="stop-prop">
              <input type="text" id="header-filter-desc" placeholder="Filter desc..." data-i18n-placeholder="gear.filter.desc" class="header-filter-input" onkeyup="window.globalFilterGearTable(undefined, this)">
            </div>
          </div>
        </th>
        <th class="col-gear-wtype">
          <div class="header-title-wrap">
            <div style="display: flex; align-items: center; gap: 4px;">
              <span>⚙️ Type</span>
              <button id="trigger-filter-wtype" class="header-filter-trigger" data-agm-action="filter-toggle" data-agm-filter="wtype" title="Filter Type">🔍</button>
            </div>
            <!-- total-badge relocated to top-right corner of the table column (see .floating-corner) -->
            <div id="popover-filter-wtype" class="header-filter-popover hidden" data-agm-action="stop-prop">
              <select id="header-filter-wtype" class="header-filter-input" onchange="window.globalFilterGearTable(undefined, this)">
                <option value="">All Types</option>
                <option value="0">Carry</option>
                <option value="1">Worn</option>
                <option value="2">Consumable</option>
              </select>
            </div>
          </div>
        </th>
      </tr>
    `;

    const renderRowHtml = (item, idx) => {
      const safeUrl = safeHrefAttr(item.url);
      const linkHtml = safeUrl
        ? `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer" data-agm-action="stop-prop" class="gear-url-link" title="View product link">🔗</a>`
        : `<span class="gear-url-link disabled" style="opacity: 0.25; cursor: default; filter: grayscale(1); margin-left: 4px;" title="No product link available">🔗</span>`;

      const safeImgSrc = safeImgSrcAttr(item.imgUrl);
      const mainImg = safeImgSrc
        ? `<div class="gear-img-container"><img class="gear-thumb" src="${safeImgSrc}" alt="${escapeHtmlAttr(item.name)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-agm-action="image-preview" data-agm-img="${escapeHtmlAttr(item.imgUrl)}" data-agm-name="${escapeHtmlAttr(item.name)}"></div>`
        : `<div class="gear-img-placeholder">📦</div>`;

      const imgCell = `<div style="display: inline-flex; align-items: center; justify-content: center; gap: 6px; width: 100%; position: relative;">
        ${mainImg}
        ${linkHtml}
      </div>`;

      const displayWeight = currentWeightUnit === 'oz' ? (item.weight * 0.035274).toFixed(2) : item.weight;
      const weightDisplay = item.weight !== undefined ? `${displayWeight} ${currentWeightUnit}` : '-';
      const cleanDesc = item.desc ? item.desc.replace(/"/g, '&quot;') : '';
      const cleanName = item.name ? item.name.replace(/'/g, "\\'") : '';
      const tagsList = Array.isArray(item.tags) ? item.tags : [];
      const tagsStr = tagsList.join(' ');

      const searchStr = `${item.name} ${item.brand || ''} ${item.category || ''} ${item.desc || ''} ${tagsStr}`.toLowerCase();

      let metaHtml = '';
      // Multi-select temp ranges arrive joined with ';' (e.g.
      // 'range15_18;range5_8') — split and render one chip per range so the
      // closet badge matches what the dialog lets the user pick.
      const tempValues = String(item.bestForTemp || 'any')
        .split(';').map(t => t.trim()).filter(t => t && t !== 'any');
      const activityValues = String(item.bestForActivity || 'any')
        .split(';').map(a => a.trim()).filter(a => a && a !== 'any');
      if (tempValues.length || activityValues.length) {
        metaHtml += '<div style="margin-top: 4px; display: flex; gap: 4px; flex-wrap: wrap; line-height: 1;">';
        const tempRanges = globalThis.UNIFIED_TEMP_RANGES || [];
        tempValues.forEach(tempVal => {
          const tempObj = tempRanges.find(t => t.val === tempVal) || { label: tempVal, i: '🌡️' };
          metaHtml += `<span style="font-size: 9px; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.08); padding: 2px 5px; border-radius: 4px; color: #b0c4de; display: inline-flex; align-items: center; gap: 2px;">${tempObj.i} ${tempObj.label}</span>`;
        });
        activityValues.forEach(actVal => {
          metaHtml += `<span style="font-size: 9px; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.08); padding: 2px 5px; border-radius: 4px; color: #b0c4de; display: inline-flex; align-items: center; gap: 2px;">${actVal}</span>`;
        });
        metaHtml += '</div>';
      }

      return `
        <tr class="agm-gear-row"
            data-agm-action="row-click"
            style="cursor: pointer;"
            data-id="${item.id || ''}"
            data-price="${escapeHtmlAttr(item.price || '')}"
            data-index="${idx}"
            data-name="${escapeHtmlAttr(item.name)}"
            data-display="${escapeHtmlAttr(item.displayName || '')}"
            data-brand="${escapeHtmlAttr(item.brand || '')}"
            data-category="${escapeHtmlAttr(item.category || '')}"
            data-category-tier="${escapeHtmlAttr(getCategoryTier(item.category))}"
            data-weight="${item.weight || 0}"
            data-weight-class="${escapeHtmlAttr(getWeightHeatClass(item.weight))}"
            data-desc="${escapeHtmlAttr(item.desc || '')}"
            data-img="${escapeHtmlAttr(item.imgUrl || '')}"
            data-url="${escapeHtmlAttr(item.url || '')}"
            data-best-for-temp="${escapeHtmlAttr(item.bestForTemp || 'any')}"
            data-best-for-activity="${escapeHtmlAttr(item.bestForActivity || 'any')}"
            data-weight-type="${item.markedAsWeightType || 0}"
            data-tags="${escapeHtmlAttr(JSON.stringify(tagsList))}"
            data-search="${escapeHtmlAttr(searchStr)}">
          <td class="col-gear-select">
            <input type="checkbox" class="agm-row-select" data-name="${escapeHtmlAttr(item.name)}" data-agm-action="row-select">
          </td>
          <td class="col-gear-img">${imgCell}</td>

          <td class="col-gear-name agm-editable-cell" data-agm-action="cell-edit">
            <div class="view-mode">
              <div class="gear-item-name-wrap">
                <span class="gear-item-name-text">${item.name}</span>
                ${metaHtml}
              </div>
              <span class="cell-pencil">✏️</span>
            </div>
            <div class="edit-mode">
              <div class="cell-edit-wrapper">
                <input type="text" class="agm-inline-input agm-input-name" placeholder="Item Name" data-i18n-placeholder="gear.filter.itemName" value="${escapeHtmlAttr(item.name)}" onkeydown="if(event.key==='Enter') window.globalSaveCellEdit(this, event); else if(event.key==='Escape') window.globalCancelCellEdit(this, event);">
                <div class="cell-actions">
                  <span class="cell-action-btn" data-agm-action="cell-save" title="Save">✔️</span>
                  <span class="cell-action-btn" data-agm-action="cell-cancel" title="Cancel">❌</span>
                </div>
              </div>
            </div>
          </td>

          <td class="col-gear-brand agm-editable-cell" data-agm-action="cell-edit">
            <div class="view-mode">
              <span>${item.brand || '-'}</span>
              <span class="cell-pencil">✏️</span>
            </div>
            <div class="edit-mode">
              <div class="cell-edit-wrapper">
                <input type="text" class="agm-inline-input agm-input-brand" list="agm-brand-suggestions" value="${escapeHtmlAttr(item.brand || '')}" onkeydown="if(event.key==='Enter') window.globalSaveCellEdit(this, event); else if(event.key==='Escape') window.globalCancelCellEdit(this, event);">
                <div class="cell-actions">
                  <span class="cell-action-btn" data-agm-action="cell-save" title="Save">✔️</span>
                  <span class="cell-action-btn" data-agm-action="cell-cancel" title="Cancel">❌</span>
                </div>
              </div>
            </div>
          </td>

          <td class="col-gear-category agm-editable-cell" data-agm-action="cell-edit">
            <div class="view-mode">
              ${getCategoryBadge(item.category || 'Other')}
              <span class="cell-pencil">✏️</span>
            </div>
            <div class="edit-mode">
              <div class="cell-edit-wrapper">
                <input type="text" class="agm-inline-input agm-input-category" list="agm-category-suggestions" value="${escapeHtmlAttr(item.category || '')}" onkeydown="if(event.key==='Enter') window.globalSaveCellEdit(this, event); else if(event.key==='Escape') window.globalCancelCellEdit(this, event);">
                <div class="cell-actions">
                  <span class="cell-action-btn" data-agm-action="cell-save" title="Save">✔️</span>
                  <span class="cell-action-btn" data-agm-action="cell-cancel" title="Cancel">❌</span>
                </div>
              </div>
            </div>
          </td>

          <td class="col-gear-weight agm-editable-cell" data-agm-action="cell-edit">
            <div class="view-mode">
              <span class="badge-weight">${weightDisplay}</span>
              <span class="cell-pencil">✏️</span>
            </div>
            <div class="edit-mode">
              <div class="cell-edit-wrapper agm-weight-edit-container">
                <input type="number" step="any" class="agm-inline-input agm-input-weight" value="${item.weight || 0}" onkeydown="if(event.key==='Enter') window.globalSaveCellEdit(this, event); else if(event.key==='Escape') window.globalCancelCellEdit(this, event);">
                <span class="agm-weight-unit-label" style="font-size: 10px; color: #888;">g</span>
                <div class="cell-actions">
                  <span class="cell-action-btn" data-agm-action="cell-save" title="Save">✔️</span>
                  <span class="cell-action-btn" data-agm-action="cell-cancel" title="Cancel">❌</span>
                </div>
              </div>
            </div>
          </td>
          <td class="col-gear-desc agm-editable-cell" data-agm-action="cell-edit">
            <div class="view-mode">
              <div class="gear-desc-text" title="${cleanDesc}">${item.desc || '-'}</div>
              <span class="cell-pencil">✏️</span>
            </div>
            <div class="edit-mode">
              <div class="cell-edit-wrapper" style="align-items: center;">
                <textarea class="agm-inline-textarea agm-input-desc" style="height: 36px; resize: vertical;" onkeydown="if(event.key==='Enter' && !event.shiftKey) { event.preventDefault(); window.globalSaveCellEdit(this, event); } else if(event.key==='Escape') { window.globalCancelCellEdit(this, event); }">${item.desc || ''}</textarea>
                <div class="cell-actions" style="flex-direction: column; gap: 4px;">
                  <span class="cell-action-btn" data-agm-action="cell-save" title="Save">✔️</span>
                  <span class="cell-action-btn" data-agm-action="cell-cancel" title="Cancel">❌</span>
                </div>
              </div>
            </div>
          </td>

          <td class="col-gear-wtype">
            <div style="display: flex; align-items: center; justify-content: center; width: 100%;">
              <select class="agm-weight-type-select-inline" data-original-val="${item.markedAsWeightType || 0}" onchange="window.globalSetGearWeightTypeInline('${cleanName}', this, event)">
                <option value="0" ${item.markedAsWeightType === 0 ? 'selected' : ''}>Carry 🎒</option>
                <option value="1" ${item.markedAsWeightType === 1 ? 'selected' : ''}>Worn 👕</option>
                <option value="2" ${item.markedAsWeightType === 2 ? 'selected' : ''}>Consumable 🍶</option>
              </select>
            </div>
          </td>
        </tr>`;
    };

    let tableHtml = "";
    if (viewMode === 'grid') {
      const cardsHtml = itemsList.map((item, idx) => {
        const cat = item.category || 'Other';
        const displayWeight = currentWeightUnit === 'oz' ? (item.weight * 0.035274).toFixed(2) : item.weight;
        const weightDisplay = item.weight !== undefined ? `${displayWeight} ${currentWeightUnit}` : '-';
        const tagsList = Array.isArray(item.tags) ? item.tags : [];
        const tagsStr = tagsList.join(' ');
        const searchStr = `${item.name} ${item.brand || ''} ${item.category || ''} ${item.desc || ''} ${tagsStr}`.toLowerCase();
        const price = item.price ? `$${parseFloat(item.price).toFixed(2)}` : '--';
        const wTypeLabel = item.markedAsWeightType === 1 ? 'Worn 👕' : item.markedAsWeightType === 2 ? 'Consumable 🍶' : 'Base 🎒';

        return `
          <div class="agm-gear-row agm-gear-card" 
            data-agm-action="row-click"
            data-id="${item.id}"
            data-price="${escapeHtmlAttr(item.price || '')}"
            data-index="${idx}"
            data-name="${escapeHtmlAttr(item.name)}"
            data-display="${escapeHtmlAttr(item.displayName || '')}"
            data-brand="${escapeHtmlAttr(item.brand || '')}"
            data-category="${escapeHtmlAttr(item.category || '')}"
            data-category-tier="${escapeHtmlAttr(getCategoryTier(item.category))}"
            data-weight="${item.weight || 0}"
            data-weight-class="${escapeHtmlAttr(getWeightHeatClass(item.weight))}"
            data-desc="${escapeHtmlAttr(item.desc || '')}"
            data-img="${escapeHtmlAttr(item.imgUrl || '')}"
            data-url="${escapeHtmlAttr(item.url || '')}"
            data-best-for-temp="${escapeHtmlAttr(item.bestForTemp || 'any')}"
            data-best-for-activity="${escapeHtmlAttr(item.bestForActivity || 'any')}"
            data-weight-type="${item.markedAsWeightType || 0}"
            data-tags="${escapeHtmlAttr(JSON.stringify(tagsList))}"
            data-search="${escapeHtmlAttr(searchStr)}"
            style="background: linear-gradient(135deg, rgba(255,255,255,0.03) 0%, rgba(255,255,255,0.01) 100%); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 14px; display: flex; flex-direction: column; gap: 8px; backdrop-filter: blur(8px); transition: all 0.2s ease; cursor: pointer;">
            
            <div style="display: flex; justify-content: space-between; align-items: flex-start;">
              <div style="display: flex; align-items: center; gap: 8px;">
                <input type="checkbox" class="agm-row-select" data-name="${escapeHtmlAttr(item.name)}" data-agm-action="row-select">
                <div>
                  <span class="badge-brand" style="font-size: 9px; color: #888; font-weight: 700; text-transform: uppercase;">${escapeHtmlAttr(item.brand || 'No Brand')}</span>
                  <div class="gear-item-name-text" style="font-size: 13px; font-weight: 800; color: #fff; margin-top: 2px;">${escapeHtmlAttr(item.name)}</div>
                </div>
              </div>
              <div style="display: flex; gap: 4px;">
                <button type="button" class="btn-icon" data-agm-action="edit-gear" data-agm-id="${escapeHtmlAttr(item.id)}" title="Edit Item" style="width: 24px; height: 24px; font-size: 10px; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); border-radius: 6px; cursor: pointer; color: #ccc;">✏️</button>
                <button type="button" class="btn-icon danger" data-agm-action="delete-gear" data-agm-id="${escapeHtmlAttr(item.id)}" title="Delete Item" style="width: 24px; height: 24px; font-size: 10px; background: rgba(231,76,60,0.1); border: 1px solid rgba(231,76,60,0.25); border-radius: 6px; cursor: pointer; color: #ff7675;">${(window.UL_ICONS || {}).svgTrash || ''}</button>
              </div>
            </div>

            <div style="display: flex; gap: 4px; flex-wrap: wrap; margin-top: 2px;">
              <span class="badge-category" style="font-size: 8px; font-weight: 800; background: rgba(52, 152, 219, 0.12); color: #3498db; border: 1px solid rgba(52, 152, 219, 0.25); padding: 2px 6px; border-radius: 4px; text-transform: uppercase;">${escapeHtmlAttr(cat)}</span>
              <span style="font-size: 8px; font-weight: 800; background: rgba(241, 196, 15, 0.12); color: #f1c40f; border: 1px solid rgba(241, 196, 15, 0.25); padding: 2px 6px; border-radius: 4px; text-transform: uppercase;">${weightDisplay}</span>
              <span style="font-size: 8px; font-weight: 800; background: rgba(255,255,255,0.05); color: #aaa; border: 1px solid rgba(255,255,255,0.1); padding: 2px 6px; border-radius: 4px; text-transform: uppercase;">${wTypeLabel}</span>
              <span class="badge-price" style="font-size: 8px; font-weight: 800; background: rgba(46, 204, 113, 0.12); color: #2ecc71; border: 1px solid rgba(46, 204, 113, 0.25); padding: 2px 6px; border-radius: 4px; text-transform: uppercase;">${price}</span>
            </div>

            <div class="gear-desc-text" style="font-size: 10px; color: #888; line-height: 1.4; margin-top: 4px; border-top: 1px solid rgba(255,255,255,0.04); padding-top: 6px;">
              ${escapeHtmlAttr(item.desc || 'No description.')}
            </div>
          </div>
        `;
      }).join('');

      tableHtml = `
        <div class="agm-cards-grid" style="display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 16px; padding: 4px;">
          ${cardsHtml}
        </div>
      `;
    } else if (viewMode === 'grouped') {
      const groups = {};
      itemsList.forEach((item, idx) => {
        const cat = item.category || 'Other';
        if (!groups[cat]) groups[cat] = [];
        groups[cat].push({ item, idx });
      });

      const categoriesSorted = Object.keys(groups).sort();
      tableHtml = categoriesSorted.map(cat => {
        const groupRows = groups[cat].map(({ item, idx }) => renderRowHtml(item, idx)).join('');
        return `
          <div class="agm-category-group-wrapper" data-category-tier="${getCategoryTier(cat)}" style="margin-bottom: 25px; border-radius: 12px; padding: 15px; border: 1px solid rgba(255,255,255,0.04);">
            <h3 style="margin: 0 0 12px 0; font-size: 13px; font-weight: 800; color: var(--accent); letter-spacing: 0.5px; text-transform: uppercase; display: flex; align-items: center; gap: 8px;">
              📁 ${cat.toUpperCase()}
              <span style="font-size: 10px; background: rgba(52, 152, 219, 0.15); color: var(--accent); padding: 2px 6px; border-radius: 4px;">${groups[cat].length}</span>
            </h3>
            <table class="gear-table" style="margin-bottom: 0;">
              <thead>${renderTableHeaderHtml(groups[cat].length)}</thead>
              <tbody>
                ${groupRows}
                <tr class="agm-create-gear-row" data-agm-action="add-gear-cat" data-agm-cat="${escapeHtmlAttr(cat)}">
                  <td colspan="8" style="text-align: left; padding: 8px 12px; background: rgba(255,255,255,0.02); border: none;">
                    <button style="background: rgba(46, 204, 113, 0.2); border: 1px dashed #2ecc71; color: #2ecc71; padding: 6px 12px; border-radius: 6px; font-weight: bold; cursor: pointer; font-size: 11px; display: inline-flex; align-items: center; gap: 4px; transition: all 0.15s ease;">➕ Create New Gear Item</button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        `;
      }).join('');
    } else {
      const allRows = hasItems ? itemsList.map((item, idx) => renderRowHtml(item, idx)).join('') : '';
      tableHtml = `
        <table class="gear-table">
          <thead>${renderTableHeaderHtml()}</thead>
          <tbody>
            ${allRows}
            <tr class="gear-empty-state" style="display:none;">
              <td colspan="8" style="padding: 20px 0; border: none; background: transparent;">
                <div class="glm-onboarding-overlay"
                  style="display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 400px; padding: 40px 20px; text-align: center; background: radial-gradient(circle, rgba(30,37,62,0.6) 0%, rgba(15,18,30,0.8) 100%); border-radius: 16px; border: 1px solid rgba(255,255,255,0.06); box-shadow: 0 20px 40px rgba(0,0,0,0.5); font-family: 'Inter', sans-serif; box-sizing: border-box;"
                  ondragover="event.preventDefault(); this.style.borderColor='#2ecc71'; this.style.background='radial-gradient(circle, rgba(46,204,113,0.1) 0%, rgba(15,18,30,0.9) 100%)';"
                  ondragleave="this.style.borderColor='rgba(255,255,255,0.06)'; this.style.background='radial-gradient(circle, rgba(30,37,62,0.6) 0%, rgba(15,18,30,0.8) 100%)';"
                  ondrop="event.preventDefault(); this.style.borderColor='rgba(255,255,255,0.06)'; this.style.background='radial-gradient(circle, rgba(30,37,62,0.6) 0%, rgba(15,18,30,0.8) 100%)'; if (event.dataTransfer.files[0]) { window.globalProcessOnboardingFile(event.dataTransfer.files[0], 'gear'); }">

                  <div style="font-size: 56px; margin-bottom: 24px; filter: drop-shadow(0 0 10px rgba(52, 152, 219, 0.4)); animation: float 3s ease-in-out infinite;">🎒</div>
                  <h2 style="font-size: 20px; font-weight: 700; color: #fff; margin: 0 0 12px 0; letter-spacing: 0.5px;">Gear Closet is Empty</h2>
                  <p style="font-size: 13px; color: rgba(255,255,255,0.6); max-width: 420px; line-height: 1.6; margin: 0 0 30px 0;">
                    Drag and drop your CSV pack list or closet inventory here, or choose one of the options below to populate your database.
                  </p>

                  <div style="display: flex; flex-direction: column; gap: 12px; width: 100%; max-width: 280px;">
                    <button data-agm-action="load-sample" style="background: #2ecc71; color: white; border: none; padding: 12px 24px; border-radius: 8px; font-weight: bold; cursor: pointer; font-size: 13px; display: flex; align-items: center; justify-content: center; gap: 8px; box-shadow: 0 4px 15px rgba(46,204,113,0.3); transition: all 0.2s;" onmouseover="this.style.transform='translateY(-2px)'" onmouseout="this.style.transform='none'">
                      📥 Load Recommended Gear
                    </button>
                    <button data-agm-action="import-csv" style="background: rgba(52, 152, 219, 0.15); border: 1px solid rgba(52,152,219,0.3); color: #5dade2; padding: 10px 24px; border-radius: 8px; font-weight: bold; cursor: pointer; font-size: 13px; display: flex; align-items: center; justify-content: center; gap: 8px; transition: all 0.2s;" onmouseover="this.style.transform='translateY(-2px)'" onmouseout="this.style.transform='none'">
                      📁 Import from CSV
                    </button>
                    <button data-agm-action="add-gear" style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); color: #fff; padding: 10px 24px; border-radius: 8px; font-weight: bold; cursor: pointer; font-size: 13px; display: flex; align-items: center; justify-content: center; gap: 8px; transition: all 0.2s;" onmouseover="this.style.transform='translateY(-2px)'" onmouseout="this.style.transform='none'">
                      ➕ Add Item Manually
                    </button>
                  </div>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
       `;
    }

    return `
      <datalist id="agm-brand-suggestions">${brandOptions}</datalist>
      <datalist id="agm-category-suggestions">${categoryOptions}</datalist>

      <div class="agm-main-layout">
        <!-- Left Side: Settings Panel (1 single column, always visible) -->
        <div id="agm-settings-column" class="agm-settings-column">
          <!-- Group 1: Display Preferences -->
          <div class="settings-group">
            <div class="settings-group-title">📐 Display Preferences</div>
            <div class="settings-group-content">
              <!-- Weight Unit -->
              <div class="settings-row">
                <span class="settings-label">Weight Unit</span>
                <div class="agm-unit-toggle" style="margin: 0;">
                  <button id="agm-settings-unit-g" class="agm-unit-btn ${currentWeightUnit === 'g' ? 'active-unit' : ''}" data-agm-action="weight-unit" data-agm-unit="g" title="Grams">g</button>
                  <button id="agm-settings-unit-oz" class="agm-unit-btn ${currentWeightUnit === 'oz' ? 'active-unit' : ''}" data-agm-action="weight-unit" data-agm-unit="oz" title="Ounces">oz</button>
                </div>
              </div>
              <!-- View Mode Layout -->
              <div class="settings-row">
                <span class="settings-label">View Layout</span>
                <div class="agm-unit-toggle" style="margin: 0; display: flex;">
                  <button id="agm-view-btn-list" class="agm-unit-btn ${viewMode === 'list' ? 'active-unit' : ''}" data-agm-action="view-mode" data-agm-mode="list" title="Single List Layout" style="flex: 1;">📋</button>
                  <button id="agm-view-btn-grouped" class="agm-unit-btn ${viewMode === 'grouped' ? 'active-unit' : ''}" data-agm-action="view-mode" data-agm-mode="grouped" title="Grouped by Category" style="flex: 1;"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path></svg></button>
                  <button id="agm-view-btn-grid" class="agm-unit-btn ${viewMode === 'grid' ? 'active-unit' : ''}" data-agm-action="view-mode" data-agm-mode="grid" title="Visual Grid Layout" style="flex: 1;">田</button>
                </div>
              </div>
              <!-- Font Size -->
              <div class="settings-row">
                <span class="settings-label">Font Size</span>
                <div class="agm-font-adjust" style="margin: 0;">
                  <button class="agm-font-btn font-dec" data-agm-action="adjust-font" data-agm-delta="-1" title="Decrease font size">A−</button>
                  <button class="agm-font-btn font-inc" data-agm-action="adjust-font" data-agm-delta="1" title="Increase font size">A+</button>
                </div>
              </div>
              <!-- Sticky Headers Toggle -->
              <div class="settings-row">
                <span class="settings-label">Sticky Headers</span>
                <input type="checkbox" id="agm-sticky-headers-toggle" data-agm-action="sticky-headers" style="cursor: pointer; margin: 0;" checked>
              </div>
            </div>
          </div>

          <!-- Group 3: CSV Operations -->
          <div class="settings-group">
            <div class="settings-group-title">📥 CSV Operations</div>
            <div class="settings-group-content settings-import-wrap" style="display: flex; flex-direction: column; gap: 8px;">
              <div id="gear-manager-pw-sync-group" style="display: flex; flex-direction: column; align-items: center; width: 100%;">
                <a href="https://packwizard.com" target="_blank" class="pw-link-badge" style="display:inline-flex; align-items:center; gap:6px; font-size:11px; color:#3498db; text-decoration:none; margin-bottom:10px; font-weight:500; opacity:0.85; transition:opacity 0.2s;" onmouseover="this.style.opacity='1'; this.style.color='#5dade2'" onmouseout="this.style.opacity='0.85'; this.style.color='#3498db'">
                  <span>🔗</span>
                  <span>Get CSV from PackWizard.com 🧙‍♂️</span>
                </a>
              </div>
              <button type="button" class="settings-import-btn" data-agm-action="select-file">📥 Import CSV</button>
              <input type="file" id="settings-pw-file" accept=".csv,.json" style="display:none" onchange="window.globalHandlePackWizardFile(this)">
              <button type="button" class="settings-import-btn" style="background: rgba(52, 152, 219, 0.15) !important; border: 1px solid rgba(52, 152, 219, 0.3) !important; color: #5dade2 !important;" data-agm-action="export-csv" title="Export Gear Closet as CSV file">📥 Export Gear Closet CSV</button>
            </div>
          </div>
        </div>

        <!-- Right Side: Toolbar & Table -->
        <div class="agm-table-column">
          <!-- gc-head -->
          <div class="gc-head" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.06);">
            <div>
              <div class="eyebrow" style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: var(--text-mute, rgba(255,255,255,0.55)); letter-spacing: 0.5px;">Master Inventory</div>
              <div class="gc-head-total" style="font-size: 13px; font-weight: 600; color: #fff; margin-top: 2px;">
                <span id="gc-head-total-count">${itemsList.length}</span> items · 
                <span id="gc-head-base-wt" class="gc-total-base">${formatWeight(baseWeight)} base</span> · 
                <span id="gc-head-total-wt">${formatWeight(totalWeight)} total</span>
              </div>
            </div>
            <div class="gc-head-actions" style="display: flex; gap: 8px;">
              <div class="gc-unit-toggle gc-unit-global" role="group" aria-label="Weight unit" style="display: flex; background: rgba(0,0,0,0.2); border: 1px solid var(--border-soft, rgba(255,255,255,0.08)); border-radius: 8px; padding: 2px;">
                <button type="button" class="agm-unit-btn ${currentWeightUnit === 'g' ? 'active-unit' : ''}" data-agm-action="weight-unit" data-agm-unit="g" style="background: transparent; border: none; color: var(--text-soft, #cdd6f4); padding: 4px 10px; font-size: 11px; font-weight: 700; border-radius: 6px; cursor: pointer;">g</button>
                <button type="button" class="agm-unit-btn ${currentWeightUnit === 'oz' ? 'active-unit' : ''}" data-agm-action="weight-unit" data-agm-unit="oz" style="background: transparent; border: none; color: var(--text-soft, #cdd6f4); padding: 4px 10px; font-size: 11px; font-weight: 700; border-radius: 6px; cursor: pointer;">oz</button>
              </div>
            </div>
          </div>

          <!-- gc-summary -->
          ${summaryHtml}

          <div class="agm-toolbar">
            <div class="agm-toolbar-row agm-top-row">
              <div class="agm-search-wrap">
                <span class="agm-search-icon">🔍</span>
                <input type="text" id="agm-gear-search" placeholder="Search gear name, desc..." data-i18n-placeholder="gear.filter.search"
                       class="agm-search-input"
                       onkeyup="window.globalFilterGearTable(this.value)">
              </div>
              <div class="agm-stats-wrap">
                <button id="agm-clear-filters" class="agm-clear-btn hidden" data-agm-action="clear-filters" title="Clear all filters">✕ Clear Filters</button>
                <div class="agm-stat-badge total-badge floating-corner" aria-label="Total items in inventory">
                  <span class="badge-dot"></span>
                  <span class="badge-label">${items.length} items</span>
                </div>
                <button type="button" class="agm-settings-toggle-btn" data-agm-action="add-gear" style="background: linear-gradient(135deg, #27ae60 0%, #1e8449 100%); border-color: rgba(30,132,73,0.5);" title="Create New Item">➕ Add Item</button>
                <button type="button" class="agm-settings-toggle-btn" data-agm-action="toggle-settings" title="Master Settings">⚙️ Settings</button>
                <div id="agm-loading-spinner" class="spinner hidden" title="Loading…"></div>
              </div>
            </div>

            <!-- Bulk Action Bar -->
            <div id="agm-bulk-bar" class="agm-bulk-bar hidden">
              <span id="agm-bulk-count" class="agm-bulk-count" data-total="0">0 of 0 selected</span>
              <div class="agm-segment-control bulk-segment-control" style="margin-right: 8px;">
                <button class="agm-segment-btn btn-carry" data-agm-action="bulk-weight-type" data-agm-type="0" title="Set selected to Carry">🎒 Carry</button>
                <button class="agm-segment-btn btn-worn" data-agm-action="bulk-weight-type" data-agm-type="1" title="Set selected to Worn 👕">👕 Worn</button>
                <button class="agm-segment-btn btn-cons" data-agm-action="bulk-weight-type" data-agm-type="2" title="Set selected to Consumable 🍶">🍶 Consumable</button>
              </div>
              <button class="agm-bulk-btn bulk-duplicate" data-agm-action="bulk-duplicate" title="Duplicate selected items" style="background: rgba(52, 152, 219, 0.15) !important; border: 1px solid rgba(52, 152, 219, 0.3) !important; color: #5dade2 !important;">📋 Duplicate</button>
              <button class="agm-bulk-btn bulk-favorite" data-agm-action="bulk-favorite" title="Mark selected items as favorite" style="background: rgba(241, 196, 15, 0.15) !important; border: 1px solid rgba(241, 196, 15, 0.3) !important; color: #f1c40f !important;">⭐ Favorite</button>
              <button class="agm-bulk-btn bulk-delete" data-agm-action="bulk-delete" title="Delete selected">🗑️ Delete</button>
            </div>
          </div>

          <div class="gear-manager-container">
            ${tableHtml}
          </div>

          <!-- Drawer: gc-drawer (item detail/edit, slide over from right) -->
          <div class="gc-dialog" id="gc-drawer" aria-hidden="true" style="position: fixed; inset: 0; z-index: 9600; display: none; align-items: center; justify-content: flex-end; padding: 0;">
            <div class="gc-dialog-backdrop" data-agm-action="close-drawer" style="position: absolute; inset: 0; background: rgba(2,6,23,0.7); backdrop-filter: blur(3px);"></div>
            <div class="gc-dialog-card drawer" style="position: relative; height: 100%; border-radius: 16px 0 0 16px; width: 420px; max-width: 90vw; background: var(--color-bg, #0f121e); border-left: 1px solid var(--border-soft); box-shadow: -10px 0 30px rgba(0,0,0,0.5); display: flex; flex-direction: column;" role="dialog" aria-modal="true" aria-label="Item details">
              <div class="gc-dialog-head" style="display: flex; align-items: center; justify-content: space-between; padding: 18px 20px 0;">
                <div class="gc-dialog-title" style="font-family: 'Sora'; font-weight: 850; font-size: 18px;">ℹ️ Item details</div>
                <button class="gc-dialog-x" data-agm-action="close-drawer" style="background: rgba(255, 255, 255, 0.06); border: 1px solid var(--border-soft); color: var(--text-mute); width: 28px; height: 28px; border-radius: 8px; cursor: pointer;">✕</button>
              </div>
              <div class="gc-dialog-body" style="padding: 20px; flex: 1; overflow-y: auto;">
                <div style="display:flex; gap:16px; align-items:center; margin-bottom:20px;">
                  <div id="gcd-img" style="width:72px; height:72px; border-radius:12px; background:rgba(255,255,255,0.04); border:1px solid var(--border-soft); display:flex; align-items:center; justify-content:center; font-size:32px;">${(window.UL_ICONS || {}).svgCamp || ''}</div>
                  <div>
                    <div id="gcd-brand" style="font-size:11px; text-transform:uppercase; color:var(--text-mute); font-weight:700;">Zpacks</div>
                    <div id="gcd-name" style="font-family:'Sora'; font-weight:850; font-size:18px; color:#fff;">Plex Solo</div>
                  </div>
                </div>
                <div class="mini-section" style="margin-bottom: 20px;">
                  <div class="mini-h" style="font-size: 12px; font-weight: 700; text-transform: uppercase; color: var(--text-mute); border-bottom: 1px solid var(--border-soft); padding-bottom: 6px; margin-bottom: 10px;"><span>Specs</span></div>
                  <table class="mini-table" style="width: 100%; border-collapse: collapse; font-size: 13px;">
                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);"><td style="padding: 6px 0; color: var(--text-mute);">Weight</td><td class="wt" id="gcd-weight" style="padding: 6px 0; text-align: right; font-weight: 600;">538 g</td></tr>
                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);"><td style="padding: 6px 0; color: var(--text-mute);">Category</td><td class="wt" id="gcd-cat" style="padding: 6px 0; text-align: right; font-weight: 600;">SHELTER</td></tr>
                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);"><td style="padding: 6px 0; color: var(--text-mute);">Type</td><td class="wt" id="gcd-type" style="padding: 6px 0; text-align: right; font-weight: 600;">Pack</td></tr>
                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);"><td style="padding: 6px 0; color: var(--text-mute);">Price</td><td class="wt" id="gcd-price" style="padding: 6px 0; text-align: right; font-weight: 600;">$599</td></tr>
                  </table>
                </div>
                <div class="mini-section">
                  <div class="mini-h" style="font-size: 12px; font-weight: 700; text-transform: uppercase; color: var(--text-mute); border-bottom: 1px solid var(--border-soft); padding-bottom: 6px; margin-bottom: 10px;"><span>Description</span></div>
                  <p id="gcd-desc" style="font-size:12px; line-height:1.5; color:var(--text-mute); margin: 0;">Ultralight 1-person dyneema shelter.</p>
                </div>
              </div>
              <div class="gc-dialog-foot" style="display: flex; gap: 8px; padding: 20px;">
                <button class="btn" id="gcd-edit" style="flex:1; padding: 10px; border-radius: 8px; font-weight: 600; cursor: pointer;">✎ Edit item</button>
                <button class="btn danger" id="gcd-delete" style="flex:1; padding: 10px; border-radius: 8px; font-weight: 600; cursor: pointer; background: #e74c3c; color: #fff; border: none;">🗑️ Delete</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }
};

// Exporting clean component name
if (typeof global !== 'undefined') {
  global.Component_AllGearManager = Component_AllGearManager;
}

// PR-R4.2: Wrapper functions replacing inline confirm() with shared confirmation modal.
// Used by the sample-gear and delete-item buttons in the template-rendered HTML.
if (typeof window !== 'undefined') {
  // `globalImportDefaultGear` REJECTS on failure (it owns the toast that tells
  // the user why), so this fire-and-forget call must catch — an unawaited
  // rejection here surfaces as an unhandled rejection with no message attached
  // to a button the user actually pressed.
  var _loadSampleGear = function () {
    if (typeof window.globalImportDefaultGear !== 'function') return;
    try {
      var p = window.globalImportDefaultGear();
      if (p && typeof p.catch === 'function') p.catch(function () { /* toast already shown */ });
    } catch (_) { /* toast already shown */ }
  };

  window._confirmLoadSampleGear = function() {
    if (typeof window.globalShowDeleteConfirmModal === 'function') {
      window.globalShowDeleteConfirmModal({
        title: 'Load Sample Gear',
        message: 'Load recommended sample gear? This will overwrite your current closet.',
        confirmLabel: 'Load Samples',
        onConfirm: function() {
          _loadSampleGear();
        }
      });
      return;
    }
    // Fallback: direct execution when modal isn't available
    _loadSampleGear();
  };

  window._confirmDeleteGearItem = function(itemId, btnEl, event) {
    if (typeof window.globalShowDeleteConfirmModal === 'function') {
      window.globalShowDeleteConfirmModal({
        title: 'Delete Gear Item',
        message: 'Delete this item from your gear closet?',
        confirmLabel: 'Delete',
        onConfirm: function() {
          if (typeof window.globalDeleteGearItem === 'function') {
            window.globalDeleteGearItem(itemId, btnEl, event);
          }
        }
      });
      return;
    }
    // Fallback: direct execution when modal isn't available
    if (typeof window.globalDeleteGearItem === 'function') {
      window.globalDeleteGearItem(itemId, btnEl, event);
    }
  };
}
