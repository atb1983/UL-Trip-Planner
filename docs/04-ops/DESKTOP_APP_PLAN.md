# Trip Dialed Desktop App Plan

**Status:** In progress — Phase 0 (feasibility spike) **implemented 2026-08-10**; Phase 1 partially scaffolded (packaging config, unit tests, CI); Phase 2 signing wiring **landed 2026-08-10** (hardened-runtime entitlements, built-in notarization via `npm run dmg:release`, gated CI release job) — pending the Developer ID certificate + Apple credentials (user account actions) and auto-update.  
**Decision:** Start with a hosted Electron desktop wrapper  
**Platforms:** macOS and Windows  
**Recommended architecture:** Thin Electron wrapper loading the existing hosted HTTPS origin  
**Scope:** Online desktop application; the existing hosted web application remains the source of truth.

## 1. Executive summary

Trip Dialed can be released as an installable macOS and Windows application without rewriting the existing product. The recommended first version is a thin **Electron desktop wrapper** that opens the existing production web application in a native desktop window.

The desktop application will reuse the current:

- Vite-built frontend;
- Express backend;
- MongoDB database;
- Passport authentication and sessions;
- CSRF and security controls;
- existing production deployment and HTTPS origin.

This is intentionally an online desktop application, not an offline rewrite. The installed app will provide a more convenient desktop entry point while the web application remains responsible for product behavior, data, authentication, and releases.

## 2. Why this is the preferred first option

The current application is already a full-stack web product rather than a static frontend. Browser requests use same-origin paths and session cookies, for example:

```js
fetch('/api/auth/csrf', { credentials: 'same-origin' });
```

The current deployment also expects the Express server to serve the built frontend and backend from the same HTTPS origin. A hosted wrapper preserves that arrangement instead of introducing a second origin, a local backend, or a new desktop persistence model.

The wrapper therefore avoids, in the first release:

- bundling MongoDB or database credentials;
- running an Express sidecar locally;
- redesigning cookie and CSRF behavior for cross-origin requests;
- replacing the current authentication and authorization model;
- synchronizing local desktop data with the hosted database;
- implementing a second offline data store;
- maintaining separate desktop and web business logic.

The deletion test is favorable: deleting the wrapper should remove only the desktop shell, not the Trip Dialed product. That keeps the desktop module shallow by design and gives the existing web application maximum locality.

## 3. Target user experience

A user installs Trip Dialed on macOS or Windows and launches it like a normal desktop application.

The application:

1. opens a native window;
2. loads the configured HTTPS production URL;
3. allows the user to sign in and use Trip Dialed normally;
4. keeps the existing account, trips, gear, preferences, and server data;
5. opens external links in the system browser where appropriate;
6. shows a useful offline/unavailable screen when the hosted app cannot be reached;
7. can be updated independently from the web frontend when native-shell behavior changes.

The first version should not claim to work offline. Existing client caching and offline-aware request handling can improve resilience, but they do not constitute a complete offline desktop product.

## 4. Proposed architecture

```text
┌──────────────────────────────────────────────────────────────┐
│ Trip Dialed Desktop App                                     │
│                                                              │
│  Electron main process                                       │
│  - creates BrowserWindow                                     │
│  - loads the configured HTTPS URL                            │
│  - owns menus, lifecycle, external links, and update checks   │
│                                                              │
│  Electron renderer                                            │
│  - displays the existing Trip Dialed web application         │
│  - has no Node.js access                                      │
└───────────────────────────────┬──────────────────────────────┘
                                │ HTTPS
                                ▼
┌──────────────────────────────────────────────────────────────┐
│ Existing Trip Dialed deployment                              │
│  Express + Vite output + Passport + CSRF + RPC/API routes    │
└───────────────────────────────┬──────────────────────────────┘
                                │
                                ▼
                         MongoDB and providers
```

### Runtime rules

