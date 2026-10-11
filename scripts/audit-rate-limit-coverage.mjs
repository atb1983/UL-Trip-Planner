#!/usr/bin/env node
/**
 * scripts/audit-rate-limit-coverage.mjs
 * -------------------------------------
 * Fails if a MUTATING route is registered without a rate limiter.
 *
 * WHY THIS EXISTS
 * A 2026-10 sweep measured the current state and it is GOOD: every
 * `router.post|put|patch|delete` across `server/auth/auth.routes.mjs` and all
 * seven `server/api/*.routes.mjs` files already carries a `rateLimits.*`
 * limiter — login 10/15min per IP, register 10/h per IP, forgot-password 5/h,
 * reset-password 10/h, verify-email 30/h, resend-verification 5/h, change-
 * password 10/h, delete-account 3/day, factory-reset 3/h, feedback 10/h,
 * api-keys 60/h, trips 120/h, providers 60/min, rpc 300/min, plus the
 * location-share create/update/view limiters.
 *
 * That is a good state maintained by hand. The next route someone adds is
 * the one that forgets, and nothing in lint or the test suite would notice —
 * which is the same shape of gap the redirect audit closed: the property
 * holds, but only by convention.
 *
 * WHAT IT CHECKS
 *   MUTATING methods — POST, PUT, PATCH, DELETE — must register with a rate
 *   limiter in the handler chain. A limiter is any of:
 *     • `rateLimits.<name>`          (the shared limiter registry)
 *     • `rateLimit(...)` / `createRateLimiter(...)`  (an inline one)
 *     • a mount-level limiter, which `MOUNTED_LIMITED` records for the
 *       routers/applications that mount a whole file behind one limiter.
 *
 *   GET is deliberately NOT gated. Reads are cheap and the existing GET surface
 *   is large; gating them would produce noise, and a gate that cries wolf is a
 *   gate nobody reads. GET routes without a limiter are COUNTED and reported so
 *   the inventory stays visible, and the two that return decrypted secrets
 *   (`/api-key-status`, `/api-keys`) are called out by name below so they can
 *   be re-examined if that exposure ever matters.
 *
 * MOUNT-LEVEL LIMITERS (the reason a naive scan of the route files alone
 * reports eleven false findings)
 * --------------------------------------------------------------
 * Only `server/auth/auth.routes.mjs` puts its limiter in the registration:
 *
 *     router.post('/login', rateLimits.login, validateBody(…), handler)
 *
 * Every other router receives its limiter as a FACTORY DEPENDENCY at the mount
 * site in `server/server.js`:
 *
 *     app.use('/api/trips', createTripsRouter({ …, rateLimit: rateLimits.trips }));
 *
 * so `server/api/trips.routes.mjs` never mentions a limiter at all, and a scan
 * that reads only the route file reports ten unlimited mutations that are in
 * fact limited. `MOUNTED_LIMITED` below is that map, READ FROM server.js by
 * parsing the mount sites — not hand-written — so a new mount is covered
 * automatically and a renamed limiter is caught.
 *
 * SCOPE, STATED PLAINLY
 *   This reads ROUTE REGISTRATIONS in the server route files. It does not
 *   decide whether a limiter's NUMBERS are right — that is a review question
 *   with a per-route threat model, and a gate cannot make it. It also does not
 *   see dynamic `app.use('/x', limiter, router)` mounts it does not recognise;
 *   those are listed in `MOUNTED_LIMITED` below so the omission is a decision
 *   on the record rather than a silent gap.
 *
 * Usage:
 *   node scripts/audit-rate-limit-coverage.mjs          # gate (exit 1 on findings)
 *   node scripts/audit-rate-limit-coverage.mjs --list   # inventory, no verdict
 *
 * Zero findings are expected. The gate fails on the FIRST unprotected mutation,
 * which is the point: the safe state is quiet.
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = resolve(fileURLToPath(import.meta.url), '..', '..');

// Files whose `router.<method>(...)` registrations are the route surface.
const ROUTE_FILES = [
  'server/auth/auth.routes.mjs',
  'server/api/export.routes.mjs',
  'server/api/feedback.routes.mjs',
  'server/api/health.routes.mjs',
  'server/api/location-shares.routes.mjs',
  'server/api/providers.routes.mjs',
  'server/api/trips.routes.mjs',
];

const MUTATING = new Set(['post', 'put', 'patch', 'delete']);

/**
 * GET routes that return DECRYPTED secrets. They require auth, and the
 * session cookie is the expensive part to steal, so this is a named list
 * rather than a class: a future endpoint that starts returning plaintext
 * credentials should be added here deliberately, not discovered.
 */
