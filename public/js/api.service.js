/**
 * API Service - Replaces google.script.run with fetch() calls
 * Communicates with the Node.js backend server
 */

const API_BASE_URL = process.env.API_URL || 'http://localhost:3000/api';

/**
 * Generic API request handler
 */
async function apiRequest(endpoint, method = 'GET', data = null) {
  const url = `${API_BASE_URL}${endpoint}`;
  const options = {
    method,
    headers: {
      'Content-Type': 'application/json',
    },
  };

  if (data) {
    options.body = JSON.stringify(data);
  }

  try {
    const response = await fetch(url, options);
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || error.message || 'API request failed');
    }

    return await response.json();
  } catch (error) {
    console.error(`[API] ${method} ${endpoint} failed:`, error);
    throw error;
  }
}

/**
 * Favorite Places API
 */
const FavoritePlacesAPI = {
  /**
   * Get all favorite places
   */
  async getAll(lat = null, lon = null) {
    const params = new URLSearchParams();
    if (lat !== null) params.append('lat', lat);
    if (lon !== null) params.append('lon', lon);
    
    const queryString = params.toString();
    const endpoint = `/favorite-places${queryString ? '?' + queryString : ''}`;
    
    return apiRequest(endpoint, 'GET');
  },

  /**
   * Add a new favorite place
   */
  async add(place) {
    return apiRequest('/favorite-places', 'POST', place);
  },

  /**
   * Update a favorite place by name
   */
  async update(name, updates) {
    return apiRequest(`/favorite-places/${encodeURIComponent(name)}`, 'PUT', updates);
  },

  /**
   * Delete a favorite place by name
   */
  async delete(name) {
    return apiRequest(`/favorite-places/${encodeURIComponent(name)}`, 'DELETE');
  },

  /**
   * Add multiple favorite places at once
   */
  async addMany(places) {
    return apiRequest('/favorite-places/batch', 'POST', { places });
  }
};

/**
 * Trip Logs API
 */
const TripLogsAPI = {
  /**
   * Get all trip logs
   */
  async getAll() {
    return apiRequest('/trip-logs', 'GET');
  },

  /**
   * Save a new trip log
   */
  async save(logEntry) {
    return apiRequest('/trip-logs', 'POST', logEntry);
  },

  /**
   * Delete a trip log by ID
   */
  async delete(id) {
    return apiRequest(`/trip-logs/${id}`, 'DELETE');
  }
};

/**
 * Import API
 */
const ImportAPI = {
  /**
   * Import CSV data
   */
  async importCSV(category, rows) {
    return apiRequest('/import/csv', 'POST', { category, rows });
  },

  /**
   * Load demo data
   */
  async loadDemo() {
    return apiRequest('/import/demo', 'POST');
  },

  /**
   * Check import status
   */
  async checkStatus() {
    return apiRequest('/import/status', 'GET');
  }
};

/**
 * Health check
 */
async function checkHealth() {
  return apiRequest('/health', 'GET');
}

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    FavoritePlacesAPI,
    TripLogsAPI,
    checkHealth,
    API_BASE_URL
  };
}

// Make available globally for browser use
if (typeof window !== 'undefined') {
  window.API = {
    FavoritePlacesAPI,
    TripLogsAPI,
    ImportAPI,
    checkHealth,
    API_BASE_URL
  };
}
