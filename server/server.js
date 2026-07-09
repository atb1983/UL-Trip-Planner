require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const session = require('express-session');
const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const LocalStrategy = require('passport-local').Strategy;
const bcrypt = require('bcrypt');
const { MongoClient, ServerApiVersion } = require('mongodb');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const { Resend } = require('resend');
const { rpcSchemas } = require('./rpc-schemas');

const app = express();

const { MongoStore } = require('connect-mongo');

const uri = process.env.MONGO_URI;
if (!uri) {
  console.error("Error: MONGO_URI is not defined in the environment variables.");
  process.exit(1);
}

// Initialize MongoClient
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  }
});

app.use(session({
  secret: process.env.SESSION_SECRET || 'a-secure-secret-for-development',
  resave: false,
  saveUninitialized: false,
  store: MongoStore.create({
    clientPromise: client.connect(),
    dbName: process.env.MONGO_DB || 'trip-planner',
    ttl: 14 * 24 * 60 * 60 // 14 days
  }),
  cookie: {
    maxAge: 30 * 24 * 60 * 60 * 1000 // 30 days
  }
}));

const port = process.env.PORT || 3000;

// Middleware
app.use(express.json({ limit: '15mb' }));
app.use('/assets', express.static(path.join(__dirname, '..', 'assets')));
app.use('/js', express.static(path.join(__dirname, '..', 'public/js')));
app.use('/fixtures', express.static(path.join(__dirname, '..', 'fixtures')));

// Passport (Auth) Middleware
app.use(passport.initialize());
app.use(passport.session());

let db;