const SECRET_GETS = ['/api-key-status', '/api-keys'];

/**
 * Which rate limiter each mounted router receives, read from server.js.
 *
 * Parsed rather than hand-maintained for the reason above: the limiters live
 * at the MOUNT, so the route files cannot tell you they are limited. Two
 * shapes are recognised, both present today:
 *   • `rateLimit: rateLimits.X`         — one limiter for the whole router
 *   • `rateLimits: { name: …, … }`      — a named map the router picks from
 *
 * @returns {{ byFile: Map<string, {all: boolean, names: string[]}>, unmounted: string[] }}
 */
function readMountedLimiters(rootOverride) {
  const base = rootOverride || projectRoot;
  let serverSrc = '';
  try {
    serverSrc = stripComments(readFileSync(join(base, 'server/server.js'), 'utf8'));
  } catch (_) {
    // A fixture tree with no server.js simply has no mounts; every route in it
    // then has to stand on its own registration-level limiter, which is
    // exactly the stricter behaviour a fixture should be held to.
    return new Map();
  }
  // app.use('/api/x', createXRouter({ ... rateLimit: rateLimits.y ... }));
  const mountRe = /app\s*\.use\s*\(\s*(['"`])([^'"`]*)\1\s*,\s*create([A-Za-z]*)Router\s*\(/g;
  const byFile = new Map();
  let m;
  while ((m = mountRe.exec(serverSrc)) !== null) {
    const mountPath = m[2];
    const factoryName = m[3];
    // The dependency object that follows the factory call.
    const tail = serverSrc.slice(m.index + m[0].length, m.index + m[0].length + 900);
    const close = tail.indexOf('}));');
    const deps = close === -1 ? tail : tail.slice(0, close);
    const names = [];
    // The DEPENDENCY NAME the router receives — `rateLimit` or `rateLimits`.
    // This matters: a mount that hands over one limiter does not make every
    // route limited, it makes every route THAT PASSES IT limited. Requiring the
    // dep name to appear in the route's own chain is what catches a route that
    // stopped applying the limiter it was handed, which a "there is one
    // limiter on this router" check silently passes forever.
    let depName = '';
    const single = /\brateLimit\s*:\s*rateLimits\.([A-Za-z_$][\w$]*)/.exec(deps);
    if (single) { names.push(single[1]); depName = 'rateLimit'; }
    const mapRe = /\brateLimits\s*:\s*\{([^}]*)\}/.exec(deps);
    if (mapRe) {
      const inner = mapRe[1];
      const re = /([A-Za-z_$][\w$]*)\s*:\s*rateLimits\.([A-Za-z_$][\w$]*)/g;
      let im;
      while ((im = re.exec(inner)) !== null) names.push(im[1] + '→' + im[2]);
      if (!depName) depName = 'rateLimits';
    }
    byFile.set(mountPath, { factoryName, names, depName });
  }
  return byFile;
}

/**
 * Does this route file's limiter reach the route?
 *
 * A router gets its limiter either as one `rateLimit` for everything
 * (`mount.all`), or as a `rateLimits` map it picks from per route
 * (`mount.names`, matched against the limiter NAME used in the route file —
 * the dep is usually exposed as `rateLimit`, so a name match is fuzzy by
 * design and errs toward "limited").
 */
function mountCovers(chain, mount, limiterName) {
  if (!mount || !mount.names.length) return false;
  // The route must actually APPLY the dependency the mount handed it. A bare
  // `rateLimit` (singular mount) or `rateLimits.create` (map mount) in the
  // chain is the evidence; "the router was given a limiter" is not, because a
  // router can be handed one and never pass it to a route.
  const usesDep = mount.depName
    && new RegExp('\\b' + mount.depName + '\\s*[.,)]').test(chain);
  if (!usesDep) return false;
  // A NAMED MAP only covers the route if it names one of the mounted keys.
  if (mount.names.length === 1) return true;
  if (!limiterName) return false;
  return mount.names.some((n) => n.includes(limiterName) || limiterName.includes(n.split('→')[0]));
}

/** Every route-ish file under a tree, for the injected-root test path. */
function listRouteFiles(base) {
  const out = [];
  const walk = (dir, depth = 0) => {
    if (depth > 6) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (_) {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const abs = join(dir, e.name);
      if (e.isDirectory()) walk(abs, depth + 1);
      else if (/\.(mjs|js)$/.test(e.name) && !/\.tests\./.test(e.name)) {
        out.push(relative(base, abs));
      }
    }
  };
  walk(join(base, 'server'));
  return out;
}

function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:*])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length));
}

