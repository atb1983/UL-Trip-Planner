# Security & Performance Audit — 2026-11-13

**Repository:** UL Trip Planner (`tripdialed`)
**Scope:** `server/`, `js/`, `src/`, build output in `public/`, dependency tree
**Method:** static review of the request pipeline and data layer, targeted `grep`
sweeps of the client trees, byte-size measurement of build output, and the
existing security test suites.
**Commit context:** `main`, ahead of `origin/main`; working tree carried two
pre-existing edits (`proposal/styles/theme.css`,
`scripts/public-freshness-manifest.json`) that this audit did not touch.

---

## 0. Remediation status (same day)

The High findings and the two Medium ones that were cheap and independent were
fixed in the same working session. What each fix actually changes, so a later
reader can tell a fix from a claim:

| # | Status | What changed |
|---|---|---|
| F-1 | **Fixed** | `src/controllers/ModalsController.html` no longer calls `eval`/`new Function`: both fragment loaders execute through a real `<script>` element (allowed by the shipped `'unsafe-inline'`) via one `_runFragmentScript` helper, and the redeclaration guard became a run registry — an identical body is executed once instead of run-and-unwound. The production CSP keeps its no-`'unsafe-eval'` promise, and the promise is now true. |
| F-2 | **Fixed** | `compression()` mounted first in `server/bootstrap/middleware.mjs`, so the shell, static mounts and API responses are gzipped/brotli'd. `compression` is now a declared dependency. No SSE/streaming route exists to be harmed by it (checked). |
| F-3 | **Fixed** | New `sessionEpoch` counter on the User schema, copied into the serialized session and re-checked in `passport.deserializeUser`. Both password paths bump it, so every other session is treated as removed; the change-password route re-stamps its own session so the browser that made the change stays signed in. Sessions minted before this change carry no epoch and read as `0`, which is every account's starting value — existing sign-ins survive the deploy. |
| F-4 | **Fixed** | `globalThis.recentLocations` is gone. The list travels on the AsyncLocalStorage user context (`currentUser.recentLocations`) and `Component_Inspiration` reads it through `getCurrentUser()`. |
| F-5 | **Fixed** | One `User.findById` per RPC instead of two, built from the union of the opt-in fields the method needs, and `recentLocations` is fetched only for the two inspiration methods. |
| F-6 | **Partly fixed** | Body parsers moved behind `passport.session()`. An unauthenticated `POST /api/rpc` now reaches no JSON parser at all (the 401 comes from the route guard); the 5 MB limit applies only to a signed-in caller. For a signed-in caller the parse still precedes the RPC rate limiter — bounded by the 5 MB cap, and left as is because reordering against `ensureAuthenticated` (declared later in `server.js`) would spread the change further than the risk warrants. |
| F-7 | **Fixed** | `rateLimits.loginAccount` — a per-account bucket keyed on the normalized address, applied beside the existing per-IP limiter on `/api/auth/login`. |
| F-9 | **Fixed** | `BaseWidget.container` escapes `opts.onclick` before it enters the attribute. Note the option has no callers; the escape is the contract, not a new licence to pass user data (AGENTS.md §3.6). |
| F-8, F-10–F-19 | Open | Untouched by this pass. F-8 (`'unsafe-inline'` + `innerHTML` sinks) is the largest remaining item and needs the nonce/template work described in `server/security-baseline.js`. |

Verification for the above: `npm run lint` clean; the security, CSRF, rate-limit,
passport and auth suites pass; `npm run build` succeeds and
`check:public-freshness` reports no pending rebuild. `npm test` still exits
non-zero on six files that are unmodified in this tree
(`js/shared-modal/core.tests.js`, `js/i18n-dict.tests.js`, `js/api.service.tests.js`,
`js/trip-dialed-storage.tests.js` and two `js/views/trip-designer/*.tests.js`) —
those failures pre-date this work and belong to concurrent edits in that
directory, not to any file listed above. `npm run audit:global-ownership` also
fails, on three weather globals written by unmodified files; also pre-existing.

---

## 1. Executive summary

The security architecture is substantially better than a typical app of this
size: there is one CSRF boundary with no skip list, session cookies are
`httpOnly`/`secure`/`SameSite=Lax` backed by `connect-mongo`, user API keys are
enveloped with AES-256-GCM, rate limits exist on every mutation, the RPC
transport is an allowlist with Zod schemas, and every redirect destination in
the codebase is a literal guarded by a blocking gate.

Three findings are rated **High** because each is either a live production
defect or a security control that contradicts the code it is meant to protect.
Six are **Medium** (real but bounded), and nine are **Low** (hardening and
hygiene).

