# Trip Dialed Mobile App Plan

**Status:** Proposed  
**Decision:** Use Capacitor for iOS and Android  
**Platforms:** iOS and Android  
**Recommended architecture:** Bundled frontend with the existing hosted backend  
**Scope:** Store-ready mobile pilot; full offline mode is deferred

## 1. Executive summary

Trip Dialed can be released as iOS and Android applications without rewriting the current interface in React Native or Flutter. The recommended approach is **Capacitor**, which packages the existing Vite/HTML/JavaScript frontend inside native shells using:

- `WKWebView` on iOS;
- Android WebView on Android.

The mobile apps should bundle a production frontend build while continuing to use the existing hosted Express/MongoDB backend over HTTPS.

```text
┌─────────────────────────────────────────────────────────────┐
│ Trip Dialed iOS / Android app                              │
│                                                             │
│  Capacitor native shell                                     │
│  - lifecycle and permissions                                │
│  - deep links and share sheets                              │
│  - push notifications                                       │
│  - native loading/offline states                            │
│                                                             │
│  Bundled Trip Dialed frontend                              │
└──────────────────────────────┬──────────────────────────────┘
                               │ HTTPS
                               ▼
┌─────────────────────────────────────────────────────────────┐
│ Existing hosted Trip Dialed backend                         │
│ Express + auth + CSRF + RPC/API routes + MongoDB            │
└─────────────────────────────────────────────────────────────┘
```

This preserves the existing product and data model while giving the mobile release a legitimate native shell and a path to meaningful device features.

## 2. Why Capacitor is the best fit

The repository already contains a substantial HTML/JavaScript application with a Vite build pipeline. Capacitor lets that frontend remain the canonical implementation.

React Native or Flutter would be appropriate for a deliberate mobile UI rewrite. They are not the best choice for wrapping this application because the existing web UI would still need to run in a WebView, while the project would also acquire a second framework, navigation model, bridge, and testing strategy.

Capacitor provides a smaller seam:

- the web frontend remains the main module;
- the native shell owns device capabilities and lifecycle;
- explicit Capacitor adapters connect the two where native value is real;
- the hosted backend remains the authority for accounts and user data.

The deletion test is favorable: removing the mobile shell should not require deleting Trip Dialed business logic. The native adapter is valuable only where there are at least two real platform implementations or where a device capability cannot be delivered reliably through browser APIs.

## 3. Architecture options

### Option A — Remote hosted URL inside Capacitor

The app opens the production website directly:

```text
Capacitor app → https://your-production-domain.com
```

**Advantages:**

- fastest prototype;
- minimal frontend changes;
- existing same-origin API and session behavior is preserved;
- web deployments become immediately visible in the app.

**Disadvantages:**

- higher risk of Apple treating it as a repackaged website;
- weak offline startup behavior;
- poorer control over the mobile loading and error experience;
- native features are easy to promise but harder to integrate cleanly;
- a server outage makes the whole app unavailable.

This is acceptable for an internal feasibility spike, but it should not be the final public-store architecture.

### Option B — Bundle the frontend and host the backend — recommended

The mobile app ships a built frontend, while requests go to the hosted backend:

```text
Bundled frontend → https://api-or-app.your-domain.com
```

**Advantages:**

- faster and more reliable startup;
- branded offline and retry screens;
- clearer app versioning;
- meaningful native capabilities can be integrated;
- better store-review posture than a bare remote WebView;
- no local database or production credentials.

**Disadvantages:**

- the current frontend assumes same-origin relative API paths;
- authentication, cookies, CSRF, CORS, and OAuth need a mobile transport design;
- frontend changes require a new mobile build unless a controlled update mechanism is adopted;
- iOS and Android WebView behavior still needs device testing.

## 4. Important current repository constraint: origin and sessions

The existing browser transport uses relative paths and same-origin credentials, for example:

```js
fetch('/api/auth/csrf', { credentials: 'same-origin' });
```

A bundled Capacitor page does not necessarily have the same origin as the hosted Express backend. If the app loads from a Capacitor local origin and calls a remote HTTPS backend, the current browser transport cannot simply be assumed to work unchanged.

Before production packaging, create an explicit mobile transport seam that defines:

- the hosted API origin for production;
- the staging API origin for test builds;
- `credentials` behavior for the selected authentication model;
- CORS and allowed-origin policy;
- CSRF token acquisition and echo;
- secure session restoration;
- safe logout and cache clearing;
- timeout and offline error mapping.

