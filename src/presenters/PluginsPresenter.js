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
      // Declared `cache` in js/api-endpoint-policy.mjs: the masked status map is
      // stored on success and served while offline, so a key-gated plugin is not
      // reported unconfigured merely because the connection is down. A bare
      // fetch stays as the pre-boot fallback.
      const api = (typeof window !== 'undefined' && window.API) ? window.API : null;
      const data = (api && typeof api.apiGet === 'function')
        ? await api.apiGet('/api/auth/api-key-status')
        : await (await fetch('/api/auth/api-key-status')).json();
      const status = (data && data.status) || {};

      return this._plugins.map(plugin => ({
        ...plugin,
        isEnabled: plugin.keyRequired ? !!(status[plugin.keyRequired] && status[plugin.keyRequired].configured) : true,
        isConfigured: plugin.keyRequired ? !!(status[plugin.keyRequired] && status[plugin.keyRequired].configured) : true,
        isDeveloper: false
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
    const actionHandler = isSystemCore ? '' : `onclick="if(window.globalCloseTopmostModal) window.globalCloseTopmostModal(); setTimeout(function(){ if(window.globalOpenPreferencesModal) window.globalOpenPreferencesModal('apikeys'); }, 60);"`;
    const isDevVerified = plugin.isDeveloper && plugin.keyRequired;
    // Phase 13.5 — surface a yellow DEMO chip instead of the red
    // 'API KEY REQUIRED' chip when the plugin runs in demo mode
    // (key is missing but the card still renders with synthesized or
    // DEMO_KEY fallback data). Centralized in window.PluginKeyAvailability
    // so the same status shape is consumable by the per-card demo
    // renderer elsewhere. Plugins that don't run in demo mode
    // (e.g. inspiration, nutrition) still surface the red chip.
    const demoCapablePlugins = new Set(['weather', 'sky', 'celestial', 'lunar', 'trends', 'pitch', 'map']);
    const isDemoCapable = demoCapablePlugins.has(plugin.id);
    const statusIsDemo = isDemoCapable && !isSystemCore && !isDevVerified && !plugin.isConfigured;

    // Add individual checkbox for each plugin
    const selectionCheckbox = `<input type="checkbox" class="plugin-select-checkbox" data-plugin-id="${plugin.id}" ${isSystemCore || isDevVerified ? 'disabled' : ''}>`;

    let statusIndicator;
    if (isSystemCore) {
      statusIndicator = `<div class="plugin-status" style="background-color: #2ecc71;">SYSTEM</div>`;
    } else if (isDevVerified) {
      statusIndicator = `<div class="plugin-status" style="background-color: #2ecc71;">DEV MODE</div>`;
    } else if (plugin.isConfigured) {
      statusIndicator = `<div class="plugin-status" style="background-color: #2ecc71;">ACTIVE</div>`;
    } else if (statusIsDemo) {
      // Phase 13.7 — make the DEMO chip clickable so users can jump
      // straight to Preferences → API Keys from the plugin catalog.
      // Reuses the universal handler exposed by PluginKeyAvailability
      // (src/utils/GlobalCore.html) so the routing logic lives in one place; if
      // the helper hasn't loaded yet (e.g. early boot), we omit the
      // onclick attribute entirely instead of emitting `onclick=""` —
      // strict-CSP sites flag empty event handlers. cursor:pointer
      // announces the click affordance regardless of click availability.
      const badgeClickHandler = (window.PluginKeyAvailability && typeof window.PluginKeyAvailability.getBadgeClickHandler === 'function')
        ? window.PluginKeyAvailability.getBadgeClickHandler()
        : '';
      const onclickAttr = badgeClickHandler ? ` onclick="${badgeClickHandler}"` : '';
      // Unified demo badge (2026-08): carry the provider key so the shared
      // handler (getBadgeClickHandler) opens the DemoDataDialog focused on
      // the right API-key config, not just the default openweather.
      const demoProvider = (window.PluginKeyAvailability && window.PluginKeyAvailability.PLUGIN_KEYS
          && window.PluginKeyAvailability.PLUGIN_KEYS[plugin.id])
        ? (window.PluginKeyAvailability.PLUGIN_KEYS[plugin.id].keyName || 'openweather')
        : 'openweather';
      statusIndicator = `<div class="plugin-status" style="background-color: #f1c40f; color: #000; cursor: pointer;" data-demo-provider="${demoProvider}" title="API key required for live data — showing demo data instead. Click to manage API keys."${onclickAttr}>DEMO</div>`;
    } else {
      statusIndicator = `<div class="plugin-status" style="background-color: #e74c3c;">API KEY REQUIRED</div>`;
    }

    const ctaButton = isSystemCore
      ? ''
      : `<button class="plugin-cta-btn" ${actionHandler}>
           ${plugin.isConfigured ? '✏️ Manage Keys' : (statusIsDemo ? '🔑 Add API Key' : '🔑 Add API Key')}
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
          <a href="${plugin.url || '#'}" target="_blank" rel="noopener noreferrer" class="plugin-link" style="${!plugin.url ? 'display:none;' : ''}">Learn More 🔗</a>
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