- The renderer must run with `nodeIntegration: false`.
- `contextIsolation` must be enabled.
- `sandbox` is required for release. Any exception must be documented, tested, and explicitly approved before shipping.
- A preload script should expose no general-purpose Node or filesystem access.
- The renderer should not receive database credentials, provider secrets, session secrets, or unrestricted IPC.
- Production builds must contain an immutable approved Trip Dialed HTTPS origin. URL overrides are allowed only in development and test builds.
- Navigation should be restricted to the approved Trip Dialed HTTPS origin, with explicit handling for authentication redirects.
- External URLs should open through the operating-system browser rather than becoming arbitrary in-app navigation targets.
- The main process must install a `session.setPermissionRequestHandler` policy. Electron denies geolocation by default without one, so geolocation, notifications, and clipboard prompts must be explicitly allowed (only for the documented flows) or denied.
- The renderer session should use the default persistent partition so hosted session cookies survive app restarts. Do not use a temp partition.
- The preload script exposes a minimal `contextBridge` API only — for example `{ platform, versions, openExternal(url) }` — where `openExternal` is validated against the approved origin allowlist in the main process before calling `shell.openExternal`. No general Node access, no raw `ipcRenderer` surface.

## 5. Repository fit

The repository already provides a strong web foundation for this approach:

| Existing capability | Desktop implication |
|---|---|
| `npm run build` produces `public/` output | The hosted deployment remains the web source of truth |
| Express serves the application and APIs | The wrapper does not need a local server |
| Same-origin API calls and cookies | Loading the hosted origin preserves current session behavior |
| Passport/Google OAuth routes | Existing callback configuration remains authoritative, subject to desktop-flow testing |
| CSRF and origin checks | No blanket security bypass should be introduced for the desktop shell |
| Geolocation, clipboard, file import | These browser capabilities need platform acceptance testing |
| Connection monitoring and offline-aware fetch | Useful for failure states, but not a full offline mode |
| Existing web manifest | Useful for web/PWA behavior, but not a replacement for desktop packaging |
| No CSP meta tag today; Leaflet loads from `unpkg.com/leaflet` and map tiles from `tile.openstreetmap.org` | The desktop session needs an explicit, inventoried CSP (script/img/data: allowlists) or a hardening follow-up to vendor Leaflet locally |
| Brand pipeline: `assets/icon.svg` rendered by `scripts/generate-brand-assets.py` (cairosvg) into `assets/*.png` | Same SVG source feeds the desktop icon: `desktop/build/icon.png` (1024×1024) → electron-builder converts to `.icns`/`.ico` automatically |
| Vite build pipeline | Can remain unchanged during the feasibility spike |

The project currently does not have an Electron or Tauri packaging layer. Adding one should be a separate, clearly owned desktop module rather than embedding desktop-specific logic throughout `src/` and `js/`. Concretely, that module should live at the repository root as `desktop/` with its **own `package.json`** (Electron and packaging tooling as dev dependencies there only), so the web application's dependency tree, `npm audit` scope, and `check:all` gates remain untouched. The repo also has no CI workflow yet (`.github/` currently contains only funding/dependabot config), so Phase 1 will introduce the desktop CI job from scratch.

## 6. Delivery plan

### Phase 0 — Feasibility spike

**Status:** ✅ **Implemented 2026-08-10** — the shell lands in `desktop/` (its own `package.json`; Electron pinned as a dev dependency there only). Scope of the spike: locked-down `BrowserWindow` (sandbox + contextIsolation, no Node in the renderer), navigation allowlist (`lib/url-policy.js`), deny-by-default permission handler (`lib/permissions.js`), external-link policy, offline/error page with retry, bounded renderer-crash handling, optional desktop-session CSP behind `TD_DESKTOP_CSP=1`, minimal preload `contextBridge` API, `--smoke` launch check, and plain-Node unit tests for both policy modules.

**Expected effort:** 1–3 days

Create a private or development-only Electron shell that loads the staging URL.