Do not solve this by disabling CSRF, allowing `*` CORS, accepting arbitrary origins, or placing session tokens in ordinary local storage.

The preferred design is to preserve the existing cookie-backed session model and make the hosted backend explicitly support the Capacitor app origin through a narrow, environment-specific CORS/credentials policy. This is an **unproven feasibility risk**: a bundled Capacitor origin is not automatically same-origin with the hosted backend, and iOS/Android WebView cookie and `SameSite` behavior may make the design unreliable. It must be verified on physical iOS and Android devices; browser tests alone are insufficient.

If that cookie design cannot preserve session, CSRF, logout, and cache-isolation guarantees reliably, the likely production path is an explicit mobile token/session adapter: a narrowly scoped, short-lived authenticated transport with secure native storage and server-side revocation. This is a larger change and should not be started until the cookie feasibility test has failed. Remote-URL mode remains a temporary internal fallback for shell and permission testing, not a store-ready architecture.

The first feasibility spike must therefore be a hard go/no-go gate and produce a written transport decision, including the origin, cookie attributes, CORS allowlist, CSRF flow, OAuth return flow, logout behavior, and cache-isolation tests. Neither option permits disabling CSRF or accepting arbitrary origins.

## 5. Native capabilities that add real value

The mobile app should not be a website bookmark with a splash screen. Prioritize capabilities that are useful for Trip Dialed and difficult to reproduce with a normal browser:

### Location

The app already uses browser geolocation in location panels and coordinators. Capacitor can provide a native permission-aware adapter for:

- first-run permission explanation;
- permission denied and restricted states;
- foreground location requests;
- consistent behavior across iOS and Android;
- returning to the app after system settings changes.

Reuse the existing high-accuracy location flow rather than creating a second, incompatible location workflow.

### Push notifications

Potential uses include:

- trip or departure reminders;
- weather-change alerts;
- saved-location or event notifications;
- synchronization status.

Push notifications require a separate backend feature for device registration, token rotation, permission state, delivery failures, authorization, privacy disclosures, and account deletion. The current repository does not establish a complete notification-token lifecycle, so push must not be treated as a client-only packaging task or promised in the first pilot until that backend work is designed.

### Native sharing

The repository already uses browser share and clipboard fallbacks. A Capacitor share adapter can provide:

- native share sheets;
- trip or route sharing;
- safe URL and text handling;
- clipboard fallback when native sharing is unavailable.

### Deep links

Support links to real, inventoried Trip Dialed routes through iOS Universal Links and Android App Links. Candidate paths such as trip or saved-location links must be confirmed against the current route/build surface before implementation; the examples below are illustrative, not an assumed public contract:

```text
https://tripdialed.app/<validated-trip-route>
https://tripdialed.app/<validated-location-route>
```

The native shell should pass only validated, allowlisted routes into the web application. Deep links must enforce normal server authorization; receiving a link is not proof of ownership. If a route does not currently exist, add it as a separate web feature before registering it as a mobile link.

### Native file import

The app already supports file import flows. Native file pickers should pass files into an explicit import adapter with:

- size and type limits;
- cancellation handling;
- progress state;
- retry/error state;
- no silent upload of sensitive files.

### Biometric re-entry

Biometric unlock may be considered after the authentication model is settled. It should unlock a short-lived local session handle, not expose passwords, provider keys, or long-lived raw tokens to web JavaScript.

## 6. Mobile UX work required before store submission

The existing mobile audit identifies gaps that should be treated as product work rather than hidden by the WebView:

- no complete bottom-navigation fallback;
- desktop-first shell grid;
- incomplete 320px and 375px behavior;
- missing safe-area inset handling;
- some shell buttons below the 44×44px target;
- incomplete focus restoration;
- landscape behavior not fully defined;
- offline and retry states not complete across all network-backed surfaces.

The mobile shell should provide:

- bottom navigation on phone widths;
- full-screen inspector sheets on phones;
- collapsible rail behavior on tablets;
- safe-area padding for notches and home indicators;
- 44×44px minimum interactive targets;
- predictable back navigation;
- loading, empty, error, offline, timeout, and retry states;
- reduced-motion behavior;
- long-string and Spanish translation testing.