// 1. Google Apps Script emulation environment (VM Context)
const context = vm.createContext({
  // Template variable defaults (set by GAS template.xxx = ... before evaluate())
  // Providing safe defaults here prevents "not defined" errors in local dev rendering.
  initialLocation: '',
  initialCoords: '{}',
  events: '[]',
  weatherMode: 'live',
  initialData: '{}',
  focusLogic: false,

  console,
  setTimeout,
  setInterval,
  Date,
  Math,
  JSON,
  Array,
  Object,
  String,
  Number,
  Boolean,
  RegExp,
  Error,
  Map,
  Set,
  // GAS PropertiesService
  PropertiesService: {
    getScriptProperties() {
      return {
        getProperty(key) {
          // Special handling for MONGODB_API_KEY to directly use the environment variable
          // This should be the actual MongoDB Atlas Data API Key.
          if (key === "MONGODB_API_KEY") {
            return process.env.MONGO_URI;
          }
          // Per-user API keys take precedence for non-dev sessions. (OPENROUTE_KEY
          // is intentionally excluded from this dispatcher — there's no
          // per-user schema field for openrouteservice today, so adding it
          // would leak `process.env.OPEN_ROUTE_KEY` to GAS-side readers on
          // non-dev sessions. OPEN_ROUTE_KEY is delivered only via the
          // dev-only `devEnvKeys` slot on GET /api/auth/api-keys, mirroring
          // the same dev-only policy below for OPENWEATHER_KEY /
          // NASA_API_KEY / IPGEOLOCATION_KEY.)
          const userKeyMap = { 'OPENWEATHER_KEY': 'openweather', 'NASA_API_KEY': 'nasa', 'IPGEOLOCATION_KEY': 'ipgeolocation' };
          if (Object.prototype.hasOwnProperty.call(userKeyMap, key)) {
            // 1. Per-user saved key wins for non-dev sessions.
            if (context.currentUser && !context.currentUser.isDeveloper && context.currentUser.apiKeys && context.currentUser.apiKeys[userKeyMap[key]]) {
              return context.currentUser.apiKeys[userKeyMap[key]];
            }
            // 2. Dev-env fallback ONLY when currentUser.isDeveloper → true.
            //    Mirrors the OPEN_ROUTE_KEY dev-only delivery policy: a
            //    non-dev session with no saved key must NOT leak the server's
            //    .env value to GAS-side readers (WeatherService.
            //    OpenWeatherMapProvider constructor would pick it up and
            //    silently succeed, masking the missing user key from the UI).
            //    Returning '' here forces the constructor to throw
            //    OPENWEATHER_KEY is missing and the forecast card to render
            //    its empty-state with a clear "add a key" CTA.
            if (context.currentUser && context.currentUser.isDeveloper) {
              let val = process.env[key] || "";
              val = val.trim();
              if (val.endsWith(';')) val = val.slice(0, -1).trim();
              if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
                val = val.slice(1, -1);
              }
              if (val) return val;
            }
            // 3. Mapped key, but neither per-user nor dev-env matched → empty.
            return "";
          }
          // Original logic for non-mapped properties (trimming, unquoting).
          // Preserved unchanged so legacy code reading arbitrary process.env
          // keys (LAST_SYNC_TIMESTAMP, etc.) keeps working.
          let val = process.env[key] || "";
          val = val.trim();
          if (val.endsWith(';')) val = val.slice(0, -1).trim();
          if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
          }
          return val;
        },
        setProperty(key, val) { process.env[key] = val; },
        deleteProperty(key) { delete process.env[key]; },
        getKeys() { return Object.keys(process.env); }
      };
    },
    getUserProperties() {
      return {
        getProperty(key) { return ""; },
        setProperty(key, val) { },
        deleteProperty(key) { }
      };
    }
  },
  // GAS CacheService
  CacheService: (() => {
    const localCache = {};
    return {
      getScriptCache() {
        return {
          get(key) {
            const cached = localCache[key];
            if (cached && cached.expiry > Date.now()) {
              return cached.val;
            }
            delete localCache[key];
            return null;
          },
          put(key, val, ttl = 600) {
            localCache[key] = {
              val: val,
              expiry: Date.now() + (ttl * 1000)
            };
          },
          removeAll() {
            for (const k in localCache) {
              delete localCache[k];
            }
          }
        };
      },
      getUserCache() {
        return this.getScriptCache();
      }
    };
  })(),
  db: null, // Placeholder for MongoDB database client
  // GAS Session
  Session: {
    getScriptTimeZone() { return "Europe/Madrid"; }
  },
  // GAS Utilities
  Utilities: {
    formatDate(date, tz, format) {
      return date.toISOString().split('T')[0];
    },
    DigestAlgorithm: {
      MD5: 'MD5',
      SHA_1: 'SHA-1',
      SHA_256: 'SHA-256',
      SHA_512: 'SHA-512'
    },
    computeDigest(algorithm, value) {
      const crypto = require('crypto');
      const hash = crypto.createHash(algorithm.toLowerCase().replace('_', ''));
      hash.update(value);
      const buffer = hash.digest();
      return Array.from(new Int8Array(buffer));
    },
    parseCsv(csvString) {
      const rows = [];
      const lines = csvString.split(/\r?\n/);
      for (const line of lines) {
        if (line.trim() === '') { rows.push([]); continue; }
        const row = [];
        let inQuote = false, cell = '';
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === '"') {
            if (inQuote && line[i + 1] === '"') { cell += '"'; i++; }
            else { inQuote = !inQuote; }
          } else if (ch === ',' && !inQuote) {
            row.push(cell); cell = '';
          } else {
            cell += ch;
          }
        }
        row.push(cell);
        rows.push(row);
      }
      return rows;
    }
  },
  // GAS DriveApp - local filesystem emulation for CSV imports
  DriveApp: (() => {
    // CSVs and nutrition-config live in <project>/fixtures/, not at root. Keep this
    // path in sync with /fixtures static mount above AND with the fetch URLs in the
    // client (FirstRunHandler.html, Component_ImportDialog.html). Bumping these in
    // lockstep is the single source of truth for the GAS-mock resolution layer.
    const csvDir = path.join(__dirname, '..', 'fixtures');
    return {
      getFilesByName(fileName) {
        const filePath = path.join(csvDir, fileName);
        const exists = fs.existsSync(filePath);
        let used = false;
        return {
          hasNext() { return exists && !used; },
          next() {
            used = true;
            const content = fs.readFileSync(filePath, 'utf8');
            return {
              getBlob() {
                return {
                  getDataAsString() { return content; }
                };
              },
              getLastUpdated() { return new Date(fs.statSync(filePath).mtime); }
            };
          }
        };
      }
    };
  })(),
  // GAS UrlFetchApp using synchronous curl with direct MongoDB local interceptor
  UrlFetchApp: {
    fetch(url, options = {}) {
      // Intercept MongoDB Atlas Data API calls and query local Mongo instance directly
      if (url.includes('/action/findOne') || url.includes('/action/updateOne')) {
        const action = url.includes('/action/findOne') ? 'findOne' : 'updateOne';
        try {
          const payload = typeof options.payload === 'string' ? JSON.parse(options.payload) : options.payload;
          const category = payload.filter && payload.filter.category;
          const rows = payload.update && payload.update.$set && payload.update.$set.rows;

          const userId = context.currentUser ? context.currentUser.id : "";
          const args = [
            path.join(__dirname, '..', 'scripts/query-db.js'),
            action,
            category || "",
            userId
          ];
          if (action === 'updateOne' && rows) {
            args.push(JSON.stringify(rows));
          }

          const stdout = execFileSync('node', args, { encoding: 'utf8' });

          let jsonLine = "";
          const trimmedStdout = stdout.trim();

          // Handle case where query-db.js finds no document and outputs "null"
          if (trimmedStdout === 'null') {
            jsonLine = 'null';
          } else {
            const lines = trimmedStdout.split('\n');
            for (let i = lines.length - 1; i >= 0; i--) {
              const line = lines[i].trim();
              if (line.startsWith('[') || line.startsWith('{')) {
                jsonLine = line;
                break;
              }
            }
          }

          if (action === 'findOne' && !jsonLine) {
            // Add more context to the error for easier debugging.
            throw new Error(`Could not find valid JSON in child process output for action '${action}' with category '${category || "N/A"}'. Raw stdout: '${stdout || "<empty>"}'`);
          }

          let resBody = "";
          if (action === 'findOne') {
            const docObj = jsonLine && jsonLine !== "null" ? JSON.parse(jsonLine) : null;
            resBody = JSON.stringify({ document: docObj ? { category, rows: docObj.rows, updatedAt: docObj.updatedAt } : null });
          } else {
            resBody = JSON.stringify({ matchedCount: 1, modifiedCount: 1 });
          }

          return {
            getResponseCode() { return 200; },
            getContentText() { return resBody; }
          };
        } catch (err) {
          console.error(`Local MongoDB simulation interception failed for ${action}:`, err.message);
          return {
            getResponseCode() { return 500; },
            getContentText() { return JSON.stringify({ error: err.message }); }
          };
        }
      }

      // Default fallback: make synchronous curl request
      const args = ['-s', '-i', '-L', '--max-time', '10'];
      const method = (options.method || 'GET').toUpperCase();
      args.push('-X', method);

      if (options.headers) {
        for (const [key, value] of Object.entries(options.headers)) {
          args.push('-H', `${key}: ${value}`);
        }
      }
      if (options.contentType) {
        args.push('-H', `Content-Type: ${options.contentType}`);
      }
      if (options.payload) {
        args.push('--data-raw', typeof options.payload === 'string' ? options.payload : JSON.stringify(options.payload));
      }
      args.push(url);

      try {
        const output = execFileSync('curl', args, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
        const parts = output.split('\r\n\r\n');
        const body = parts[parts.length - 1] || "";
        const headerLines = parts[parts.length - 2] ? parts[parts.length - 2].split('\r\n') : [];
        const statusLine = headerLines[0] || "";
        const statusCode = parseInt(statusLine.split(' ')[1]) || 200;

        return {
          getResponseCode() { return statusCode; },
          getContentText() { return body; }
        };
      } catch (e) {
        console.error(`Local sync fetch failed for ${url}:`, e.message);
        throw e;
      }
    }
  },
  // GAS HtmlService - template renderer emulation
  HtmlService: {
    createTemplateFromFile(filename) {
      const templateVars = {};
      const template = new Proxy({
        _vars: templateVars,
        evaluate() {
          return {
            getContent() {
              return renderTemplate(filename, templateVars);
            },
            setWidth(w) { return this; },
            setHeight(h) { return this; },
            setTitle(t) { return this; },
            addMetaTag(name, content) { return this; },
            setXFrameOptionsMode(mode) { return this; }
          };
        }
      }, {
        set(target, key, value) {
          if (key !== '_vars' && key !== 'evaluate') {
            templateVars[key] = value;
          }
          target[key] = value;
          return true;
        }
      });
      return template;
    },
    createHtmlOutputFromFile(filename) {
      return {
        getContent() {
          return renderTemplate(filename);
        }
      };
    },
    XFrameOptionsMode: {
      ALLOWALL: 'ALLOWALL'
    }
  },
  // GAS SpreadsheetApp
  SpreadsheetApp: {
    getUi() {
      return {
        alert(title, prompt, buttons) {
          console.log(`[SpreadsheetApp Alert] ${title}: ${prompt}`);
          return "YES";
        },
        ButtonSet: { YES_NO: "YES_NO", OK: "OK" },
        Button: { YES: "YES", NO: "NO", OK: "OK" }
      };
    },
    getActiveSpreadsheet() {
      return {
        getSheetByName(name) { return null; }
      };
    }
  }
});

