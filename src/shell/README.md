# src/shell/ — Workspace Shell Foundation

> **Scope:** The structural foundation for the v2 workspace (`?shell=new` URL
> flag / `td_shell_v2` localStorage key). P1.1 + P1.2 ships the skeleton + chrome
> (topbar, footer, mode state machine); P1.3 extends it with rail content panels.
> Source of truth for the workspace architecture.

---

## What's in here

| File | Role |
| --- | --- |
| `registry.mjs`              | `ShellRegistry` class — keyed slot registry. `register(slotName, mountFn)` / `executeAll()`. **Throws on duplicate registration** (post-P1.2 closeout fix; was: silent overwrite). Also exposes `has()` + `unregister()` helpers for tests. |
| `InspectorSlot.mjs`        | `InspectorSlot` class — wraps `document.getElementById('shell-inspector')` with `open()` / `close()` / `setContent()` / `clear()`. Right-side detail panel. |
| `shellMode.mjs`             | `ShellMode` class — workspace mode state machine (`dashboard` / `designing` / `deployed`). Persists in URL `?mode=` (overrides) + `localStorage[td_shell_mode]` (last value). `onChange(cb)` for subscribers. Applies `--shell-mode-*` CSS class to `:root`. |
| `globalMountShell.mjs`      | Entry point. Reads the `?shell=new` URL flag + localStorage, suppresses `#setup-view`, calls `globalShellMode.init()` (paint mode CSS variable before mount), then `window.globalShellRegistry.executeAll()`. **Module-scope references only — no `import` statements** (the GAS include pipeline inlines this into a single `<script type="module">` block; module imports would resolve to text/html and trip the X-Content-Type-Options nosniff guard. See Known Gotcha below.) |
| `chrome/Shell.html`         | Outer grid scaffold: `#shell-topbar`, `#shell-rail`, `#shell-canvas`, `#shell-inspector`, `#shell-footer`. Grid-area placement + `var(--shell-mode-*)` overrides per mode. Houses the `<div>` slots the registry fills. |
| `chrome/Topbar.html`        | Styles for the topbar chrome (brand + mode badge + connection status dot). Consumes `var(--shell-chroma)` per mode. |
| `chrome/Footer.html`        | Styles for the footer chrome (mode pulse + build info). Mirrors topbar mode chip. |
| `chrome/ChromeMounts.mjs`   | Mount functions for topbar + footer. Auto-registers with `window.globalShellRegistry` at module init. **Also subscribes to `globalShellMode.onChange()`** so the chrome re-renders when mode flips via `set()`. |
| `shell.tests.js`            | 13 in-house groups (SimpleTester pattern, no jest/mocha deps). Covers ShellRegistry + InspectorSlot + shellMode + ChromeMounts + globalMountShell integration + the P1.2 static source guard (no ESM imports regression). |

---

## How it mounts — the wired path

```text
src/views/index-shell.html <body>
  └─ <?!= include('src/shell/registry.mjs'); ?>       ← sets window.globalShellRegistry
  └─ <?!= include('src/shell/shellMode.mjs'); ?>      ← sets window.globalShellMode
  └─ <?!= include('src/shell/chrome/ChromeMounts.mjs'); ?> ← auto-registers topbar + footer
  └─ <?!= include('src/shell/globalMountShell.mjs'); ?>    ← boots the shell
```

The include order matters. `globalShellMode.init()` must run **before** `executeAll()` so the `--shell-chroma` CSS variable is on `:root` for the first paint (otherwise the chrome cyan-flashes for one frame).

---

## Mode state machine

3 modes, persisted (URL > localStorage), observable, color-coded:

| Mode      | `--shell-chroma` | Use case                                       |
| --------- | ----------------- | ---------------------------------------------- |
| `dashboard` | `#2ecc71` (green)  | Trip-shipped read-only view                    |
| `designing` | `#06b6d4` (cyan)   | Author new / edit existing trip                |
| `deployed` | `#9b59b6` (purple) | Trip active + gear locked + journal enabled    |

