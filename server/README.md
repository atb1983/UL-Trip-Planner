# Trip Dialed - Node.js Backend Server

This server replaces Google Apps Script with a standalone Node.js + Express + MongoDB backend.

## Features

- **Favorite Places Management**: CRUD operations for FAVOURITE LOCATIONS
- **Trip Logs**: Complete journal entry persistence
- **RESTful API**: Clean endpoints for all data operations
- **MongoDB Integration**: Persistent storage with Mongoose ODM

## Prerequisites

- Node.js 22.12 or higher (the server uses synchronous `require()` interop for `.mjs` modules)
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

3. Configure environment variables from the project root:
   ```bash
   cd ..
   cp .env.example .env
   cd server
   ```

   Edit `../.env` with your configuration:
   - Set `MONGO_URI` to your MongoDB connection string.
   - Set a strong `SESSION_SECRET` in staging/production; local development may omit it and receive an ephemeral session secret.
   - Set a strong `API_KEY_ENCRYPTION_KEY` (>= 32 characters) in production; it encrypts user-supplied provider keys at rest in MongoDB. Development may omit it (plaintext local storage).
   - Configure optional provider keys only on the server. Never put them in browser code or commit `.env`.
   - Configure both Google OAuth variables or neither. Production Google OAuth also requires `APP_BASE_URL`; its callback is `${APP_BASE_URL}/api/auth/google/callback`.

4. Start the server:
   ```bash
   # Development mode (with auto-reload)
   npm run dev

   # Production mode
   npm start
   ```

The server will start on `http://localhost:3000` (or your configured PORT).

### Database connection policy (PR-R1.9)

The server uses ONE MongoDB connection pool, owned by Mongoose. The native
client (used by MongoStore and the raw `db.collection()` surface) is derived
from the mongoose connection — there is no second standalone `MongoClient`
pool. Driver timeouts and pool bounds are configured explicitly and can be
tuned per environment via `.env`:

| Variable | Default | Meaning |
|---|---|---|
| `MONGO_SERVER_SELECTION_TIMEOUT_MS` | 15000 | Time the driver searches for a reachable server before an operation errors |
| `MONGO_CONNECT_TIMEOUT_MS` | 15000 | TCP/TLS connect budget per socket |
| `MONGO_SOCKET_TIMEOUT_MS` | 45000 | Inactivity budget per socket operation |
| `MONGO_MAX_POOL_SIZE` | 50 | Max concurrent sockets per connection |
| `MONGO_WAIT_QUEUE_TIMEOUT_MS` | 15000 | How long a queued operation waits for a free socket |
| `MONGO_HEARTBEAT_FREQUENCY_MS` | 10000 | Server-monitor heartbeat interval (bounds lost-connection detection) |

Invalid/negative values fall back to these defaults, and absurd overrides
are clamped to a documented ceiling — the connection is never unbounded.

The connection runs MongoDB Server API v1 with `strict: true` and
`deprecationErrors: true`. This previously applied only to the raw native
client; after the single-pool convergence (PR-R1.9) it now also applies to
Mongoose's User-model operations and internal commands. Mongoose 7 targets
the v1 API, but verify boot against your deployment's MongoDB version
before relying on it; if a non-v1 command is ever emitted, strict mode will
fail loudly at runtime rather than silently degrading.

### Health endpoints

- `GET /api/health` — dashboard badge contract `{ ok, db, ready }`.
- `GET /api/health/live` — liveness: always 200 once the listener binds.
  Does not depend on Mongo (a down database must not look like a dead
  process to an orchestrator probing only liveness).
- `GET /api/health/ready` — readiness: 200 only when the mongoose
  connection, the native client topology, and the session store are all
  available; otherwise 503 with the list of unreachable dependencies.

The process shuts down gracefully on SIGINT/SIGTERM: it drains in-flight
HTTP requests, closes the Vite dev middleware (development only), then
disconnects the single Mongoose pool (which also closes MongoStore
sessions). A 15s force-exit timer backs the drain so a stuck connection
cannot hang the process.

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
Trip Dialed/
├── server/server.js      # Main server entrypoint
├── server/env-contract.js # Startup environment validation
├── .env.example          # Safe environment template
└── server/README.md      # This file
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

1. Set `NODE_ENV=production` in the deployment environment (not in a committed file).
2. Provide `MONGO_URI`, a strong, unique `SESSION_SECRET`, and `API_KEY_ENCRYPTION_KEY` (>= 32 characters, encrypts user API keys at rest); the server refuses to boot without them.
3. Provide `APP_BASE_URL` when transactional email or Google OAuth is enabled. Google OAuth uses `${APP_BASE_URL}/api/auth/google/callback`; register that exact HTTPS callback with Google.
4. Run `npm run audit:secrets`, `npm run audit:static-surface`, and the route audits in CI; verify that no `.env` file or credential is tracked.
5. Place exactly one trusted TLS-terminating reverse proxy in front of Node, or adjust the production `trust proxy` setting to match the actual topology before launch. The server emits `Secure`, `HttpOnly`, `SameSite=Lax` cookies and HSTS only for production.
6. Use a process manager like PM2:
   ```bash
   npm install -g pm2
   pm2 start index.js --name "ul-trip-planner"
   ```
7. Set up Nginx as reverse proxy (if it is the single trusted proxy)
8. Use MongoDB Atlas for cloud database
9. Enable HTTPS with Let's Encrypt

## License

ISC
