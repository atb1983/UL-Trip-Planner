# Quick Start Guide

Get your UL Trip Planner running with Node.js in 5 minutes!

## Prerequisites

- Node.js installed ([Download](https://nodejs.org/))
- MongoDB (local or Atlas account)
- Terminal/Command Prompt

## Installation

### 1. Install Dependencies

```bash
cd server
npm install
```

### 2. Configure MongoDB

**Option A: MongoDB Atlas (Cloud - Recommended)**

1. Go to [mongodb.com/atlas](https://www.mongodb.com/atlas)
2. Create free account
3. Create cluster (choose FREE tier)
4. Click "Connect" → "Connect your application"
5. Copy connection string:
   ```
   mongodb+srv://user:pass@cluster0.xxxxx.mongodb.net/ul-trip-planner
   ```

**Option B: Local MongoDB**

```bash
# macOS
brew install mongodb-community
brew services start mongodb-community

# Ubuntu/Debian
sudo apt install mongodb
sudo systemctl start mongodb
```

### 3. Set Environment Variables

```bash
cp .env.example .env
```

Edit `.env`:
```env
# Use your MongoDB connection string from Step 2
MONGODB_URI=mongodb+srv://your-user:your-pass@cluster0.xxxxx.mongodb.net/ul-trip-planner
MONGODB_DB=trip-planner

# Server port
PORT=3000
```

### 4. Start the Server

```bash
# Development mode (auto-reload on changes)
npm run dev

# OR production mode
npm start
```

You should see:
```
🚀 UL Trip Planner Server running on port 3000
✅ Connected to MongoDB
```

### 5. Test It

Open a new terminal and run:

```bash
# Health check
curl http://localhost:3000/api/health

# Should return:
# {"status":"ok","database":"connected",...}
```

## 🎯 Next Steps

### Update Frontend

1. **Include the API service** in your HTML files:
   ```html
   <script src="../js/api.service.js"></script>
   ```

2. **Replace `google.script.run` calls** with API calls:

   **Example - Loading favorite places:**
   ```javascript
   // OLD (Google Apps Script)
   google.script.run
     .withSuccessHandler(places => {
       this.state.items = places;
       this.globalRender();
     })
     .getFavoritePlaces();
   
   // NEW (Node.js API)
   async function loadPlaces() {
     try {
       const places = await API.FavoritePlacesAPI.getAll();
       this.state.items = places;
       this.globalRender();
     } catch (error) {
       console.error('Failed to load:', error);
     }
   }
   ```

3. **Example - Saving a location:**
   ```javascript
   // NEW
   async function savePlace(place) {
     try {
       await API.FavoritePlacesAPI.add(place);
       console.log('Place saved!');
     } catch (error) {
       console.error('Save failed:', error);
     }
   }
   ```

### Test the API

```bash
# Add a test location
curl -X POST http://localhost:3000/api/favorite-places \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Mount Everest Base Camp",
    "lat": 28.0,
    "lon": 86.9,
    "details": "Starting point for Everest summit attempts"
  }'

# Get all places
curl http://localhost:3000/api/favorite-places

# Save a trip log
curl -X POST http://localhost:3000/api/trip-logs \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Epic Hike",
    "journal": {
      "trip": "epic",
      "terrainRating": "moderate",
      "dist": "15",
      "dur": "8"
    },
    "mission": {
      "location": "Mount Everest Base Camp",
      "activity": "Hiking"
    }
  }'
```

## 📁 Project Structure

```
your-project/
├── server/                  # Node.js backend
│   ├── index.js            # Main server file
│   ├── package.json        # Dependencies
│   ├── .env                # Your configuration (create from .env.example)
│   └── README.md           # Server documentation
│
├── js/
│   └── api.service.js      # Client-side API service
│
├── *.html                  # Your existing HTML files
├── *.js                    # Your existing JavaScript files
│
├── MIGRATION.md            # Detailed migration guide
└── QUICKSTART.md           # This file
```

## 🔧 Common Issues

### "Cannot connect to MongoDB"

**Solution:**
- Check MongoDB is running: `mongod --version`
- Verify connection string in `.env`
- For Atlas: Whitelist your IP in dashboard

### "Port 3000 already in use"

**Solution:**
```bash
# Change port in .env
PORT=3001

# Or find and kill process using port 3000
# macOS/Linux
lsof -ti:3000 | xargs kill -9

# Windows
netstat -ano | findstr :3000
taskkill /PID <PID> /F
```

### "CORS error in browser"

**Solution:**
- Server has CORS enabled by default
- Check browser console for specific error
- Ensure server is running on correct port

### "Module not found"

**Solution:**
```bash
cd server
npm install
```

## 📚 API Endpoints

### Favorite Places
- `GET /api/favorite-places` - Get all places
- `GET /api/favorite-places?lat=X&lon=Y` - Get with distances
- `POST /api/favorite-places` - Add new place
- `PUT /api/favorite-places/:name` - Update place
- `DELETE /api/favorite-places/:name` - Delete place
- `POST /api/favorite-places/batch` - Add multiple places

### Trip Logs
- `GET /api/trip-logs` - Get all logs
- `POST /api/trip-logs` - Save new log
- `DELETE /api/trip-logs/:id` - Delete log

### Utility
- `GET /api/health` - Health check

## 🚀 Production Deployment

### Quick Deploy to Railway

1. Push code to GitHub
2. Go to [railway.app](https://railway.app)
3. Click "New Project" → "Deploy from GitHub"
4. Select your repo
5. Add environment variables:
   - `MONGODB_URI`: Your MongoDB Atlas connection string
   - `PORT`: 3000
6. Deploy!

### Quick Deploy to Render

1. Push code to GitHub
2. Go to [render.com](https://render.com)
3. Click "New" → "Web Service"
4. Connect GitHub repo
5. Configure:
   - **Build Command**: `cd server && npm install`
   - **Start Command**: `cd server && npm start`
6. Add environment variables
7. Deploy!

## 📖 Full Documentation

- **Migration Guide**: See `MIGRATION.md` for detailed steps
- **Server README**: See `server/README.md` for API docs
- **API Service**: See `js/api.service.js` for all available methods

## 💡 Tips

1. **Use MongoDB Compass** (free GUI) to browse your data:
   - Download: [mongodb.com/products/compass](https://www.mongodb.com/products/compass)

2. **Test API with Postman** or Thunder Client (VS Code extension)

3. **Enable debug logging**:
   ```env
   DEBUG=*
   ```

4. **Use nodemon** for development (auto-restarts on changes):
   ```bash
   npm run dev
   ```

## 🆘 Need Help?

1. Check server logs in terminal
2. Check browser console (F12)
3. Review `MIGRATION.md` for detailed troubleshooting
4. Test API endpoints with curl/Postman

## ✅ You're Ready!

Your Node.js backend is now running and ready to replace Google Apps Script. Start updating your frontend code to use the new API!

**Server running at:** `http://localhost:3000`  
**API Base URL:** `http://localhost:3000/api`  
**Health Check:** `http://localhost:3000/api/health`