See `docs/mobile-shell-audit.md` and `docs/browser-support-matrix.md` for the current baseline and target widths.

## 7. Offline and resilience policy

The first mobile release should be described as **online-first**, not fully offline.

The repository already has:

- `ConnectionMonitor` for online/degraded/offline state;
- `offline-aware-fetch.mjs` for stable network error codes and bounded read retries;
- client caching for selected responses.

These are useful foundations but do not yet provide a complete offline product. In particular, a production offline mode would also require:

- service-worker or native shell asset caching;
- an offline data model;
- an idempotent write queue;
- visible synchronization state;
- conflict resolution;
- explicit rules for sensitive writes;
- policies for weather, map, discovery, and astronomy data.

The first mobile release should show a branded offline screen with retry and should never imply that a write was saved when the server did not confirm it. Full offline capability is a separate project.

This follows the offline UX contract ratified in `docs/adr/ADR-001-telemetry-privacy-and-release-policy.md`.

## 8. Authentication and app-store considerations

### Authentication flow

The preferred production flow is:

1. initiate third-party authentication in the system browser where required;
2. return through a verified Universal Link, Android App Link, or carefully scoped custom scheme;
3. restore the application session without exposing provider tokens to arbitrary web JavaScript;
4. retain server-side authentication, authorization, rate limits, CSRF/origin protections, and account deletion behavior.

Google OAuth callback behavior must be tested on physical iOS and Android devices. If the app offers Google or another third-party sign-in option, confirm the current Apple requirement for an equivalent Sign in with Apple option before submission.

Review users must be provided where the app has login-gated functionality. Store-review credentials must be safe, limited, and never committed to the repository.

### Apple App Store

Plan for review of:

- minimum functionality beyond a repackaged website;
- account login and review access;
- Sign in with Apple requirements where applicable;
- location permission purpose strings;
- privacy manifest and App Privacy disclosures;
- Universal Links and associated domains;
- offline/server-error behavior;
- signing, TestFlight, and release metadata.

A remote-only WebView should be treated as a prototype because it carries a higher minimum-functionality risk. Native features can improve the product and its review posture, but they do not guarantee approval; Apple and Google make the final review decision.

### Google Play

Plan for:

- Android App Bundle signing;
- current target SDK requirements;
- Data Safety declarations;
- account deletion and privacy behavior;
- location and notification permission declarations;
- internal, closed, and production testing tracks;
- stable behavior when the hosted backend is unavailable.

The no-telemetry decision in ADR-001 simplifies disclosures, but account, location, trip, gear, provider, and device-token handling must still be accurately documented.

## 9. Delivery plan

### Phase 0 — Capacitor feasibility spike

**Expected effort:** 2–4 days

Create a development-only Capacitor project and test both architectures briefly:

1. remote staging URL, to validate shell capabilities and device permissions;
2. bundled staging frontend, to expose the real origin/session problem early.

Validate on at least one iPhone and one Android device:

- local login and logout;
- Google OAuth return flow;
- CSRF-protected reads and writes;
- session persistence and cache clearing;
- geolocation permission states;
- maps and external provider requests;
- file import and cancellation;
- share sheet and clipboard fallback;
- back button and deep-link routing;
- offline startup and retry;
- sleep/wake and network reconnection.

**Exit criteria:** the team has selected a secure mobile transport/authentication design and has not weakened server protections to make the wrapper work. If bundled cookie sessions fail on either platform, the team must either design the mobile session adapter or stop before store implementation; remote-URL mode is not an automatic production fallback.

### Phase 1 — Mobile web UX foundation

**Expected effort:** 1–3 weeks

Implement the mobile shell work before store packaging:

- phone bottom navigation;
- tablet inspector behavior;
- safe-area support;
- 44px touch targets;
- focus restoration;
- responsive layout at 320px, 375px, 768px, and landscape widths;
- loading, empty, error, offline, and retry states;
- mobile transport configuration and tests.

### Phase 2 — Native adapters

**Expected effort:** 1–3 weeks

Add only the native capabilities that have a clear product use case:

- location permission adapter;
- native share adapter;
- deep links;
- push notification registration and backend delivery;
- native file import;
- optional biometric re-entry.

Keep these behind small adapters at a documented seam. Do not spread platform checks through every panel and widget.

### Phase 3 — Store pilot

**Expected effort:** 1–3 weeks, depending on account and signing setup

