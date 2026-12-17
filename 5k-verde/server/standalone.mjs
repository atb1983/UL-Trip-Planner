import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { createFiveKVerdeApiRouter, createFiveKVerdePagesRouter } from './index.mjs';
import { connectFiveKDatabase, getFiveKDbName } from './db.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load 5K-only env. Does not override existing process env values.
dotenv.config({ path: path.resolve(__dirname, '../.env'), override: false });

const app = express();
const port = Number(process.env.PORT || 3010);
const mongoUri = process.env.MONGO_URI || process.env.MONGO_URI_LOCAL || process.env.MONGODB_URI || '';

app.use(express.json({ limit: '256kb' }));

// Standalone mode uses the same origin guard for mutations, so the client only
// needs a non-empty token to send. No Trip Dialed session route is required.
app.get('/api/auth/csrf', (_req, res) => res.json({ ok: true, csrfToken: 'standalone-origin-check' }));

// Minimal CSRF/origin guard for standalone mode.
const allowedOrigins = new Set(String(process.env.APP_BASE_URL || '').split(',').map((s) => s.trim()).filter(Boolean));
app.use('/api', (req, res, next) => {
  const method = String(req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return next();
  const origin = String(req.headers.origin || '');
  if (allowedOrigins.size === 0) return next(); // local dev convenience
  if (origin && allowedOrigins.has(origin)) return next();
  return res.status(403).json({ ok: false, error: 'CSRF_ORIGIN' });
});

app.use('/api/5k-verde', createFiveKVerdeApiRouter({
  env: process.env,
  // Wire real email service here when running standalone in production.
  sendPasswordResetEmail: async () => {},
  sendVolunteerEmail: async () => {},
}));

// All 5K assets (including Leaflet) live in the 5K web folder.
app.use('/5k-verde', express.static(path.resolve(__dirname, '../web'), { index: false }));
app.use('/5k-verde', createFiveKVerdePagesRouter({}));

app.get('/healthz', (_req, res) => res.status(200).json({ ok: true, app: '5k-la-vuelta-verde' }));

if (mongoUri) {
  await connectFiveKDatabase(mongoUri, process.env);
  console.log(`[5K] Mongo connected (database: ${getFiveKDbName(process.env)})`);
} else {
  console.warn('[5K] MONGO_URI missing; DB features unavailable');
}

app.listen(port, () => console.log(`[5K] standalone listening on http://localhost:${port}/5k-verde`));
