/**
 * PluginsPresenter: Renders the Plugins UI and manages API key status.
 */
const PluginsPresenter = {
  _plugins: [
    {
      id: 'openweather',
      name: 'Live Weather & Forecasts',
      description: 'Provides real-time weather data, multi-day forecasts, and atmospheric analysis from OpenWeatherMap.',
      category: 'Meteorology',
      keyRequired: 'openweather',
      url: 'https://openweathermap.org/appid'
    },
    {
      id: 'ipgeolocation',
      name: 'Automatic Geolocation',
      description: 'Auto-detects your current location based on your IP address to quickly initialize mission planning.',
      category: 'Location Services',
      keyRequired: 'ipgeolocation',
      url: 'https://ipgeolocation.io/'
    },
    {
      id: 'nasa',
      name: 'Celestial Event Outlook',
      description: 'Fetches data on meteor showers, eclipses, and near-earth objects from NASA APIs.',
      category: 'Astronomy',
      keyRequired: 'nasa',
      url: 'https://api.nasa.gov/'
    },
    {
      id: 'core',
      name: 'Core Planning Engine',
      description: 'The fundamental trip planning logic for gear, nutrition, and safety scoring. Always enabled.',
      category: 'System',
      keyRequired: null
    }
  ],

  /**
   * Fetches plugin data and their current API key status.
   * @returns {Promise<Array<Object>>} A promise that resolves to the list of plugins with their status.
   */
  async getPluginsWithStatus() {
    try {
      const res = await fetch('/api/auth/api-keys');
      const data = await res.json();
      const userKeys = data.apiKeys || {};
      const isDeveloper = data.isDeveloper || false;

      return this._plugins.map(plugin => ({
        ...plugin,
        isEnabled: plugin.keyRequired ? (isDeveloper || !!userKeys[plugin.keyRequired]) : true,
        isConfigured: plugin.keyRequired ? (isDeveloper || !!userKeys[plugin.keyRequired]) : true,
        isDeveloper: isDeveloper
      })).sort((a, b) => {
        if (a.category < b.category) return -1;
        if (a.category > b.category) return 1;
        return a.name.localeCompare(b.name);
      });
    } catch (error) {
      console.error('Failed to get plugin status:', error);
      return this._plugins.map(p => ({ ...p, isEnabled: false, isConfigured: false, isDeveloper: false })).sort((a, b) => {
        if (a.category < b.category) return -1; // No changes here
        if (a.category > b.category) return 1;
        return a.name.localeCompare(b.name);
      });
    }
  },

  /**
   * Renders the complete HTML for the plugins section.
   * @param {Array<Object>} plugins - The list of plugins with their status.
   * @returns {string} The complete HTML string for the plugins UI.
   */
  render(plugins) {
    const grouped = plugins.reduce((acc, p) => {
      if (!acc[p.category]) acc[p.category] = [];
      acc[p.category].push(p);
      return acc;
    }, {});

    let html = '<div class="plugins-container">';
    
    // Add "Select All" checkbox
    html += `
      <div style="margin-bottom: 20px; display: flex; align-items: center; gap: 10px; padding: 10px; background: rgba(255,255,255,0.05); border-radius: 8px; border: 1px solid rgba(255,255,255,0.1);">
        <input type="checkbox" id="select-all-plugins" onchange="window.PluginsPresenter.toggleSelectAll(this.checked)">
        <label for="select-all-plugins" style="font-weight: bold; color: #eee;">Select All Plugins</label>
      </div>`;
    const sortedCategories = Object.keys(grouped).sort();

    for (const category of sortedCategories) {
      html += `<h3 class="plugins-category-title">${category}</h3>`;
      html += grouped[category].map(p => this.renderPluginCard(p)).join('');
    }
    html += '</div>';
    return html;
  },

  /**
   * Renders a single plugin card.
   * @param {Object} plugin - The plugin data object.
   * @returns {string} HTML for a single plugin card.
   */
  renderPluginCard(plugin) {
    const isSystemCore = !plugin.keyRequired;
    const statusClass = plugin.isConfigured ? 'configured' : 'not-configured';
    const actionHandler = isSystemCore ? '' : `onclick="if(window.globalCloseWebAppModal) window.globalCloseWebAppModal(); setTimeout(function(){ if(window.globalOpenPreferencesModal) window.globalOpenPreferencesModal('apikeys'); }, 60);"`;
    const isDevVerified = plugin.isDeveloper && plugin.keyRequired;

    // Add individual checkbox for each plugin
    const selectionCheckbox = `<input type="checkbox" class="plugin-select-checkbox" data-plugin-id="${plugin.id}" ${isSystemCore || isDevVerified ? 'disabled' : ''}>`;

    const statusIndicator = isSystemCore
      ? `<div class="plugin-status" style="background-color: #2ecc71;">SYSTEM</div>`
      : (isDevVerified ? `<div class="plugin-status" style="background-color: #2ecc71;">DEV MODE</div>`
      : (plugin.isConfigured
        ? `<div class="plugin-status" style="background-color: #2ecc71;">ACTIVE</div>`
        : `<div class="plugin-status" style="background-color: #e74c3c;">API KEY REQUIRED</div>`));
    
    // If in dev mode and key is required, show as verified
    if (isDevVerified && plugin.keyRequired) {
      statusIndicator = `<div class="plugin-status" style="background-color: #2ecc71;">DEV MODE</div>`;
    }

    const ctaButton = isSystemCore
      ? ''
      : `<button class="plugin-cta-btn" ${actionHandler}>
           ${plugin.isConfigured ? '✏️ Manage Keys' : '🔑 Add API Key'}
         </button>`;

    return `
      <div class="plugin-card ${statusClass}">
        <div class="plugin-card-header">
          ${selectionCheckbox}
          <span class="plugin-icon">🧩</span>
          <h4 class="plugin-name">${plugin.name}</h4>
          ${statusIndicator}
        </div>
        <p class="plugin-description">${plugin.description}</p>
        <div class="plugin-card-footer">
          <a href="${plugin.url || '#'}" target="_blank" class="plugin-link" style="${!plugin.url ? 'display:none;' : ''}">Learn More 🔗</a>
          ${ctaButton}
        </div>
      </div>
    `;
  }
  ,
  /**
   * Toggles the checked state of all individual plugin checkboxes.
   */
  toggleSelectAll(checked) {
    document.querySelectorAll('.plugin-select-checkbox:not([disabled])').forEach(cb => cb.checked = checked);
  }
};

window.PluginsPresenter = PluginsPresenter;