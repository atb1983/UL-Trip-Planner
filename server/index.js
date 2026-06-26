/**
 * UL Trip Planner - Node.js Backend Server
 * Replaces Google Apps Script with standalone Express + MongoDB
 */

const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const session = require('express-session');
const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const { MongoClient, ServerApiVersion } = require('mongodb');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// Session Middleware
app.use(session({
  secret: process.env.SESSION_SECRET || 'a-secure-secret-for-development',
  resave: false,
  saveUninitialized: true,
}));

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

// Passport (Auth) Middleware
app.use(passport.initialize());
app.use(passport.session());

// ============================================
// MODELS
// ============================================

// Add userId to associate data with a user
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
  updatedAt: { type: Date, default: Date.now },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }
});

const tripLogSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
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

const userSchema = new mongoose.Schema({
  googleId: String,
  displayName: String,
  email: String,
  photo: String,
});
const User = mongoose.model('User', userSchema);

// ============================================
// AUTHENTICATION (PASSPORT)
// ============================================

passport.use(new GoogleStrategy({
    clientID: process.env.GOOGLE_AUTH_CLIENT_ID,
    clientSecret: process.env.GOOGLE_AUTH_CLIENT_SECRET,
    callbackURL: "/api/auth/google/callback"
  },
  async (accessToken, refreshToken, profile, done) => {
    const existingUser = await User.findOne({ googleId: profile.id });
    if (existingUser) {
      return done(null, existingUser);
    }
    const newUser = await new User({
      googleId: profile.id,
      displayName: profile.displayName,
      email: profile.emails[0].value,
      photo: profile.photos[0].value,
    }).save();
    done(null, newUser);
  }
));

passport.serializeUser((user, done) => {
  done(null, user.id);
});

passport.deserializeUser((id, done) => {
  User.findById(id).then(user => {
    done(null, user);
  });
});

app.get('/api/auth/google', passport.authenticate('google', { scope: ['profile', 'email'] }));

app.get('/api/auth/google/callback', passport.authenticate('google', { failureRedirect: '/login.html' }), (req, res) => {
  res.redirect('/'); // Redirect to the main app on success
});

app.get('/api/auth/logout', (req, res) => {
  req.logout(() => res.redirect('/login.html'));
});

// Middleware to protect routes
const ensureAuthenticated = (req, res, next) => {
  if (req.isAuthenticated()) {
    return next();
  }
  res.redirect('/login.html');
};

