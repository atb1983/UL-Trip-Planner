/**
 * FavoritePlacesRepository: MongoDB Atlas Data API provider for user Favourite Locations.
 */
class FavoritePlacesRepository { // Renamed to avoid conflict with the new class
  constructor(dbClient, apiConfig = CONFIG.API_CONFIG) {
    this.db = dbClient; // Store the MongoDB database client
    this.apiConfig = { ...apiConfig };
    if (!this.db) { // Only parse connection URL if dbClient is not provided (e.g., in actual GAS env)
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
    } else { // If dbClient is provided, we are in Node.js environment, no need to parse connection URL
      console.log("> [FAV_REPO] Using direct MongoDB client. Skipping connection URL parsing.");
    }
  }

  /**
   * Get all favorite places for the current user
   */
  async getAll() {
    try {
      if (this.db) {
        const collection = this.db.collection("favorite_places");
        const filter = globalThis.currentUser ? { userId: globalThis.currentUser.id } : {};
        const documents = await collection.find(filter).toArray();
        return documents;
      } else {
        // Fallback to UrlFetchApp for GAS environment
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
        return JSON.parse(response.getContentText()).documents || [];
      }
    } catch (e) {
      console.error(`> [FAV_REPO] Fetch from Atlas Failed: ${e.message}`);
      throw new Error(`Failed to query favorite places from MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Add a new favorite place
   */
  async add(place) {
    try {
      const doc = {
        ...place,
        userId: globalThis.currentUser ? globalThis.currentUser.id : null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      if (this.db) {
        const collection = this.db.collection("favorite_places");
        const result = await collection.insertOne(doc);
        return result.insertedId.toString();
      } else {
        const payload = {
          dataSource: this.apiConfig.CLUSTER_NAME || "Cluster0",
          database: this.apiConfig.DATABASE_NAME || "trip-planner",
          collection: "favorite_places",
          document: doc
        };
        const response = UrlFetchApp.fetch(`${this.apiConfig.BASE_URL}/action/insertOne`, {
          method: "post",
          contentType: "application/json",
          headers: { "api-key": PropertiesService.getScriptProperties().getProperty("MONGODB_API_KEY") },
          payload: JSON.stringify(payload),
          muteHttpExceptions: true
        });
        return JSON.parse(response.getContentText()).insertedId;
      }
    } catch (e) {
      console.error(`> [FAV_REPO] Add to Atlas Failed: ${e.message}`);
      throw new Error(`Failed to save favorite place to MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Update an existing favorite place by name
   */
  async updateByName(name, updates) {
    try {
      const filter = { name: name, ...(globalThis.currentUser ? { userId: globalThis.currentUser.id } : {}) };
      const updateDoc = {
        $set: {
          ...updates,
          updatedAt: new Date().toISOString()
        }
      };
      if (this.db) {
        const collection = this.db.collection("favorite_places");
        const result = await collection.updateOne(filter, updateDoc);
        return result.modifiedCount > 0;
      } else {
        const payload = {
          dataSource: this.apiConfig.CLUSTER_NAME || "Cluster0",
          database: this.apiConfig.DATABASE_NAME || "trip-planner",
          collection: "favorite_places",
          filter: filter,
          update: updateDoc
        };
        const response = UrlFetchApp.fetch(`${this.apiConfig.BASE_URL}/action/updateOne`, {
          method: "post",
          contentType: "application/json",
          headers: { "api-key": PropertiesService.getScriptProperties().getProperty("MONGODB_API_KEY") },
          payload: JSON.stringify(payload),
          muteHttpExceptions: true
        });
        return JSON.parse(response.getContentText()).modifiedCount > 0;
      }
    } catch (e) {
      console.error(`> [FAV_REPO] Update by name to Atlas Failed: ${e.message}`);
      throw new Error(`Failed to update favorite place in MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Delete a favorite place by name
   */
  async deleteByName(name) {
    try {
      const filter = { name: name, ...(globalThis.currentUser ? { userId: globalThis.currentUser.id } : {}) };
      if (this.db) {
        const collection = this.db.collection("favorite_places");
        const result = await collection.deleteOne(filter);
        return result.deletedCount > 0;
      } else {
        const payload = {
          dataSource: this.apiConfig.CLUSTER_NAME || "Cluster0",
          database: this.apiConfig.DATABASE_NAME || "trip-planner",
          collection: "favorite_places",
          filter: filter
        };
        const response = UrlFetchApp.fetch(`${this.apiConfig.BASE_URL}/action/deleteOne`, {
          method: "post",
          contentType: "application/json",
          headers: { "api-key": PropertiesService.getScriptProperties().getProperty("MONGODB_API_KEY") },
          payload: JSON.stringify(payload),
          muteHttpExceptions: true
        });
        return JSON.parse(response.getContentText()).deletedCount > 0;
      }

    } catch (e) {
      console.error(`> [FAV_REPO] Delete from Atlas Failed: ${e.message}`);
      throw new Error(`Failed to delete favorite place from MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Add multiple favorite places at once
   */
  async addMany(places) {
    try {
      if (!Array.isArray(places) || places.length === 0) return { insertedCount: 0 };
      const documents = places.map(place => ({
        ...place,
        userId: globalThis.currentUser ? globalThis.currentUser.id : null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }));

      if (this.db) {
        const collection = this.db.collection("favorite_places");
        const result = await collection.insertMany(documents);
        return { insertedCount: result.insertedCount || 0 };
      } else {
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
        return JSON.parse(response.getContentText()).insertedCount || 0;
      }
    } catch (e) {
      console.error(`> [FAV_REPO] Add many to Atlas Failed: ${e.message}`);
      throw new Error(`Failed to batch save favorite places to MongoDB Atlas. Details: ${e.message}`);
    }
  }
}

/**
 * TripLogsRepository: MongoDB Atlas Data API provider for trip journal entries.
 */
class TripLogsRepository { // Renamed to avoid conflict with the new class
  constructor(dbClient, apiConfig = CONFIG.API_CONFIG) {
    this.db = dbClient; // Store the MongoDB database client
    this.apiConfig = { ...apiConfig };
    if (!this.db) { // Only parse connection URL if dbClient is not provided (e.g., in actual GAS env, using UrlFetchApp)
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
    } else { // If dbClient is provided, we are in Node.js environment, no need to parse connection URL
      console.log("> [LOG_REPO] Using direct MongoDB client. Skipping connection URL parsing.");
    }
  }

  /**
   * Get all trip logs for the current user, sorted by date descending
   */
  async getAll() {
    try {
      if (!this.db) {
        throw new Error("MongoDB client not initialized in TripLogsRepository.");
      }
      const collection = this.db.collection("trip_logs");
      const filter = globalThis.currentUser ? { userId: globalThis.currentUser.id } : {};
      const documents = collection.find(filter)
                                  .sort({ date: -1 })
                                  .toArray(); // toArray returns a Promise

      // MongoDB driver returns an array directly
      return documents;
    } catch (e) {
      console.error(`> [LOG_REPO] Fetch from Atlas Failed: ${e.message}`);
      throw new Error(`Failed to query trip logs from MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Save a new trip log entry
   */
  async save(logEntry) {
    try {
      const doc = {
        ...logEntry,
        userId: globalThis.currentUser ? globalThis.currentUser.id : null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      if (this.db) {
        const collection = this.db.collection("trip_logs");
        const result = await collection.insertOne(doc);
        return result.insertedId.toString();
      } else {
        const payload = {
          dataSource: this.apiConfig.CLUSTER_NAME || "Cluster0",
          database: this.apiConfig.DATABASE_NAME || "trip-planner",
          collection: "trip_logs",
          document: doc
        };
        const response = UrlFetchApp.fetch(`${this.apiConfig.BASE_URL}/action/insertOne`, {
          method: "post",
          contentType: "application/json",
          headers: { "api-key": PropertiesService.getScriptProperties().getProperty("MONGODB_API_KEY") },
          payload: JSON.stringify(payload),
          muteHttpExceptions: true
        });
        return JSON.parse(response.getContentText()).insertedId;
      }
    } catch (e) {
      console.error(`> [LOG_REPO] Save to Atlas Failed: ${e.message}`);
      throw new Error(`Failed to save trip log to MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Find trip logs based on a filter and options
   */
  async find(filter = {}, options = {}) {
    try {
      if (this.db) {
        const collection = this.db.collection("trip_logs");
        const queryFilter = { ...filter, ...(globalThis.currentUser ? { userId: globalThis.currentUser.id } : {}) };
        let cursor = collection.find(queryFilter);
        if (options.sort) {
          cursor = cursor.sort(options.sort);
        }
        if (options.limit) {
          cursor = cursor.limit(options.limit);
        }
        return await cursor.toArray();
      } else {
        // Fallback for GAS environment
        const userId = globalThis.currentUser ? globalThis.currentUser.id : null;
        const scopedFilter = { ...filter, ...(userId ? { userId } : {}) };
        const payload = {
          dataSource: this.apiConfig.CLUSTER_NAME || "Cluster0",
          database: this.apiConfig.DATABASE_NAME || "trip-planner",
          collection: "trip_logs",
          filter: scopedFilter,
          sort: options.sort,
          limit: options.limit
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
        return JSON.parse(response.getContentText()).documents || [];
      }
    } catch (e) {
      console.error(`> [LOG_REPO] Find from Atlas Failed: ${e.message}`);
      throw new Error(`Failed to find trip logs from MongoDB Atlas. Details: ${e.message}`);
    }
  }

  async deleteMany(filter) {
    const collection = this.db.collection("trip_logs");
    const queryFilter = { ...filter, ...(globalThis.currentUser ? { userId: globalThis.currentUser.id } : {}) };
    return await collection.deleteMany(queryFilter);
  }

  /**
   * Delete a trip log by its MongoDB _id
   */
  async deleteById(id) {
    try {
      const filter = typeof id === 'string' && id.length === 24 ? { _id: { $oid: id } } : { _id: id };
      const queryFilter = { ...filter, ...(globalThis.currentUser ? { userId: globalThis.currentUser.id } : {}) };
      if (this.db) {
        const collection = this.db.collection("trip_logs");
        const result = await collection.deleteOne(queryFilter);
        return result.deletedCount > 0;
      } else {
        const userId = globalThis.currentUser ? globalThis.currentUser.id : null;
        const scopedFilter = { ...filter, ...(userId ? { userId } : {}) };
        const payload = {
          dataSource: this.apiConfig.CLUSTER_NAME || "Cluster0",
          database: this.apiConfig.DATABASE_NAME || "trip-planner",
          collection: "trip_logs",
          filter: scopedFilter
        };
        const response = UrlFetchApp.fetch(`${this.apiConfig.BASE_URL}/action/deleteOne`, {
          method: "post",
          contentType: "application/json",
          headers: { "api-key": PropertiesService.getScriptProperties().getProperty("MONGODB_API_KEY") },
          payload: JSON.stringify(payload),
          muteHttpExceptions: true
        });
        return JSON.parse(response.getContentText()).deletedCount > 0;
      }
    } catch (e) {
      console.error(`> [LOG_REPO] Delete by ID from Atlas Failed: ${e.message}`);
      throw new Error(`Failed to delete trip log from MongoDB Atlas. Details: ${e.message}`);
    }
  }
}

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { FavoritePlacesRepository, TripLogsRepository };
}