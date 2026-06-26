require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const session = require('express-session');
const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const { MongoClient, ServerApiVersion } = require('mongodb');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

const app = express();

app.use(session({
  secret: process.env.SESSION_SECRET || 'a-secure-secret-for-development',
  resave: false,
  saveUninitialized: true,
}));
const port = process.env.PORT || 3000;

// Middleware
app.use(express.json({ limit: '15mb' }));
app.use('/assets', express.static(path.join(__dirname, 'assets')));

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
          // Original logic for other properties (trimming, unquoting)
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
        setProperty(key, val) {},
        deleteProperty(key) {}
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
    const csvDir = __dirname;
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
          
          const args = [
            path.join(__dirname, 'scripts/query-db.js'),
            action,
            category || ""
          ];
          if (action === 'updateOne' && rows) {
            args.push(JSON.stringify(rows));
          }

          const stdout = execFileSync('node', args, { encoding: 'utf8' });
          
          let jsonLine = "";
          const lines = stdout.trim().split('\n');
          for (let i = lines.length - 1; i >= 0; i--) {
            const line = lines[i].trim();
            if (line.startsWith('[') || line.startsWith('{')) {
              jsonLine = line;
              break;
            }
          }
          if (action === 'findOne' && !jsonLine) {
            throw new Error("Could not find valid JSON in child process output. Raw output: " + stdout);
          }

          let resBody = "";
          if (action === 'findOne') {
            const rowsData = JSON.parse(jsonLine);
            resBody = JSON.stringify({ document: { category, rows: rowsData } });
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
      const args = ['-s', '-i', '-L'];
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
      return {
        evaluate() {
          const self = this;
          return {
            getContent() {
              return renderTemplate(filename);
            },
            setWidth(w) {
              self._width = w;
              return this;
            },
            setHeight(h) {
              self._height = h;
              return this;
            },
            setTitle(t) {
              self._title = t;
              return this;
            },
            addMetaTag(name, content) {
              self._meta = { name, content };
              return this;
            },
            setXFrameOptionsMode(mode) {
              self._xFrame = mode;
              return this;
            }
          };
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
  const files = fs.readdirSync(__dirname);
  
  // Sort files to make sure dependency config/theme files load first
  const order = ['Theme.js', 'Config.js', 'EnvironmentUtils.js', 'DesignTokens.js', 'Typography.js'];
  const sortedFiles = files.filter(f => f.endsWith('.js') && f !== 'server.js' && f !== 'LiveEditor.js')
    .sort((a, b) => {
      const idxA = order.indexOf(a);
      const idxB = order.indexOf(b);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.localeCompare(b);
    });

  sortedFiles.forEach(file => {
    const code = fs.readFileSync(path.join(__dirname, file), 'utf8');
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
function renderTemplate(filename) {
  try {
    let content = fs.readFileSync(path.join(__dirname, `${filename}.html`), 'utf8');
    
    // Replace <?!= include('Filename'); ?> or <?!= include("Filename"); ?>
    content = content.replace(/<\?!=\s*include\(['"]([^'"]+)['"]\);?\s*\?>/g, (match, includeFile) => {
      return renderTemplate(includeFile);
    });

    // Evaluate general scriptlet tags <?!= expression ?>
    content = content.replace(/<\?!=\s*([\s\S]+?)\s*\?>/g, (match, code) => {
      try {
        const result = vm.runInContext(code, context);
        return result !== undefined && result !== null ? String(result) : '';
      } catch (e) {
        console.warn(`Template evaluation failed for "${code}":`, e.message);
        return `<!-- Error evaluating "${code}": ${e.message} -->`;
      }
    });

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
});
const User = mongoose.model('User', userSchema);

// ============================================
// AUTHENTICATION (PASSPORT)
// ============================================

passport.use(new GoogleStrategy({
    clientID: process.env.GOOGLE_AUTH_CLIENT_ID,
    clientSecret: process.env.GOOGLE_AUTH_CLIENT_SECRET,
    callbackURL: `http://localhost:${port}/api/auth/google/callback`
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


// Start database client and listen
async function startServer() {
  try {
    await client.connect();
    await client.db("admin").command({ ping: 1 });
    console.log("Pinged your deployment. You successfully connected to MongoDB!");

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
    console.log(`Using database: "${dbName}"`);
    db = client.db(dbName);

    context.db = db; // Pass the db object to the VM context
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
app.get('/', ensureAuthenticated, (req, res) => {
  try {
    let html = renderTemplate('Dialog');
    
    // Inject google.script.run HTTP proxy script for local emulation
    const proxyScript = `
<script>
if (typeof google === 'undefined') {
  function createRunner(successHandler, failureHandler, userObject) {
    return new Proxy({}, {
      get(target, propKey) {
        if (propKey === 'withSuccessHandler') {
          return function(handler) {
            return createRunner(handler, failureHandler, userObject);
          };
        }
        if (propKey === 'withFailureHandler') {
          return function(handler) {
            return createRunner(successHandler, handler, userObject);
          };
        }
        if (propKey === 'withUserObject') {
          return function(obj) {
            return createRunner(successHandler, failureHandler, obj);
          };
        }
        if (propKey === 'then') {
          // Support async/await by returning a thenable
          return function() {
            return this;
          };
        }
        return function(...args) {
          fetch('/api/rpc', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ method: propKey, args })
          })
          .then(res => {
            if (!res.ok) throw new Error("HTTP " + res.status);
            return res.json();
          })
          .then(data => {
            if (data.error) {
              if (failureHandler) failureHandler(new Error(data.error));
              else console.error("RPC Error in " + propKey + ":", data.error);
            } else {
              if (successHandler) successHandler(data.result, userObject);
            }
          })
          .catch(err => {
            if (failureHandler) failureHandler(err);
            else console.error("Network Error in " + propKey + ":", err);
          });
        };
      }
    });
  }

  window.google = {
    script: {
      run: createRunner(null, null)
    }
  };
}
</script>
`;
    html = html.replace('<body>', '<body>' + proxyScript);
    res.send(html);
  } catch (err) {
    res.status(500).send("Failed to render interface: " + err.message);
  }
});

// Serve login page
app.get('/login.html', (req, res) => {
  try {
    let html = fs.readFileSync(path.join(__dirname, 'Login.html'), 'utf8');
    res.send(html);
  } catch (err) {
    res.status(500).send("Failed to render login page: " + err.message);
  }
});

// POST endpoint to handle client-side RPC calls
app.post('/api/rpc', ensureAuthenticated, async (req, res) => {
  const { method, args } = req.body;
  
  if (typeof context[method] !== 'function') {
    return res.status(404).json({ error: `RPC Method '${method}' not found` });
  }
  
  try {
    const result = await context[method](...args);
    res.json({ result });
  } catch (err) {
    console.error(`[RPC Error] in method '${method}':`, err);
    res.json({ error: err.message });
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
    const result = await collection.insertOne(payload);

    res.status(201).json({
      success: true,
      insertedId: result.insertedId
    });
  } catch (error) {
    console.error("Error inserting trip:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

startServer();