// Load and evaluate Google Apps Script backend files into VM context
function loadScripts() {
  const files = fs.readdirSync(path.join(__dirname, '..'));

  // Sort files to make sure dependency config/theme files load first.
  //
  // The exclusion list holds files that must NOT be evaluated in the GAS
  // VM context. Two categories:
  //   1. Server-only files (server.js itself, anything in server/).
  //   2. Browser-only files that reference window/document/fetch — they
  //      would throw ReferenceError if loaded server-side.
  //      (login.js / forgot.js / reset.js are leftover client-side
  //      scripts that predate the inline JS in the corresponding
  //      *Password.html / Login.html pages; the HTML files no longer
  //      reference them, but we keep them on disk and just skip them
  //      here so a future refactor doesn't accidentally re-introduce
  //      the ReferenceError.)
  const order = ['Theme.js', 'Config.js', 'EnvironmentUtils.js', 'DesignTokens.js', 'Typography.js'];
  const excluded = new Set([
    'server.js',
    'LiveEditor.js',
    'ApiKeyManager.js',
    'PluginsPresenter.js',
    'UIController.js',
    // Browser-only client config — uses `window` to expose UNIFIED_ACTIVITIES
    // / UNIFIED_TEMP_RANGES / MAP_CONFIG / getTempStyles to the client. The
    // file MIRRORS the MAP_CONFIG block in Config.js (see its header
    // comment), so loading both into the server VM context throws
    // "Identifier 'MAP_CONFIG' has already been declared" at server start.
    // The server uses Config.js (it has the GAS-only PropertiesService bits
    // the client doesn't need); the client loads Config_App.js in the
    // browser. They share a name by design, NOT by collision.
    'Config_App.js'
  ]);
  const sortedFiles = files.filter(f => f.endsWith('.js') && !excluded.has(f))
    .sort((a, b) => {
      const idxA = order.indexOf(a);
      const idxB = order.indexOf(b);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.localeCompare(b);
    });

  sortedFiles.forEach(file => {
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    try {
      vm.runInContext(code, context, { filename: file });
    } catch (err) {
      console.warn(`Error loading script file ${file}:`, err.stack || err.message);
      if (err.message.includes('getLastUpdatedTimestamp is not defined')) {
        context.getLastUpdatedTimestamp = () => 'Sync pending...';
      }
    }
  });
  console.log("Evaluated Google Apps Script codebase in local VM context.");
}

// 2. Apps Script HtmlService template renderer helper
function renderTemplate(filename, templateVars = {}) {
  try {
    // If filename already has an extension (e.g., .js), use it as-is; otherwise append .html
    const filePath = filename.includes('.')
      ? path.join(__dirname, '..', filename)
      : path.join(__dirname, '..', `${filename}.html`);
    let content = fs.readFileSync(filePath, 'utf8');

    // Temporarily inject template variables into the VM context
    const prevVars = {};
    for (const [k, v] of Object.entries(templateVars)) {
      prevVars[k] = context[k];
      context[k] = v;
    }

    // Replace <?!= include('Filename'); ?> or <?!= include("Filename"); ?>
    content = content.replace(/<\?!=\s*include\(['"]([^'"]+)['"]\);?\s*\?>/g, (match, includeFile) => {
      return renderTemplate(includeFile, templateVars);
    });

    // Evaluate force-print scriptlet tags <?!= expression ?>
    content = content.replace(/<\?!=\s*([\s\S]+?)\s*\?>/g, (match, code) => {
      try {
        const result = vm.runInContext(code, context);
        return result !== undefined && result !== null ? String(result) : '';
      } catch (e) {
        console.warn(`Template evaluation failed for "${code}":`, e.message);
        return `<!-- Error evaluating "${code}": ${e.message} -->`;
      }
    });

    // Evaluate auto-escape scriptlet tags <?= expression ?>
    content = content.replace(/<\?=\s*([\s\S]+?)\s*\?>/g, (match, code) => {
      try {
        const result = vm.runInContext(code, context);
        if (result === undefined || result === null) return '';
        // HTML-escape the result (auto-escape behaviour)
        return String(result)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      } catch (e) {
        console.warn(`Template evaluation failed for "${code}":`, e.message);
        return `<!-- Error evaluating "${code}": ${e.message} -->`;
      }
    });

    // Restore VM context
    for (const [k] of Object.entries(templateVars)) {
      if (prevVars[k] === undefined) delete context[k];
      else context[k] = prevVars[k];
    }

    return content;
  } catch (e) {
    console.warn(`Include failed for ${filename}:`, e.message);
    return `<!-- Error including ${filename}: ${e.message} -->`;
  }
}

const userSchema = new mongoose.Schema({
  googleId: String,
  displayName: String,
  email: String,
  photo: String,
  username: { type: String, unique: true, sparse: true },
  password: { type: String, select: false },
  authType: { type: String, enum: ['google', 'local'], default: 'local' },
  // Email verification
  isEmailVerified: { type: Boolean, default: false },
  emailVerifyToken: { type: String, select: false },
  emailVerifyExpires: { type: Date, select: false },
  // Password reset
  passwordResetToken: { type: String, select: false },
  passwordResetExpires: { type: Date, select: false },
  preferences: { type: mongoose.Schema.Types.Mixed, default: {} },
  isDeveloper: { type: Boolean, default: false },
  apiKeys: {
    openweather: String,
    nasa: String,
    ipgeolocation: String
  }
});
const User = mongoose.model('User', userSchema);

// ============================================
// EMAIL — Resend SDK
// ============================================
const _resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'atb1983@gmail.com';

async function sendEmail({ to, subject, html }) {
  // Determine FROM address dynamically to use loaded config, falling back to the Resend dev address.
  const fromEmail = (context.CONFIG && context.CONFIG.EMAIL) ? context.CONFIG.EMAIL.DEV_onboarding :   'onboarding@resend.dev';
  const toEmail = (context.CONFIG && context.CONFIG.EMAIL) ? context.CONFIG.EMAIL.DEV_to_email : 'onboarding@resend.dev';

  const FROM_ADDRESS = `Trip Dialed <${fromEmail}>`;
  const TO_ADDRESS = `Trip Dialed <${toEmail}>`; // TODO Remove this once we have the domain verirfied !

  if (!_resend) {
    // Dev mode: print to console
    console.log('\n\n\x1b[33m📧 ========== DEV EMAIL SIMULATION ========== 📧\x1b[0m');
    console.log(`\x1b[36mTo:\x1b[0m      ${TO_ADDRESS}`);
    console.log(`\x1b[36mFrom:\x1b[0m    ${FROM_ADDRESS}`);
    console.log(`\x1b[36mSubject:\x1b[0m ${subject}`);
    const links = [...html.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
    if (links.length > 0) {
      console.log('\x1b[32mAction Link:\x1b[0m \x1b[4m' + links[0] + '\x1b[0m');
    }
    console.log('\x1b[33m==============================================\x1b[0m\n\n');
    return { devMode: true };
  }
  const { data, error } = await _resend.emails.send({
    from: FROM_ADDRESS, to: TO_ADDRESS, subject, html });
  if (error) {
    console.error(`📧 Resend error sending to ${TO_ADDRESS}:`, error);
    throw new Error(error.message || 'Email send failed');
  }
  console.log(`📧 Email sent to ${to} via Resend: ${data?.id}`);
  return data;
}

function getBaseUrl(req) {
  return process.env.APP_BASE_URL || `${req.protocol}://${req.get('host')}`;
}

// ============================================
// CLOUDFLARE TURNSTILE (real captcha verification)
// ============================================
// When TURNSTILE_SECRET_KEY is set in env, every /api/auth/login and
// /api/auth/register call must come with a `captchaToken` that we verify
// against Cloudflare's siteverify endpoint. If the env var is not set the
// check is skipped so local dev still works — set it in production.
async function verifyTurnstileToken(req) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  // If no secret is configured we silently skip verification outside of
  // production so local dev and existing tests still work. In production a
  // missing env var would silently disable captcha — log loudly instead.
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      console.error('[Turnstile] TURNSTILE_SECRET_KEY is not set in production — captcha is DISABLED. Refusing to authenticate.');
      return { ok: false, error: 'Captcha is not configured on the server. Please contact the site administrator.' };
    }
    console.warn('[Turnstile] TURNSTILE_SECRET_KEY not set — captcha verification skipped (dev only).');
    return { ok: true, skipped: true };
  }

  const token = req.body && req.body.captchaToken;
  if (!token) {
    return { ok: false, error: 'Captcha token is required. Please complete the human verification check.' };
  }

  try {
    const remoteIp =
      (req.headers['cf-connecting-ip'] || req.ip || req.connection?.remoteAddress || '').toString();
    const formBody = new URLSearchParams();
    formBody.append('secret', secret);
    formBody.append('response', token);
    if (remoteIp) formBody.append('remoteip', remoteIp);

    const verifyRes = await fetch(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formBody.toString()
      }
    );
    const verifyData = await verifyRes.json();
    if (!verifyData.success) {
      console.warn('[Turnstile] Verification failed:', verifyData['error-codes'] || verifyData);
      return { ok: false, error: 'Captcha verification failed. Please try again.' };
    }
    return { ok: true };
  } catch (err) {
    console.error('[Turnstile] siteverify request failed:', err.message);
    return { ok: false, error: 'Captcha verification could not be completed. Please try again.' };
  }
}