Validate the highest-risk flows on both platforms:

- local username/password login;
- Google login and callback behavior;
- logout and session persistence;
- CSRF-protected reads and writes;
- geolocation permission prompts;
- map display and external map requests;
- file picker and drag-and-drop imports;
- clipboard read/write behavior;
- opening external links;
- window close/reopen behavior;
- loss of network and server error behavior;
- macOS Retina display and Windows scaling;
- keyboard shortcuts and focus behavior.

**Exit criteria:** The existing hosted application is usable through the wrapper without changing production authentication or weakening security controls. During the spike, pin the Electron major version and record its minimum supported macOS/Windows versions (the Chromium release inside Electron defines the effective desktop browser baseline), and confirm the `setPermissionRequestHandler` policy covers geolocation, clipboard, and notifications.

### Phase 1 — Production desktop shell

**Status:** partially scaffolded — packaging config (`electron-builder` dmg/zip/nsis), app icons (from `assets/icon.svg` → `desktop/build/icon.png`, verified in a real `electron-builder --dir` bundle), and a CI workflow (`.github/workflows/desktop.yml`: unit tests on ubuntu, unsigned package on macOS + Windows) are in place. Remaining before release: staging CSP inventory + enabling `TD_DESKTOP_CSP`, the real production origin baked into `desktop/config.js`, and the acceptance matrix.

**Expected effort:** 1–2 weeks

Add a small desktop packaging module with:

