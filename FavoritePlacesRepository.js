/**
 * FavoritePlacesRepository: MongoDB Atlas Data API provider for user saved locations.
 */
class FavoritePlacesRepository {
  constructor(apiConfig = CONFIG.API_CONFIG) {
    this.apiConfig = { ...apiConfig };
    try {
      const connUrl = PropertiesService.getScriptProperties().getProperty("MONGODB_CONNECTION_URL");
      if (connUrl) {
        const raw = connUrl.replace(/^mongodb(?:\+srv)?:\/\//, '');
        const slashIdx = raw.indexOf('/');
        if (slashIdx !== -1) {
          const pathPart = raw.substring(slashIdx + 1);
          const qIdx = pathPart.indexOf('?');
          const dbName = qIdx !== -1 ? pathPart.substring(0, qIdx) : pathPart;
          if (dbName.trim()) {
            this.apiConfig.DATABASE_NAME = decodeURIComponent(dbName.trim());
          }
        }

        if (!this.apiConfig.CLUSTER_NAME) {
          const atIdx = raw.indexOf('@');
          const hostPart = atIdx !== -1 ? raw.substring(atIdx + 1) : raw;
          const hostName = hostPart.split('/')[0].split(':')[0];
          const hostParts = hostName.split('.');
          if (hostParts.length > 0 && hostParts[0]) {
            this.apiConfig.CLUSTER_NAME = hostParts[0];
          }
        }
        console.log(`> [FAV_REPO] Parsed connection URL: DB=${this.apiConfig.DATABASE_NAME}, Cluster=${this.apiConfig.CLUSTER_NAME}`);
      }
    } catch (e) {
      console.warn("> [FAV_REPO] Connection URL parsing failed, using config: " + e.message);
    }
  }

  /**
   * Get all favorite places for the current user
   */
  getAll() {
    try {
      const payload = {
        dataSource: this.apiConfig.CLUSTER_NAME || "Cluster0",
        database: this.apiConfig.DATABASE_NAME || "trip-planner",
        collection: "favorite_places",
        filter: {}
      };
      const response = UrlFetchApp.fetch(`${this.apiConfig.BASE_URL}/action/find`, {
        method: "post",
        contentType: "application/json",
        headers: { "api-key": PropertiesService.getScriptProperties().getProperty("MONGODB_API_KEY") },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      });

      if (response.getResponseCode() !== 200) {
        throw new Error(`API Error: ${response.getContentText()}`);
      }

      const data = JSON.parse(response.getContentText());
      return (data.documents && Array.isArray(data.documents)) ? data.documents : [];
    } catch (e) {
      console.error(`> [FAV_REPO] Fetch from Atlas Failed: ${e.message}`);
      throw new Error(`Failed to query favorite places from MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Add a new favorite place
   */
  add(place) {
    try {
      const payload = {
        dataSource: this.apiConfig.CLUSTER_NAME || "Cluster0",
        database: this.apiConfig.DATABASE_NAME || "trip-planner",
        collection: "favorite_places",
        document: {
          ...place,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        }
      };
      const response = UrlFetchApp.fetch(`${this.apiConfig.BASE_URL}/action/insertOne`, {
        method: "post",
        contentType: "application/json",
        headers: { "api-key": PropertiesService.getScriptProperties().getProperty("MONGODB_API_KEY") },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      });

      if (response.getResponseCode() !== 201) {
        throw new Error(`API Error: ${response.getContentText()}`);
      }

      const data = JSON.parse(response.getContentText());
      return data.insertedId;
    } catch (e) {
      console.error(`> [FAV_REPO] Insert to Atlas Failed: ${e.message}`);
      throw new Error(`Failed to save favorite place to MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Update an existing favorite place by name
   */
  updateByName(name, updates) {
    try {
      const payload = {
        dataSource: this.apiConfig.CLUSTER_NAME || "Cluster0",
        database: this.apiConfig.DATABASE_NAME || "trip-planner",
        collection: "favorite_places",
        filter: { name: name },
        update: {
          $set: {
            ...updates,
            updatedAt: new Date().toISOString()
          }
        }
      };
      const response = UrlFetchApp.fetch(`${this.apiConfig.BASE_URL}/action/updateOne`, {
        method: "post",
        contentType: "application/json",
        headers: { "api-key": PropertiesService.getScriptProperties().getProperty("MONGODB_API_KEY") },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      });

      if (response.getResponseCode() !== 200) {
        throw new Error(`API Error: ${response.getContentText()}`);
      }

      const data = JSON.parse(response.getContentText());
      return data.modifiedCount > 0;
    } catch (e) {
      console.error(`> [FAV_REPO] Update to Atlas Failed: ${e.message}`);
      throw new Error(`Failed to update favorite place in MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Delete a favorite place by name
   */
  deleteByName(name) {
    try {
      const payload = {
        dataSource: this.apiConfig.CLUSTER_NAME || "Cluster0",
        database: this.apiConfig.DATABASE_NAME || "trip-planner",
        collection: "favorite_places",
        filter: { name: name }
      };
      const response = UrlFetchApp.fetch(`${this.apiConfig.BASE_URL}/action/deleteOne`, {
        method: "post",
        contentType: "application/json",
        headers: { "api-key": PropertiesService.getScriptProperties().getProperty("MONGODB_API_KEY") },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      });

      if (response.getResponseCode() !== 200) {
        throw new Error(`API Error: ${response.getContentText()}`);
      }

      const data = JSON.parse(response.getContentText());
      return data.deletedCount > 0;
    } catch (e) {
      console.error(`> [FAV_REPO] Delete from Atlas Failed: ${e.message}`);
      throw new Error(`Failed to delete favorite place from MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Add multiple favorite places at once
   */
  addMany(places) {
    try {
      if (!Array.isArray(places) || places.length === 0) return { insertedCount: 0 };
      
      const documents = places.map(place => ({
        ...place,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }));

      const payload = {
        dataSource: this.apiConfig.CLUSTER_NAME || "Cluster0",
        database: this.apiConfig.DATABASE_NAME || "trip-planner",
        collection: "favorite_places",
        documents: documents
      };
      const response = UrlFetchApp.fetch(`${this.apiConfig.BASE_URL}/action/insertMany`, {
        method: "post",
        contentType: "application/json",
        headers: { "api-key": PropertiesService.getScriptProperties().getProperty("MONGODB_API_KEY") },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      });

      if (response.getResponseCode() !== 201) {
        throw new Error(`API Error: ${response.getContentText()}`);
      }

      const data = JSON.parse(response.getContentText());
      return { insertedCount: data.insertedCount || 0 };
    } catch (e) {
      console.error(`> [FAV_REPO] Insert Many to Atlas Failed: ${e.message}`);
      throw new Error(`Failed to batch save favorite places to MongoDB Atlas. Details: ${e.message}`);
    }
  }
}

/**
 * TripLogsRepository: MongoDB Atlas Data API provider for trip journal entries.
 */
class TripLogsRepository {
  constructor(apiConfig = CONFIG.API_CONFIG) {
    this.apiConfig = { ...apiConfig };
    try {
      const connUrl = PropertiesService.getScriptProperties().getProperty("MONGODB_CONNECTION_URL");
      if (connUrl) {
        const raw = connUrl.replace(/^mongodb(?:\+srv)?:\/\//, '');
        const slashIdx = raw.indexOf('/');
        if (slashIdx !== -1) {
          const pathPart = raw.substring(slashIdx + 1);
          const qIdx = pathPart.indexOf('?');
          const dbName = qIdx !== -1 ? pathPart.substring(0, qIdx) : pathPart;
          if (dbName.trim()) {
            this.apiConfig.DATABASE_NAME = decodeURIComponent(dbName.trim());
          }
        }

        if (!this.apiConfig.CLUSTER_NAME) {
          const atIdx = raw.indexOf('@');
          const hostPart = atIdx !== -1 ? raw.substring(atIdx + 1) : raw;
          const hostName = hostPart.split('/')[0].split(':')[0];
          const hostParts = hostName.split('.');
          if (hostParts.length > 0 && hostParts[0]) {
            this.apiConfig.CLUSTER_NAME = hostParts[0];
          }
        }
        console.log(`> [LOG_REPO] Parsed connection URL: DB=${this.apiConfig.DATABASE_NAME}, Cluster=${this.apiConfig.CLUSTER_NAME}`);
      }
    } catch (e) {
      console.warn("> [LOG_REPO] Connection URL parsing failed, using config: " + e.message);
    }
  }

  /**
   * Get all trip logs for the current user, sorted by date descending
   */
  getAll() {
    try {
      const payload = {
        dataSource: this.apiConfig.CLUSTER_NAME || "Cluster0",
        database: this.apiConfig.DATABASE_NAME || "trip-planner",
        collection: "trip_logs",
        filter: {},
        sort: { date: -1 }
      };
      const response = UrlFetchApp.fetch(`${this.apiConfig.BASE_URL}/action/find`, {
        method: "post",
        contentType: "application/json",
        headers: { "api-key": PropertiesService.getScriptProperties().getProperty("MONGODB_API_KEY") },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      });

      if (response.getResponseCode() !== 200) {
        throw new Error(`API Error: ${response.getContentText()}`);
      }

      const data = JSON.parse(response.getContentText());
      return (data.documents && Array.isArray(data.documents)) ? data.documents : [];
    } catch (e) {
      console.error(`> [LOG_REPO] Fetch from Atlas Failed: ${e.message}`);
      throw new Error(`Failed to query trip logs from MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Save a new trip log entry
   */
  save(logEntry) {
    try {
      const payload = {
        dataSource: this.apiConfig.CLUSTER_NAME || "Cluster0",
        database: this.apiConfig.DATABASE_NAME || "trip-planner",
        collection: "trip_logs",
        document: {
          ...logEntry,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        }
      };
      const response = UrlFetchApp.fetch(`${this.apiConfig.BASE_URL}/action/insertOne`, {
        method: "post",
        contentType: "application/json",
        headers: { "api-key": PropertiesService.getScriptProperties().getProperty("MONGODB_API_KEY") },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      });

      if (response.getResponseCode() !== 201) {
        throw new Error(`API Error: ${response.getContentText()}`);
      }

      const data = JSON.parse(response.getContentText());
      return data.insertedId;
    } catch (e) {
      console.error(`> [LOG_REPO] Insert to Atlas Failed: ${e.message}`);
      throw new Error(`Failed to save trip log to MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Delete a trip log by its MongoDB _id
   */
  deleteById(id) {
    try {
      // Convert string id to MongoDB ObjectId format if needed
      const filter = typeof id === 'string' && id.length === 24 ? { _id: { $oid: id } } : { _id: id };
      
      const payload = {
        dataSource: this.apiConfig.CLUSTER_NAME || "Cluster0",
        database: this.apiConfig.DATABASE_NAME || "trip-planner",
        collection: "trip_logs",
        filter: filter
      };
      const response = UrlFetchApp.fetch(`${this.apiConfig.BASE_URL}/action/deleteOne`, {
        method: "post",
        contentType: "application/json",
        headers: { "api-key": PropertiesService.getScriptProperties().getProperty("MONGODB_API_KEY") },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      });

      if (response.getResponseCode() !== 200) {
        throw new Error(`API Error: ${response.getContentText()}`);
      }

      const data = JSON.parse(response.getContentText());
      return data.deletedCount > 0;
    } catch (e) {
      console.error(`> [LOG_REPO] Delete from Atlas Failed: ${e.message}`);
      throw new Error(`Failed to delete trip log from MongoDB Atlas. Details: ${e.message}`);
    }
  }
}

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { FavoritePlacesRepository, TripLogsRepository };
}