// ============================================
// AUTHENTICATION (PASSPORT) - Will be initialized after DB connection
// ============================================

function setupAuthentication() {
  const callbackURL = `http://127.0.0.1:${port}/api/auth/google/callback`;

  // Local authentication strategy
  passport.use(new LocalStrategy(
    { usernameField: 'email' },
    async (email, password, done) => {
      try {
        const user = await User.findOne({ email, authType: 'local' }).select('+password');
        if (!user) {
          return done(null, false, { message: 'Invalid email or password' });
        }

        if (!user.password) {
          console.error('User found but password is missing:', user._id);
          return done(null, false, { message: 'Invalid email or password' });
        }

        const isPasswordValid = await bcrypt.compare(password, user.password);
        if (!isPasswordValid) {
          return done(null, false, { message: 'Invalid email or password' });
        }

        // Allow developers to sign in without a confirmed email
        /* if (!user.isEmailVerified && !user.isDeveloper) {
          return done(null, false, { message: 'Please verify your email to log in.' });
        } */
        return done(null, user);
      } catch (err) {
        console.error('Login error:', err);
        return done(err);
      }
    }
  ));

  passport.use(new GoogleStrategy({
    clientID: process.env.GOOGLE_AUTH_CLIENT_ID,
    clientSecret: process.env.GOOGLE_AUTH_CLIENT_SECRET,
    callbackURL: callbackURL
  },
    async (accessToken, refreshToken, profile, done) => {
      try {
        const existingUser = await User.findOne({ googleId: profile.id });
        if (existingUser) {
          return done(null, existingUser);
        }
        const newUser = await new User({
          googleId: profile.id,
          displayName: profile.displayName,
          email: profile.emails[0].value,
          photo: profile.photos[0].value,
          isEmailVerified: true, // Google-authenticated emails are already verified
        }).save();
        done(null, newUser);
      } catch (err) {
        done(err);
      }
    }
  ));

  passport.serializeUser((user, done) => {
    done(null, user.id);
  });

  passport.deserializeUser((id, done) => {
    User.findById(id).then(user => {
      done(null, user);
    }).catch(err => done(err));
  });

  // Local auth routes
  app.post('/api/auth/register', async (req, res) => {
    try {
      const { username, email, password } = req.body;

      const captchaCheck = await verifyTurnstileToken(req);
      if (!captchaCheck.ok) {
        return res.status(400).json({ error: captchaCheck.error });
      }

      if (!username || !email || !password) {
        return res.status(400).json({ error: 'Username, email, and password are required' });
      }

      if (password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters' });
      }

      const existingUser = await User.findOne({
        $or: [{ email }, { username }]
      });

      if (existingUser) {
        return res.status(400).json({ error: 'User with this email or username already exists' });
      }

      const hashedPassword = await bcrypt.hash(password, 10);

      const newUser = new User({
        username,
        email,
        password: hashedPassword,
        authType: 'local',
        displayName: username
      });

      // Generate and send verification email
      const verifyToken = crypto.randomBytes(32).toString('hex');
      newUser.emailVerifyToken = crypto.createHash('sha256').update(verifyToken).digest('hex');
      newUser.emailVerifyExpires = Date.now() + 3600000 * 24; // 24 hours

      const verifyUrl = `${getBaseUrl(req)}/api/auth/verify-email/${verifyToken}`;
      const emailHtml = `<h2>Welcome!</h2><p>Please click the link to verify your email: <a href="${verifyUrl}">Verify Email</a></p>`;

      await sendEmail({
        to: newUser.email,
        subject: 'Trip Dialed - Verify Your Email',
        html: emailHtml
      });

      await newUser.save();

      // Auto-login the user after registration
      req.logIn(newUser, (err) => {
        if (err) {
          console.error('Auto-login after registration failed:', err);
          return res.status(201).json({
            success: true,
            message: 'Account created! You can now log in.'
          });
        }
        return res.status(201).json({
          success: true,
          user: {
            id: newUser._id,
            username: newUser.username,
            email: newUser.email,
            displayName: newUser.displayName,
            isEmailVerified: newUser.isEmailVerified
          }
        });
      });
    } catch (err) {
      console.error('Registration error:', err);
      res.status(500).json({ error: 'Registration failed' });
    }
  });

  app.post('/api/auth/login', async (req, res, next) => {
    // Run the captcha check before delegating to Passport so a missing or
    // invalid token short-circuits the auth flow with a clear 400 error
    // rather than a generic 401 from the LocalStrategy.
    const captchaCheck = await verifyTurnstileToken(req);
    if (!captchaCheck.ok) {
      return res.status(400).json({ error: captchaCheck.error });
    }
    passport.authenticate('local', (err, user, info) => {
      if (err) {
        return res.status(500).json({ error: err.message });
      }
      if (!user) {
        return res.status(401).json({ error: info ? info.message : 'Login failed' });
      }

      req.logIn(user, (err) => {
        if (err) {
          return res.status(500).json({ error: 'Login failed' });
        }
        return res.json({
          success: true,
          user: {
            id: user._id,
            username: user.username,
            email: user.email,
            displayName: user.displayName,
            isEmailVerified: user.isEmailVerified
          }
        });
      });
    })(req, res, next);
  });

  app.post('/api/auth/logout', (req, res) => {
    req.logout((err) => {
      if (err) {
        return res.status(500).json({ error: 'Logout failed' });
      }
      res.json({ success: true });
    });
  });

  app.get('/api/auth/check', (req, res) => {
    if (req.isAuthenticated()) {
      return res.json({
        authenticated: true,
        user: {
          id: req.user._id,
          username: req.user.username,
          email: req.user.email,
          displayName: req.user.displayName,
          photo: req.user.photo,
          authType: req.user.authType,
          isEmailVerified: req.user.isEmailVerified,
          isDeveloper: req.user.isDeveloper
        }
      });
    }
    res.json({ authenticated: false });
  });

  app.get('/api/auth/preferences', ensureAuthenticated, async (req, res) => {
    try {
      const user = await User.findById(req.user.id);
      res.json({ preferences: user?.preferences || {} });
    } catch (err) {
      console.error('Fetch preferences error:', err);
      res.status(500).json({ error: 'Failed to retrieve preferences.' });
    }
  });

  app.post('/api/auth/preferences', ensureAuthenticated, async (req, res) => {
    try {
      const { preferences } = req.body;
      const user = await User.findById(req.user.id);
      if (!user) return res.status(404).json({ error: 'User not found.' });

      user.preferences = { ...(user.preferences || {}), ...preferences };
      user.markModified('preferences');
      await user.save();

      res.json({ success: true, preferences: user.preferences });
    } catch (err) {
      console.error('Save preferences error:', err);
      res.status(500).json({ error: 'Failed to save preferences.' });
    }
  });

  app.get('/api/auth/api-keys', ensureAuthenticated, async (req, res) => {
    try {
      const user = await User.findById(req.user.id);
      if (!user) {
        return res.status(404).json({ error: 'User not found' });
      }
      // No need to select apiKeys as it's not default false in the schema
      //
      // devEnvKeys: opt-in developer-only override sourced from the server
      // environment (currently `OPEN_ROUTE_KEY` → `openrouteservice`). The
      // client in-app map reads `data.devEnvKeys.openrouteservice` on boot
      // (cache: `window.__developerEnvApiKeys`) and uses it as a fallback
      // for the OpenRouteService API key when no localStorage key is set
      // for the dev session. We deliberately leave this empty for
      // non-developers — a non-dev user shouldn't be able to sniff whether
      // the server has an `OPEN_ROUTE_KEY` configured at all.
      //
      // The env-var pull mirrors the `getProperty` normalization just above
      // (trim → strip trailing `;` → unquote matched-wrapped `"` or `'`).
      // Failing to normalize here would mean the client sees a key like
      // `"abc123"` with literal quote characters while GAS-side readers of
      // the same env var would see `abc123`. Both consumers should agree on
      // the unquoted value.
      const devEnvKeys = (() => {
        // Phase 10 — expose the same env-key set that getProperty() can
        // resolve for dev sessions. Previously this slot only contained
        // `openrouteservice` (the only client-side consumer was
        // Component_MapView.html). Adding openweather / nasa / ipgeolocation
        // here gives Client_MissionSetup.html a client-side truth source
        // for the "do I have a key available?" gate, so the warning toast
        // no longer lies when a dev's .env OPENWEATHER_KEY is in play.
        // Empty strings are still emitted for unset keys so the slot
        // shape stays stable for client consumers (Component_MapView
        // reads devEnvKeys.openrouteservice and expects '' not undefined).
        if (!user.isDeveloper) return {};
        const unquoteEnv = (envKey) => {
          let val = process.env[envKey] || '';
          val = val.trim();
          if (val.endsWith(';')) val = val.slice(0, -1).trim();
          if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
          }
          return val;
        };
        return {
          openrouteservice: unquoteEnv('OPEN_ROUTE_KEY'),
          openweather: unquoteEnv('OPENWEATHER_KEY'),
          nasa: unquoteEnv('NASA_API_KEY'),
          ipgeolocation: unquoteEnv('IPGEOLOCATION_KEY')
        };
      })();
      res.json({ apiKeys: user.apiKeys || {}, isDeveloper: user.isDeveloper, devEnvKeys });
    } catch (err) {
      console.error('Get API keys error:', err);
      res.status(500).json({ error: 'Failed to retrieve API keys.' });
    }
  });

  app.post('/api/auth/api-keys', ensureAuthenticated, async (req, res) => {
    try {
      const { openweather, nasa, ipgeolocation } = req.body;
      const user = await User.findById(req.user.id);
      if (!user) {
        return res.status(404).json({ error: 'User not found' });
      }

      user.apiKeys = {
        openweather: openweather || '',
        nasa: nasa || '',
        ipgeolocation: ipgeolocation || ''
      };
      user.markModified('apiKeys');
      await user.save();
      res.json({ success: true, message: 'API keys saved successfully.' });
    } catch (err) {
      console.error('Save API keys error:', err);
      res.status(500).json({ error: 'Failed to save API keys.' });
    }
  });

  app.get('/api/auth/google', passport.authenticate('google', { scope: ['profile', 'email'] }));

  // Enhanced callback with detailed error logging
  app.get('/api/auth/google/callback', (req, res, next) => {
    passport.authenticate('google', (err, user, info) => {
      if (err) {
        console.error("DETAILED OAUTH ERROR:", err);
        console.error("Error message:", err.message);
        if (err.raw) {
          console.error("Raw Google response:", err.raw);
        }
        return res.status(500).send(`Authentication failed: ${err.message}`);
      }
      if (!user) {
        console.error("No user returned from Google");
        return res.redirect('/login.html');
      }
      req.logIn(user, (err) => {
        if (err) {
          console.error("Login error:", err);
          return res.status(500).send("Login failed");
        }
        return res.redirect('/');
      });
    })(req, res, next);
  });

  app.get('/api/auth/logout', (req, res) => {
    req.logout(() => res.redirect('/login.html'));
  });

  // Email Verification Route
  app.get('/api/auth/verify-email/:token', async (req, res) => {
    try {
      const hashedToken = crypto.createHash('sha256').update(req.params.token).digest('hex');
      const user = await User.findOne({
        emailVerifyToken: hashedToken,
        emailVerifyExpires: { $gt: Date.now() }
      });

      if (!user) {
        return res.status(400).send('<h1>Email Verification Failed</h1><p>Token is invalid or has expired.</p><a href="/login.html">Go to Login</a>');
      }

      user.isEmailVerified = true;
      user.emailVerifyToken = undefined;
      user.emailVerifyExpires = undefined;
      await user.save();

      res.send('<h1>Email Verified!</h1><p>Your email has been successfully verified. You can now close this tab or <a href="/">return to the app</a>.</p>');
    } catch (err) {
      console.error('Email verification error:', err);
      res.status(500).send('<h1>Error</h1><p>An internal error occurred.</p>');
    }
  });

  // Forgot Password Route
  app.post('/api/auth/forgot-password', async (req, res) => {
    try {
      const { email } = req.body;
      const user = await User.findOne({ email, authType: 'local' });

      if (user) {
        const resetToken = crypto.randomBytes(32).toString('hex');
        user.passwordResetToken = crypto.createHash('sha256').update(resetToken).digest('hex');
        user.passwordResetExpires = Date.now() + 3600000; // 1 hour
        await user.save();

        const resetUrl = `${getBaseUrl(req)}/reset-password.html?token=${resetToken}`;
        const emailHtml = `<h2>Password Reset Request</h2><p>Click the link to reset your password: <a href="${resetUrl}">Reset Password</a></p><p>This link expires in 1 hour.</p>`;
        await sendEmail({ to: user.email, subject: 'Trip Dialed - Password Reset', html: emailHtml });
      }

      res.json({ success: true, message: 'If an account with that email exists, a password reset link has been sent.' });
    } catch (err) {
      console.error('Forgot password error:', err);
      res.status(500).json({ error: 'An internal error occurred.' });
    }
  });

  // Reset Password Route
  app.post('/api/auth/reset-password', async (req, res) => {
    try {
      const { token, password } = req.body;
      const hashedToken = crypto.createHash('sha256').update(token).digest('hex');
      const user = await User.findOne({ passwordResetToken: hashedToken, passwordResetExpires: { $gt: Date.now() } }).select('+password');

      if (!user) {
        return res.status(400).json({ error: 'Password reset token is invalid or has expired.' });
      }

      user.password = await bcrypt.hash(password, 10);
      user.passwordResetToken = undefined;
      user.passwordResetExpires = undefined;
      await user.save();

      res.json({ success: true, message: 'Password has been reset successfully.' });
    } catch (err) {
      res.status(500).json({ error: 'An internal error occurred.' });
    }
  });

  // Change Password Route
  app.post('/api/auth/change-password', ensureAuthenticated, async (req, res) => {
    try {
      const { oldPassword, newPassword } = req.body;
      if (!oldPassword || !newPassword) {
        return res.status(400).json({ error: 'Old password and new password are required.' });
      }
      if (newPassword.length < 6) {
        return res.status(400).json({ error: 'New password must be at least 6 characters long.' });
      }
      const user = await User.findById(req.user.id).select('+password');
      if (!user) {
        return res.status(404).json({ error: 'User not found.' });
      }
      if (user.password) {
        const isMatch = await bcrypt.compare(oldPassword, user.password);
        if (!isMatch) {
          return res.status(400).json({ error: 'Incorrect current password.' });
        }
      }
      user.password = await bcrypt.hash(newPassword, 10);
      await user.save();
      res.json({ success: true, message: 'Password changed successfully.' });
    } catch (err) {
      console.error('Change password error:', err);
      res.status(500).json({ error: 'An internal error occurred.' });
    }
  });

  // Delete Account Route
  app.post('/api/auth/delete-account', ensureAuthenticated, async (req, res) => {
    try {
      const { password } = req.body;
      if (!password) {
        return res.status(400).json({ error: 'Password is required to delete your account.' });
      }
      const user = await User.findById(req.user.id).select('+password');
      if (!user) {
        return res.status(404).json({ error: 'User not found.' });
      }
      if (user.password) {
        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
          return res.status(400).json({ error: 'Incorrect password.' });
        }
      }

      // Delete the user from DB
      await User.findByIdAndDelete(req.user.id);

      req.logout((err) => {
        if (err) {
          return res.status(500).json({ error: 'Failed to clear session.' });
        }
        res.json({ success: true, message: 'Account deleted.' });
      });
    } catch (err) {
      console.error('Delete account error:', err);
      res.status(500).json({ error: 'An internal error occurred.' });
    }
  });

  // POST endpoint to receive user feedback
  app.post('/api/feedback', ensureAuthenticated, async (req, res) => {
    try {
      const { text, type = 'feedback' } = req.body;
      if (!text || !text.trim()) {
        return res.status(400).json({ error: 'Feedback text is required.' });
      }

      const userEmail = req.user.email;
      const userName = req.user.username || req.user.displayName || 'User';

      const db = mongoose.connection.db;
      if (db) {
        await db.collection('feedbacks').insertOne({
          userId: req.user._id,
          userEmail,
          userName,
          type,
          text,
          createdAt: new Date()
        });
      } else {
        console.warn('DB connection not fully established, logging feedback:', text);
      }

      // Send confirmation email to the user
      try {
        await sendEmail({
          to: userEmail,
          subject: 'Trip Dialed — Thanks for your feedback! 🙌',
          html: `
            <div style="font-family:sans-serif;max-width:540px;margin:0 auto;color:#1a1a2e;">
              <h2 style="color:#3498db;">Thanks for reaching out, ${userName}!</h2>
              <p>We've received your message and will review it shortly.</p>
              <blockquote style="border-left:3px solid #3498db;margin:16px 0;padding:8px 16px;background:#f0f7ff;border-radius:4px;color:#333;">
                ${text.replace(/\n/g, '<br>')}
              </blockquote>
              <p style="color:#666;font-size:13px;">— Trip Dialed Team</p>
            </div>
          `
        });
      } catch (emailErr) {
        console.warn('Could not send feedback confirmation email:', emailErr.message);
      }

      // Notify admin
      try {
        const adminRecipient = !_resend && context.CONFIG?.EMAIL?.DEV_to_email
          ? context.CONFIG.EMAIL.DEV_to_email
          : ADMIN_EMAIL;
        await sendEmail({
          to: adminRecipient,
          subject: `📬 New ${type} from ${userName} <${userEmail}>`,
          html: `
            <div style="font-family:sans-serif;max-width:540px;color:#1a1a2e;">
              <h3>New ${type} received</h3>
              <p><strong>From:</strong> ${userName} (${userEmail})</p>
              <blockquote style="border-left:3px solid #e67e22;margin:16px 0;padding:8px 16px;background:#fff8f0;border-radius:4px;">
                ${text.replace(/\n/g, '<br>')}
              </blockquote>
            </div>
          `
        });
      } catch (adminErr) {
        console.warn('Could not send admin feedback notification:', adminErr.message);
      }

      res.json({ message: 'Feedback submitted successfully. Thank you!' });
    } catch (err) {
      console.error('Feedback error:', err);
      res.status(500).json({ error: 'Failed to submit feedback.' });
    }
  });

  // Resend Verification Email Route (no auth required — unverified users can't log in)
  app.post('/api/auth/resend-verification', async (req, res) => {
    try {
      let user;

      if (req.isAuthenticated() && req.user) {
        // Logged-in user resending from profile modal
        user = await User.findById(req.user.id);
      } else if (req.body && req.body.email) {
        // Unauthenticated user on login page resending by email
        user = await User.findOne({ email: req.body.email, authType: 'local' });
      }

      // Always return 200 to avoid email enumeration
      if (!user || user.isEmailVerified) {
        return res.json({ success: true, message: 'If your email exists and is unverified, a new link has been sent.' });
      }

      // Re-generate token and send email
      const verifyToken = crypto.randomBytes(32).toString('hex');
      user.emailVerifyToken = crypto.createHash('sha256').update(verifyToken).digest('hex');
      user.emailVerifyExpires = Date.now() + 3600000 * 24; // 24 hours

      const verifyUrl = `${getBaseUrl(req)}/api/auth/verify-email/${verifyToken}`;
      const emailHtml = `<h2>Welcome!</h2><p>Please click the link to verify your email: <a href="${verifyUrl}">Verify Email</a></p>`;

      await sendEmail({
        to: user.email,
        subject: 'Trip Dialed - Verify Your Email',
        html: emailHtml
      });

      await user.save();
      res.json({ success: true, message: 'A new verification email has been sent.' });

    } catch (err) {
      console.error('Resend verification error:', err);
      res.status(500).json({ error: 'An internal error occurred.' });
    }
  });


  console.log('Authentication routes configured');
  console.log('Callback URL:', callbackURL);
}