| # | Severity | Finding | Area |
|---|---|---|---|
| F-1 | **High** | Production CSP removes `'unsafe-eval'`, but the shipped client calls `eval`/`new Function` — injected dialog scripts silently fail | CSP / client |
| F-2 | **High** | No response compression; the authenticated document is **11.7 MB** on first load | Performance |
| F-3 | **High** | Password change and password reset never invalidate other sessions | Auth |
| F-4 | Medium | `globalThis.recentLocations` is written per request — cross-user data bleed under concurrency | Data isolation |
| F-5 | Medium | Two extra `User.findById` queries on **every** RPC call | Performance |
| F-6 | Medium | Request bodies are parsed **before** authentication and rate limiting | DoS |
| F-7 | Medium | No per-account login throttling (IP-only limit) | Auth |
| F-8 | Medium | `'unsafe-inline'` in `script-src` + 6,280 `innerHTML` sinks ⇒ CSP does not mitigate XSS | Defense in depth |
| F-9 | Medium | Raw inline-handler interpolation in shared widget builders | XSS |
| F-10 | Low | Session store TTL (14 d) shorter than cookie `maxAge` (30 d) | Auth UX |
| F-11 | Low | No `req.session.regenerate()` on login | Auth hardening |
| F-12 | Low | RPC returns raw internal error messages to the client | Info disclosure |
| F-13 | Low | Password policy floor is 6 characters; bcrypt cost 10 | Auth |
| F-14 | Low | In-process rate limiter multiplies under multi-instance deploys | Abuse control |
| F-15 | Low | `img-src` allows any `https:` origin | Exfiltration path |
| F-16 | Low | Firebase service-account JSON sits in the working tree | Secret hygiene |
| F-17 | Low | Email base URL falls back to the `Host` header | Reset-link poisoning |
| F-18 | Low | `.passthrough()` subdocuments persisted verbatim | Storage amplification |
| F-19 | Low | 13 moderate dev-dependency advisories (`minimatch`/`glob` DoS) | Supply chain |

---

## 2. Findings

### F-1 — Production CSP removes `'unsafe-eval'` while the client requires it

**Severity:** High (production functionality + a security control whose stated
justification is false)
**Locations:**
- `server/security-baseline.js:183-191` — dev adds `'unsafe-eval'`; the
  production branch (below) does not.
- `server/security-baseline.js:47-56` — the header comment asserts: *"no `eval(`
  or `new Function(` call exists anywhere in the browser sources (`src/**`,
  `js/**`), so nothing in the shipped app needs it."*
- `src/controllers/ModalsController.html:141` — `(1, eval)(src)`
- `src/controllers/ModalsController.html:2274` — `try { new Function(src); }`
- `src/controllers/ModalsController.html:2428` — `try { new Function(src); }`

**Evidence.** The production policy is built from `buildCspDirectives(true)` and
emitted on every response by `applySecurityHeaders` (mounted globally in
`server/bootstrap/middleware.mjs`). Measured directly from the builder with
`NODE_ENV=production`:

```
script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com https://api.mapbox.com …
img-src 'self' data: https: blob:
```

No `'unsafe-eval'`, on any response. `server/security-baseline.tests.js:182-186` asserts
that property, and `server/security-baseline.integration.tests.js:104` asserts it
again against a real response.

Both `eval` and `new Function` throw an `EvalError` when the policy forbids them —
they do not fall back to anything. That throw lands in the two `catch` blocks
above, which were written to handle a *syntax* error:

```js
// ModalsController.html:2428
try { new Function(src); } catch (parseErr) {
  console.warn('[FragmentLoader] Skipped malformed script in ' + fragmentId + ':', parseErr.message);
  if (oldScript.parentNode) oldScript.parentNode.removeChild(oldScript);
  continue;   // ← every fragment script is skipped in production
}
```

**Impact.** In production only (development has `'unsafe-eval'`):

1. `FragmentLoader._execScriptsImpl` / `_mountImpl` treat **every** fragment
   script as malformed and skip it — the Logic Tuner, All Gear Manager and
   `map-view` script-only fragments lose their behaviour. The failure is a
   `console.warn` and a silently inert dialog, so it reads as "that button does
   nothing" rather than as a CSP error.
2. `_injectHtmlWithScripts` (line 141) logs `script error: …` for every injected
   template, so dialogs that initialise from an inline script (LunarPhaseDialog
   is named in the surrounding comment) remain in their loading state.

The security question is secondary but real: the policy's justification is
recorded as fact in a comment **and** enforced by a test, so the next reader
believes the client is eval-free. It is not.

