/**
 * server/gas-shim.js
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 1D + 4 + 7: GAS-to-Express migration — Node VM retirement +
 * 9-of-9 .mjs file refactor.
 *
 * The legacy server.js (lines 66-413 in the pre-migration version) used
 * `vm.createContext({...})` to build a Google Apps Script emulation
 * environment. Every root-level `.js` file (Theme.js, Config.js,
 * EnvironmentUtils.js, etc.) was then evaluated inside that VM via
 * `vm.runInContext()`. The VM was needed because those files reference
 * 8 GAS-only globals: PropertiesService, CacheService, Session,
 * Utilities, DriveApp, UrlFetchApp, HtmlService, SpreadsheetApp.
 *
 * With the Phase 1C ESM migration underway, we can no longer use
 * `vm.runInContext()` for the migrated files: ESM `import`/`export`
 * syntax throws a `SyntaxError` in `vm.runInContext()` (the VM only
 * supports classic scripts).
 *
 * The fix: lift the 8 GAS globals onto Node's `globalThis`. Now ESM
 * modules loaded via `await import('./Theme.mjs')` find the same
 * globals they used to find in the VM context — no code change
 * required inside the migrated files.
 *
 * IMPORTANT: this file is CJS, not ESM. It's loaded with `require()`
 * at the very top of server.js (before the ESM `import()` calls
 * further down) so the globals are attached BEFORE any consumer
 * module evaluates. CJS `require()` is synchronous, which is what we
 * need for the global attachment to happen at load time.
 *
 * Phase 4 (Jul 2025): GearRepository.js migrated to GearRepository.mjs.
 * The legacy `localMongoInterceptor` function below used to fork the
 * UrlFetchApp shim so `/action/findOne` and `/action/updateOne` calls
 * were routed through `scripts/query-db.js` (a child process that
 * reshaped the request into a `mongodb` driver call). That whole chain
 * is now DELETED — GearRepository.mjs uses `client.db('trip-planner')
 * .collection('sheets')` directly via the live MongoDB driver. The
 * `curlFetch` helper below is RETAINED because the 17 remaining
 * classic scripts in the VM loop (WeatherService.js,
 * WeatherCoordinator.js, JournalService.js, etc.) still call
 * `UrlFetchApp.fetch()` for external HTTPS services (OpenWeather,
 * Overpass, Wikipedia, DuckDuckGo, Google Places) where the response
 * is JSON from a third-party REST API.
 *
 * Phase 7 (Aug 2025): all 9 .mjs files that depended on this shim
 * for GAS globals are now GAS-shim-free:
 *   • AstroEventsService.mjs: replaced CacheService (in-process Map),
 *     PropertiesService (globalThis.currentUser.apiKeys), Session
 *     (process.env.TZ), Utilities.formatDate (Intl), and
 *     UrlFetchApp.fetch (child_process.execFileSync('curl')).
 *   • MissionWindowService.mjs: replaced Utilities.formatDate (Intl)
 *     and Session.getScriptTimeZone (process.env.TZ).
 *   • GearRepository.mjs: removed the dead
 *     `_invalidateSyncTimestamp()` / PropertiesService.setProperty(
 *     'LAST_SYNC_TIMESTAMP', ...) call (it was a no-op; nothing
 *     actually read the value).
 *   • The other 6 .mjs files (LunarPhasePresenter,
 *     AstroEventsPresenter, SavedLocationsPresenter,
 *     Component_Inspiration, Config, etc.) were already shim-free
 *     or only depended on HtmlService (which is RETAINED).
 *
 * The shim still serves the 17 classic scripts in the VM loop, so
 * all 8 GAS globals stay attached. The "shrink to just HtmlService"
 * refactor is gated on migrating those 17 classic scripts to .mjs
 * (currently out of scope — too many call sites to safely migrate
 * in a single PR).
 *
 * What it does NOT replace
 * ────────────────────────
 *   • The `renderTemplate()` function (server.js) which uses
 *     `vm.runInContext` to evaluate `<?!= expr ?>` scriptlet tags.
 *     That stays as a VM call for now — Phase 1E/1F will replace it
 *     with a client-side state-injection pattern.
 *   • The `loadScripts()` loop which evaluates ~30 remaining classic-
 *     script files. Those continue to use `vm.runInContext()` for
 *     now (they can't be imported via `await import()` because they're
 *     not ESM). The next-pass targets are AppGlobals.js (2936 LOC,
 *     still on infrastructure-port paths), JournalService.js, and
 *     MissionPlanner.js.
 *
 * The shim is intentionally minimal: it ONLY attaches the 8 globals.
 * Template variables (`initialLocation`, `events`, etc.) stay in the VM
 * context for `renderTemplate()` to inject per-request.
 */