// Start database client and listen
async function startServer() {
  try {
    // Vite dev server (Phase 2). In dev mode, Vite is mounted as Express
    // middleware (same port → same origin → session cookies work natively,
    // no `SameSite=None; Secure` workaround required). In prod, this
    // block is skipped and the existing public/ static-asset flow takes
    // over. `vite.transformIndexHtml` is the single chokepoint where
    // `<?!= include() ?>` directives and JSON5 SOTs are resolved for
    // every HTML response, replacing the build-time `inlineJSON5Config`
    // + `resolveIncludes` chain with on-the-fly resolution.
    let vite = null;
    // Gate on EXACTLY 'development' (not just '!== production') so that
    // `npm test` (which npm auto-sets to NODE_ENV=test) and any future
    // test that imports server.js never tries to `import('vite')` and
    // blow up. The dev scripts in package.json set NODE_ENV=development
    // explicitly via the `dev:node` script. In production, NODE_ENV is
    // 'production' (no Vite), and tests get 'test' (no Vite).
    if (process.env.NODE_ENV === 'development') {
      const { createServer: createViteServer } = await import('vite');
      vite = await createViteServer({
        configFile: path.join(__dirname, '..', 'vite.config.mjs'),
        server: { middlewareMode: true },
        appType: 'custom'
      });
      app.use(vite.middlewares);
    }
    global.__viteDevServer = vite; // exposed for routes that need to call vite.transformIndexHtml

    // Parse database name dynamically from MONGO_URI, default to trip-planner (matching Config.js)
    let dbName = "trip-planner";
    try {
      const raw = uri.replace(/^mongodb(?:\+srv)?:\/\//, '');
      const slashIdx = raw.indexOf('/');
      if (slashIdx !== -1) {
        const pathPart = raw.substring(slashIdx + 1);
        const qIdx = pathPart.indexOf('?');
        const parsed = qIdx !== -1 ? pathPart.substring(0, qIdx) : pathPart;
        if (parsed.trim()) {
          dbName = decodeURIComponent(parsed.trim());
        }
      }
    } catch (e) {
      // Ignore
    }

    // Wait for Mongoose connection to be fully ready
    console.log('Connecting to MongoDB...');
    await mongoose.connect(uri, { dbName: dbName });

    // Wait for connection state to be connected
    let attempts = 0;
    while (mongoose.connection.readyState !== 1 && attempts < 50) {
      await new Promise(resolve => setTimeout(resolve, 100));
      attempts++;
    }

    if (mongoose.connection.readyState !== 1) {
      throw new Error('Mongoose connection failed to reach ready state');
    }

    console.log('Mongoose connected to MongoDB');

    await client.connect();
    await client.db("admin").command({ ping: 1 });
    console.log("Pinged your deployment. You successfully connected to MongoDB!");

    console.log(`Using database: "${dbName}"`);
    db = client.db(dbName);

    context.db = db; // Pass the db object to the VM context

    // Setup authentication after DB is connected
    setupAuthentication();

    // Load backend codebase
    loadScripts();

    app.listen(port, () => {
      console.log(`Server is running at http://localhost:${port}`);
    });
  } catch (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }
}

// Middleware to protect routes
const ensureAuthenticated = (req, res, next) => {
  if (req.isAuthenticated()) {
    return next();
  }
  res.redirect('/login.html');
};

// serve local web application
app.get('/', async (req, res, next) => {
  try {
    let html = req.isAuthenticated() ? renderTemplate('Dialog') : renderTemplate('Landing');
    if (global.__viteDevServer) {
      // Phase 2: route through Vite so `<?!= include() ?>` directives +
      // JSON5 SOT inlines are resolved on-the-fly in dev mode. In prod
      // (NODE_ENV=production) the build script has already produced the
      // resolved static files in public/, so the raw source is fine.
      html = await global.__viteDevServer.transformIndexHtml(req.originalUrl, html);
    }
    res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
  } catch (err) {
    if (global.__viteDevServer) global.__viteDevServer.ssrFixStacktrace(err);
    res.status(500).send("Failed to render page: " + err.message);
  }
});

// Serve CSV files from root
app.get(/\.csv$/, ensureAuthenticated, (req, res) => {
  const decodedPath = decodeURIComponent(req.path);
  const filePath = path.join(__dirname, '..', decodedPath);
  console.log(`> [CSV] Request path: "${req.path}" | Decoded: "${decodedPath}" | Filepath: "${filePath}"`);
  if (fs.existsSync(filePath)) {
    res.sendFile(filePath);
  } else {
    console.warn(`> [CSV] File not found: "${filePath}"`);
    res.status(404).send('CSV file not found');
  }
});

// Serve login page
app.get('/login.html', async (req, res) => {
  if (req.isAuthenticated()) {
    return res.redirect('/');
  }
  try {
    let html = fs.readFileSync(path.join(__dirname, '..', 'Login.html'), 'utf8');
    if (global.__viteDevServer) html = await global.__viteDevServer.transformIndexHtml(req.originalUrl, html);
    res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
  } catch (err) {
    res.status(500).send("Failed to render login page: " + err.message);
  }
});

// Serve forgot-password page
app.get('/forgot-password.html', async (req, res) => {
  if (req.isAuthenticated()) {
    return res.redirect('/');
  }
  try {
    let html = fs.readFileSync(path.join(__dirname, '..', 'ForgotPassword.html'), 'utf8');
    if (global.__viteDevServer) html = await global.__viteDevServer.transformIndexHtml(req.originalUrl, html);
    res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
  } catch (err) {
    res.status(500).send("Failed to render forgot password page: " + err.message);
  }
});

// Serve reset-password page
app.get('/reset-password.html', async (req, res) => {
  if (req.isAuthenticated()) {
    return res.redirect('/');
  }
  try {
    let html = fs.readFileSync(path.join(__dirname, '..', 'ResetPassword.html'), 'utf8');
    if (global.__viteDevServer) html = await global.__viteDevServer.transformIndexHtml(req.originalUrl, html);
    res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
  } catch (err) {
    res.status(500).send("Failed to render reset password page: " + err.message);
  }
});

// Serve terms page
app.get('/terms.html', async (req, res) => {
  try {
    let html = fs.readFileSync(path.join(__dirname, '..', 'Terms.html'), 'utf8');
    if (global.__viteDevServer) html = await global.__viteDevServer.transformIndexHtml(req.originalUrl, html);
    res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
  } catch (err) {
    res.status(500).send("Failed to render terms page: " + err.message);
  }
});

// Serve ApiKeyManager client script
app.get('/ApiKeyManager.js', ensureAuthenticated, (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'ApiKeyManager.js'));
});

