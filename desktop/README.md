# Trip Dialed Desktop

Locked-down Electron wrapper for the hosted Trip Dialed web application
(macOS + Windows). This is an **online desktop shell** — the hosted web app
remains the source of truth for behavior, data, authentication, and releases.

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
