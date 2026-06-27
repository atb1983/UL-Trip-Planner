const { MongoClient } = require('mongodb');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const uri = process.env.MONGO_URI;
const [,, action, category, userId, payloadJson] = process.argv;

if (!uri) {
  console.error("Error: MONGO_URI is missing in env configuration.");
  process.exit(1);
}

function getDbName(mongoUri) {
  try {
    const raw = mongoUri.replace(/^mongodb(?:\+srv)?:\/\//, '');
    const slashIdx = raw.indexOf('/');
    if (slashIdx !== -1) {
      const pathPart = raw.substring(slashIdx + 1);
      const qIdx = pathPart.indexOf('?');
      const dbName = qIdx !== -1 ? pathPart.substring(0, qIdx) : pathPart;
      if (dbName.trim()) {
        return decodeURIComponent(dbName.trim());
      }
    }
  } catch (e) {
    // Ignore
  }
  return "trip-planner";
}

async function run() {
  const client = new MongoClient(uri);
  try {
    await client.connect();
    const dbName = getDbName(uri);
    const db = client.db(dbName);
    const collection = db.collection("sheets");

    const filter = { category };
    if (userId) {
      filter.userId = userId;
    }
    
    if (action === 'findOne') {
      const doc = await collection.findOne(filter);
      console.log(JSON.stringify(doc ? { rows: doc.rows, updatedAt: doc.updatedAt } : null));
    } else if (action === 'updateOne') {
      const rows = JSON.parse(payloadJson);
      await collection.updateOne(
        filter,
        { $set: { category, userId, rows, updatedAt: new Date().toISOString() } },
        { upsert: true }
      );
      console.log("SUCCESS");
    } else {
      console.error("Unknown action:", action);
      process.exit(1);
    }
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  } finally {
    await client.close();
  }
}

run();