// Serve PluginsPresenter client script
app.get('/PluginsPresenter.js', ensureAuthenticated, (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'PluginsPresenter.js'));
});

// POST endpoint to handle client-side RPC calls
//
// Phase 6 hardening: every method is now validated against the
// allowlist in `server/rpc-schemas.js` BEFORE we attempt to dispatch
// to the GAS VM context. Replaces the previous wildcard
// `context[method](...args)` pattern which could be probed by any
// client (or `curl` bot) that knew a function name registered by
// `loadScripts()`.
app.post('/api/rpc', ensureAuthenticated, async (req, res) => {
  const { method, args } = req.body || {};
  const userId = req.user._id.toString();

  // 1. Allowlist lookup ──────────────────────────────────────────────
  const schema = rpcSchemas[method];
  if (!schema) {
    return res.status(404).json({
      error: `RPC Method '${method}' not found or not allowed.`,
      code: 'METHOD_NOT_ALLOWED'
    });
  }

  // 2. Argument validation ───────────────────────────────────────────
  // `args` is the on-the-wire array. Some backed-in callers historically
  // sent a single object; we coerce that into a one-element array so
  // such shapes can be parsed against the (mostly positional) schemas
  // without breaking the client contract.
  const argsArray = Array.isArray(args) ? args : (args === undefined ? [] : [args]);
  const parse = schema.safeParse(argsArray);
  if (!parse.success) {
    const firstIssue = parse.error.issues[0];
    return res.status(400).json({
      error: `Validation failed for '${method}': ${firstIssue ? firstIssue.message : 'invalid input'}`,
      code: 'VALIDATION_ERROR',
      issues: parse.error.issues
    });
  }
  const validArgs = parse.data;

  // 3. Hardcoded inline handler for `duplicateLogicRule` ─────────────
  // The original handler lived in plaintext here because the migration
  // stub from GAS did the Mongo work directly. We keep it inline but
  // benefit from the schema validation in step 2.
  if (method === 'duplicateLogicRule') {
    const [section, key] = validArgs;
    // Mirror the dispatcher's `context.currentUser` setup so the two
    // branches behave identically if a future refactor adds a call into
    // a GAS helper that reads per-user state (e.g.
    // `PropertiesService.getProperty` for openweather/nasa keys).
    context.currentUser = {
      id: userId,
      email: req.user.email,
      isDeveloper: req.user.isDeveloper || false,
      apiKeys: req.user.apiKeys || {}
    };
    try {
      const col = db.collection('gear_logic_rules');
      const original = await col.findOne({ userId, section, key });
      if (original) {
        const newKey = `${key}_${Date.now()}`;
        const { _id, ...rest } = original;
        await col.insertOne({ ...rest, key: newKey, createdAt: new Date() });
      }
      // Also duplicate the override if one exists
      const overridesDoc = await col.findOne({ userId, section: `${section}_overrides` });
      if (overridesDoc && overridesDoc.overrides && overridesDoc.overrides[key]) {
        const newKey = `${key}_${Date.now()}`;
        await col.updateOne(
          { userId, section: `${section}_overrides` },
          { $set: { [`overrides.${newKey}`]: overridesDoc.overrides[key] } },
          { upsert: true }
        );
      }
      return res.json({ result: true });
    } catch (e) {
      return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' });
    }
  }

  // 4. Function registration ─────────────────────────────────────────
  // The schema registered the method but the VM context may still be
  // missing it (e.g. a source `.js` file failed to evaluate at boot).
  // That's a server bug, not a client error → 500.
  if (typeof context[method] !== 'function') {
    console.error(`[RPC] Method '${method}' is allowlisted but missing from VM context`);
    return res.status(500).json({
      error: `RPC Method '${method}' not available on the server runtime`,
      code: 'METHOD_NOT_REGISTERED'
    });
  }

  // 5. Dispatch ──────────────────────────────────────────────────────
  // For `getGearData`, allow access but the presenter will handle UI
  // for unverified users (the original commented guard is preserved).
  if (method === 'getGearData' && !(req.user.isEmailVerified || req.user.isDeveloper)) {
    // The SituationReportPresenter now correctly shows a limited
    // dashboard for unverified users, including the profile button.
  }

  try {
    context.currentUser = {
      id: userId,
      email: req.user.email,
      isDeveloper: req.user.isDeveloper || false,
      // Pass API keys into the context for PropertiesService to use
      apiKeys: req.user.apiKeys || {}
    };
    const result = await context[method](...validArgs);
    res.json({ result });
  } catch (err) {
    console.error(`[RPC Error] in method '${method}':`, err);
    res.json({ error: err.message, code: 'RPC_EXECUTION_ERROR' });
  }
});

