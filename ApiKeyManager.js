/**
 * ApiKeyManager: Handles fetching, displaying, and saving API keys via a modal dialog.
 */
const ApiKeyManager = {
  _modalContainerId: 'api-key-modal-container',
  _resolve: null,
  _reject: null,

  /**
   * Public method to launch the API key management modal.
   * @returns {Promise<boolean>} A promise that resolves to true if keys were saved, false otherwise.
   */
  showModal() {
    return new Promise((resolve, reject) => {
      this._resolve = resolve;
      this._reject = reject;

      if (document.getElementById(this._modalContainerId)) {
        document.getElementById(this._modalContainerId).style.display = 'flex';
        this._loadKeys();
        return;
      }

      this._createModalContainer();
      this._loadModalHtml();
    });
  },

  _createModalContainer() {
    const container = document.createElement('div');
    container.id = this._modalContainerId;
    container.style.cssText = `
      position: fixed; top: 0; left: 0; width: 100%; height: 100%;
      background: rgba(0,0,0,0.7); display: flex; align-items: center;
      justify-content: center; z-index: 20000;
    `;
    container.innerHTML = '<div class="spinner" style="width: 40px; height: 40px; border-width: 4px;"></div>';
    document.body.appendChild(container);
  },

  async _loadModalHtml() {
    try {
      const response = await fetch('/api-keys-modal.html');
      if (!response.ok) throw new Error('Failed to load modal HTML');
      const html = await response.text();
      const container = document.getElementById(this._modalContainerId);
      container.innerHTML = html;
      this._addEventListeners();
      this._loadKeys();
    } catch (error) {
      console.error('ApiKeyManager Error:', error);
      this._closeModal();
      this._reject(error);
    }
  },

  _addEventListeners() {
    const saveBtn = document.getElementById('save-keys-btn');
    const cancelBtn = document.getElementById('cancel-btn');
    const container = document.getElementById(this._modalContainerId);

    if (saveBtn) saveBtn.addEventListener('click', () => this._saveKeys());
    if (cancelBtn) cancelBtn.addEventListener('click', () => this._closeModal(false));
    if (container) {
      container.addEventListener('click', (e) => {
        if (e.target.id === this._modalContainerId) {
          this._closeModal(false);
        }
      });
    }
  },

  async _loadKeys() {
    try {
      const res = await fetch('/api/auth/api-keys');
      const data = await res.json();
      if (data.apiKeys) {
        document.getElementById('openweather-key').value = data.apiKeys.openweather || '';
        document.getElementById('nasa-key').value = data.apiKeys.nasa || '';
        document.getElementById('ipgeolocation-key').value = data.apiKeys.ipgeolocation || '';
      }
    } catch (error) {
      console.error('Failed to load API keys:', error);
    }
  },

  async _saveKeys() {
    const openweather = document.getElementById('openweather-key').value.trim();
    const nasa = document.getElementById('nasa-key').value.trim();
    const ipgeolocation = document.getElementById('ipgeolocation-key').value.trim();

    // Validation
    if (openweather && !/^[a-fA-F0-9]{32}$/.test(openweather)) {
      alert('OpenWeather API Key must be a 32-character hexadecimal string.');
      return;
    }
    if (nasa && !/^[a-zA-Z0-9_]{40}$/.test(nasa) && nasa !== 'DEMO_KEY') {
      alert('NASA API Key must be a 40-character alphanumeric string or "DEMO_KEY".');
      return;
    }
    if (ipgeolocation && !/^[a-fA-F0-9]{32}$/.test(ipgeolocation)) {
      alert('IP Geolocation API Key must be a 32-character hexadecimal string.');
      return;
    }

    try {
      const response = await fetch('/api/auth/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ openweather, nasa, ipgeolocation })
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error || 'Failed to save keys');
      this._closeModal(true);
    } catch (error) {
      console.error('Failed to save API keys:', error);
      alert('Error saving keys: ' + error.message);
    }
  },

  _closeModal(wasSaved = false) {
    const container = document.getElementById(this._modalContainerId);
    if (container) container.style.display = 'none';
    if (this._resolve) this._resolve(wasSaved);
  }
};

window.ApiKeyManager = ApiKeyManager;