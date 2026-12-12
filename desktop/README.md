# Trip Dialed Desktop

Locked-down Electron wrapper for the Trip Dialed web application (macOS +
Windows). It prefers the bundled local `public/index.html` (offline-from-scratch
when the web build is bundled) and falls back to the configured hosted origin
when no local bundle is present.

See [`docs/desktop-app-plan.md`](../docs/desktop-app-plan.md) for the full
architecture, security requirements, and phased delivery plan.

## Status

- **Phase 0 (feasibility spike): implemented** — locked-down window, navigation
  allowlist, permission policy, error/retry page, crash handling.
- **Phase 1 (production shell): partially scaffolded** — packaging config
  (`electron-builder`), unit tests, CI workflow. Missing before release:
  real icons, staging CSP inventory, real origin baked in.
- **Phase 2 (signing, updates, release ops): deferred** — requires Apple
  Developer + Windows code-signing accounts/certs.

## Prerequisites

- Node ≥ 22.12 (matches the repo root `engines` requirement)
- macOS for macOS builds; Windows builds are best done on a `windows-latest`
  CI runner

## Install

```bash
cd desktop
npm install
```

The desktop module keeps its **own `package.json`** so Electron and packaging
tooling never enter the web app's dependency tree, `npm audit`, or `check:all`.

## Run

```bash
npm start
```

By default the shell loads `DEFAULT_ORIGIN` in `config.js`. Override for
development/staging (development mode additionally allows `localhost`
loopback navigation for local dev servers):

```bash
TD_DESKTOP_MODE=development TD_DESKTOP_ORIGIN=http://localhost:5173 npm start
```

> **Before packaging a release**, set `DEFAULT_ORIGIN` (or the
> `TD_DESKTOP_ORIGIN` build-time override) to the real production HTTPS
> origin. Production builds must carry the immutable approved origin.

## Test

```bash
npm test
```

Pure-logic tests (no Electron binary required): navigation URL policy +
permission policy. They run in CI on any OS.

## App icon

The desktop icon is generated from the web app's brand source:

- source: `../assets/icon.svg` (the same SVG that feeds the web favicons)
- rendered to `build/icon.png` (1024×1024, RGBA) with the repo's cairosvg
  tooling (`.venv/`):

```bash
mkdir -p build
../../.venv/bin/python3 -c "import cairosvg; cairosvg.svg2png(url='../assets/icon.svg', write_to='build/icon.png', output_width=1024, output_height=1024)"
```

electron-builder auto-converts `build/icon.png` to `icon.icns` (macOS) and
`icon.ico` (Windows) during packaging; the macOS bundle was verified to carry
`icon.icns` in `Contents/Resources` with `CFBundleIconFile` set.

## Package (unsigned dev artifacts)

```bash
npm run package:dir   # unpacked app, fastest
npm run package       # dmg/zip (macOS) or nsis (Windows)
```

Signing/notarization is **not** wired in — a release must not ship from
unsigned artifacts (see plan §6 Phase 2).

## Build the DMG (one command)

```bash
npm run dmg
```

