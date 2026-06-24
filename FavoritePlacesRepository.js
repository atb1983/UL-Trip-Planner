/**
 * FavoritePlacesRepository: MongoDB Atlas Data API provider for user saved locations.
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
    } else {
      console.warn("> [FAV_REPO] Connection URL parsing failed, using config: " + e.message);
    }
  }

  /**
   * Get all favorite places for the current user
   */
  async getAll() {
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
      return (data.documents && Array.isArray(data.documents)) ? data.documents : await this.db.collection("favorite_places").find({}).toArray();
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
      if (!this.db) {
        throw new Error("MongoDB client not initialized in FavoritePlacesRepository.");
      }
      const collection = this.db.collection("favorite_places");
      const document = {
        ...place,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      const result = await collection.insertOne(document);
      return result.insertedId.toString();
    } catch (e) {
      console.error(`> [FAV_REPO] Insert to Atlas Failed: ${e.message}`);
      throw new Error(`Failed to save favorite place to MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Update an existing favorite place by name
   */
  async updateByName(name, updates) {
    try {
      if (!this.db) {
        throw new Error("MongoDB client not initialized in FavoritePlacesRepository.");
      }
      const collection = this.db.collection("favorite_places");
      const filter = { name: name };
      const updateDoc = {
        $set: {
          ...updates,
          updatedAt: new Date().toISOString()
        }
      };
      const result = await collection.updateOne(filter, updateDoc);
      return result.modifiedCount > 0;
    } catch (e) {
      console.error(`> [FAV_REPO] Update to Atlas Failed: ${e.message}`);
      throw new Error(`Failed to update favorite place in MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Delete a favorite place by name
   */
  async deleteByName(name) {
    try {
      if (!this.db) {
        throw new Error("MongoDB client not initialized in FavoritePlacesRepository.");
      }
      const collection = this.db.collection("favorite_places");
      const filter = { name: name };
      const result = await collection.deleteOne(filter);

      // MongoDB driver returns a result object with deletedCount
      return result.deletedCount > 0;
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
      if (!this.db) {
        throw new Error("MongoDB client not initialized in FavoritePlacesRepository.");
      }
      const collection = this.db.collection("favorite_places");
      const documents = places.map(place => ({
        ...place,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }));

      const result = await collection.insertMany(documents);
      return { insertedCount: result.insertedCount || 0 }; // result.insertedCount is a number
    } catch (e) {
      console.error(`> [FAV_REPO] Insert Many to Atlas Failed: ${e.message}`);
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
        console.log(`> [LOG_REPO] Parsed connection URL: DB=${this.apiConfig.DATABASE_NAME}, Cluster=${this.apiConfig.CLUSTER_NAME}`);
      }
    } else {
      console.warn("> [LOG_REPO] Connection URL parsing failed, using config: " + e.message);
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
      const documents = collection.find({})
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
      if (!this.db) {
        throw new Error("MongoDB client not initialized in TripLogsRepository.");
      }
      const collection = this.db.collection("trip_logs");
      const document = {
        ...logEntry,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      const result = await collection.insertOne(document);
      return result.insertedId.toString();
    } catch (e) {
      console.error(`> [LOG_REPO] Insert to Atlas Failed: ${e.message}`);
      throw new Error(`Failed to save trip log to MongoDB Atlas. Details: ${e.message}`);
    }
  }

  /**
   * Delete a trip log by its MongoDB _id
   */
  async deleteById(id) {
    try {
      // Convert string id to MongoDB ObjectId format if needed
      const filter = typeof id === 'string' && id.length === 24 ? { _id: { $oid: id } } : { _id: id };
      if (!this.db) {
        throw new Error("MongoDB client not initialized in TripLogsRepository.");
      }
      const collection = this.db.collection("trip_logs");

      // Note: The MongoDB Node.js driver's filter for _id usually expects an ObjectId instance
      // If `id` is a string, it needs to be converted to ObjectId.
      // For now, assuming the filter object is directly usable.
      const result = await collection.deleteOne(filter);
      return result.deletedCount > 0;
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