const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const crypto = require('crypto');

// Build all 8 GAS globals ONCE, then attach them to BOTH globalThis
// (so ESM modules loaded via `await import()` can find them) and a
// `context` object (so classic scripts loaded via `vm.runInContext()`
// can find them). The same closures back both surfaces — state like
// `__currentUser` is shared via globalThis so the /api/rpc dispatcher
// (which writes to globalThis.__currentUser) is visible to the VM
// evaluator (which reads it from the context's `__currentUser`
// property, kept in sync via the getter/setter pair below).

// ── mutable ref for the request-scoped currentUser ───────────────
const currentUserRef = { value: null };
Object.defineProperty(globalThis, '__currentUser', {
  get() { return currentUserRef.value; },
  set(v) { currentUserRef.value = v; },
  configurable: true
});

// ── 1. PropertiesService ──────────────────────────────────────
const PropertiesService = {
  getScriptProperties() {
    return {
      getProperty(key) {
        if (key === "MONGODB_API_KEY") return process.env.MONGO_URI || "";
        const userKeyMap = {
          'OPENWEATHER_KEY': 'openweather',
          'NASA_API_KEY': 'nasa',
          'IPGEOLOCATION_KEY': 'ipgeolocation'
        };
        if (Object.prototype.hasOwnProperty.call(userKeyMap, key)) {
          const user = currentUserRef.value;
          if (user && !user.isDeveloper && user.apiKeys && user.apiKeys[userKeyMap[key]]) {
            return user.apiKeys[userKeyMap[key]];
          }
          if (user && user.isDeveloper) {
            const val = normalizeEnv(process.env[key]);
            if (val) return val;
          }
          return "";
        }
        return normalizeEnv(process.env[key]);
      },
      setProperty(key, val) { process.env[key] = val; },
      deleteProperty(key) { delete process.env[key]; },
      getKeys() { return Object.keys(process.env); }
    };
  },
  getUserProperties() {
    return {
      getProperty(_key) { return ""; },
      setProperty(_key, _val) { },
      deleteProperty(_key) { }
    };
  }
};
globalThis.PropertiesService = PropertiesService;

// ── 2. CacheService ────────────────────────────────────────────
const _localCache = {};
function makeCacheHandle(_scope) {
  return {
    get(key) {
      const entry = _localCache[key];
      if (entry && entry.expiry > Date.now()) return entry.val;
      delete _localCache[key];
      return null;
    },
    put(key, val, ttl = 600) {
      _localCache[key] = { val, expiry: Date.now() + (ttl * 1000) };
    },
    removeAll() {
      for (const k of Object.keys(_localCache)) delete _localCache[k];
    }
  };
}
const CacheService = {
  getScriptCache() { return makeCacheHandle('script'); },
  getUserCache() { return makeCacheHandle('user'); }
};
globalThis.CacheService = CacheService;

// ── 3. Session ────────────────────────────────────────────────────
const Session = { getScriptTimeZone() { return "Europe/Madrid"; } };
globalThis.Session = Session;

