# Local Development Runbook

## Prerequisites
- Node.js 18+
- MongoDB 6+ (local or Atlas)
- Git

## Quick Start
```bash
git clone <repo-url> && cd UL-Trip-Planner
cp .env.example .env
# Edit .env: set MONGO_URI, generate SESSION_SECRET
npm install
npm start
# → http://localhost:3000
```

## One-command dev (Docker MongoDB + dev server)
```bash
npm run dev:up
```
Starts the `trip-mongo` Docker container (creates it on first run, pulls `mongo:7`, waits until it answers a ping) and then runs `npm run dev` (Vite watch + nodemon) in the foreground. `Ctrl+C` stops the dev server; the MongoDB container keeps running — stop it with `npm run dev:mongo:stop` (data persists in the `ul-trip-mongo` volume).

## Environment Configuration
Copy `.env.example` → `.env` and configure:
- `NODE_ENV=development` (required for local boot)
- `MONGO_URI` — local MongoDB connection string
- `SESSION_SECRET` — generate with `openssl rand -hex 32`
- `API_KEY_ENCRYPTION_KEY` — generate with `openssl rand -hex 32` (optional in dev)
- `APP_BASE_URL=http://localhost:3000`

Optional for full functionality:
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` — Google OAuth
- `RESEND_API_KEY` — transactional email (dev simulates without it)
- `OPENWEATHER_KEY` — weather data
- `NASA_API_KEY` — celestial events
- `OPENTRIPMAP_KEY` — nearby discovery (optional; users can bring their own key via Preferences → API Keys)

## Running Tests
```bash
npm test                    # Full test suite
npm run lint                # ESLint
npm run check:gates         # Fast blocking quality gates
npm run check:all           # All checks (gates + warning reporters)
```

## Build Pipeline
```bash
npm run build               # Full build (Vite + theme + plugins + assets)
npm run sync:styles         # Rebuild Styles.html from partials
npm run build:theme         # Rebuild theme.css from Theme.mjs
npm run build:plugins       # Rebuild plugin catalogue from fixtures
```

## Development Server
The dev server (`npm start`) uses Vite middleware for hot module replacement on ESM files. GAS-style include files (`<?!= include ?>`) are resolved by the shared pipeline helpers (`server/build-legacy-pipeline.js`) during `npm run build`; Vite is the only builder.

## Common Issues
- **MongoDB connection refused:** Ensure MongoDB is running (`mongod` or Atlas connection)
- **Session secret warning:** Set `SESSION_SECRET` in `.env`
- **ESM/CJS confusion:** Files with `.mjs` extension are ES modules; `.js` files may be CommonJS
