/**
 * UL Trip Planner - Node.js Backend Server
 * Replaces Google Apps Script with standalone Express + MongoDB
 */

const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const { MongoClient, ServerApiVersion } = require('mongodb');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// MongoDB Connection
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/ul-trip-planner';
const MONGODB_DB = process.env.MONGODB_DB || 'trip-planner';

mongoose.connect(MONGODB_URI)
  .then(() => console.log('✅ Connected to MongoDB'))
  .catch(err => console.error('❌ MongoDB connection error:', err));

// ============================================
// MODELS
// ============================================

const favoritePlaceSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true },
  lat: { type: Number, required: true },
  lon: { type: Number, required: true },
  img: String,
  details: String,
  wiki: String,
  voyage: String,
  isFavorite: { type: Boolean, default: false },
  note: String,
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const tripLogSchema = new mongoose.Schema({
  title: String,
  date: { type: Date, default: Date.now },
  journal: {
    trip: String,
    fcst: String,
    comfort: String,
    terrainRating: String,
    gearRating: String,
    water: String,
    food: String,
    packPerformanceRating: String,
    sleepQuality: String,
    shelterPerf: String,
    dist: String,
    dur: String,
    actualWeight: String,
    overallReflection: String,
    goalAchievement: String,
    unexpectedEvents: String,
    tags: [String],
    photoUrl: String
  },
  mission: {
    location: String,
    activity: String,
    duration: String,
    weather: Object
  },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const FavoritePlace = mongoose.model('FavoritePlace', favoritePlaceSchema);
const TripLog = mongoose.model('TripLog', tripLogSchema);

// ============================================
// FAVORITE PLACES ROUTES
// ============================================

// Get all favorite places
app.get('/api/favorite-places', async (req, res) => {
  try {
    const { lat, lon } = req.query;
    let places = await FavoritePlace.find({}).sort({ name: 1 });
    
    // Calculate distances if user location provided
    if (lat && lon) {
      const userLat = parseFloat(lat);
      const userLon = parseFloat(lon);
      
      places = places.map(place => {
        if (place.lat && place.lon) {
          place.distance = calculateDistance(userLat, userLon, place.lat, place.lon);
        }
        return place;
      });
    }
    
    res.json(places);
  } catch (error) {
    console.error('Error fetching favorite places:', error);
    res.status(500).json({ error: error.message });
  }
});

// Add a new favorite place
app.post('/api/favorite-places', async (req, res) => {
  try {
    const place = new FavoritePlace(req.body);
    await place.save();
    res.status(201).json({ success: true, id: place._id, place });
  } catch (error) {
    console.error('Error adding favorite place:', error);
    res.status(500).json({ error: error.message });
  }
});

// Update a favorite place by name
app.put('/api/favorite-places/:name', async (req, res) => {
  try {
    const { name } = req.params;
    const updates = { ...req.body, updatedAt: new Date() };
    
    const place = await FavoritePlace.findOneAndUpdate(
      { name: decodeURIComponent(name) },
      { $set: updates },
      { new: true }
    );
    
    if (!place) {
      return res.status(404).json({ error: 'Place not found' });
    }
    
    res.json({ success: true, place });
  } catch (error) {
    console.error('Error updating favorite place:', error);
    res.status(500).json({ error: error.message });
  }
});

// Delete a favorite place by name
app.delete('/api/favorite-places/:name', async (req, res) => {
  try {
    const { name } = req.params;
    const result = await FavoritePlace.deleteOne({ name: decodeURIComponent(name) });
    
    if (result.deletedCount === 0) {
      return res.status(404).json({ error: 'Place not found' });
    }
    
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting favorite place:', error);
    res.status(500).json({ error: error.message });
  }
});

// Add multiple favorite places
app.post('/api/favorite-places/batch', async (req, res) => {
  try {
    const places = req.body.places;
    if (!Array.isArray(places) || places.length === 0) {
      return res.status(400).json({ error: 'Invalid places array' });
    }
    
    const result = await FavoritePlace.insertMany(places, { ordered: false });
    res.json({ success: true, insertedCount: result.length });
  } catch (error) {
    console.error('Error batch adding favorite places:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// TRIP LOGS ROUTES
// ============================================

// Get all trip logs
app.get('/api/trip-logs', async (req, res) => {
  try {
    const logs = await TripLog.find({}).sort({ date: -1 });
    res.json(logs);
  } catch (error) {
    console.error('Error fetching trip logs:', error);
    res.status(500).json({ error: error.message });
  }
});

// Save a new trip log
app.post('/api/trip-logs', async (req, res) => {
  try {
    const log = new TripLog(req.body);
    await log.save();
    res.status(201).json({ success: true, id: log._id });
  } catch (error) {
    console.error('Error saving trip log:', error);
    res.status(500).json({ error: error.message });
  }
});

// Delete a trip log by ID
app.delete('/api/trip-logs/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await TripLog.deleteOne({ _id: id });
    
    if (result.deletedCount === 0) {
      return res.status(404).json({ error: 'Log not found' });
    }
    
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting trip log:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// UTILITY FUNCTIONS
// ============================================

function calculateDistance(lat1, lon1, lat2, lon2) {
  if (!lat1 || !lon1 || !lat2 || !lon2) return null;
  const R = 6371; // km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// ============================================
// HEALTH CHECK
// ============================================

app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    timestamp: new Date().toISOString(),
    database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected'
  });
});

// ============================================
// START SERVER
// ============================================

app.listen(PORT, () => {
  console.log(`🚀 UL Trip Planner Server running on port ${PORT}`);
  console.log(`📍 API: http://localhost:${PORT}/api`);
  console.log(`💚 Health: http://localhost:${PORT}/api/health`);
});

module.exports = app;