**Fix.** Two acceptable directions, in preference order:

1. Remove the eval dependency. The parse-only preflight can be replaced by
   appending a `<script>` element with `textContent` (the browser reports a
   syntax error via `window.onerror` instead of throwing), and the
   redeclaration guard can key off a per-fragment registry rather than a thrown
   `SyntaxError`. This preserves the "no `unsafe-eval`" property, which is worth
   keeping.
2. If option 1 is too large for now, re-add `'unsafe-eval'` to production,
   delete the false comment and the test that asserts its absence, and file the
   removal as tracked debt. Do **not** leave the contradiction.

Either way, add a regression test that asserts the *client* and the *policy*
agree — e.g. a source scan for `eval(`/`new Function(` in `src/**` and `js/**`
that fails if production removes `'unsafe-eval'` while matches exist. That is the
missing gate; the existing test only checks the header, never the callers.

---

### F-2 — No response compression; 11.7 MB document on first load

**Severity:** High (performance / mobile usability)
**Locations:** `package.json` (no `compression` dependency), `server/bootstrap/middleware.mjs`,
`server/app-bundle.js:42`

**Evidence.** No compression middleware is mounted anywhere in `server/` — a
grep for `compression` across `server/`, `package.json` finds nothing. The
authenticated root is served by `serveBuiltBundle`:

```js
// server/app-bundle.js:42
function serveBuiltBundle(res, bundlePath, onMissing) {
  return res.sendFile(bundlePath, (err) => { … });
}
```

`res.sendFile` sets no `Content-Encoding` and no `maxAge`. Measured:

| Asset | Raw | gzip -6 | brotli -q5 |
|---|---|---|---|
| `public/index.html` | **11.73 MB** | 3.03 MB | 2.61 MB |
| inline `<script>` blocks | 141 | — | — |
| all `public/*.html` | 12 MB | — | — |

