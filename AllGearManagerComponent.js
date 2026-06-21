/**
 * AllGearManagerComponent: Encapsulates UI logic for rendering the Master Gear Library view.
 */
const AllGearManagerComponent = {
  /**
   * Renders the All Gear Manager table for the Settings UI.
   * @param {Array<Object>} items - An array of Master Gear items.
   * @returns {string} HTML string for the Master Gear Manager.
   */
  render(items) {
    const baseColor = (typeof APP_CONSTANTS !== 'undefined' && APP_CONSTANTS.GEAR_CATEGORIES && APP_CONSTANTS.GEAR_CATEGORIES['base'] && APP_CONSTANTS.GEAR_CATEGORIES['base'].color) || '#3498db';
    const strategyColor = (typeof APP_CONSTANTS !== 'undefined' && APP_CONSTANTS.GEAR_CATEGORIES && APP_CONSTANTS.GEAR_CATEGORIES['strategy'] && APP_CONSTANTS.GEAR_CATEGORIES['strategy'].color) || '#9b59b6';
    const logisticsColor = (typeof APP_CONSTANTS !== 'undefined' && APP_CONSTANTS.GEAR_CATEGORIES && APP_CONSTANTS.GEAR_CATEGORIES['logistics'] && APP_CONSTANTS.GEAR_CATEGORIES['logistics'].color) || '#e67e22';

    const uniqueCategories = [...new Set(items.map(i => i.category || 'Other'))].sort();

    const getCategoryStyles = (category) => {
      const cat = (category || '').toLowerCase();
      if (cat.includes('cloth') || cat.includes('wear') || cat.includes('active') || cat.includes('static') || cat.includes('shell')) {
        return { bg: 'rgba(52, 152, 219, 0.15)', border: 'rgba(52, 152, 219, 0.4)', text: '#5dade2', icon: '👕' };
      }
      if (cat.includes('sleep') || cat.includes('pad') || cat.includes('bag') || cat.includes('quilt') || cat.includes('pillow')) {
        return { bg: 'rgba(155, 89, 182, 0.15)', border: 'rgba(155, 89, 182, 0.4)', text: '#d284f6', icon: '🛌' };
      }
      if (cat.includes('shelter') || cat.includes('tent') || cat.includes('tarp')) {
        return { bg: 'rgba(46, 204, 113, 0.15)', border: 'rgba(46, 204, 113, 0.4)', text: '#2ecc71', icon: '⛺' };
      }
      if (cat.includes('cook') || cat.includes('kitchen') || cat.includes('stove') || cat.includes('food') || cat.includes('pot')) {
        return { bg: 'rgba(241, 196, 15, 0.12)', border: 'rgba(241, 196, 15, 0.4)', text: '#f1c40f', icon: '🍳' };
      }
      if (cat.includes('pack') || cat.includes('bag') || cat.includes('sack')) {
        return { bg: 'rgba(230, 126, 34, 0.15)', border: 'rgba(230, 126, 34, 0.4)', text: '#e67e22', icon: '🎒' };
      }
      if (cat.includes('electr') || cat.includes('power') || cat.includes('lamp') || cat.includes('phone') || cat.includes('camera')) {
        return { bg: 'rgba(52, 73, 94, 0.3)', border: 'rgba(52, 73, 94, 0.6)', text: '#95a5a6', icon: '🔌' };
      }
      if (cat.includes('med') || cat.includes('first aid') || cat.includes('saf') || cat.includes('hyg') || cat.includes('toilet')) {
        return { bg: 'rgba(231, 76, 60, 0.15)', border: 'rgba(231, 76, 60, 0.4)', text: '#ff7675', icon: '🩹' };
      }
      return { bg: 'rgba(255, 255, 255, 0.05)', border: 'rgba(255, 255, 255, 0.15)', text: '#eee', icon: '📦' };
    };

    const rows = items.map((item, idx) => {
      const catStyles = getCategoryStyles(item.category);
      const formattedWeight = item.weight > 0
        ? (item.weight >= 1 ? `${item.weight.toFixed(3)} kg` : `${(item.weight * 1000).toFixed(0)} g`)
        : '-';

      const weightDisplay = item.weight > 0
        ? `<span style="font-weight: 700; color: #fff;">${formattedWeight}</span>`
        : `<span style="opacity: 0.3;">-</span>`;

      let attributeBadges = [];
      if (item.isWorn) {
        attributeBadges.push(`<span class="badge-attr worn-badge" style="background: rgba(149, 165, 166, 0.15); border: 1px solid rgba(149, 165, 166, 0.4); color: #bdc3c7; font-size: 9px; padding: 2px 6px; border-radius: 4px; display: inline-flex; align-items: center; gap: 3px;">👕 Worn</span>`);
      }
      if (item.isConsumable) {
        attributeBadges.push(`<span class="badge-attr consumable-badge" style="background: rgba(230, 126, 34, 0.15); border: 1px solid rgba(230, 126, 34, 0.4); color: #e67e22; font-size: 9px; padding: 2px 6px; border-radius: 4px; display: inline-flex; align-items: center; gap: 3px;">🍶 Consumable</span>`);
      }
      if (attributeBadges.length === 0) {
        attributeBadges.push(`<span style="opacity: 0.25; font-size: 10px;">Packable</span>`);
      }

      const imgHtml = item.imgUrl
        ? `<div class="gear-img-thumb-container" onclick="window.globalViewGearImage('${item.imgUrl.replace(/'/g, "\\'")}', '${item.name.replace(/'/g, "\\'")}')" title="Click to view image" style="width:30px; height:30px; border-radius:6px; overflow:hidden; border:1px solid rgba(255,255,255,0.1); cursor:pointer; background:#111; display:flex; align-items:center; justify-content:center;">
             <img src="${item.imgUrl}" style="width:100%; height:100%; object-fit:cover;" onerror="this.style.display='none'; this.parentNode.innerHTML='🖼️';">
           </div>`
        : `<div style="opacity: 0.2; font-size: 14px; text-align: center; width:30px;">🖼️</div>`;

      const displayNameInline = item.displayName && item.displayName !== item.name
        ? `<span class="gear-display-name-sub" style="font-size: 10.5px; color: #888; font-style: italic; margin-left: 6px; font-weight: normal;">(${item.displayName})</span>`
        : '';

      const tempDisplay = item.tempRange
        ? `<span class="badge-temp" style="background: rgba(52, 152, 219, 0.1); border: 1px solid rgba(52, 152, 219, 0.25); color: #5dade2; font-size: 10px; padding: 2px 6px; border-radius: 4px; display: inline-block;">🌡️ ${item.tempRange}</span>`
        : '<span style="opacity: 0.25; font-size: 10px;">Any</span>';

      return `
        <tr class="agm-gear-row" 
            id="agm-gear-row-${idx}"
            data-category="${(item.category || '').toLowerCase()}"
            data-worn="${item.isWorn ? 'true' : 'false'}"
            data-consumable="${item.isConsumable ? 'true' : 'false'}"
            data-search="${(item.name + ' ' + (item.displayName || '') + ' ' + (item.category || '') + ' ' + (item.brand || '') + ' ' + (item.desc || '') + ' ' + (item.tempRange || '')).toLowerCase()}"
            style="background: ${idx % 2 === 0 ? '#111526' : '#0b1021'};">
          <td class="col-name" title="${item.name}${item.displayName && item.displayName !== item.name ? ` (${item.displayName})` : ''}">
            <span style="font-size: 14px; margin-right: 6px;">${item.icon || '📦'}</span><span style="font-weight: 700; color: #eee; font-size: 12px;">${item.name}</span>${displayNameInline}
          </td>
          <td class="col-cat">
            <span class="badge-activity" style="background:${catStyles.bg}; border:1px solid ${catStyles.border}; color:${catStyles.text}; font-size: 10px; font-weight:600; padding: 2px 6px; border-radius: 6px; display: inline-block;">
              ${catStyles.icon} ${item.category || 'Other'}
            </span>
          </td>
          <td class="col-weight">${weightDisplay}</td>
          <td class="col-brand">${item.brand || '-'}</td>
          <td class="col-desc" title="${item.desc || '-'}">
            ${item.desc || '-'}
          </td>
          <td class="col-type">
            <div style="display: flex; gap: 4px; justify-content: center; align-items: center; white-space: nowrap;">
              ${attributeBadges.join('')}
            </div>
          </td>
          <td class="col-temp">${tempDisplay}</td>
        </tr>`;
    }).join('');

    return `
      <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
      <div class="glm-info-banner" id="agm-info-banner">
        <span>💡</span>
        <div style="flex: 1;">
          <b>Master Gear Library:</b> This dialog showcases all gear items available in your <b>Master Gear Sheet</b>. These elements form the catalog from which automated recommendations are made. Use the options below to search, filter by category or attributes, and check details.
        </div>
      </div>
      <div class="glm-toolbar">
        <div class="glm-toolbar-row glm-top-row">
          <div class="glm-search-wrap">
            <span class="glm-search-icon">🔍</span>
            <input type="text" id="gear-library-search" placeholder="Search item name, brand, description..." 
                   class="glm-search-input"
                   onkeyup="window.globalFilterGearLibraryTable(this.value)">
          </div>
          <div class="glm-stats-wrap">
            <button id="agm-clear-filters" class="glm-clear-btn hidden" onclick="window.globalClearAllGearFilters()" title="Clear all column filters">✕ Clear Filters</button>
            <div class="glm-font-adjust">
              <button class="glm-font-btn font-dec" onclick="window.globalAdjustGearTableFont(-1)" title="Decrease font size">A−</button>
              <button class="glm-font-btn font-inc" onclick="window.globalAdjustGearTableFont(1)" title="Increase font size">A+</button>
            </div>
            <div class="glm-stat-badge total-badge" style="background: rgba(52, 152, 219, 0.12); border: 1px solid rgba(52, 152, 219, 0.35); color: #5dade2;">
              <span class="badge-dot" style="background:${baseColor};"></span>
              <span class="badge-label" id="agm-stats-count">${items.length} items</span>
            </div>
          </div>
        </div>

      </div>

      <div class="logic-manager-container">
        <table class="gear-library-table" id="gear-library-table">
          <thead>
            <tr>
              <th class="col-name" onclick="window.globalSortGearLibraryTable(1)" style="cursor: pointer; text-align: left !important;">
                Name <span class="sort-indicator" style="opacity: 0.4; margin-left: 4px;">⇅</span>
              </th>
              <th class="col-cat" onclick="window.globalSortGearLibraryTable(2)" style="cursor: pointer; text-align: left !important;">
                Category <span class="sort-indicator" style="opacity: 0.4; margin-left: 4px;">⇅</span>
              </th>
              <th class="col-weight" onclick="window.globalSortGearLibraryTable(3)" style="cursor: pointer; text-align: right !important;">
                Weight <span class="sort-indicator" style="opacity: 0.4; margin-left: 4px;">⇅</span>
              </th>
              <th class="col-brand" onclick="window.globalSortGearLibraryTable(4)" style="cursor: pointer; text-align: left !important;">
                Brand <span class="sort-indicator" style="opacity: 0.4; margin-left: 4px;">⇅</span>
              </th>
              <th class="col-desc" onclick="window.globalSortGearLibraryTable(5)" style="cursor: pointer; text-align: left !important;">
                Description <span class="sort-indicator" style="opacity: 0.4; margin-left: 4px;">⇅</span>
              </th>
              <th class="col-type" onclick="window.globalSortGearLibraryTable(6)" style="cursor: pointer; text-align: center !important;">
                Type <span class="sort-indicator" style="opacity: 0.4; margin-left: 4px;">⇅</span>
              </th>
              <th class="col-temp" onclick="window.globalSortGearLibraryTable(7)" style="cursor: pointer; text-align: center !important;">
                Temperature <span class="sort-indicator" style="opacity: 0.4; margin-left: 4px;">⇅</span>
              </th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
          <tr class="logic-empty-state" id="agm-empty-state" style="display:none;"><td colspan="7" style="text-align:center; padding:40px; opacity:0.35; font-style:italic; font-size:13px;">No gear items found matching filters.</td></tr>
        </table>
      </div>

      <style>
        :root {
          --font-family: 'Inter', sans-serif;
        }
        /* Column Dimensions & Alignment */
        .col-name { max-width: 250px !important; overflow: hidden !important; text-overflow: ellipsis !important; white-space: nowrap !important; text-align: left !important; }
        .col-cat { text-align: left !important; }
        .col-weight { text-align: right !important; }
        .col-brand { text-align: left !important; }
        .col-desc { max-width: 350px !important; overflow: hidden !important; text-overflow: ellipsis !important; white-space: nowrap !important; text-align: left !important; }
        .col-type { text-align: center !important; }
        .col-temp { text-align: center !important; }


        
        /* Info Banner */
        .glm-info-banner {
          background: rgba(52, 152, 219, 0.05) !important;
          border: 1px solid rgba(52, 152, 219, 0.15) !important;
          border-radius: 12px !important;
          padding: 12px 16px !important;
          margin-bottom: 16px !important;
          color: #b0c4de !important;
          font-size: 11.5px !important;
          line-height: 1.5 !important;
          font-family: var(--font-family) !important;
          display: flex !important;
          align-items: flex-start !important;
          gap: 10px !important;
          box-sizing: border-box !important;
        }
        .glm-info-banner span {
          font-size: 14px !important;
          line-height: 1.2 !important;
        }

        /* Toolbar */
        .glm-toolbar {
          background: linear-gradient(135deg, rgba(255, 255, 255, 0.03), rgba(255, 255, 255, 0.01)) !important;
          border: 1px solid rgba(255, 255, 255, 0.06) !important;
          border-radius: 14px !important;
          padding: 12px 16px !important;
          margin-bottom: 20px !important;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.2) !important;
          backdrop-filter: blur(10px) !important;
          display: flex !important;
          flex-direction: column !important;
          gap: 12px !important;
        }
        .glm-toolbar-row {
          display: flex !important;
          align-items: center !important;
          justify-content: space-between !important;
          gap: 16px !important;
          width: 100% !important;
        }
        .glm-search-wrap {
          position: relative !important;
          flex: 1 !important;
          max-width: 400px !important;
          height: 36px !important;
          display: flex !important;
          align-items: center !important;
          margin: 0 !important;
        }
        .glm-search-icon {
          position: absolute !important;
          left: 12px !important;
          font-size: 14px !important;
          opacity: 0.5 !important;
          pointer-events: none !important;
        }
        .glm-search-input {
          width: 100% !important;
          height: 100% !important;
          background: rgba(255, 255, 255, 0.03) !important;
          border: 1px solid rgba(255, 255, 255, 0.08) !important;
          border-radius: 10px !important;
          padding: 0 16px 0 36px !important;
          color: #fff !important;
          font-size: 12px !important;
          font-family: var(--font-family) !important;
          outline: none !important;
          transition: all 0.2s ease !important;
          box-sizing: border-box !important;
        }
        .glm-search-input:focus {
          border-color: rgba(52, 152, 219, 0.5) !important;
          background: rgba(255, 255, 255, 0.06) !important;
          box-shadow: 0 0 10px rgba(52, 152, 219, 0.15) !important;
        }
        .glm-stats-wrap {
          display: flex !important;
          align-items: center !important;
          gap: 12px !important;
        }
        .glm-clear-btn {
          background: rgba(231, 76, 60, 0.1) !important;
          border: 1px solid rgba(231, 76, 60, 0.25) !important;
          color: #ff7675 !important;
          font-size: 11px !important;
          font-weight: 700 !important;
          text-transform: uppercase !important;
          letter-spacing: 0.5px !important;
          cursor: pointer !important;
          padding: 0 14px !important;
          border-radius: 20px !important;
          height: 32px !important;
          display: inline-flex !important;
          align-items: center !important;
          justify-content: center !important;
          gap: 6px !important;
          transition: all 0.2s ease !important;
          box-sizing: border-box !important;
          margin: 0 !important;
        }
        .glm-clear-btn:hover {
          background: rgba(231, 76, 60, 0.22) !important;
          border-color: rgba(231, 76, 60, 0.45) !important;
        }
        .glm-clear-btn.hidden {
          display: none !important;
        }
        .glm-font-adjust {
          display: flex !important;
          border: 1px solid rgba(255, 255, 255, 0.08) !important;
          border-radius: 8px !important;
          overflow: hidden !important;
          background: rgba(255, 255, 255, 0.02) !important;
        }
        .glm-font-btn {
          background: transparent !important;
          border: none !important;
          color: rgba(255, 255, 255, 0.6) !important;
          cursor: pointer !important;
          font-size: 11px !important;
          font-weight: 700 !important;
          width: 28px !important;
          height: 28px !important;
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          transition: all 0.2s ease !important;
          outline: none !important;
          margin: 0 !important;
          padding: 0 !important;
        }
        .glm-font-btn:hover {
          background: rgba(255, 255, 255, 0.06) !important;
          color: #fff !important;
        }
        .glm-font-btn:active {
          background: rgba(255, 255, 255, 0.1) !important;
        }
        .glm-stat-badge {
          display: inline-flex !important;
          align-items: center !important;
          gap: 6px !important;
          padding: 6px 12px !important;
          border-radius: 10px !important;
          font-size: 11.5px !important;
          font-weight: 700 !important;
          font-family: var(--font-family) !important;
        }
        .badge-dot {
          width: 6px !important;
          height: 6px !important;
          border-radius: 50% !important;
          display: inline-block !important;
        }

        /* Container & Table styling */
        .logic-manager-container {
          background: rgba(11, 15, 30, 0.4) !important;
          border: 1px solid rgba(255, 255, 255, 0.06) !important;
          border-radius: 16px !important;
          overflow: hidden !important;
          overflow-x: auto !important;
          box-shadow: inset 0 0 20px rgba(0, 0, 0, 0.4), 0 10px 30px rgba(0,0,0,0.3) !important;
          backdrop-filter: blur(15px) !important;
        }
        .gear-library-table {
          width: 100% !important;
          min-width: 1115px !important;
          table-layout: auto !important;
          border-collapse: collapse !important;
          text-align: left !important;
          font-family: var(--font-family) !important;
        }
        .gear-library-table th {
          background: rgba(16, 20, 38, 0.95) !important;
          color: #fff !important;
          font-weight: 700 !important;
          font-size: 11px !important;
          text-transform: uppercase !important;
          letter-spacing: 0.8px !important;
          padding: 12px 12px !important;
          border-bottom: 1.5px solid rgba(255, 255, 255, 0.08) !important;
          vertical-align: middle !important;
          box-sizing: border-box !important;
          position: sticky !important;
          top: 0 !important;
          z-index: 10 !important;
          white-space: nowrap !important;
          text-align: left !important;
        }
        .gear-library-table td {
          padding: 8px 12px !important;
          border-bottom: 1px solid rgba(255, 255, 255, 0.04) !important;
          vertical-align: middle !important;
          color: rgba(255, 255, 255, 0.8) !important;
          white-space: nowrap !important;
        }
        /* Sort indicators */
        .sort-indicator {
          display: inline-block;
          margin-left: 4px;
          transition: all 0.2s ease;
          font-family: monospace;
          font-size: 10px;
        }
        .agm-gear-row {
          transition: background-color 0.2s ease !important;
          animation: fadeInRow 0.25s ease-out forwards !important;
        }
        .agm-gear-row:hover {
          background-color: rgba(255, 255, 255, 0.02) !important;
        }
        @keyframes fadeInRow {
          from { opacity: 0; transform: translateY(2px); }
          to { opacity: 1; transform: translateY(0); }
        }

        /* Search highlights */
        .search-match {
          background: rgba(241, 196, 15, 0.25) !important;
          color: #fff !important;
          border-radius: 2px !important;
          padding: 0 2px !important;
          box-shadow: 0 0 4px rgba(241, 196, 15, 0.4) !important;
        }

        /* Large Image Preview Modal */
        #gear-image-lightbox {
          position: fixed !important;
          top: 0 !important;
          left: 0 !important;
          width: 100vw !important;
          height: 100vh !important;
          background: rgba(0,0,0,0.85) !important;
          z-index: 100000 !important;
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          opacity: 0;
          pointer-events: none;
          transition: opacity 0.25s ease !important;
        }
        #gear-image-lightbox.active {
          opacity: 1 !important;
          pointer-events: auto !important;
        }
        .lightbox-content {
          max-width: 90% !important;
          max-height: 80% !important;
          border-radius: 12px !important;
          box-shadow: 0 20px 50px rgba(0,0,0,0.8) !important;
          border: 1px solid rgba(255,255,255,0.15) !important;
          transform: scale(0.95);
          transition: transform 0.25s ease !important;
        }
        #gear-image-lightbox.active .lightbox-content {
          transform: scale(1) !important;
        }
        .lightbox-close {
          position: absolute !important;
          top: 20px !important;
          right: 30px !important;
          color: #fff !important;
          font-size: 36px !important;
          font-weight: bold !important;
          cursor: pointer !important;
          opacity: 0.7 !important;
          transition: opacity 0.2s !important;
        }
        .lightbox-close:hover {
          opacity: 1 !important;
        }
        .lightbox-title {
          position: absolute !important;
          bottom: 20px !important;
          left: 50% !important;
          transform: translateX(-50%) !important;
          color: #fff !important;
          font-family: var(--font-family) !important;
          font-size: 16px !important;
          font-weight: 700 !important;
          text-shadow: 0 2px 10px rgba(0,0,0,0.8) !important;
          background: rgba(0,0,0,0.6) !important;
          padding: 8px 16px !important;
          border-radius: 20px !important;
          border: 1px solid rgba(255,255,255,0.08) !important;
        }
      </style>

      <div id="gear-image-lightbox" onclick="window.globalCloseGearImageLightbox()">
        <span class="lightbox-close">&times;</span>
        <img class="lightbox-content" id="lightbox-img" src="" onclick="event.stopPropagation()">
        <div class="lightbox-title" id="lightbox-title">Gear Preview</div>
      </div>

      <script>
        // Highlighting query inside container
        function highlightSearchQuery(container, query) {
          removeHighlights(container);
          if (!query) return;

          const walk = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, null, false);
          let n;
          const textNodes = [];
          while (n = walk.nextNode()) {
            if (n.parentNode.tagName !== 'SCRIPT' && n.parentNode.tagName !== 'STYLE' && n.parentNode.tagName !== 'SELECT' && n.parentNode.tagName !== 'OPTION') {
              textNodes.push(n);
            }
          }

          textNodes.forEach(node => {
            const text = node.nodeValue;
            const lowerText = text.toLowerCase();
            const index = lowerText.indexOf(query);
            if (index !== -1) {
              const span = document.createElement('span');
              span.className = 'highlight-temp-wrap';
              let lastIdx = 0;
              let html = '';
              let currentText = text;
              let lower = currentText.toLowerCase();
              let idx = lower.indexOf(query);

              while (idx !== -1) {
                html += currentText.substring(lastIdx, idx) + '<span class="search-match">' + currentText.substring(idx, idx + query.length) + '</span>';
                currentText = currentText.substring(idx + query.length);
                lower = currentText.toLowerCase();
                idx = lower.indexOf(query);
              }
              html += currentText;
              
              const replacement = document.createElement('span');
              replacement.innerHTML = html;
              node.parentNode.replaceChild(replacement, node);
            }
          });
        }

        function removeHighlights(container) {
          const matches = container.querySelectorAll('.search-match');
          matches.forEach(match => {
            const parent = match.parentNode;
            parent.replaceChild(document.createTextNode(match.textContent), match);
            parent.normalize();
          });
          const wraps = container.querySelectorAll('.highlight-temp-wrap');
          wraps.forEach(wrap => {
            const parent = wrap.parentNode;
            while (wrap.firstChild) {
              parent.insertBefore(wrap.firstChild, wrap);
            }
            parent.removeChild(wrap);
            parent.normalize();
          });
        }

        window.globalFilterGearLibraryTable = function(val) {
          const searchInput = document.getElementById('gear-library-search');
          const query = (val !== undefined ? val : searchInput?.value || '').toLowerCase();

          const table = document.getElementById('gear-library-table');
          const rows = table.querySelectorAll('tbody tr.agm-gear-row');
          const emptyState = document.getElementById('agm-empty-state');
          let visibleCount = 0;

          const clearBtn = document.getElementById('agm-clear-filters');
          const hasActiveFilter = !!query;
          if (clearBtn) clearBtn.classList.toggle('hidden', !hasActiveFilter);

          rows.forEach(row => {
            const text = row.getAttribute('data-search') || '';
            const isVisible = !query || text.includes(query);
            row.style.display = isVisible ? '' : 'none';
            if (isVisible) visibleCount++;
          });

          const countLabel = document.getElementById('agm-stats-count');
          if (countLabel) countLabel.textContent = visibleCount + ' items';

          highlightSearchQuery(table.querySelector('tbody'), query);
          if (emptyState) emptyState.style.display = visibleCount === 0 ? '' : 'none';
        };

        window.globalClearAllGearFilters = function() {
          const searchInput = document.getElementById('gear-library-search');
          if (searchInput) searchInput.value = '';
          window.globalFilterGearLibraryTable();
        };

        window.globalAdjustGearTableFont = function(change) {
          const table = document.getElementById('gear-library-table');
          if (table) {
            let currentSize = parseInt(localStorage.getItem('agm-table-font-size') || '11', 10);
            currentSize = Math.max(9, Math.min(16, currentSize + change));
            table.style.setProperty('--table-font-size', currentSize + 'px');
            table.querySelectorAll('td').forEach(td => td.style.fontSize = currentSize + 'px');
            localStorage.setItem('agm-table-font-size', currentSize.toString());
          }
        };

        // Sort state
        let currentSortCol = -1;
        let currentSortAsc = true;

        window.globalSortGearLibraryTable = function(colIndex) {
          const table = document.getElementById('gear-library-table');
          const tbody = table.querySelector('tbody');
          const rows = Array.from(tbody.querySelectorAll('tr.agm-gear-row'));
          const ths = table.querySelectorAll('thead th');

          if (currentSortCol === colIndex) {
            currentSortAsc = !currentSortAsc;
          } else {
            currentSortCol = colIndex;
            currentSortAsc = true;
          }

          // Update sorting indicators
          ths.forEach((th, idx) => {
            const indicator = th.querySelector('.sort-indicator');
            if (indicator) {
              if (idx === (colIndex - 1)) {
                indicator.textContent = currentSortAsc ? '▲' : '▼';
                indicator.style.opacity = '1';
              } else {
                indicator.textContent = '⇅';
                indicator.style.opacity = '0.4';
              }
            }
          });

          rows.sort((a, b) => {
            let valA = '';
            let valB = '';

            if (colIndex === 1) { // Name
              valA = a.querySelector('.col-name').innerText.trim().toLowerCase();
              valB = b.querySelector('.col-name').innerText.trim().toLowerCase();
            } else if (colIndex === 2) { // Category
              valA = a.querySelector('.col-cat').innerText.trim().toLowerCase();
              valB = b.querySelector('.col-cat').innerText.trim().toLowerCase();
            } else if (colIndex === 3) { // Weight
              const textA = a.querySelector('.col-weight').innerText.trim();
              const textB = b.querySelector('.col-weight').innerText.trim();
              
              const parseWeight = (txt) => {
                if (!txt || txt === '-') return -1;
                const match = txt.match(/([0-9.]+)\s*(g|kg)/i);
                if (!match) return parseFloat(txt) || 0;
                const num = parseFloat(match[1]);
                const unit = match[2].toLowerCase();
                return unit === 'g' ? num / 1000 : num;
              };

              valA = parseWeight(textA);
              valB = parseWeight(textB);
              return currentSortAsc ? valA - valB : valB - valA;
            } else if (colIndex === 4) { // Brand
              valA = a.querySelector('.col-brand').innerText.trim().toLowerCase();
              valB = b.querySelector('.col-brand').innerText.trim().toLowerCase();
            } else if (colIndex === 5) { // Description
              valA = a.querySelector('.col-desc').innerText.trim().toLowerCase();
              valB = b.querySelector('.col-desc').innerText.trim().toLowerCase();
            } else if (colIndex === 6) { // Type
              valA = a.querySelector('.col-type').innerText.trim().toLowerCase();
              valB = b.querySelector('.col-type').innerText.trim().toLowerCase();
            } else if (colIndex === 7) { // Temperature
              valA = a.querySelector('.col-temp').innerText.trim().toLowerCase();
              valB = b.querySelector('.col-temp').innerText.trim().toLowerCase();
            }

            if (valA < valB) return currentSortAsc ? -1 : 1;
            if (valA > valB) return currentSortAsc ? 1 : -1;
            return 0;
          });

          rows.forEach(r => tbody.appendChild(r));
        };

        // Lightbox Functions
        window.globalViewGearImage = function(url, title) {
          const lightbox = document.getElementById('gear-image-lightbox');
          const img = document.getElementById('lightbox-img');
          const titleEl = document.getElementById('lightbox-title');

          if (lightbox && img && titleEl) {
            img.src = url;
            titleEl.textContent = title;
            lightbox.classList.add('active');
          }
        };

        window.globalCloseGearImageLightbox = function() {
          const lightbox = document.getElementById('gear-image-lightbox');
          if (lightbox) lightbox.classList.remove('active');
        };

        // Restore font preference on load
        const storedSize = localStorage.getItem('agm-table-font-size');
        if (storedSize) {
          const table = document.getElementById('gear-library-table');
          if (table) {
            table.style.setProperty('--table-font-size', storedSize + 'px');
            table.querySelectorAll('td').forEach(td => td.style.fontSize = storedSize + 'px');
          }
        }
      </script>
    `;
  }
};