- application name and identifiers;
- macOS and Windows icons;
- native application menus where useful;
- safe external-link handling;
- loading, unavailable, and retry states;
- renderer crash handling;
- controlled navigation policy;
- development/staging/production URL configuration;
- version display and diagnostics that do not expose secrets;
- packaging for macOS and Windows;
- CI build jobs for desktop artifacts;
- a `desktop/` module with its own `package.json` (Electron + packaging tooling as dev dependencies only), kept out of web `npm audit` and `check:all`;
- the `setPermissionRequestHandler` policy covering geolocation, notifications, and clipboard (deny by default, allow only documented flows);
- a desktop-session CSP applied via `webRequest.onHeadersReceived` with an inventoried allowlist (Leaflet CDN, map-tile hosts, data: URIs) — do not silently weaken the policy to make the page load;
- persistent-session cookie behavior verified across restarts;
- main-process unit tests for the navigation/URL allowlist, permission policy, and update/rollback helpers (the repository's test culture applies to the desktop module too).

The web application should continue to be built and deployed using the existing web pipeline. The desktop shell should not copy generated files into `public/` or become a second frontend source of truth.

### Phase 2 — Signing, updates, and release operations

**Expected effort:** 1–3 weeks, partly dependent on account and certificate setup

**Status (2026-08-10):** macOS signing/notarization wiring landed —
`desktop/build/entitlements.mac.plist` (hardened-runtime entitlements),
`hardenedRuntime` + entitlements in the `mac` build config,
`npm run dmg:release` (`desktop/scripts/build-dmg.sh --release`: Developer ID
keychain gate, Apple credential gate, `spctl` + `xcrun stapler validate`
verification), and a gated `release` CI job in `.github/workflows/desktop.yml`.
**Still required (user account actions):** create + install the Developer ID
Application certificate and configure one notarization credential set (steps
in `desktop/README.md` → “Signing & notarization (Phase 2)”).

Remaining work:

- ~~Apple Developer signing and notarization~~ (wiring done; cert/creds pending);
- Windows Authenticode signing;
- release artifact storage;
- signed update metadata;
- auto-update checks with a safe rollback path;
- release notes and version compatibility policy;
- smoke tests against the production-like staging environment;
- support instructions for uninstalling and recovering from a failed update.

A desktop release must not be considered production-ready merely because an unsigned installer can be generated.

## 7. Authentication and session design

The first implementation should continue to load the hosted application from its real HTTPS origin. The production build must not accept an arbitrary remote URL, because a signed wrapper that can be redirected to untrusted content would become a privileged container for that content. Development and test builds may use an explicit staging URL override.

This preserves the current same-origin model for:

- `/api/auth/csrf`;
- session cookies;
- RPC and REST requests;
- relative redirects;
- CSRF/origin checks.

Google OAuth still needs an explicit acceptance test, and the system-browser flow is effectively **required**, not merely preferred: Google rejects OAuth authorization requests that originate from embedded webviews or Electron `BrowserWindow`s (the `disallowed_useragent` policy). An embedded login window may be tried as an experiment during Phase 0, but it is expected to fail and is not a fallback. The production design is:

1. initiate Google authentication in the system browser rather than depending on an embedded provider login window;
2. return to the desktop app through a deliberately designed loopback callback or registered `tripdialed://` protocol, with state and PKCE-style protections where appropriate;
3. verify the resulting hosted session is available to the app without copying tokens into renderer JavaScript;
4. do not add permissive CORS, disable CSRF, or accept arbitrary callback origins as a workaround.

An embedded login window may be tested as a compatibility experiment, but it is not the primary production design.

Any callback change must update the server configuration and the provider console together. Production callback URLs must remain environment-specific and HTTPS-only where required.

## 8. Security requirements

The desktop shell is an additional attack surface. The following are release requirements, not optional polish:

- no Node integration in the renderer;
- context isolation enabled;
- sandbox enabled and covered by a release check; any exception requires explicit approval;
- no unrestricted `executeJavaScript` or dynamic code injection;
- no arbitrary remote navigation;
- no loading of untrusted local HTML;
- a Content Security Policy compatible with the hosted application. Because the repository still contains legacy inline/classic scripts and external assets, CSP compatibility must be inventoried on staging before release; the wrapper must not silently weaken the policy to make the page load;
- external links opened with an explicit allowlist or safe system-browser policy;
- a `setPermissionRequestHandler` policy covering geolocation, notifications, and clipboard (deny by default);
- a desktop-session CSP applied via `webRequest.onHeadersReceived` with an inventoried allowlist — the wrapper must not weaken a stricter web-side policy later;
- a minimal preload `contextBridge` contract with no general Node access;
- unit-tested navigation/URL allowlist and permission policy;
- no secrets bundled in the installer or preload script;
- no raw API keys copied into desktop configuration;
- no desktop-specific bypass of server authentication, authorization, CSRF, or origin checks;
- redacted desktop diagnostics;
- dependency and installer-signing review before release.

The desktop wrapper must be treated as an untrusted client. It must not be granted privileges that the web browser does not need.

## 9. Offline and failure behavior

The first desktop release is online-only.

When the network or hosted server is unavailable, the shell should show a clear recovery page containing:

- the current connection state;
- a retry action;
- a link or instruction to open the web version in a browser;
- no false claim that unsynchronized changes were saved;
- no silent queuing of sensitive writes.

The current connection-monitor and offline-aware-fetch modules can supply useful status information. They should not be expanded into a desktop-specific persistence system during this project.

A true offline mode is explicitly deferred. It would require service-worker shell caching, an offline data model, write queuing, conflict handling, and a policy for external weather/map/astronomy data.

## 10. Packaging and support matrix

The initial desktop release should target:

- macOS on supported Apple Silicon and Intel versions selected during the release plan;
- Windows 10/11 on supported x64 hardware;
- the current supported account and web-browser behavior documented in `docs/browser-support-matrix.md`.

The exact minimum operating-system versions should be finalized before packaging work begins, based on the Electron version selected and the signing/notarization tools available at release time.

Desktop-specific acceptance should cover:

- high-DPI scaling;
- dark/light system settings if the shell responds to them;
- keyboard navigation;
- window resizing and maximization;
- multiple-window behavior, if supported;
- sleep/wake and network reconnection;
- system browser handoff;
- installer upgrade and uninstall behavior;
- antivirus and SmartScreen/ Gatekeeper behavior for signed builds.

## 11. Non-goals for the first release

The following are deliberately out of scope:

- bundling MongoDB;
- bundling the production Express server;
- storing production credentials locally;
- replacing the hosted authentication system;
- making all features available offline;
- creating a separate desktop-only UI;
- adding native equivalents for every browser feature;
- moving business logic from the web application into Electron;
- supporting Linux in the first release;
- switching from Electron to Tauri during the initial implementation.

## 12. Success criteria

The hosted Electron wrapper is ready for a first production pilot when:

- macOS and Windows installers build reproducibly in CI;
- artifacts are signed using the correct platform credentials;
- a user can install, launch, sign in, use core Trip Dialed flows, and sign out;
- Google OAuth behavior is verified on both platforms;
- geolocation, maps, imports, clipboard, and external links pass acceptance tests;
- the app handles offline/server-unavailable states without data-loss claims;
- renderer security settings are covered by a review or automated checks;
- no server security control is bypassed for the desktop client;
- auto-update behavior is tested with a staged release;
- the web deployment remains independently usable;
- the rollback plan is documented for both desktop artifacts and the hosted web application.

## 13. Recommended next step

Do not begin by adding native features. Begin with a small Electron feasibility spike against a staging deployment.

The first implementation question is simply:

> Can the current hosted Trip Dialed application run reliably inside a locked-down Electron window on macOS and Windows while preserving authentication, geolocation, imports, clipboard, maps, and external-link behavior?

If the answer is yes, the remaining work is packaging, security hardening, signing, release automation, and support operations—not a product rewrite.

### Implementation readiness (2026-08-10 review)

The plan is implementable as written on this repository; nothing in the web codebase needs to change. **Phase 0 is implemented** (see §6):

- `desktop/` module with its own `package.json` — Electron ^43.3.0 + electron-builder ^26.15.3 as dev dependencies; installed and verified (`npx electron --version` → v43.3.0)
- locked-down shell code, unit tests (`npm test` → 22/22), a launch smoke test (`TD_DESKTOP_ORIGIN=https://example.com npx electron . --smoke` → `{"ok":true,"title":"Example Domain"}`), and a verified macOS bundle (`electron-builder --dir` → `release/mac-arm64/Trip Dialed.app` with `icon.icns` referenced in `Info.plist`; Windows `.ico` is generated from the same `build/icon.png` by electron-builder)

Remaining before a release:

- the real production HTTPS origin set in `desktop/config.js` (currently the `https://app.tripdialed.com` placeholder; `TD_DESKTOP_ORIGIN` overrides in dev/test only);
- staging CSP inventory, then enabling `TD_DESKTOP_CSP=1`;
- a Google Cloud OAuth console entry for the system-browser flow (server + provider console must change together);
- macOS is the current development host, so Apple Developer signing/notarization is a Phase 2 prerequisite for any macOS release; Windows installers are best produced by a `windows-latest` CI job rather than cross-built from macOS;
- no web-side changes required: the existing Vite build, Express server, Passport auth, CSRF, and RPC surface are consumed unchanged.

## References

- `README.md` — application overview and build/start commands
- `package.json` — current Vite and Node scripts
- `vite.config.mjs` — generated frontend build pipeline
- `js/api.service.mjs` — same-origin API and session transport
- `server/auth/auth.routes.mjs` — authentication and OAuth callback routes
- `server/auth/passport.mjs` — callback URL construction
- `server/csrf.js` — CSRF and origin policy
- `docs/browser-support-matrix.md` — supported browser and viewport policy
- `docs/adr/ADR-001-telemetry-privacy-and-release-policy.md` — no-telemetry policy and offline contract
- `docs/runbooks/production-deploy.md` — hosted deployment requirements
- `AGENTS.md` — repository security, build, source-of-truth, and release rules