// POST endpoint to save trips
app.post('/api/trips', ensureAuthenticated, async (req, res) => {
  try {
    const payload = req.body;
    if (!payload || Object.keys(payload).length === 0) {
      return res.status(400).json({ error: "Payload cannot be empty" });
    }

    const collection = db.collection("trips");
    const result = await collection.insertOne({
      ...payload,
      userId: req.user._id.toString()
    });

    res.status(201).json({
      success: true,
      insertedId: result.insertedId
    });
  } catch (error) {
    console.error("Error inserting trip:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST endpoint to factory reset user data
app.post('/api/auth/reset', ensureAuthenticated, async (req, res) => {
  try {
    const userIdStr = req.user._id.toString();
    console.log(`> [SYSTEM] Initiating factory reset for user: ${req.user.email} (${userIdStr})`);

    // 1. Delete user trips
    await db.collection("trips").deleteMany({ userId: userIdStr });

    // 2. Delete user trip logs
    await db.collection("trip_logs").deleteMany({ userId: userIdStr });

    // 3. Delete user favorite places
    await db.collection("favorite_places").deleteMany({ userId: userIdStr });

    // 4. Logout session
    req.logout((err) => {
      if (err) {
        console.error('Logout error during reset:', err);
        return res.status(500).json({ error: 'Failed to logout after reset' });
      }
      req.session.destroy(() => {
        res.json({ success: true, message: 'User account and all data have been completely deleted.' });
      });
    });

  } catch (error) {
    console.error("Error during factory reset:", error);
    res.status(500).json({ error: "Internal server error during factory reset" });
  }
});

startServer();