// ── 4. Utilities ────────────────────────────────────────────────────
const Utilities = {
  formatDate(date, _tz, _format) {
    return date.toISOString().split('T')[0];
  },
  DigestAlgorithm: {
    MD5: 'MD5',
    SHA_1: 'SHA-1',
    SHA_256: 'SHA-256',
    SHA_512: 'SHA-512'
  },
  computeDigest(algorithm, value) {
    const algo = algorithm.toLowerCase().replace('_', '');
    const hash = crypto.createHash(algo);
    hash.update(value);
    return Array.from(new Int8Array(hash.digest()));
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
          else inQuote = !inQuote;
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
};
globalThis.Utilities = Utilities;

// ── 5. DriveApp ───────────────────────────────────────────────────
const _fixturesDir = path.join(__dirname, '..', 'fixtures');
const DriveApp = {
  getFilesByName(fileName) {
    const filePath = path.join(_fixturesDir, fileName);
    const exists = fs.existsSync(filePath);
    let used = false;
    return {
      hasNext() { return exists && !used; },
      next() {
        used = true;
        const content = fs.readFileSync(filePath, 'utf8');
        return {
          getBlob() { return { getDataAsString() { return content; } }; },
          getLastUpdated() { return new Date(fs.statSync(filePath).mtime); }
        };
      }
    };
  }
};
globalThis.DriveApp = DriveApp;

// ── 6. UrlFetchApp ─────────────────────────────────────────────────
// Phase 4: localMongoInterceptor DELETED. GearRepository.mjs talks
// directly to the live MongoClient.db('trip-planner').collection('sheets')
// via the Node driver — there is no longer any
// `UrlFetchApp.fetch('/action/findOne')` path. Every
// `UrlFetchApp.fetch()` call below is now either (a) external HTTPS
// traffic to OpenWeather / Overpass / Wikipedia / DuckDuckGo / Google
// Places, routed through `curlFetch` (which spawns the system `curl`
// binary — Node 18+'s built-in `fetch` is also available, but `curl`
// matches the prior behavior more fidelity-for-fidelity and keeps the
// error mapping we already know works). curlFetch retained below.
function curlFetch(url, options) {
  const args = ['-s', '-i', '-L', '--max-time', '10'];
  const method = (options.method || 'GET').toUpperCase();
  args.push('-X', method);
  if (options.headers) {
    for (const [k, v] of Object.entries(options.headers)) args.push('-H', `${k}: ${v}`);
  }
  if (options.contentType) args.push('-H', `Content-Type: ${options.contentType}`);
  if (options.payload) args.push('--data-raw', typeof options.payload === 'string' ? options.payload : JSON.stringify(options.payload));
  args.push(url);
  try {
    const output = execFileSync('curl', args, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
    const parts = output.split('\r\n\r\n');
    const body = parts[parts.length - 1] || '';
    const headerLines = parts[parts.length - 2] ? parts[parts.length - 2].split('\r\n') : [];
    const statusLine = headerLines[0] || '';
    const statusCode = parseInt(statusLine.split(' ')[1]) || 200;
    return { getResponseCode() { return statusCode; }, getContentText() { return body; } };
  } catch (e) {
    console.error(`Local sync fetch failed for ${url}:`, e.message);
    throw e;
  }
}
const UrlFetchApp = {
  fetch(url, options = {}) {
    return curlFetch(url, options);
  }
};
globalThis.UrlFetchApp = UrlFetchApp;

// ── 7. HtmlService ──────────────────────────────────────────────────
let _htmlServiceBackend = null;
function makeHtmlOutputObject(filename, templateVars) {
  const obj = {
    setWidth() { return this; },
    setHeight() { return this; },
    setTitle() { return this; },
    addMetaTag() { return this; },
    setXFrameOptionsMode() { return this; },
    getContent() { return _htmlServiceBackend(filename, templateVars || {}); }
  };
  return obj;
}
const HtmlService = {
  createTemplateFromFile(filename) {
    const templateVars = {};
    const tpl = {
      _vars: templateVars,
      evaluate() { return makeHtmlOutputObject(filename, templateVars); }
    };
    return new Proxy(tpl, {
      set(target, key, value) {
        if (key !== '_vars' && key !== 'evaluate') templateVars[key] = value;
        target[key] = value;
        return true;
      }
    });
  },
  createHtmlOutputFromFile(filename) {
    return makeHtmlOutputObject(filename);
  },
  XFrameOptionsMode: { ALLOWALL: 'ALLOWALL' }
};
globalThis.HtmlService = HtmlService;

// ── 8. SpreadsheetApp ───────────────────────────────────────────
const SpreadsheetApp = {
  getUi() {
    return {
      alert(title, prompt, _buttons) {
        console.log(`[SpreadsheetApp Alert] ${title}: ${prompt}`);
        return "YES";
      },
      ButtonSet: { YES_NO: "YES_NO", OK: "OK" },
      Button: { YES: "YES", NO: "NO", OK: "OK" }
    };
  },
  getActiveSpreadsheet() {
    return { getSheetByName(_name) { return null; } };
  }
};
globalThis.SpreadsheetApp = SpreadsheetApp;

// ── helpers ─────────────────────────────────────────────────────────
function normalizeEnv(raw) {
  let val = (raw == null ? "" : String(raw));
  val = val.trim();
  if (val.endsWith(';')) val = val.slice(0, -1).trim();
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    val = val.slice(1, -1);
  }
  return val;
}

// ── build the VM context object ────────────────────────────────────
// The returned object is passed to `vm.createContext()` so classic
// scripts loaded via `vm.runInContext()` can find the same 8 globals.
// Properties are shared by reference with the globalThis versions
// (except for the __currentUser proxy, which reads through the
// currentUserRef so the /api/rpc dispatcher's writes are visible).
const context = {
  // Template variable defaults (set by GAS template.xxx = ... before evaluate())
  initialLocation: '',
  initialCoords: '{}',
  events: '[]',
  weatherMode: 'live',
  initialData: '{}',
  focusLogic: false,

  // Standard JS globals (parity with the legacy VM context)
  console, setTimeout, setInterval, Date, Math, JSON, Array, Object,
  String, Number, Boolean, RegExp, Error, Map, Set,

  // Node `process` global (Phase 1D VM-context parity).
  // AppGlobals.js's native compat-layer PropertiesService reads
  // `process.env.MONGO_URI` for `MONGODB_API_KEY` directly (no
  // `typeof process !== 'undefined'` guard on that specific line).
  // When AppGlobals.js evaluates inside the VM via
  // `vm.runInContext()`, the `process` identifier must resolve to
  // the live Node `process` object so:
  //   • reads see the real env vars (dotenv was loaded at server.js
  //     startup, before gas-shim install);
  //   • writes via `process.env.X = v` (used by
  //     `PropertiesService.setProperty` here in the shim and by
  //     `clearAllCaches` in AppGlobals.js for `LAST_SYNC_TIMESTAMP`)
  //     round-trip back into the host process, mirroring the
  //     pre-migration GAS runtime behavior.
  // The full Node `process` is safe here — the VM context only runs
  // server-side classic scripts loaded by `loadScripts()` from the
  // project root, all of which are trusted first-party code (the
  // RPC dispatcher's allowlist + Zod validation is the security
  // boundary, not the VM sandbox). Restricting the surface (e.g.
  // `{ env: process.env }`) would break write-through and would
  // need to roll back the moment any other classic script reads a
  // different `process.*` slot.
  process,

  // The 8 GAS globals
  PropertiesService,
  CacheService,
  Session,
  Utilities,
  DriveApp,
  UrlFetchApp,
  HtmlService,
  SpreadsheetApp,

  // MongoDB database client placeholder; server.js overwrites with the
  // real `db` after Mongoose connects (see startServer()).
  db: null
};

// request-scoped user: defined via Object.defineProperty (NOT object-
// literal getter syntax) so the getter/setter semantics survive the
// `vm.createContext()` wrap in server.js. The /api/rpc dispatcher
// writes to `globalThis.__currentUser`; VM-evaluated classic scripts
// read `context.__currentUser`; both go through the same closure
// (`currentUserRef.value`) so per-user API key resolution stays in
// sync across the two surfaces. An object-literal getter (`get
// __currentUser() {...}` inside the `context` object above) would
// ALSO work in modern Node, but `Object.defineProperty` is the
// belt-and-suspenders pattern that matches the globalThis side and
// is guaranteed to survive vm.createContext's internal global-object
// creation.
Object.defineProperty(context, '__currentUser', {
  get() { return currentUserRef.value; },
  set(v) { currentUserRef.value = v; },
  enumerable: true,
  configurable: true
});

module.exports = {
  context,
  installHtmlServiceBackend(fn) { _htmlServiceBackend = fn; }
};

console.log('[gas-shim] Attached 8 GAS globals to globalThis + returned VM context for classic scripts (Phase 4: localMongoInterceptor removed)');
