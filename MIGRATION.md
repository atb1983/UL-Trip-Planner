# Migration Guide: Google Apps Script → Node.js

This guide will help you migrate from Google Apps Script to the standalone Node.js backend.

## 📋 Overview

**What's Changing:**
- Backend: Google Apps Script → Node.js + Express + MongoDB
- Data Storage: Google Sheets/UserProperties → MongoDB Atlas
- API Calls: `google.script.run` → `fetch()` with REST API
- Deployment: Google Sheets Add-on → Standalone web app

**What Stays the Same:**
- Frontend HTML/CSS/JavaScript
- User interface and experience
- All core features (trip planning, gear management, journal)

---

## 🚀 Step 1: Set Up MongoDB

### Option A: MongoDB Atlas (Recommended for Production)

1. Create account at [mongodb.com/atlas](https://www.mongodb.com/atlas)
2. Create a new cluster (free tier available)
3. Get your connection string:
   ```
   mongodb+srv://username:password@cluster0.mongodb.net/ul-trip-planner?retryWrites=true&w=majority
   ```
4. Whitelist your IP address in Atlas dashboard
5. Create database user with read/write permissions

### Option B: Local MongoDB

1. Install MongoDB locally:
   ```bash
   # macOS
   brew tap mongodb/brew
   brew install mongodb-community
   
   # Ubuntu/Debian
   sudo apt install mongodb
   
   # Windows: Download from mongodb.com
   ```

2. Start MongoDB:
   ```bash
   # macOS/Linux
   brew services start mongodb-community
   
   # Or manually
   mongod --dbpath /path/to/data/db
   ```

---

## ⚙️ Step 2: Set Up Node.js Server

1. **Install Node.js** (v14 or higher):
   ```bash
   # Check if installed
   node --version
   npm --version
   ```

2. **Navigate to server directory**:
   ```bash
   cd server
   ```

3. **Install dependencies**:
   ```bash
   npm install
   ```

4. **Configure environment**:
   ```bash
   cp .env.example .env
   ```

5. **Edit `.env` file**:
   ```env
   # Server
   PORT=3000
   
   # MongoDB
   MONGODB_URI=mongodb+srv://your-user:your-pass@cluster0.mongodb.net/ul-trip-planner
   MONGODB_DB=trip-planner
   
   # API Keys (copy from Google Apps Script)
   OPENWEATHER_KEY=your_key_here
   NASA_API_KEY=your_key_here
   IPGEOLOCATION_KEY=your_key_here
   UNSPLASH_KEY=your_key_here
   ```

6. **Start the server**:
   ```bash
   # Development (with auto-reload)
   npm run dev
   
   # Production
   npm start
   ```

7. **Verify it's running**:
   ```bash
   curl http://localhost:3000/api/health
   ```
   
   Expected response:
   ```json
   {
     "status": "ok",
     "timestamp": "2024-01-15T10:30:00.000Z",
     "database": "connected"
   }
   ```

---

## 📦 Step 3: Migrate Your Data

### Export from Google Apps Script

1. **Favorite Places (Locations)**:
   - Open your Google Sheets add-on
   - Go to the Saved Locations dialog
   - Note down all your saved locations
   - Or if stored in a sheet, export as CSV

2. **Trip Logs (Journal)**:
   - Export from the Journal/Trip Logs section
   - Save as JSON or CSV

3. **Gear Data**:
   - Export from "Clothing & Activities" sheet
   - Export from "Sleep System" sheet
   - Export from "Master Gear" sheet

### Import to MongoDB

Create a migration script `server/migrate.js`:

```javascript
const mongoose = require('mongoose');
const fs = require('fs');
require('dotenv').config();

const favoritePlaceSchema = new mongoose.Schema({
  name: String, lat: Number, lon: Number,
  img: String, details: String, wiki: String,
  isFavorite: Boolean, note: String
});

const FavoritePlace = mongoose.model('FavoritePlace', favoritePlaceSchema);

async function migrate() {
  await mongoose.connect(process.env.MONGODB_URI);
  
  // Import your JSON data
  const places = JSON.parse(fs.readFileSync('migration-data.json', 'utf8'));
  await FavoritePlace.insertMany(places);
  
  console.log('✅ Migration complete!');
  await mongoose.disconnect();
}

migrate().catch(console.error);
```

Run it:
```bash
node server/migrate.js
```

---

## 🔄 Step 4: Update Client-Side Code

### A. Replace `google.script.run` with `fetch()`

**Before (Google Apps Script):**
```javascript
google.script.run
  .withSuccessHandler(function(result) {
    // Handle success
  })
  .withFailureHandler(function(error) {
    // Handle error
  })
  .someServerFunction(params);
```

**After (Node.js API):**
```javascript
async function callAPI() {
  try {
    const response = await fetch('http://localhost:3000/api/endpoint', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    const result = await response.json();
    // Handle success
  } catch (error) {
    // Handle error
  }
}
```

### B. Update API Service

The file `js/api.service.js` is already created with all the API methods you need:

```javascript
// Get favorite places
const places = await API.FavoritePlacesAPI.getAll();

// Add a place
await API.FavoritePlacesAPI.add(place);

// Save trip log
await API.TripLogsAPI.save(logEntry);
```

### C. Key Files to Update

You need to update these files to use the new API:

1. **Dialog_SavedLocation.html** (lines with `google.script.run`)
2. **Client_Journal.html** (trip log operations)
3. **AppGlobals.js** (if still using GAS functions)
4. Any other file calling `google.script.run`

### Example: Update Location Loading

**Find in Dialog_SavedLocation.html:**
```javascript
// Old GAS code
this.server.withSuccessHandler(places => {
  this.state.items = places;
  this.globalRender();
}).getFavoritePlaces();
```

**Replace with:**
```javascript
// New API code
async function loadPlaces() {
  try {
    const places = await API.FavoritePlacesAPI.getAll();
    this.state.items = places;
    this.globalRender();
  } catch (error) {
    console.error('Failed to load places:', error);
    this.globalShowToast('Failed to load locations');
  }
}
```

---

## 🧪 Step 5: Test the Migration

### 1. Test Server Endpoints

Use curl or Postman to test:

```bash
# Health check
curl http://localhost:3000/api/health

# Get favorite places
curl http://localhost:3000/api/favorite-places

# Add a place
curl -X POST http://localhost:3000/api/favorite-places \
  -H "Content-Type: application/json" \
  -d '{"name":"Test Location","lat":40.7128,"lon":-74.0060}'

# Get trip logs
curl http://localhost:3000/api/trip-logs
```

### 2. Test Frontend

1. Open your HTML files in a browser (via local server or file://)
2. Open browser DevTools Console (F12)
3. Try adding a location
4. Check Network tab for API calls
5. Verify data appears in MongoDB:
   ```bash
   # Using MongoDB Compass or mongosh
   mongosh
   > use trip-planner
   > db.favoriteplaces.find()
   > db.triplogs.find()
   ```

### 3. Common Issues

**CORS Errors:**
- Server has CORS enabled for all origins
- If issues persist, check browser console for specific errors

**Connection Refused:**
- Ensure server is running: `npm start`
- Check PORT in `.env`
- Verify MongoDB is running

**Data Not Saving:**
- Check MongoDB connection in server logs
- Verify database name in `.env`
- Check API response in Network tab

---

## 🚢 Step 6: Deploy to Production

### Option A: Deploy Server to Cloud

**Using PM2 (Process Manager):**
```bash
npm install -g pm2
pm2 start server/index.js --name "ul-trip-planner"
pm2 save
pm2 startup
```

**Using Docker:**
```dockerfile
# Dockerfile
FROM node:18-alpine
WORKDIR /app
COPY server/package*.json ./
RUN npm ci --only=production
COPY server/ .
EXPOSE 3000
CMD ["npm", "start"]
```

```bash
docker build -t ul-trip-planner .
docker run -p 3000:3000 --env-file .env ul-trip-planner
```

**Cloud Platforms:**
- **Railway.app**: Connect GitHub repo, auto-deploy
- **Render.com**: Free tier available
- **Heroku**: `git push heroku main`
- **DigitalOcean App Platform**: Simple deployment
- **AWS/GCP/Azure**: More control, requires setup

### Option B: Deploy Frontend

**Static Hosting:**
- Netlify: Drag & drop `public` folder
- Vercel: `vercel deploy`
- GitHub Pages: Enable in repo settings
- Cloudflare Pages: Connect Git repo

**Update API URL:**
```javascript
// In production, update API_BASE_URL
const API_BASE_URL = 'https://your-domain.com/api';
```

---

## 📊 Step 7: Monitor & Maintain

### Logs

**Server Logs:**
```bash
# PM2 logs
pm2 logs ul-trip-planner

# Docker logs
docker logs <container-id>
```

**MongoDB Logs:**
- Atlas: Built-in monitoring dashboard
- Local: Check `/var/log/mongodb/mongod.log`

### Backups

**MongoDB Atlas:**
- Automatic backups enabled by default
- Schedule snapshots in Atlas UI

**Manual Backup:**
```bash
mongodump --uri="mongodb+srv://user:pass@cluster.mongodb.net/ul-trip-planner"
```

### Updates

1. Pull latest code
2. Install new dependencies: `npm install`
3. Restart server: `pm2 restart ul-trip-planner`
4. Run database migrations if needed

---

## 🔙 Rollback Plan

If you need to revert to Google Apps Script:

1. **Keep GAS code** in a separate branch
2. **Export MongoDB data** before migration
3. **Update client code** to detect environment:
   ```javascript
   const USE_API = window.location.hostname === 'localhost';
   const api = USE_API ? API : google.script.run;
   ```
4. **Deploy both versions** and switch via config

---

## 📚 Additional Resources

- **Express.js Docs**: https://expressjs.com/
- **Mongoose Docs**: https://mongoosejs.com/
- **MongoDB University**: Free courses on MongoDB
- **MongoDB Atlas**: https://www.mongodb.com/atlas

---

## ❓ Support

If you encounter issues:

1. Check server logs: `pm2 logs` or `npm start` output
2. Check browser console for client errors
3. Verify MongoDB connection in Atlas dashboard
4. Test API endpoints with Postman/curl
5. Review this guide's troubleshooting section

---

## ✅ Migration Checklist

- [ ] MongoDB installed/running (local or Atlas)
- [ ] Node.js server installed and running
- [ ] Environment variables configured
- [ ] Server health check passes
- [ ] Data exported from Google Apps Script
- [ ] Data imported to MongoDB
- [ ] Client-side API service created
- [ ] `google.script.run` calls replaced with `fetch()`
- [ ] All features tested
- [ ] Server deployed to production
- [ ] Frontend deployed
- [ ] Monitoring set up
- [ ] Backups configured

---

**You're now running a fully independent Node.js backend! 🎉**