**Impact.** A first visit (or any cache miss, hard reload, or post-deploy load,
because `Cache-Control` is Express's `public, max-age=0`) transfers 11.7 MB
before the app can render. On a mid-range phone over cellular that is tens of
seconds and real data cost; the JS inside must then be parsed and compiled as one
document. Repeat loads are cheaper than the raw number suggests — `sendFile`
emits an `ETag`, so a conditional request usually resolves to `304` — but the
first load after each build is the one users judge, and the service worker is
**network-first** for navigations (`js/offline-cache.mjs:363`), so an online
navigation still goes to the network.

**Fix.**

1. Add `compression` (or `shrink-ray-current` for brotli) mounted **before** the
   static/route handlers, with a sensible `threshold` (e.g. 1 KB). Brotli at 2.6
   MB is a 4.4× reduction for CPU spent once per response — cache the compressed
   body rather than recompressing if CPU is a concern.
2. Better: precompress at build time (`scripts/public-freshness-manifest.json`
   already records build output) and serve `.br`/`.gz` via `express-static-gzip`
   or a small `sendFile` wrapper with `Content-Encoding`. This removes the
   per-request cost entirely.
3. Separately from compression, the 11.7 MB document is an architectural
   symptom: the GAS-style include pipeline inlines every fragment into one
   document (`server/build-legacy-pipeline.js`). Compression is the cheap fix;
   splitting the shell from lazily-loaded panels is the structural one.

---

### F-3 — Password change and reset do not invalidate other sessions

**Severity:** High (session lifetime vs. credential compromise)
**Locations:**
- `server/auth/auth.service.mjs:230` — `resetPassword` assigns the new hash and saves.
- `server/auth/auth.service.mjs:253` — `changePassword` assigns the new hash and saves.

**Evidence.** Neither function touches the session store. There is no
`passwordChangedAt`, `sessionEpoch` or `tokenVersion` field anywhere in `server/`
(grep returns nothing), and `connect-mongo` is configured (`server/bootstrap/middleware.mjs`)
without any per-user revocation path. `req.session.destroy()` exists only in
`POST /api/auth/logout`.

**Impact.** This is the exact control AGENTS.md §3.2 requires — *"invalidate
sessions after password/security changes"*. The realistic attack: an attacker
with a stolen session cookie (shared machine, exfiltrated token, compromised
device) keeps full access after the victim resets their password in response to
suspicion, for up to the cookie's 30-day life. Account deletion *does* purge
sessions (`deleteUserData` reports a `sessions` count), so the capability exists
for one path and is missing for the two that matter most.

**Fix.** Cheapest correct option: add `passwordChangedAt` to the user schema, set
it on both paths, store it in the session at login
(`req.session.authEpoch = user.passwordChangedAt`), and reject in the auth
middleware any session whose epoch is older. This needs no store API and no
migration for existing sessions (treat a missing epoch as "pre-change, accept
once"). The alternative — enumerating and deleting store documents by user id —
requires the session payload to carry the user id, which it does, but is more
code and more fragile.

Add a regression test: change the password, then assert a second pre-existing
session receives 401.

---

### F-4 — `globalThis.recentLocations` is per-request mutable state on the RPC path

**Severity:** Medium (cross-user data bleed, correctness)
**Locations:**
- `server/server.js:2829-2839` — writes the global on every RPC call:
  ```js
  const rpcUser = await User.findById(userId).select('+recentLocations');
  globalThis.recentLocations = (rpcUser && Array.isArray(rpcUser.recentLocations))
    ? rpcUser.recentLocations.filter(loc => loc && loc.name)
    : [];
  ```
- `DEPRECATED/src/legacy/Component_Inspiration.mjs:95` — reads it:
  ```js
  return Array.isArray(globalThis.recentLocations) ? globalThis.recentLocations.slice() : [];
  ```

**Impact.** Two concurrent RPC requests from different users interleave: A writes
its locations, awaits its handler, B overwrites the global, and A's render reads
B's locations. The result is user A seeing user B's recent place names in the
inspiration card — a privacy leak (location history is sensitive in a trip app)
and a nondeterministic-wrong-data bug. This is precisely the pattern AGENTS.md
§3.5/§4.5 says was retired: *"Do not read/write mutable global user mirror on
migrated paths"*, with AsyncLocalStorage named as the only request identity.

**Fix.** Put `recentLocations` on the AsyncLocalStorage store built by
`runWithUser` (`server/user-context.js`) alongside `id`/`email`/`isDeveloper`,
and have `Component_Inspiration` read it from the same bridge. That removes the
global and the race in one change, and matches the existing mechanism.

**Note on severity:** the leak is names only, and the window is a single await,
so Medium rather than High — but the race is real and the pattern is explicitly
forbidden, which is what makes it worth fixing now rather than later.

---

### F-5 — Two extra user-document reads on every RPC call

**Severity:** Medium (performance)
**Location:** `server/server.js:2800-2840`

**Evidence.** Every `POST /api/rpc` performs, unconditionally:

1. `User.findById(userId).select('+apiKeys')` — only when the method is in
   `RPC_METHODS_REQUIRING_PROVIDER_KEYS` (this one is already conditional; good).
2. `User.findById(userId).select('+recentLocations')` — **unconditional**, inside
   a `try` whose `catch` silently falls back to `[]`.

The transport's rate limit permits 300 RPC calls/minute/user
(`server/bootstrap/middleware.mjs`, `rpc` limiter). The client issues a burst of
RPCs on boot and on each dashboard hydration pass.

**Impact.** For a transport whose whole design is "one round trip, many
operations", adding a mandatory user read turns N RPCs into N extra database
round trips. On a fresh page load with a dozen widget hydrations this is a
measurable add to time-to-content; under load it is pure amplification.

**Fix.** Fetch `recentLocations` only for the methods that need inspiration
context (mirror `RPC_METHODS_REQUIRING_PROVIDER_KEYS` with a
`RPC_METHODS_REQUIRING_RECENT_LOCATIONS` set), and cache the user document on the
ALS store for the duration of the request so a future second consumer costs
nothing. Removing F-4's global and F-5's unconditional read are the same change.

---

### F-6 — Request bodies are parsed before authentication and rate limiting

**Severity:** Medium (DoS amplification)
**Location:** `server/bootstrap/middleware.mjs:127-128`

```js
app.post('/api/rpc', express.json({ limit: '5mb' }), (req, res, next) => { next(); });
app.use(express.json({ limit: '1mb' }));
```

Both parsers are mounted globally, before the routers. The auth and rate-limit
middleware for each route runs *after* the body has already been read and parsed.
Order in `server/server.js:2769` is `ensureAuthenticated, rateLimits.rpc` — both
inside the route, i.e. after parsing.

**Impact.** An unauthenticated client can push 1 MB bodies at any `/api/*` POST,
or 5 MB at `/api/rpc`, and force JSON parse + buffer allocation each time before
any credential or limiter is consulted. The per-route limiter cannot protect work
that happens before it. With Node's single-threaded event loop, parse cost is
directly stolen from request latency.

**Fix.** Mount the body parser per route, after auth and rate limiting — e.g. a
small `jsonBody(limit)` middleware passed into each router, applied after
`ensureAuthenticated`/`rateLimit`. Where a global parser is genuinely needed,
pair it with an IP-keyed pre-parse limiter on `/api/rpc` so the expensive path
is bounded before allocation. Also confirm the reverse proxy (Render) caps request
body size at the edge, which makes this belt-and-braces rather than the only line.

---

### F-7 — No per-account login throttling

**Severity:** Medium (credential stuffing)
**Location:** `server/bootstrap/middleware.mjs` — `login: createRateLimiter({ name: 'auth:login', windowMs: 15 * 60 * 1000, max: 10, keyFn: keyByIp })`

**Evidence.** The login limiter is keyed by IP only (`keyByIp`). There is no
per-username or per-email bucket, and no lockout/backoff counter on the user
document.

**Impact.** A distributed attempt against one account (a residential proxy pool,
a botnet, or simply many IPv6 addresses) faces 10 attempts per IP per 15 minutes
and no aggregate ceiling. `bcrypt.compare` at cost 10 is also a CPU cost per
attempt, so the attack doubles as a load test. The Turnstile check on
`POST /api/auth/login` mitigates automation *when configured* — `verifyTurnstileToken`
is called first — but that is a bot filter, not an account-level quota, and it is
skipped entirely outside production.

**Fix.** Add a second limiter keyed by normalised email (e.g. 10 failures per
hour per address) in addition to the IP bucket, clearing the bucket on success.
Store it in-process today; note the shared-store requirement from F-14 with it.

---

### F-8 — `'unsafe-inline'` in `script-src`, with 6,280 `innerHTML` sinks

**Severity:** Medium (accepted risk, currently documented)
**Locations:** `server/security-baseline.js` (policy + long rationale),
`src/**` / `js/**` (6,280 `innerHTML` assignments)

**Evidence.** The policy ships `script-src 'self' 'unsafe-inline' …`, and the
built document contains 141 `<script>` blocks. The rationale in
`server/security-baseline.js` is unusually honest about why it cannot be
tightened yet: a nonce source list would *disable* `'unsafe-inline'` per the CSP
spec, and nothing threads a nonce into the emitted tags, so a nonce would take
the app's script half down. That reasoning is correct.

The consequence, though, is that CSP contributes no XSS mitigation for the script
surface: `object-src 'none'`, `base-uri`, `form-action` and `frame-ancestors`
still hold, but any injection that lands in the document and writes a `<script>`
or an event handler executes. With 6,280 `innerHTML` assignment sites, the
escaping discipline at each one is the only control.

**Fix.** Not urgent to change the header — the honest `'unsafe-inline'` is better
than a broken nonce. The work is (a) keep `npm run audit:attr-escaping` and
`audit:gas-style` blocking, (b) thread a build-time nonce so the exception can be
removed, and (c) prioritise the sinks that take remote data (see F-9) over the
ones that interpolate local constants. This finding exists so the accepted risk is
recorded in an audit rather than only in a source comment.

---

### F-9 — Raw inline-handler interpolation in shared widget builders

**Severity:** Medium (XSS amplification)
**Locations:**
- `src/views/widgets/BaseWidget.mjs:123`
  ```js
  if (opts.onclick) attrs += ' onclick="' + opts.onclick + '"';
  ```
  No escaping at all — `opts.onclick` is spliced into the attribute verbatim.
- `src/components/FlowCard3D.mjs:153,162` — `_esc(pAct.onClick)` inside
  `onclick="…"`. Escaping HTML metadata into an attribute does not make the
  *JavaScript* inside it safe; a value containing `')` or `;` breaks out inside
  the handler while remaining attribute-safe.
- `src/panels/LunarForecastPanel.mjs:444-445` — same shape via `_escJsAttr`.

**Impact.** Today these are fed internal constants, so this is latent rather than
live. The risk is structural: `BaseWidget` is a **shared** builder, so any future
caller that passes a trip name, a saved-route label, or a provider string into
`opts.onclick` produces script execution that CSP will not stop (F-8), and the
existing attr-escaping audit measures the *attribute* boundary, not the JS
boundary inside it.

**Fix.** `BaseWidget` should accept a handler *function* and bind it with
`addEventListener` after the element exists, not a code string. For
`FlowCard3D`/`LunarForecastPanel`, emit `data-action="…"` attributes with a single
delegated listener, which makes the payload data instead of code. This is the
pattern AGENTS.md §9.3 already prescribes for footer CTAs ("ONE delegated
listener on the drawer body").

---

### F-10 — Session store TTL shorter than the cookie lifetime

**Severity:** Low
**Locations:** `server/bootstrap/middleware.mjs` (`ttl: 14 * 24 * 60 * 60`),
`server/security-baseline.js` (`SESSION_MAX_AGE_MS = 30 days`)

The cookie claims 30 days; the store forgets the session at 14. Between day 14
and day 30 the browser presents a valid-looking cookie for a session that no
longer exists, so the user is treated as anonymous mid-flow rather than prompted
to sign in. Align the two numbers, or set the cookie `maxAge` to the store TTL.

---

### F-11 — No session regeneration on login

**Severity:** Low
**Location:** `server/auth/auth.routes.mjs:150` — `req.logIn(user, …)`

Passport's `logIn` populates `req.session.passport` on the existing session
instead of minting a new session id. Practical exploitation requires an attacker
to fixate a victim's session cookie, which `httpOnly` + `SameSite=Lax` makes
difficult, and the pre-auth session already carries a CSRF token rather than an
identity. Still, `req.session.regenerate()` before `logIn` is the standard
hardening, cheap to add, and the file's own CSRF comment claims
"session-fixation included" as covered — which it is not.

---

### F-12 — RPC returns raw internal error messages

**Severity:** Low (information disclosure)
**Location:** `server/server.js` RPC dispatch — `return res.json({ error: e.message, code: 'RPC_EXECUTION_ERROR' })` (several branches)

Mongo failures reach the client as text (`E11000 duplicate key error collection:
…`), naming collections and fields. Handlers that map their own codes are fine;
the catch-all branches are not. Map unknown errors to a stable message and log the
detail through `logOperationalEvent`.

---

### F-13 — Password policy floor and hashing cost

**Severity:** Low
**Locations:** `server/auth/auth.service.mjs:97` and `:243` — `password.length < 6`;
`:124`, `:230`, `:253` — `bcrypt.hash(…, 10)`

Six characters with no other constraint is below current guidance, and bcrypt
cost 10 is at the low end for 2026 hardware. Raise the floor to 8–12 characters
(and check the Zod schemas agree, so the client message and the server rule do not
drift), and raise the cost to 12. Existing hashes keep verifying — cost is
embedded in the hash — so this needs no migration.

---

### F-14 — In-process rate limiter

**Severity:** Low (documented limitation)
**Location:** `server/rate-limit.js` (header comment names the limitation)

Buckets live in a `Map`. On a single instance this is correct. `render.yaml` is
present, and any scale-out or rolling deploy with two live instances silently
doubles every effective limit; a restart resets all buckets, which a determined
attacker can wait out. The file documents this honestly. Keep the deployment
single-instance, or move the buckets to Mongo/Redis before scaling — and if
moving, carry F-7's per-account limiter with it.

---

### F-15 — `img-src` allows any `https:` origin

**Severity:** Low
**Location:** `server/security-baseline.js` — `img-src 'self' data: https: blob:`

Needed for provider thumbnails and map tiles, but it means that *if* a markup
injection exists, image tags become an unconstrained exfiltration channel (data
encoded into a URL path). Combined with F-8, this is the second half of an
unmitigated-XSS data path. Tighten to the known image hosts where practical; where
not, treat it as part of F-8's accepted risk.

---

### F-16 — Firebase service-account JSON in the working tree

**Severity:** Low (hygiene; not committed)
**Location:** `trip-dialer-firebase-adminsdk-fbsvc-74af4eeae2.json` (repo root)

Verified: the file is ignored at `.gitignore:74`, absent from `git ls-files`, and
has **no history** (`git log --all -- <path>` returns nothing). So this is not a
leak — but a live private key sits in a working directory that agents and tools
read, and `server/api/push-notifications.service.mjs:42` resolves
`GOOGLE_APPLICATION_CREDENTIALS` by path, which is why it is there.

Keep it out of the repo (already done), confirm it is excluded from `desktop/`
and `mobile/` packaging, prefer an inline env value or a secret manager over a
path in the tree, and treat rotation as routine rather than exceptional. Worth
recording so that "the credential file is in the project root" is a known,
deliberate state rather than something rediscovered by the next audit.

---

### F-17 — Email base URL falls back to the `Host` header

**Severity:** Low (defense in depth)
**Locations:** `server/email-service.js:121-130`, `server/env-contract.js:78-102`

`getEmailBaseUrl` prefers `APP_BASE_URL` and otherwise builds
`${req.protocol}://${req.get('host')}` — the classic password-reset poisoning
shape. The env contract already requires `APP_BASE_URL` in production when
`RESEND_API_KEY` or Google OAuth is configured, and reset links are only emailed
when email is configured, so the realistic production risk is closed *provided
the contract runs*.

Make it fail closed in production regardless: if `APP_BASE_URL` is missing in
production, refuse to build an action link rather than trusting the header. That
removes the dependency on an unrelated config check being correct.

---

### F-18 — `.passthrough()` subdocuments persisted verbatim

**Severity:** Low (storage amplification)
**Locations:** `server/rpc-schemas.js:277-280` (`waypoints`, `routeFeature`),
`server/rpc/saved-routes.js` (`toDocument` copies them through)

`waypoints: z.array(z.object({}).passthrough()).max(1000)` accepts up to 1,000
objects with arbitrary keys, and the handler persists them as given. Combined with
the 5 MB body limit and `SAVED_ROUTE_LIMIT = 500`, one account can store on the
order of gigabytes. Self-inflicted rather than an attack on others, but it is an
unbounded-ish write path into a shared database. Either bound the per-waypoint
shape (`{lat, lon, ele?, name?}`) or cap the serialised route size server-side, the
same way `server/api/export.routes.mjs` caps its output.

---

### F-19 — Dev-dependency advisories

**Severity:** Low (no runtime exposure)
**Evidence:** `npm audit` → 13 moderate, 0 high, 0 critical; every entry is a
transitive `minimatch`/`glob` DoS reachable only through `eslint`, `mocha`,
`nodemon` or `typescript-eslint`. No production dependency is implicated; the
fixes are semver-major tooling bumps.

Schedule the tooling bump; do not treat it as a shipping blocker.

---

## 2b. Second remediation pass — the remaining findings

| # | Status | What changed, or why not |
|---|---|---|
| F-8 | **Open, deliberately** | Not attempted, and that is the finding's own recommendation. A nonce or hash source list *disables* `'unsafe-inline'` per the CSP spec, so it only works if every one of the 141 inline blocks is stamped — and F-1's fix made this harder, because the fragment loaders now create `<script>` elements at runtime, which need the nonce stamped on each node, while `srcdoc` iframes (shared modal, print views) inherit the parent policy. `server/security-baseline.js` documents a measured outage from exactly this mismatch. Doing it needs a browser to verify against; there is none in this environment, so the honest state is: unchanged, correctly `'unsafe-inline'`, with the escaping gates (`audit:attr-escaping`, `audit:gas-style`) still blocking. |
| F-10 | **Fixed** | The store TTL and the cookie `maxAge` now come from ONE number (`SESSION_MAX_AGE_MS`), converted to the seconds connect-mongo wants. Both are 30 days. |
| F-11 | **Not a defect — corrected** | Passport 0.6's `SessionManager.logIn` calls `req.session.regenerate()` itself (`node_modules/passport/lib/sessionmanager.js:26-28, 81-83`) unless `keepSessionInfo` is set, and `auth.routes.mjs` passes no options. Session fixation is already covered; no change was needed. The original finding was wrong. |
| F-12 | **Fixed** | Every generic `RPC_EXECUTION_ERROR` branch now passes the message through `rpcPublicErrorMessage()`. A message that reads like driver internals (`E11000`, `collection:`, `Cast to ObjectId`, driver error names) is replaced with one stable sentence and logged via `logOperationalEvent`; every other message is untouched, because a handler's own text is the client contract. |
| F-13 | **Fixed** | New `server/auth/password-policy.mjs` owns both numbers: floor 6 → **8**, bcrypt cost 10 → **12**. The Zod schemas and the service checks import the floor, so they cannot disagree. Passport's timing-equaliser hash is now minted from the same cost constant (lazily, on first use) instead of a pasted cost-10 hash that a comment asked the next reader to keep in step. Existing hashes keep verifying — cost is embedded in the hash. |
| F-14 | Open — documented limitation | In-process buckets. Needs a shared store or a single-instance guarantee; unchanged. |
| F-15 | Open — accepted with F-8 | Narrowing `img-src` was evaluated and rejected: gear items carry user-supplied `imageUrl` values on arbitrary hosts, so an allow-list would break user images. It is the second half of F-8's accepted risk, as the original finding said. |
| F-16 | Open — operator action | The Firebase service-account JSON is gitignored, untracked and absent from history. It has to be moved out of the working tree by its owner; deleting a credential file is not something this pass does. |
| F-17 | **Fixed** | `getEmailBaseUrl` now fails closed in production: with no `APP_BASE_URL` it throws instead of building a link from the `Host` header. Development keeps the documented localhost fallback. |
| F-18 | **Fixed** | `saveSavedRoute` caps the persisted geometry (waypoints + routeFeature + gpx) at 512 KB and rejects with `ROUTE_TOO_LARGE`. The per-object shape is left as `.passthrough()` on purpose — clients store their own fields there — so the bound is on the total, at the one place every write passes. |
| F-19 | Open — tooling bump | 13 moderate advisories, all dev-only (`minimatch`/`glob` via eslint, mocha, nodemon, typescript-eslint). Semver-major tooling bumps; not a shipping blocker, not done here. |

---

## 3. Verified sound (no action needed)

Recording these matters as much as the findings — a later reader should not
re-audit them from scratch.

| Area | Evidence |
|---|---|
| CSRF | `server/csrf.js` mounted once at `/api` with **no skip list**; Origin → Referer → timing-safe session token; 403 on mismatch. Tests pass. |
| Session cookie | `httpOnly: true`, `secure` in production, `SameSite=Lax`, MongoStore, `saveUninitialized: false`. Logout destroys the session. |
| Security headers | `nosniff`, HSTS in production, `Referrer-Policy`, `Permissions-Policy`; CSP carries `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`. |
| API-key encryption | `server/api-key-crypto.js`: AES-256-GCM, fresh 12-byte random IV per value, auth tag verified, `apiKeys` is `select: false`. Implemented correctly. |
| Location shares | `server/location-shares.mjs`: 256-bit token, persisted only as SHA-256 hash, public viewer is rate-limited by IP and excludes account data. |
| Open redirects | Every `res.redirect()` target is a literal; `server/redirect-target.mjs` exists for future `?next=` work and `audit:redirect-targets` is a blocking gate. |
| SSRF | Provider proxies (`server/api/providers.routes.mjs`) validate inputs and build fixed-host URLs through `externalFetch` with timeout and size caps. The `lang` parameter is `^[a-z]{2,3}(-[a-z]{2,4})?$`, so the host cannot be steered. |
| Client secrets | No hardcoded API keys in `js/**` or `src/**`; `window.currentPluginsApiKeys` (raw-key global) is gone. |
| `postMessage` | Only two call sites, neither with `'*'`; no `message` listener without an origin check. |
| No server-side eval | No `eval`/`new Function`/VM evaluation in request paths (the retired GAS VM bridge stays retired). |
| Mongo indexes | 22 definitions across 16 collections, including `saved_routes`, `trip_logs`, `planned_trips`, `trip_drafts` and `users` uniqueness — every user-owned collection's `(userId, …)` query path is covered. |
| FCM signing | `server/api/push-notifications.service.mjs` signs RS256 JWTs without logging key material; notification `data` keys and values are bounded. |
| Secrets in logs | No credentials, tokens or coordinates found in log statements on the paths reviewed. |

**Baseline tests run:** `node --test server/security-baseline.tests.js
server/csrf.tests.js server/rate-limit.tests.js` → 3 files, 3 pass, 0 fail.

---

## 4. Prioritized remediation

1. **F-1** — decide eval-vs-CSP and make the code and the policy agree. Until
   then a production build silently loses dialog and fragment behaviour, and the
   documentation asserts something untrue. This is the only finding that is both
   a live defect and a security-documentation error.
2. **F-2** — compression (a one-line middleware mount) converts an 11.7 MB load
   into 2.6–3.0 MB. Highest ratio of user impact to effort in this report.
3. **F-3** — session invalidation on password change/reset. A stolen session
   currently survives the only response a user has to it.
4. **F-4 + F-5** — one change: move `recentLocations` onto the ALS store, make the
   read conditional. Fixes a cross-user race and removes a per-RPC query at once.
5. **F-6, F-7** — move parsing behind auth; add the per-email login bucket.
6. **F-9** — `BaseWidget` handler-as-function; then the `data-action` conversion.
   This is the one XSS-shaped item that is structural rather than case-by-case.
7. Remaining Low items as routine hardening; F-19 with the next tooling bump.

---

## 5. What this audit did not cover

- **No live testing.** Findings come from source review and measurement; no DAST
  scan, no authenticated crawl, no fuzzing of the RPC surface. F-1's production
  behaviour is inferred from the CSP specification and the code, and should be
  confirmed once in a production-mode browser before remediation is planned
  around it.
- **No load testing.** F-2 and F-5 have measured byte/query counts, not measured
  latency under concurrency.
- **`desktop/` and `mobile/` shells** were excluded (separate dependency trees,
  own gates per AGENTS.md §1.1).
- **E2E and the full test suite** were not run; only the three security suites.
- **Dependency audit** covers direct + transitive npm advisories only — no
  provenance, license or supply-chain review of vendored code under
  `public/vendor/`.
- **Pre-existing gate state:** `npm run audit:doc-inventory` currently reports one
  blocking finding, `orphan-growth` on
  `proposal/gear-edit-modal-ux-suggestions.md`. That is unrelated to this
  document and was already failing before it was written.