The helper (`scripts/build-dmg.sh`, same pattern as `mobile`'s `apk` script)
checks the prerequisites (macOS, Node ≥ 22.12, installed `electron-builder`),
runs `electron-builder --mac dmg`, then prints the artifact path plus an
`hdiutil` integrity check:

```text
✅ DMG ready:
   /…/desktop/release/Trip Dialed-0.1.0-arm64.dmg
   size:    114M
   checksum: valid
```

Artifacts land in `desktop/release/` (gitignored). The shell loads the
production origin from `config.js` (`DEFAULT_ORIGIN`) — set it before
packaging a release.

## Signing & notarization (Phase 2)

`npm run dmg` produces an **unsigned** dev DMG (Gatekeeper will warn). For a
DMG that opens without warnings, run the signed + notarized build:

```bash
npm run dmg:release
```

The release script (Phase 2) fails fast with a helpful message if either
prerequisite below is missing, and verifies the result with `spctl` +
`xcrun stapler validate` before reporting success. It uses:

- the hardened runtime + Electron entitlements (`build/entitlements.mac.plist`,
  already wired into `package.json` → `mac`);
- `electron-builder`'s built-in notarization (`mac.notarize`).

### 1. Developer ID Application certificate (required)

This requires an Apple Developer Program membership (you already have one —
an Apple Development certificate exists in your keychain).

1. **Generate a CSR:** Keychain Access → Certificate Assistant → *Request a
   Certificate From a Certificate Authority* → save to disk (your Apple ID
   email + name).
2. **Create the certificate:** [developer.apple.com/account/resources/certificates](https://developer.apple.com/account/resources/certificates)
   → **+** → *Developer ID Application* → upload the CSR → download the `.cer`.
3. **Install it:** double-click the `.cer` (imports into the login keychain).

Verify:

```bash
security find-identity -v -p codesigning
# 1) HASH "Developer ID Application: … (TEAMID)"    ← this line must appear
```

### 2. Notarization credentials (one of three)

Set **one** of these (never commit them; see CI note below):

- **Recommended — App Store Connect API key:**
  [appstoreconnect.apple.com](https://appstoreconnect.apple.com) → Users and
  Access → Integrations → API Keys → **+** (download the `.p8` once).
  `APPLE_API_KEY` must be the **absolute path to the `.p8` file** (that's what
  `notarytool --key` expects):

  ```bash
  export APPLE_API_KEY="$HOME/Downloads/AuthKey_XXXXXXXXXX.p8"   # .p8 file PATH
  export APPLE_API_KEY_ID="XXXXXXXXXX"
  export APPLE_API_ISSUER="<issuer-id from the API key page>"
  export APPLE_TEAM_ID="05695751P"
  ```

- **Apple ID + app-specific password:**
  [appleid.apple.com](https://appleid.apple.com) → Sign-In & Security →
  App-Specific Passwords → generate one for electron-builder. Then:

  ```bash
  export APPLE_ID="<your apple id email>"
  export APPLE_APP_SPECIFIC_PASSWORD="<generated password>"
  export APPLE_TEAM_ID="05695751P"
  ```

- **Keychain profile** (`APPLE_KEYCHAIN` + `APPLE_KEYCHAIN_PROFILE`, e.g. from
  `xcrun notarytool store-credentials`).

Then run `npm run dmg:release`. Notarization takes a few minutes; the script
only reports success after Gatekeeper acceptance and a stapled DMG ticket.

### CI

`.github/workflows/desktop.yml` includes a **release** job (macOS, runs only on
tag pushes) that signs + notarizes using GitHub secrets. Enable it by adding
repo secrets:

- `CSC_LINK` — **base64 of the `.p12`** exported from Keychain Access with the
  Developer ID key, plus `CSC_KEY_PASSWORD`;
- one notarization credential set: `APPLE_API_KEY` (**base64 of the `.p8`** —
  the workflow decodes it to a temp file and passes the path to
  electron-builder, since `notarytool` needs a file path), `APPLE_API_KEY_ID`,
  `APPLE_API_ISSUER`, and `APPLE_TEAM_ID`.

The job stays skipped until `CSC_LINK` exists.

## Security posture (summary)

- `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`
- Navigation restricted to the approved origin + Google auth + dev loopback
- External links → OS browser only after policy validation
- Deny-by-default permission handler; geolocation/notifications/clipboard
  allowed only on the approved origin
- Minimal preload `contextBridge` API (`window.tripdialedDesktop`), no
  general Node or filesystem access
- Optional desktop-session CSP behind `TD_DESKTOP_CSP=1` until the staging
  CSP inventory lands (the web app still ships legacy inline scripts and
  loads Leaflet from unpkg)
- No secrets, credentials, or API keys anywhere in this module

## Smoke check

```bash
npx electron . --smoke
```

Loads the configured origin, prints `{"ok":true,"title":...}`, exits.
Useful for CI sanity checks against a reachable origin.
