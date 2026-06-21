/**
 * Component_AllGearManager: Encapsulates the UI logic for rendering the Master Gear Library table.
 */
const Componnent_AllGearManager = {
  /**
   * Renders the Master Gear Library table.
   * @param {Array<Object>} items - An array of gear library items.
   * @returns {string} HTML string for the gear manager.
   */
  render(items) {
    if (!items || items.length === 0) {
      return `<div style="padding:20px; color:#ff7675; text-align:center; font-weight:bold;">No gear items found in pack.csv.</div>`;
    }

    const uniqueCategories = [...new Set(items.map(i => i.category || 'Other'))].sort();
    const uniqueBrands = [...new Set(items.map(i => i.brand || 'No Brand'))].sort();

    const rows = items.map((item, idx) => {
      const imgCell = item.imgUrl
        ? `<div class="gear-img-container"><img class="gear-thumb" src="${item.imgUrl}" alt="${item.name}" loading="lazy" onclick="window.globalShowImagePreview('${item.imgUrl}', '${item.name.replace(/'/g, "\\'")}', event)"></div>`
        : `<div class="gear-img-placeholder">📦</div>`;

      const weightDisplay = item.weight !== undefined ? `${item.weight} g` : '-';
      const cleanDesc = item.desc ? item.desc.replace(/"/g, '&quot;') : '';

      return `
        <tr class="gear-row" 
            data-index="${idx}"
            data-brand="${(item.brand || '').toLowerCase()}"
            data-category="${(item.category || '').toLowerCase()}"
            data-weight="${item.weight || 0}"
            data-search="${(item.name + ' ' + (item.brand || '') + ' ' + (item.category || '') + ' ' + (item.desc || '')).toLowerCase()}">
          <td class="col-gear-img">${imgCell}</td>
          <td class="col-gear-brand"><span class="badge-brand">${item.brand || '-'}</span></td>
          <td class="col-gear-name">
            <span class="gear-item-name-text">${item.name}</span>
            ${item.displayName ? `<br><small class="gear-display-name">${item.displayName}</small>` : ''}
          </td>
          <td class="col-gear-category"><span class="badge-category">${item.category || 'Other'}</span></td>
          <td class="col-gear-weight"><span class="badge-weight">${weightDisplay}</span></td>
          <td class="col-gear-desc"><div class="gear-desc-text" title="${cleanDesc}">${item.desc || '-'}</div></td>
        </tr>`;
    }).join('');

    return `
      <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
      <div class="agm-info-banner">
        <span>💡</span>
        <div style="flex: 1;">
          <b>Master Gear Library:</b> This library displays all gear items imported from <b>atb1983's Pack.csv</b>. You can search items, filter by category/brand, and view details. Click on any thumbnail image to see a larger view.
        </div>
      </div>
      <div class="agm-toolbar">
        <div class="agm-toolbar-row agm-top-row">
          <div class="agm-search-wrap">
            <span class="agm-search-icon">🔍</span>
            <input type="text" id="gear-search" placeholder="Search gear name, brand, category, desc..." 
                   class="agm-search-input"
                   onkeyup="window.globalFilterGearTable(this.value)">
          </div>
          <div class="agm-stats-wrap">
            <button id="agm-clear-filters" class="agm-clear-btn hidden" onclick="window.globalClearAllGearFilters()" title="Clear all filters">✕ Clear Filters</button>
            <div class="agm-font-adjust">
              <button class="agm-font-btn font-dec" onclick="window.globalAdjustGearTableFont(-1)" title="Decrease font size">A−</button>
              <button class="agm-font-btn font-inc" onclick="window.globalAdjustGearTableFont(1)" title="Increase font size">A+</button>
            </div>
            <div class="agm-stat-badge total-badge">
              <span class="badge-dot"></span>
              <span class="badge-label">${items.length} items</span>
            </div>
            <div id="agm-loading-spinner" class="spinner hidden" title="Loading…"></div>
          </div>
        </div>
        <div class="agm-toolbar-row agm-bottom-row">
          <div class="agm-filter-group">
            <label class="agm-filter-label">Category:</label>
            <select id="filter-gear-category" onchange="window.globalFilterGearTable()">
              <option value="">All Categories</option>
              ${uniqueCategories.map(c => `<option value="${c.toLowerCase()}">${c}</option>`).join('')}
            </select>
          </div>
          <div class="agm-filter-group">
            <label class="agm-filter-label">Brand:</label>
            <select id="filter-gear-brand" onchange="window.globalFilterGearTable()">
              <option value="">All Brands</option>
              ${uniqueBrands.map(b => `<option value="${b.toLowerCase()}">${b}</option>`).join('')}
            </select>
          </div>
        </div>
      </div>

      <div class="gear-manager-container">
        <table class="gear-table">
          <thead>
            <tr>
              <th class="col-gear-img">Img</th>
              <th class="col-gear-brand" onclick="window.globalSortGearTable('col-gear-brand', event)" style="cursor: pointer;">
                Brand <span class="sort-indicator">⇅</span>
              </th>
              <th class="col-gear-name" onclick="window.globalSortGearTable('col-gear-name', event)" style="cursor: pointer;">
                Item Name <span class="sort-indicator">⇅</span>
              </th>
              <th class="col-gear-category" onclick="window.globalSortGearTable('col-gear-category', event)" style="cursor: pointer;">
                Category <span class="sort-indicator">⇅</span>
              </th>
              <th class="col-gear-weight" onclick="window.globalSortGearTable('col-gear-weight', event)" style="cursor: pointer;">
                Weight <span class="sort-indicator">⇅</span>
              </th>
              <th class="col-gear-desc">Description</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
          <tr class="gear-empty-state" style="display:none;"><td colspan="6" style="text-align:center; padding:30px; opacity:0.35; font-style:italic; font-size:12px;">No matching items found.</td></tr>
        </table>
      </div>
    `;
  }
};

// Aliasing the typo class to the correct spelling just in case
const Component_AllGearManager = Componnent_AllGearManager;
if (typeof global !== 'undefined') {
  global.Componnent_AllGearManager = Componnent_AllGearManager;
  global.Component_AllGearManager = Component_AllGearManager;
}