Wire a subscriber to mode changes:

```js
window.globalShellMode.onChange((mode) => {
  // ...re-render or update non-chrome panels...
});
```

Switch programmatically:

```js
window.globalShellMode.set('designing');  // returns false + console.warn on invalid value
```

The current mode is also reflected in `<html data-shell-mode="...">` for CSS attribute selectors.

---

## Adding a new mount slot (dev recipe)

1. **HTML slot** — add a `<div id="shell-<slotname>" data-slot="<slotname>">` to `src/shell/chrome/Shell.html` in the appropriate grid area.
2. **Styles** — author `<style>` rules for `#shell-<slotname> > .<slot>-inner` in either a new `src/shell/chrome/<Slot>.html` file or by extending an existing chrome style file.
3. **Mount function** — create `src/shell/chrome/<Slot>Mounts.mjs` containing a `function globalMount<Slot>(container) { container.innerHTML = ... }` + auto-register via `window.globalShellRegistry.register('<slotname>', globalMount<Slot>)`.
4. **Include order** — add `<?!= include('src/shell/chrome/<Slot>Mounts.mjs') ?>` to `src/views/index-shell.html` **after** `registry.mjs` (so the registry exists) and **before** `globalMountShell.mjs` (so `executeAll()` finds it).
5. **Tests** — extend `src/shell/shell.tests.js` with a new group covering your mount: register-fires, render-fires, mode-change integration, registry unique-slot enforcement.

> **Don't `import` anything.** All cross-file references go via `window.<singleton>` because the browser resolves module imports relative to `public/index.html` → `/your-module.mjs` → `text/html` SPA fallback → blocked by nosniff. See "Known Gotcha" below.

---

## Known Gotcha — ESM `import` in this codebase

The GAS include pipeline inlines every `<?!= include('src/shell/whatever.mjs') ?>` directive into a single `<script type="module">` block in `public/index.html`. The browser then tries to resolve any literal `import './foo.mjs'` statement relative to `public/index.html`, which the local Express dev server doesn't serve → falls through to the HTML SPA fallback → blocked by `X-Content-Type-Options: nosniff`.

**Rule:** under `src/shell/`, never write `import './anything.mjs';`. Cross-file references go through `window.<singleton>` globals set by the include chain. The shell.tests.js static-source check `group 13` actively fails the build if a regression appears.

---

## Testing pattern

Module-level test infrastructure lives at the **bottom of the file** (mirrors `src/services/weather-providers.tests.js` and `scripts/audit-html-orphans.mjs`):

1. Read source via `fs.readFileSync(path.join(SHELL_DIR, ...))`.
2. Strip ESM (`stripEsm(src)` removes `import X from 'Y';` and `export ` keywords).
3. Concatenate sources in dependency order (registry → inspector → mode → chrome → mountShell).
4. Concatenate `;globalThis.<Name> = <Name>;` mirrors so the js-bare reads resolve.
5. Run inside `vm.runInContext(combined, sandbox)` with stubbed globals.
6. Per-group assertions via the in-house `SimpleTester` class (no jest/mocha).

To run, use `node src/shell/shell.tests.js` (added to the `npm test` chain in package.json).

---

## Forward pointers

- **Roadmap:** see `proposal/implementation_roadmap.md` for the full phase sequence (P0.1–P7.x).
- **P1.3 (next):** rail content panels mount into `#shell-rail` + interact with `#shell-canvas`. See the implementation roadmap for the file-by-file plan.
- **Mocks:** `proposal/active_trip_workspace_mockup.html` shows the intended visual layout.
- **Design tokens:** `src/utils/Theme.mjs` + `public/styles/theme.css` (P0.1–P0.3) emit the `--shell-chroma` / `--palette-*` / `--alpha-*` variables the shell consumes.
