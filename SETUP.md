# Pack Dialed: Trip PLanner - Complete Setup Guide

## What You Have Now

✅ **Complete Node.js Backend** - Replaces Google Apps Script entirely
✅ **MongoDB Database** - Persistent storage for locations and trips  
✅ **REST API** - Clean, modern API endpoints
✅ **Build System** - Converts GAS includes to static HTML
✅ **Migration Guides** - Step-by-step instructions
✅ **Error Fixes** - GearDataImporter issue resolved

## Quick Start (5 Minutes)

### 1. Install Dependencies
```bash
cd server
npm install
```

### 2. Setup MongoDB
**Option A: MongoDB Atlas (Cloud - Recommended)**
1. Go to https://www.mongodb.com/atlas
2. Create free account
3. Create cluster (FREE tier)
4. Get connection string: `mongodb+srv://user:pass@cluster0.xxx.mongodb.net/ul-trip-planner`

**Option B: Local MongoDB**
```bash
# macOS
brew install mongodb-community
brew services start mongodb-community

# Ubuntu/Debian
sudo apt install mongodb
sudo systemctl start mongodb
```

### 3. Configure Environment
```bash
cp .env.example .env
```

Edit `.env`:
```env
PORT=3000
MONGODB_URI=mongodb+srv://your-user:your-pass@cluster0.xxx.mongodb.net/ul-trip-planner
MONGODB_DB=trip-planner
```

### 4. Build Frontend
```bash
npm run build
```

This converts Google Apps Script includes to static HTML files.

### 5. Start Server
```bash
# Development (with auto-reload)
npm run dev

# Production
npm start
```

Visit: http://localhost:3000

## What Was Fixed

### GearDataImporter Error
**Problem:** `ReferenceError: GearDataImporter is not defined`

**Solution:** Added defensive check in `Component_LogicTuner.html`:
```javascript
if (typeof GearDataImporter !== 'undefined' && GearDataImporter.loadGearData) {
  // Use GearDataImporter
} else {
  // Fallback to CSV loading
}
```

### Google Apps Script Dependencies
**Problem:** HTML files use `<?!= include() ?>` syntax

**Solution:** Created `server/build-html.js` that:
- Resolves all include directives
- Combines components into single HTML files
- Outputs to `/public` directory for serving

## Project Structure

```
UL-Trip-Planner/
├── server/                      # Node.js backend
│   ├── index.js                # Express server + API routes
│   ├── build-html.js           # HTML build script
│   ├── package.json            # Dependencies
│   ├── .env.example            # Configuration template
│   └── README.md               # Server documentation
│
├── public/                      # Built static files (generated)
│   ├── index.html              # Main app
│   ├── js/
│   │   └── api.service.js      # API client
│   └── ...
│
├── js/
│   └── api.service.js          # Client-side API service
│
├── *.html                      # Source HTML files (with GAS includes)
├── *.js                        # Original JavaScript files
│
├── MIGRATION.md                # Detailed migration guide
├── QUICKSTART.md               # Quick reference
└── SETUP.md                    # This file
```

## API Endpoints

### Favorite Places (Locations)
- `GET /api/favorite-places` - Get all saved locations
- `GET /api/favorite-places?lat=X&lon=Y` - Get with distances
- `POST /api/favorite-places` - Add new location
- `PUT /api/favorite-places/:name` - Update location
- `DELETE /api/favorite-places/:name` - Delete location
- `POST /api/favorite-places/batch` - Add multiple locations

### Trip Logs (Journal)
- `GET /api/trip-logs` - Get all trip logs
- `POST /api/trip-logs` - Save new trip log
- `DELETE /api/trip-logs/:id` - Delete trip log

### Health Check
- `GET /api/health` - Server status

## Migration from Google Apps Script

### Before (GAS):
```javascript
google.script.run
  .withSuccessHandler(result => {
    // Handle result
  })
  .getFavoritePlaces();
```

### After (Node.js):
```javascript
const places = await API.FavoritePlacesAPI.getAll();
```

## Common Issues & Solutions

### "Cannot connect to MongoDB"
- Check MongoDB is running: `mongod --version`
- Verify connection string in `.env`
- For Atlas: Whitelist your IP in dashboard

### "Port 3000 already in use"
```bash
# Change port in .env
PORT=3001

# Or kill process
lsof -ti:3000 | xargs kill -9  # macOS/Linux
```

### "Module not found"
```bash
cd server
npm install
```

## Development Workflow

1. **Make changes** to HTML/JS files
2. **Rebuild:** `npm run build`
3. **Restart server:** `npm run dev`
4. **Test:** Open http://localhost:3000

## Production Deployment

### Option 1: Render (Recommended Backend Hosting)
Render makes it easy to host your Express + Node.js backend:
1. Push your changes to GitHub.
2. Sign in to [Render](https://render.com).
3. Click **New +** and select **Web Service**.
4. Connect your GitHub repository.
5. Configure the service:
   - **Name:** `ul-trip-planner-backend`
   - **Environment:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `node server/server.js`
6. Add your Environment Variables in the **Variables** tab:
   - `MONGO_URI` (your MongoDB Atlas connection string)
   - `PORT` (Render handles this automatically, or set to `10000`)
   - `SESSION_SECRET` (a secure random string)
   - API keys: `OPENWEATHER_KEY`, `NASA_API_KEY`, `IPGEOLOCATION_KEY`, etc.
7. Click **Deploy Web Service**.

### Option 2: Cloudflare Pages (Frontend Deployment)
Deploy the built static frontend directly from your GitHub main branch:
1. Sign in to the Cloudflare Dashboard and navigate to **Workers & Pages**.
2. Click **Create Application** -> **Pages** -> **Connect to Git**.
3. Choose your repository.
4. Configure Build settings:
   - **Framework preset:** `None`
   - **Build command:** `npm run build`
   - **Build output directory:** `public`
5. Click **Save and Deploy**.
6. Set up your routing: the `_redirects` file is copied to `public/_redirects` automatically during build, mapping `/api/*` to your Render backend URL.

## Environment Variables

Required in `.env`:
```env
# Server
PORT=3000

# MongoDB
MONGODB_URI=your_connection_string
MONGODB_DB=trip-planner

# API Keys (optional - for external services)
OPENWEATHER_KEY=your_key
NASA_API_KEY=your_key
IPGEOLOCATION_KEY=your_key
UNSPLASH_KEY=your_key
```

## Testing the API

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

## Next Steps

1. ✅ Install dependencies: `npm install`
2. ✅ Setup MongoDB (Atlas or local)
3. ✅ Configure `.env` with database connection
4. ✅ Build HTML: `npm run build`
5. ✅ Start server: `npm start`
6. ✅ Open http://localhost:3000
7. ✅ Test adding locations and trip logs

## Support

- **Migration Guide:** See `MIGRATION.md`
- **Quick Reference:** See `QUICKSTART.md`
- **Server Docs:** See `server/README.md`
- **API Service:** See `js/api.service.js`

## You're Ready! 🚀

Your Pack Dialed: Trip PLanner is now running on a modern Node.js backend with:
- ✅ No Google Apps Script dependency
- ✅ Persistent MongoDB database
- ✅ RESTful API
- ✅ Proper error handling
- ✅ Production-ready architecture

**Server:** http://localhost:3000  
**API:** http://localhost:3000/api  
**Health:** http://localhost:3000/api/health