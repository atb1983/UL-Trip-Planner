/**
 * Component_AllGearManager: Encapsulates the UI logic for rendering the Master Gear Library table.
 */
const Component_AllGearManager = {
  /**
   * Renders the Master Gear Library table.
   * @param {Array<Object>} items - An array of gear library items.
   * @returns {string} HTML string for the gear manager.
   */
  render(items, viewMode = 'list', currentWeightUnit = 'g') {
    const hasItems = items && items.length > 0;
    const itemsList = hasItems ? items : [];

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

    const escapeHtmlAttr = (str) => {
      if (!str) return '';
      return str.toString().replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    };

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

    const renderTableHeaderHtml = () => `
      <tr>
        <th class="col-gear-select"><input type="checkbox" id="agm-select-all" onclick="window.globalToggleSelectAllGear(this)"></th>
        <th class="col-gear-img">📷 Img</th>
        <th class="col-gear-name" onclick="window.globalSortGearTable('col-gear-name', event)" style="cursor: pointer;">
          <div class="header-title-wrap">
            <span>📦 Item Name <span class="sort-indicator">⇅</span></span>
            <button id="trigger-filter-name" class="header-filter-trigger" onclick="window.globalToggleHeaderFilterPopover('name', event)" title="Filter Name">🔍</button>
            <div id="popover-filter-name" class="header-filter-popover hidden" onclick="event.stopPropagation()">
              <input type="text" id="header-filter-name" placeholder="Filter name..." class="header-filter-input" onkeyup="window.globalFilterGearTable()">
            </div>
          </div>
        </th>
        <th class="col-gear-brand" onclick="window.globalSortGearTable('col-gear-brand', event)" style="cursor: pointer;">
          <div class="header-title-wrap">
            <span>🏷️ Brand <span class="sort-indicator">⇅</span></span>
            <button id="trigger-filter-brand" class="header-filter-trigger" onclick="window.globalToggleHeaderFilterPopover('brand', event)" title="Filter Brand">🔍</button>
            <div id="popover-filter-brand" class="header-filter-popover hidden" onclick="event.stopPropagation()">
              <input type="text" id="header-filter-brand" placeholder="Filter brand..." class="header-filter-input" onkeyup="window.globalFilterGearTable()">
            </div>
          </div>
        </th>
        <th class="col-gear-category" onclick="window.globalSortGearTable('col-gear-category', event)" style="cursor: pointer;">
          <div class="header-title-wrap">
            <span>📂 Category <span class="sort-indicator">⇅</span></span>
            <button id="trigger-filter-category" class="header-filter-trigger" onclick="window.globalToggleHeaderFilterPopover('category', event)" title="Filter Category">🔍</button>
            <div id="popover-filter-category" class="header-filter-popover hidden" onclick="event.stopPropagation()">
              <input type="text" id="header-filter-category" placeholder="Filter category..." class="header-filter-input" onkeyup="window.globalFilterGearTable()">
            </div>
          </div>
        </th>
        <th class="col-gear-weight" onclick="window.globalSortGearTable('col-gear-weight', event)" style="cursor: pointer;">
          <div class="header-title-wrap">
            <span>⚖️ Weight <span class="sort-indicator">⇅</span></span>
            <button id="trigger-filter-weight" class="header-filter-trigger" onclick="window.globalToggleHeaderFilterPopover('weight', event)" title="Filter Weight">🔍</button>
            <div id="popover-filter-weight" class="header-filter-popover hidden" onclick="event.stopPropagation()">
              <div class="range-filter-row">
                <input type="number" id="header-filter-weight-min" placeholder="Min" class="header-filter-input-small" onkeyup="window.globalFilterGearTable()" onchange="window.globalFilterGearTable()">
                <span>-</span>
                <input type="number" id="header-filter-weight-max" placeholder="Max" class="header-filter-input-small" onkeyup="window.globalFilterGearTable()" onchange="window.globalFilterGearTable()">
              </div>
            </div>
          </div>
        </th>
        <th class="col-gear-desc">
          <div class="header-title-wrap">
            <span>📝 Description</span>
            <button id="trigger-filter-desc" class="header-filter-trigger" onclick="window.globalToggleHeaderFilterPopover('desc', event)" title="Filter Description">🔍</button>
            <div id="popover-filter-desc" class="header-filter-popover hidden" onclick="event.stopPropagation()">
              <input type="text" id="header-filter-desc" placeholder="Filter desc..." class="header-filter-input" onkeyup="window.globalFilterGearTable()">
            </div>
          </div>
        </th>
        <th class="col-gear-wtype">
          <div class="header-title-wrap">
            <span>⚙️ Type</span>
            <button id="trigger-filter-wtype" class="header-filter-trigger" onclick="window.globalToggleHeaderFilterPopover('wtype', event)" title="Filter Type">🔍</button>
            <div id="popover-filter-wtype" class="header-filter-popover hidden" onclick="event.stopPropagation()">
              <select id="header-filter-wtype" class="header-filter-input" onchange="window.globalFilterGearTable()">
                <option value="">All Types</option>
                <option value="0">Carry</option>
                <option value="1">Worn</option>
                <option value="2">Consumable</option>
              </select>
            </div>
          </div>
        </th>
        <th class="col-gear-actions">⚙️ Actions</th>
      </tr>
    `;

    const renderRowHtml = (item, idx) => {
      const linkHtml = item.url
        ? `<a href="${item.url}" target="_blank" onclick="event.stopPropagation()" class="gear-url-link" title="View product link">🔗</a>`
        : `<span class="gear-url-link disabled" style="opacity: 0.25; cursor: default; filter: grayscale(1); margin-left: 4px;" title="No product link available">🔗</span>`;

      const mainImg = item.imgUrl
        ? `<div class="gear-img-container"><img class="gear-thumb" src="${item.imgUrl}" alt="${escapeHtmlAttr(item.name)}" loading="lazy" onclick="window.globalShowImagePreview('${item.imgUrl}', '${item.name.replace(/'/g, "\\'")}', event)"></div>`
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
      if ((item.bestForTemp && item.bestForTemp !== 'any') || (item.bestForActivity && item.bestForActivity !== 'any')) {
        metaHtml += '<div style="margin-top: 4px; display: flex; gap: 4px; flex-wrap: wrap; line-height: 1;">';
        if (item.bestForTemp && item.bestForTemp !== 'any') {
          const tempRanges = globalThis.UNIFIED_TEMP_RANGES || [];
          const tempObj = tempRanges.find(t => t.val === item.bestForTemp) || { label: item.bestForTemp, i: '🌡️' };
          metaHtml += `<span style="font-size: 9px; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.08); padding: 2px 5px; border-radius: 4px; color: #b0c4de; display: inline-flex; align-items: center; gap: 2px;">${tempObj.i} ${tempObj.label}</span>`;
        }
        if (item.bestForActivity && item.bestForActivity !== 'any') {
          metaHtml += `<span style="font-size: 9px; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.08); padding: 2px 5px; border-radius: 4px; color: #b0c4de; display: inline-flex; align-items: center; gap: 2px;">${item.bestForActivity}</span>`;
        }
        metaHtml += '</div>';
      }

      return `
        <tr class="agm-gear-row" 
            data-index="${idx}"
            data-name="${escapeHtmlAttr(item.name)}"
            data-display="${escapeHtmlAttr(item.displayName || '')}"
            data-brand="${escapeHtmlAttr(item.brand || '')}"
            data-category="${escapeHtmlAttr(item.category || '')}"
            data-weight="${item.weight || 0}"
            data-desc="${escapeHtmlAttr(item.desc || '')}"
            data-img="${escapeHtmlAttr(item.imgUrl || '')}"
            data-url="${escapeHtmlAttr(item.url || '')}"
            data-best-for-temp="${escapeHtmlAttr(item.bestForTemp || 'any')}"
            data-best-for-activity="${escapeHtmlAttr(item.bestForActivity || 'any')}"
            data-weight-type="${item.markedAsWeightType || 0}"
            data-tags="${escapeHtmlAttr(JSON.stringify(tagsList))}"
            data-search="${escapeHtmlAttr(searchStr)}">
          <td class="col-gear-select">
            <input type="checkbox" class="agm-row-select" data-name="${escapeHtmlAttr(item.name)}" onclick="window.globalToggleGearRowSelect(event)">
          </td>
          <td class="col-gear-img">${imgCell}</td>
          
          <td class="col-gear-name agm-editable-cell" onclick="window.globalStartCellEdit(this, event)">
            <div class="view-mode">
              <div class="gear-item-name-wrap">
                <span class="gear-item-name-text">${item.name}</span>
                ${metaHtml}
              </div>
              <span class="cell-pencil">✏️</span>
            </div>
            <div class="edit-mode">
              <div class="cell-edit-wrapper">
                <input type="text" class="agm-inline-input agm-input-name" placeholder="Item Name" value="${escapeHtmlAttr(item.name)}" onkeydown="if(event.key==='Enter') window.globalSaveCellEdit(this, event); else if(event.key==='Escape') window.globalCancelCellEdit(this, event);">
                <div class="cell-actions">
                  <span class="cell-action-btn" onclick="window.globalSaveCellEdit(this, event)" title="Save">✔️</span>
                  <span class="cell-action-btn" onclick="window.globalCancelCellEdit(this, event)" title="Cancel">❌</span>
                </div>
              </div>
            </div>
          </td>
          
          <td class="col-gear-brand agm-editable-cell" onclick="window.globalStartCellEdit(this, event)">
            <div class="view-mode">
              <span>${item.brand || '-'}</span>
              <span class="cell-pencil">✏️</span>
            </div>
            <div class="edit-mode">
              <div class="cell-edit-wrapper">
                <input type="text" class="agm-inline-input agm-input-brand" list="agm-brand-suggestions" value="${escapeHtmlAttr(item.brand || '')}" onkeydown="if(event.key==='Enter') window.globalSaveCellEdit(this, event); else if(event.key==='Escape') window.globalCancelCellEdit(this, event);">
                <div class="cell-actions">
                  <span class="cell-action-btn" onclick="window.globalSaveCellEdit(this, event)" title="Save">✔️</span>
                  <span class="cell-action-btn" onclick="window.globalCancelCellEdit(this, event)" title="Cancel">❌</span>
                </div>
              </div>
            </div>
          </td>
          
          <td class="col-gear-category agm-editable-cell" onclick="window.globalStartCellEdit(this, event)">
            <div class="view-mode">
              ${getCategoryBadge(item.category || 'Other')}
              <span class="cell-pencil">✏️</span>
            </div>
            <div class="edit-mode">
              <div class="cell-edit-wrapper">
                <input type="text" class="agm-inline-input agm-input-category" list="agm-category-suggestions" value="${escapeHtmlAttr(item.category || '')}" onkeydown="if(event.key==='Enter') window.globalSaveCellEdit(this, event); else if(event.key==='Escape') window.globalCancelCellEdit(this, event);">
                <div class="cell-actions">
                  <span class="cell-action-btn" onclick="window.globalSaveCellEdit(this, event)" title="Save">✔️</span>
                  <span class="cell-action-btn" onclick="window.globalCancelCellEdit(this, event)" title="Cancel">❌</span>
                </div>
              </div>
            </div>
          </td>
          
          <td class="col-gear-weight agm-editable-cell" onclick="window.globalStartCellEdit(this, event)">
            <div class="view-mode">
              <span class="badge-weight">${weightDisplay}</span>
              <span class="cell-pencil">✏️</span>
            </div>
            <div class="edit-mode">
              <div class="cell-edit-wrapper agm-weight-edit-container">
                <input type="number" step="any" class="agm-inline-input agm-input-weight" value="${item.weight || 0}" onkeydown="if(event.key==='Enter') window.globalSaveCellEdit(this, event); else if(event.key==='Escape') window.globalCancelCellEdit(this, event);">
                <span class="agm-weight-unit-label" style="font-size: 10px; color: #888;">g</span>
                <div class="cell-actions">
                  <span class="cell-action-btn" onclick="window.globalSaveCellEdit(this, event)" title="Save">✔️</span>
                  <span class="cell-action-btn" onclick="window.globalCancelCellEdit(this, event)" title="Cancel">❌</span>
                </div>
              </div>
            </div>
          </td>
          <td class="col-gear-desc agm-editable-cell" onclick="window.globalStartCellEdit(this, event)">
            <div class="view-mode">
              <div class="gear-desc-text" title="${cleanDesc}">${item.desc || '-'}</div>
              <span class="cell-pencil">✏️</span>
            </div>
            <div class="edit-mode">
              <div class="cell-edit-wrapper" style="align-items: flex-end;">
                <textarea class="agm-inline-textarea agm-input-desc" style="height: 36px; resize: vertical;" onkeydown="if(event.key==='Enter' && !event.shiftKey) { event.preventDefault(); window.globalSaveCellEdit(this, event); } else if(event.key==='Escape') { window.globalCancelCellEdit(this, event); }">${item.desc || ''}</textarea>
                <div class="cell-actions" style="flex-direction: column; gap: 4px;">
                  <span class="cell-action-btn" onclick="window.globalSaveCellEdit(this, event)" title="Save">✔️</span>
                  <span class="cell-action-btn" onclick="window.globalCancelCellEdit(this, event)" title="Cancel">❌</span>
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
          
          <td class="col-gear-actions">
            <div class="action-buttons-wrap">
              <button class="action-btn btn-edit" onclick="window.globalShowEditGearModalFromRow('${cleanName}', event)" title="Edit Item (✏️)">✏️</button>
              <button class="action-btn btn-delete" onclick="window.globalDeleteGearItem('${cleanName}', this, event)" title="Delete Item">🗑️</button>
            </div>
          </td>
        </tr>`;
    };

    let tableHtml = "";
    if (viewMode === 'grouped') {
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
          <div class="agm-category-group-wrapper" style="margin-bottom: 25px; background: rgba(255,255,255,0.01); border: 1px solid rgba(255,255,255,0.04); border-radius: 12px; padding: 15px;">
            <h3 style="margin: 0 0 12px 0; font-size: 13px; font-weight: 800; color: var(--accent); letter-spacing: 0.5px; text-transform: uppercase; display: flex; align-items: center; gap: 8px;">
              📁 ${cat.toUpperCase()} 
              <span style="font-size: 10px; background: rgba(52, 152, 219, 0.15); color: var(--accent); padding: 2px 6px; border-radius: 4px;">${groups[cat].length}</span>
            </h3>
            <table class="gear-table" style="margin-bottom: 0;">
              <thead>${renderTableHeaderHtml()}</thead>
              <tbody>${groupRows}</tbody>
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
              <td colspan="10" style="text-align:center; padding:40px 20px; color:#a0aec0; font-family:'Inter',sans-serif; background:rgba(0,0,0,0.15);">
                <div style="font-size:16px; font-weight:700; margin-bottom:12px; color:var(--accent, #3498db); display:flex; align-items:center; justify-content:center; gap:8px;">
                  <span>📦</span> Gear Inventory is Empty
                </div>
                <div style="font-size:12px; max-width:520px; margin:0 auto 24px auto; opacity:0.8; line-height:1.5;">
                  Set up your gear closet to start optimizing your pack weight. Choose one of the options below to get started:
                </div>
                <div style="display:flex; justify-content:center; gap:16px; max-width:620px; margin:0 auto; flex-wrap:wrap;">
                  <!-- Option 1: Default Values -->
                  <div style="flex:1; min-width:170px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:15px; display:flex; flex-direction:column; justify-content:space-between; align-items:center; gap:12px; box-sizing:border-box;">
                    <div style="font-weight:700; font-size:11px; text-transform:uppercase; color:#2ecc71; letter-spacing:0.5px;">Default Data</div>
                    <div style="font-size:10px; opacity:0.6; line-height:1.3; text-align:center; min-height:36px; display:flex; align-items:center;">Load recommended sample gear library to get started instantly.</div>
                    <button type="button" class="settings-import-btn" style="width:auto !important; padding:6px 12px !important; font-size:10px !important; margin:0 !important; font-weight:600; cursor:pointer; display:inline-flex !important; align-items:center; gap:4px; height:auto !important;" onclick="if(confirm('Load recommended sample gear? This will overwrite your current inventory.')) { window.globalImportDefaultGear(); }">
                      ✨ Load Defaults
                    </button>
                  </div>
                  <!-- Option 2: Import CSV -->
                  <div style="flex:1; min-width:170px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:15px; display:flex; flex-direction:column; justify-content:space-between; align-items:center; gap:12px; box-sizing:border-box;">
                    <div style="font-weight:700; font-size:11px; text-transform:uppercase; color:#3498db; letter-spacing:0.5px;">Import CSV</div>
                    <div style="font-size:10px; opacity:0.6; line-height:1.3; text-align:center; min-height:36px; display:flex; align-items:center;">Upload your CSV file exported from PackWizard or another app.</div>
                    <button type="button" class="settings-import-btn" style="width:auto !important; padding:6px 12px !important; font-size:10px !important; margin:0 !important; font-weight:600; cursor:pointer; display:inline-flex !important; align-items:center; gap:4px; height:auto !important;" onclick="window.globalClickSelectFile()">
                      📁 Upload File
                    </button>
                  </div>
                  <!-- Option 3: Create Scratch -->
                  <div style="flex:1; min-width:170px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:15px; display:flex; flex-direction:column; justify-content:space-between; align-items:center; gap:12px; box-sizing:border-box;">
                    <div style="font-weight:700; font-size:11px; text-transform:uppercase; color:#e74c3c; letter-spacing:0.5px;">From Scratch</div>
                    <div style="font-size:10px; opacity:0.6; line-height:1.3; text-align:center; min-height:36px; display:flex; align-items:center;">Start with a clean slate and add items manually as you go.</div>
                    <button type="button" class="settings-import-btn" style="width:auto !important; padding:6px 12px !important; font-size:10px !important; margin:0 !important; font-weight:600; cursor:pointer; display:inline-flex !important; align-items:center; gap:4px; height:auto !important;" onclick="window.globalShowAddGearModal()">
                      ➕ Add Item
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
      <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
      <div class="agm-info-banner" id="agm-info-banner">
        <span>💡</span>
        <div style="flex: 1;">
          <b>Gear Inventory:</b> This library displays all gear items imported or added to your gear inventory. You can search items, edit them, toggle preferences, or apply bulk updates. Click on any thumbnail image to see a larger view.
        </div>
        <button type="button" class="agm-info-close" onclick="this.parentElement.style.display='none'; localStorage.setItem('hide_agm_info_banner','true');" title="Dismiss forever">&times;</button>
      </div>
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
                  <button id="agm-settings-unit-g" class="agm-unit-btn ${currentWeightUnit === 'g' ? 'active' : ''}" onclick="window.globalSetWeightUnit('g')" title="Grams">g</button>
                  <button id="agm-settings-unit-oz" class="agm-unit-btn ${currentWeightUnit === 'oz' ? 'active' : ''}" onclick="window.globalSetWeightUnit('oz')" title="Ounces">oz</button>
                </div>
              </div>
              <!-- View Mode Layout -->
              <div class="settings-row">
                <span class="settings-label">View Layout</span>
                <div class="agm-unit-toggle" style="margin: 0; display: flex;">
                  <button id="agm-view-btn-list" class="agm-unit-btn ${viewMode === 'list' ? 'active' : ''}" onclick="window.globalSetAgmViewMode('list')" title="Single List Layout" style="flex: 1;">📋</button>
                  <button id="agm-view-btn-grouped" class="agm-unit-btn ${viewMode === 'grouped' ? 'active' : ''}" onclick="window.globalSetAgmViewMode('grouped')" title="Grouped by Category" style="flex: 1;">🗂️</button>
                </div>
              </div>
              <!-- Font Size -->
              <div class="settings-row">
                <span class="settings-label">Font Size</span>
                <div class="agm-font-adjust" style="margin: 0;">
                  <button class="agm-font-btn font-dec" onclick="window.globalAdjustGearTableFont(-1)" title="Decrease font size">A−</button>
                  <button class="agm-font-btn font-inc" onclick="window.globalAdjustGearTableFont(1)" title="Increase font size">A+</button>
                </div>
              </div>
            </div>
          </div>

          <!-- Group 2: Visible Columns -->
          <div class="settings-group">
            <div class="settings-group-title">👁️ Visible Columns</div>
            <div class="settings-group-content col-visibility-list">
              <label class="settings-cb-label">
                <input type="checkbox" id="checkbox-vis-col-gear-img" checked onchange="window.globalToggleColumnVisibility('col-gear-img', this.checked)">
                <span>📷 Image</span>
              </label>
              <label class="settings-cb-label">
                <input type="checkbox" id="checkbox-vis-col-gear-brand" checked onchange="window.globalToggleColumnVisibility('col-gear-brand', this.checked)">
                <span>🏷️ Brand</span>
              </label>
              <label class="settings-cb-label">
                <input type="checkbox" id="checkbox-vis-col-gear-category" checked onchange="window.globalToggleColumnVisibility('col-gear-category', this.checked)">
                <span>📂 Category</span>
              </label>
              <label class="settings-cb-label">
                <input type="checkbox" id="checkbox-vis-col-gear-weight" checked onchange="window.globalToggleColumnVisibility('col-gear-weight', this.checked)">
                <span>⚖️ Weight</span>
              </label>
              <label class="settings-cb-label">
                <input type="checkbox" id="checkbox-vis-col-gear-desc" checked onchange="window.globalToggleColumnVisibility('col-gear-desc', this.checked)">
                <span>📝 Description</span>
              </label>
              <label class="settings-cb-label">
                <input type="checkbox" id="checkbox-vis-col-gear-wtype" checked onchange="window.globalToggleColumnVisibility('col-gear-wtype', this.checked)">
                <span>⚙️ Type</span>
              </label>
            </div>
          </div>

          <!-- Group 3: PackWizard Sync -->
          <div class="settings-group" id="gear-manager-pw-sync-group">
            <div class="settings-group-title">🔄 PackWizard Sync</div>
            <div class="settings-group-content settings-import-wrap">
              <a href="https://packwizard.com" target="_blank" class="pw-link-badge" style="display:inline-flex; align-items:center; gap:6px; font-size:11px; color:#3498db; text-decoration:none; margin-bottom:10px; font-weight:500; opacity:0.85; transition:opacity 0.2s; align-self:center;" onmouseover="this.style.opacity='1'; this.style.color='#5dade2'" onmouseout="this.style.opacity='0.85'; this.style.color='#3498db'">
                <span>🔗</span>
                <span>Get CSV from PackWizard.com 🧙‍♂️</span>
              </a>
              <button type="button" class="settings-import-btn" onclick="window.globalClickSelectFile()">📁 Select CSV / JSON</button>
              <input type="file" id="settings-pw-file" accept=".csv,.json" style="display:none" onchange="window.globalHandlePackWizardFile(this)">
            </div>
          </div>
        </div>

        <!-- Right Side: Toolbar & Table -->
        <div class="agm-table-column">
          <div class="agm-toolbar">
            <div class="agm-toolbar-row agm-top-row">
              <div class="agm-search-wrap">
                <span class="agm-search-icon">🔍</span>
                <input type="text" id="agm-gear-search" placeholder="Search gear name, desc..." 
                       class="agm-search-input"
                       onkeyup="window.globalFilterGearTable(this.value)">
              </div>
              <div class="agm-stats-wrap">
                <button id="agm-clear-filters" class="agm-clear-btn hidden" onclick="window.globalClearAllGearFilters()" title="Clear all filters">✕ Clear Filters</button>
                <div class="agm-stat-badge total-badge">
                  <span class="badge-dot"></span>
                  <span class="badge-label">${items.length} items</span>
                </div>
                <button type="button" class="agm-settings-toggle-btn" onclick="window.globalShowAddGearModal()" style="background: linear-gradient(135deg, #2ecc71 0%, #27ae60 100%); border-color: rgba(46,204,113,0.4);" title="Create New Item">➕ Add Item</button>
                <button type="button" class="agm-settings-toggle-btn" onclick="window.globalToggleAllGearSettingsPanel()" title="Master Settings">⚙️ Settings</button>
                <div id="agm-loading-spinner" class="spinner hidden" title="Loading…"></div>
              </div>
            </div>

            <!-- Bulk Action Bar -->
            <div id="agm-bulk-bar" class="agm-bulk-bar hidden">
              <span id="agm-bulk-count" class="agm-bulk-count">0 items selected</span>
              <div class="agm-segment-control bulk-segment-control" style="margin-right: 8px;">
                <button class="agm-segment-btn btn-carry" onclick="window.globalBulkWeightTypeAction(0)" title="Set selected to Carry">🎒 Carry</button>
                <button class="agm-segment-btn btn-worn" onclick="window.globalBulkWeightTypeAction(1)" title="Set selected to Worn 👕">👕 Worn</button>
                <button class="agm-segment-btn btn-cons" onclick="window.globalBulkWeightTypeAction(2)" title="Set selected to Consumable 🍶">🍶 Consumable</button>
              </div>
              <button class="agm-bulk-btn bulk-delete" onclick="window.globalBulkAction('delete')" title="Delete selected">🗑️ Delete Selected</button>
            </div>
          </div>

          <div class="gear-manager-container">
            ${tableHtml}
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