Prepare:

- iOS signing and TestFlight distribution;
- Android signing and Play internal/closed testing;
- privacy manifest and store disclosure review;
- review accounts and instructions;
- screenshots and store copy;
- crash and update diagnostics with no sensitive data;
- staged rollout and rollback procedure.

## 10. Security requirements

The mobile shell is an untrusted client and must not receive server privileges. Release requirements include:

- no secrets bundled in the app;
- no database credentials or provider keys in native configuration;
- no raw passwords or long-lived provider tokens in Web Storage;
- secure native storage for any mobile-only session material;
- strict allowlisting for remote origins and deep-link routes;
- server-side authorization for every user-owned resource;
- unchanged CSRF/origin protections or a documented equivalent for the selected mobile transport;
- bounded file imports and upload sizes;
- redacted native and browser diagnostics;
- no arbitrary JavaScript execution from native code;
- dependency, plugin, and signing review;
- account deletion that also removes mobile device registrations and notification tokens if push is introduced.

The mobile app must not be treated as trusted merely because it is distributed through an app store.

## 11. Non-goals for the first release

The following are deliberately deferred:

- rewriting the interface in React Native or Flutter;
- bundling Express or MongoDB locally;
- storing production credentials on the device;
- full offline trip editing and synchronization;
- background location tracking;
- complex native navigation that duplicates the web shell;
- Linux or desktop packaging through Capacitor;
- silent remote code updates outside the platform release process;
- adding push notifications without a backend token lifecycle and privacy review.

## 12. Success criteria

The first mobile pilot is ready for store submission when:

- iOS and Android builds are reproducible and signed;
- the bundled frontend can authenticate against the hosted backend without weakening CSRF, CORS, origin, or session protections;
- local login, OAuth, logout, and account deletion work on physical devices;
- location, maps, imports, sharing, and deep links pass acceptance tests;
- phone and tablet layouts meet the documented responsive and accessibility baseline;
- offline/server-unavailable states are clear and do not claim unconfirmed writes were saved;
- selected native capabilities are genuinely useful in normal Trip Dialed workflows and are not present only to influence review;
- App Store and Play review access is documented;
- privacy declarations match actual data handling;
- the web application remains independently usable;
- a staged rollout and rollback plan exists.

## 13. Recommended next step

Start with a Capacitor feasibility spike, but test a **bundled frontend against staging** early rather than spending weeks on a remote WebView that may not be suitable for store submission.

The first implementation question is:

> Can the current Trip Dialed frontend be packaged locally and connect to the hosted backend with secure sessions, CSRF protection, OAuth callbacks, location, imports, and mobile-friendly navigation on both iOS and Android?

If yes, the project is an incremental mobile packaging and UX program. If not, the next decision is whether to deepen the browser transport/authentication seam or temporarily use a remote staging shell while that work is completed.

## References

- `docs/mobile-shell-audit.md` — current mobile layout, accessibility, and shell gaps
- `docs/browser-support-matrix.md` — supported mobile browser versions and target widths
- `docs/desktop-app-plan.md` — related hosted desktop wrapper strategy
- `js/api.service.mjs` — current same-origin API and CSRF transport
- `js/offline-aware-fetch.mjs` — current offline-aware request policy
- `src/services/ConnectionMonitor.mjs` — current connectivity observer
- `src/services/LocationCoordinator.mjs` — existing location coordination
- `src/panels/SetLocationPanel.mjs` — existing geolocation flow
- `src/views/TripMainView.html` — existing share and clipboard behavior
- `server/auth/auth.routes.mjs` — authentication and OAuth callback routes
- `server/auth/passport.mjs` — callback URL construction
- `server/csrf.js` — CSRF and origin policy
- `docs/adr/ADR-001-telemetry-privacy-and-release-policy.md` — no-telemetry policy and offline UX contract
- `AGENTS.md` — repository security, architecture, and source-of-truth rules

### External platform references

- [Capacitor Documentation](https://capacitorjs.com/docs)
- [Apple App Store Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
- [Apple Sign in with Apple guidance](https://developer.apple.com/sign-in-with-apple/)
- [Apple Universal Links](https://developer.apple.com/documentation/xcode/supporting-associated-domains)
- [Google Play Developer Policy Center](https://play.google.com/about/developer-content-policy/)
- [Android App Links](https://developer.android.com/training/app-links)