// Protect the main app route
app.get('/', ensureAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

// ============================================
// FAVORITE PLACES ROUTES
// ============================================

// Get all favorite places
app.get('/api/favorite-places', ensureAuthenticated, async (req, res) => {
  try {
    const { lat, lon } = req.query;
    let places = await FavoritePlace.find({ userId: req.user.id }).sort({ name: 1 }).lean();
    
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
app.post('/api/favorite-places', ensureAuthenticated, async (req, res) => {
  try {
    const place = new FavoritePlace({ ...req.body, userId: req.user.id });
    await place.save();
    res.status(201).json({ success: true, id: place._id, place });
  } catch (error) {
    console.error('Error adding favorite place:', error);
    res.status(500).json({ error: error.message });
  }
});

// Update a favorite place by name
app.put('/api/favorite-places/:name', ensureAuthenticated, async (req, res) => {
  try {
    const { name } = req.params;
    const updates = { ...req.body, updatedAt: new Date() };
    
    const place = await FavoritePlace.findOneAndUpdate(
      { name: decodeURIComponent(name), userId: req.user.id },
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
app.delete('/api/favorite-places/:name', ensureAuthenticated, async (req, res) => {
  try {
    const { name } = req.params;
    const result = await FavoritePlace.deleteOne({ name: decodeURIComponent(name), userId: req.user.id });
    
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
app.post('/api/favorite-places/batch', ensureAuthenticated, async (req, res) => {
  try {
    const places = req.body.places;
    if (!Array.isArray(places) || places.length === 0) {
      return res.status(400).json({ error: 'Invalid places array' });
    }
    
    // Add userId to each place
    places.forEach(p => p.userId = req.user.id);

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
app.get('/api/trip-logs', ensureAuthenticated, async (req, res) => {
  try {
    const logs = await TripLog.find({ userId: req.user.id }).sort({ date: -1 });
    res.json(logs);
  } catch (error) {
    console.error('Error fetching trip logs:', error);
    res.status(500).json({ error: error.message });
  }
});

// Save a new trip log
app.post('/api/trip-logs', ensureAuthenticated, async (req, res) => {
  try {
    const log = new TripLog({ ...req.body, userId: req.user.id });
    await log.save();
    res.status(201).json({ success: true, id: log._id });
  } catch (error) {
    console.error('Error saving trip log:', error);
    res.status(500).json({ error: error.message });
  }
});

// Delete a trip log by ID
app.delete('/api/trip-logs/:id', ensureAuthenticated, async (req, res) => {
  try {
    const { id } = req.params;
    const result = await TripLog.deleteOne({ _id: id, userId: req.user.id });
    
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
// IMPORT ROUTES
// ============================================

const fs = require('fs').promises;
const path = require('path');

// POST /api/import/csv - Import gear data from CSV
app.post('/api/import/csv', async (req, res) => {
  try {
    const { category, rows } = req.body;

    if (!category || !rows || !Array.isArray(rows)) {
      return res.status(400).json({ error: 'Invalid request: category and rows array required' });
    }

    const cacheDir = path.join(__dirname, '..', 'cache');
    const cacheFile = path.join(cacheDir, 'gear-data.json');

    await fs.mkdir(cacheDir, { recursive: true });

    let cache = {};
    try {
      const existingData = await fs.readFile(cacheFile, 'utf8');
      cache = JSON.parse(existingData);
    } catch (e) {
      cache = {};
    }

    cache[category] = {
      importedAt: new Date().toISOString(),
      rows: rows
    };

    await fs.writeFile(cacheFile, JSON.stringify(cache, null, 2));

    console.log(`✅ Imported ${rows.length} rows for ${category}`);

    res.json({
      success: true,
      message: `Successfully imported ${rows.length} items for ${category}`,
      category: category,
      count: rows.length
    });

  } catch (error) {
    console.error('CSV import error:', error);
    res.status(500).json({ error: 'Failed to import CSV data: ' + error.message });
  }
});

// POST /api/import/demo - Load demo gear data
app.post('/api/import/demo', async (req, res) => {
  try {
    const clothingDemo = [
      ['Item', 'Category', 'Weight (g)', 'Notes'],
      ['Merino Base Layer', 'Clothing', '150', 'Lightweight merino wool'],
      ['Ultralight Jacket', 'Clothing', '200', 'Down jacket, 800 fill'],
      ['Rain Shell', 'Clothing', '250', 'Gore-Tex Paclite'],
      ['Hiking Pants', 'Clothing', '300', 'Quick-dry fabric'],
      ['Wool Socks (pair)', 'Clothing', '50', 'Merino wool'],
      ['Trail Runners', 'Footwear', '600', 'Minimalist shoes'],
      ['Trekking Poles', 'Equipment', '500', 'Carbon fiber'],
      ['Headlamp', 'Equipment', '100', 'LED, 200 lumens'],
      ['Water Filter', 'Equipment', '80', 'Sawyer Mini'],
      ['First Aid Kit', 'Medical', '150', 'Basic supplies']
    ];

    const sleepDemo = [
      ['Item', 'Category', 'Weight (g)', 'Notes'],
      ['Ultralight Tent', 'Shelter', '1000', '1 person, 3 season'],
      ['Sleeping Bag', 'Sleep', '800', '20°F rating, down'],
      ['Sleeping Pad', 'Sleep', '400', 'Inflatable, R-value 3.5'],
      ['Pillow', 'Sleep', '80', 'Inflatable'],
      ['Ground Cloth', 'Shelter', '200', 'Polyethylene']
    ];

    const cacheDir = path.join(__dirname, '..', 'cache');
    const cacheFile = path.join(cacheDir, 'gear-data.json');

    await fs.mkdir(cacheDir, { recursive: true });

    const cache = {
      'Clothing & Activities': {
        importedAt: new Date().toISOString(),
        rows: clothingDemo
      },
      'Sleep System': {
        importedAt: new Date().toISOString(),
        rows: sleepDemo
      }
    };

    await fs.writeFile(cacheFile, JSON.stringify(cache, null, 2));

    console.log('✅ Loaded demo gear data');

    res.json({
      success: true,
      message: 'Demo data loaded successfully',
      categories: Object.keys(cache),
      count: clothingDemo.length + sleepDemo.length
    });

  } catch (error) {
    console.error('Demo data load error:', error);
    res.status(500).json({ error: 'Failed to load demo data: ' + error.message });
  }
});

// GET /api/import/status - Check if gear data exists
app.get('/api/import/status', async (req, res) => {
  try {
    const cacheDir = path.join(__dirname, '..', 'cache');
    const cacheFile = path.join(cacheDir, 'gear-data.json');

    try {
      const data = await fs.readFile(cacheFile, 'utf8');
      const cache = JSON.parse(data);
      
      const hasClothing = !!cache['Clothing & Activities'];
      const hasSleep = !!cache['Sleep System'];

      res.json({
        hasData: hasClothing || hasSleep,
        categories: {
          clothing: hasClothing,
          sleep: hasSleep
        },
        lastUpdated: cache['Clothing & Activities']?.importedAt || cache['Sleep System']?.importedAt
      });
    } catch (e) {
      res.json({
        hasData: false,
        categories: {
          clothing: false,
          sleep: false
        },
        lastUpdated: null
      });
    }
  } catch (error) {
    console.error('Status check error:', error);
    res.status(500).json({ error: 'Failed to check import status' });
  }
});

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