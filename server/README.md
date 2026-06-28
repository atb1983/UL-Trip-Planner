# Pack Dialed: Trip Planner - Node.js Backend Server

This server replaces Google Apps Script with a standalone Node.js + Express + MongoDB backend.

## Features

- **Favorite Places Management**: CRUD operations for saved locations
- **Trip Logs**: Complete journal entry persistence
- **RESTful API**: Clean endpoints for all data operations
- **MongoDB Integration**: Persistent storage with Mongoose ODM

## Prerequisites

- Node.js (v14 or higher)
- MongoDB (local or Atlas)
- npm or yarn

## Installation

1. Navigate to the server directory:
   ```bash
   cd server
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Configure environment variables:
   ```bash
   cp .env.example .env
   ```
   
   Edit `.env` with your configuration:
   - Set `MONGODB_URI` to your MongoDB connection string
   - Add API keys for external services (OpenWeather, etc.)

4. Start the server:
   ```bash
   # Development mode (with auto-reload)
   npm run dev
   
   # Production mode
   npm start
   ```

The server will start on `http://localhost:3000` (or your configured PORT).

## API Endpoints

### Favorite Places

- `GET /api/favorite-places` - Get all favorite places
- `GET /api/favorite-places?lat=X&lon=Y` - Get places with distance calculation
- `POST /api/favorite-places` - Add a new favorite place
- `PUT /api/favorite-places/:name` - Update a favorite place
- `DELETE /api/favorite-places/:name` - Delete a favorite place
- `POST /api/favorite-places/batch` - Add multiple places at once

### Trip Logs

- `GET /api/trip-logs` - Get all trip logs (sorted by date, newest first)
- `POST /api/trip-logs` - Save a new trip log
- `DELETE /api/trip-logs/:id` - Delete a trip log by ID

### Health Check

- `GET /api/health` - Server and database health status

## Data Models

### FavoritePlace
```javascript
{
  name: String,        // Unique location name
  lat: Number,         // Latitude
  lon: Number,         // Longitude
  img: String,         // Image URL
  details: String,     // Description
  wiki: String,        // Wikipedia link
  voyage: String,      // Wikivoyage link
  isFavorite: Boolean, // Favorite status
  note: String,        // User notes
  createdAt: Date,
  updatedAt: Date
}
```

### TripLog
```javascript
{
  title: String,
  date: Date,
  journal: {
    trip: String,           // Experience rating
    fcst: String,           // Forecast accuracy
    comfort: String,        // Temperature comfort
    terrainRating: String,  // Terrain difficulty
    gearRating: String,     // Gear performance
    water: String,          // Water management
    food: String,           // Food management
    packPerformanceRating: String,
    sleepQuality: String,
    shelterPerf: String,
    dist: String,           // Distance
    dur: String,            // Duration
    actualWeight: String,   // Pack weight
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
  createdAt: Date,
  updatedAt: Date
}
```

## Migration from Google Apps Script

If you're migrating from the GAS version:

1. Export your data from Google Sheets (if applicable)
2. Start MongoDB and this server
3. Use the API endpoints to import your existing data
4. Update the client-side code to use `fetch()` instead of `google.script.run`

## Development

### Project Structure
```
server/
├── index.js          # Main server file
├── package.json      # Dependencies
├── .env.example      # Environment template
└── README.md         # This file
```

### Adding New Endpoints

1. Define the route in `index.js`
2. Add the corresponding model if needed
3. Test with Postman/curl
4. Update client-side API service

## Troubleshooting

**MongoDB Connection Issues:**
- Ensure MongoDB is running: `mongod --version`
- Check connection string in `.env`
- For Atlas: whitelist your IP address

**Port Already in Use:**
- Change PORT in `.env`
- Or kill the process using the port

**CORS Errors:**
- The server has CORS enabled for all origins
- For production, restrict origins in the CORS config

## Production Deployment

1. Set `NODE_ENV=production` in `.env`
2. Use a process manager like PM2:
   ```bash
   npm install -g pm2
   pm2 start index.js --name "ul-trip-planner"
   ```
3. Set up Nginx as reverse proxy (optional)
4. Use MongoDB Atlas for cloud database
5. Enable HTTPS with Let's Encrypt

## License

ISC