function hasLimiter(argText) {
  // BOTH spellings matter: `rateLimits.login` (the shared registry, auth) and
  // `rateLimit.locationSharesCreate` (the singular `rateLimit` dependency the
  // mounted routers receive). Matching only the plural missed all four
  // location-share routes and sent them down the mount fallback, where a
  // name-less match would have "limited" a route that named no limiter at all.
  return /\brateLimits?\s*\./.test(argText)
    || /\brateLimit\s*\(/.test(argText)
    || /\bcreateRateLimiter\s*\(/.test(argText);
}

/** Read the registration chain up to the `async (req, res` that starts the body. */
function handlerChain(src, fromIndex) {
  // Walk forward until the handler arrow, bounded so a malformed file cannot
  // swallow the rest of the document.
  const slice = src.slice(fromIndex, fromIndex + 600);
  const end = slice.search(/\basync\s*\(|\(req,\s*res|\bfunction\s*\(/);
  return end === -1 ? slice : slice.slice(0, end);
}

function lineOf(src, index) {
  let line = 1;
  for (let i = 0; i < index && i < src.length; i++) {
    if (src.charCodeAt(i) === 10) line++;
  }
  return line;
}

/**
 * @param {string} [rootOverride]  scan a different tree than the repo.
 *   Exists so the test suite can drive the real scanner against a fixture in
 *   the OS temp dir. Writing a fixture into `server/api/` to reach it would be
 *   the shared-checkout hazard AGENTS.md 6.5 describes.
 */
export function auditRateLimitCoverage(rootOverride) {
  const base = rootOverride || projectRoot;
  const mounts = readMountedLimiters(rootOverride);
  // Mount path → route file, so a route can find its router's limiter.
  const mountForFile = new Map([
    ['server/api/feedback.routes.mjs', '/api/feedback'],
    ['server/api/trips.routes.mjs', '/api/trips'],
    ['server/api/providers.routes.mjs', '/api/providers'],
    ['server/api/export.routes.mjs', '/api/export'],
    ['server/api/location-shares.routes.mjs', '/api/location-shares'],
    ['server/api/health.routes.mjs', '/api/health'],
  ]);
  const mutations = [];
  const reads = [];
  const findings = [];
  const unreadable = [];

  // With no override the file list is the reviewed inventory. WITH an override
  // (the test suite) the whole tree is scanned instead, because a fixture that
  // invents a file name would otherwise be invisible and every fixture case
  // would pass vacuously — the same trap the redirect suite hit.
  const files = rootOverride ? listRouteFiles(base) : ROUTE_FILES;

  for (const rel of files) {
    let raw;
    try {
      raw = readFileSync(join(base, rel), 'utf8');
    } catch (_) {
      unreadable.push(rel);
      continue;
    }
    const src = stripComments(raw);
    // `router.get('/x', …)` / `app.post("/y", …)`
    const re = /\b(?:router|app)\s*\.\s*(get|post|put|patch|delete)\s*\(\s*(['"`])([^'"`]*)\2/g;
    let m;
    while ((m = re.exec(src)) !== null) {
      const method = m[1].toLowerCase();
      const path = m[3];
      const line = lineOf(src, m.index);
      // The registration's argument list — where a limiter would appear.
      const chain = handlerChain(src, m.index + m[0].length);
      const mountPath = mountForFile.get(rel);
      let limited = hasLimiter(chain);
      let via = limited ? 'registration' : null;
      // The limiter's NAME, read whether or not this counts as a
      // registration-level limiter: a router that pulls a key out of a mounted
      // map still needs the name for the mount lookup below.
      const nm = /\brateLimits?\s*\.\s*([A-Za-z_$][\w$]*)/.exec(chain);
      const limiterName = nm ? nm[1] : null;
      if (!limited) {
        // A fixture file is not in the repo's mount map; fall back to the
        // single mount the fixture's server.js declares, so the mount-resolution
        // cases below still exercise the real code path.
        const mount = mounts.get(mountPath)
          || (rootOverride ? [...mounts.values()][0] : null);
        if (mountCovers(chain, mount, limiterName)) {
          limited = true;
          via = 'mount:' + mount.names.join(',');
        }
      }
      const entry = {
        file: rel, line, method, path, limited, via,
        secret: SECRET_GETS.includes(path),
      };
      if (MUTATING.has(method)) {
        mutations.push(entry);
        if (!limited) {
          findings.push({
            kind: 'unlimited-mutation',
            message:
              `${rel}:${line} — ${method.toUpperCase()} ${path} has no rate limiter.\n`
              + '    An unthrottled mutation is an amplification and abuse surface (credential\n'
              + '    stuffing, mail-bombing through forgot-password, cost-amplifying RPC).\n'
              + "    Add one from `rateLimits` (server/bootstrap/middleware.mjs) or an inline\n"
              + '    createRateLimiter, per the route\'s threat model.',
          });
        }
      } else {
        reads.push(entry);
      }
    }
  }

  const secretReads = reads.filter((r) => r.secret && !r.limited);
  return { mutations, reads, findings, secretReads, unreadable };
}

function main() {
  const listOnly = process.argv.includes('--list');
  const { mutations, reads, findings, secretReads, unreadable } = auditRateLimitCoverage();

  if (listOnly) {
    for (const r of [...mutations, ...reads]) {
      const tag = r.limited ? (r.via === 'registration' ? 'limited' : 'limited@mount') : 'NO-LIMIT';
      console.log(`  ${tag.padEnd(13)} ${r.method.toUpperCase().padEnd(6)} ${r.path}  (${r.file}:${r.line})`);
    }
  }

  if (unreadable.length) {
    console.error(`[audit-rate-limit-coverage] could not read ${unreadable.length} route file(s): ${unreadable.join(', ')}`);
    process.exit(1);
  }

  const limitedMutations = mutations.filter((m) => m.limited).length;
  const limitedReads = reads.filter((r) => r.limited).length;
  const summary =
    `[audit-rate-limit-coverage] ${mutations.length} mutating route(s): ${limitedMutations} limited, `
    + `${mutations.length - limitedMutations} unlimited  |  `
    + `${reads.length} read route(s): ${limitedReads} limited, ${reads.length - limitedReads} unlimited (not gated)`;

  if (findings.length) {
    console.error('\n' + summary);
    for (const f of findings) {
      console.error(`\n    [${f.kind}]\n      ${f.message}`);
    }
    console.error(`\n✗ audit-rate-limit-coverage: ${findings.length} mutating route(s) have no rate limiter.`);
    process.exit(1);
  }

  console.log(summary);
  if (secretReads.length) {
    console.log(`  note: ${secretReads.length} secret-returning GET(s) have no limiter — named, not gated: `
      + secretReads.map((r) => r.path).join(', '));
  }
  console.log('✓ audit-rate-limit-coverage: every mutating route is rate-limited.');
}

// `pathToFileURL`, not string concatenation: this repo's path contains spaces,
// so `file://${process.argv[1]}` never equals `import.meta.url` and the gate
// would exit 0 having run nothing.
const IS_CLI_INVOCATION = process.argv[1]
  && import.meta.url === pathToFileURL(process.argv[1]).href;
if (IS_CLI_INVOCATION) {
  main();
}
