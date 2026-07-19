# ProfilePanel — Migration Companion (current → data-driven design)

> `src/panels/ProfilePanel.mjs` as it exists today and how an AI agent should
> migrate it to the shared preload-store model so it reads real, warmed data
> instead of re-reading identity caches at mount time.

## 1. What the panel is

`ProfilePanel` is an **inspector-slot adapter** — it renders into the
**right-side inspector drawer** (`#shell-inspector`, a fixed 420px column in the
shell grid that slides in/out via the `inspector-open` CSS class on
`globalRightInspector` / `InspectorSlot`). It is NOT an always-visible column; the
drawer is hidden until a panel mounts and closes via the ✕ / rail trigger.
The panel renders the signed-in user's profile: name, avatar initial, tier
badges (PRO / DEV), bio snippet, and experience level. It exists in two modes:

- **Condensed** (`.sheet-condensed`): header (👤 User Profile + subtitle),
  avatar + name + email + tier/level row, optional bio snippet, and an
  "Open Profile Settings" CTA.
- **Full-only** (`.sheet-full-only`): expanded stats grid (initial / tier /
  experience / avatar) + detail rows (Display Name, Email, Experience Level,
  Tier, Avatar) + full bio. This block is hidden in condensed/drawer mode.

The CTA calls `window.globalOpenProfileModal()` (opens the full edit modal).
**Drawer framing mirror:** like `FavouritesPanel`, this panel is a transient
inspector surface — it has no persistent column. The current `.mjs` emits
`.sheet-condensed` / `.sheet-full-only` blocks but (see §4) is **missing the
`.rail-sheet` wrapper and fullscreen toggle**, so the full-only block is never
shown and there is no real condense→fullscreen switch.

> **Future surface note:** `proposal/user_profile_mockup.html` is a *standalone*
> ProfileView with rich sections (Account, Subscription, Connected Services,
> Danger Zone, avatar hero, tier badge). That view has **no real code behind it
> today** — only this panel exists. 
> **Step 7** plans a standalone `ProfileView`. This panel's HTML builder MUST be
> reusable by that future view (the two must stay in sync on identity shape +
> avatar/tier rendering), and both must read the same warmed `appDataStore`.

## 2. Current data source (the part that changes)

`_readProfile()` (lines 27–83) is the **only** data entry point. It resolves
identity from the **same canonical sources as `ChromeMounts.mjs#_resolveUserIdentity`**:

1. **Priority 1 — `window.__userIdentity`** (canonical auth cache; line 43).
2. **Priority 2 — `window.currentUser`** (line 45).
3. **Tier / dev overrides** — `window.globalGetUserTier() === 'pro'`
   (line 59) and `window.globalIsUserDeveloper()` (line 62).
4. **Priority 3 — `localStorage['td_user_profile']`** (line 68) — carries
   `name` / `bio` / `level` / `email` fallback written by the profile modal.

All reads are defensive (`try/catch`, never throws). The resolved shape is:

```
{
  displayName: string,   // default 'Guest'
  initial: string,       // default '?'
  avatarUrl: string,     // '' when none
  isPro: boolean,
  isDeveloper: boolean,
  email: string,
  bio: string,
  level: string          // default 'Beginner'
}
```

Helpers used by the builder: `_esc(s)` (16) for HTML-escaping. Tier label/color
computed inline in `_buildHtml` (87–88): PRO→cyan `#06b6d4`, DEV→purple
`#a78bfa`, Basic→gray `#94a3b8`. Bio truncated to 120 chars in condensed view
(line 117).

## 3. Mount contract (keep as-is)

Exposed on `window.ProfilePanel` (line 200):

```
{
  mount(slotEl, props),     // sets slotEl.innerHTML = _buildHtml(props), wires CTA
  unmount(),                // no-op (layout lives on inner wrapper, torn down with innerHTML)
  refresh(slotEl, props),   // === mount
  getContent(props)         // returns the HTML string (for globalShowPanel('profile'))
}
```

All inline styles are intentional (no external stylesheet for this panel). The
`.sheet-condensed` / `.sheet-full-only` wrappers live **inside** the single
returned root of `_buildHtml`, so `InspectorSlot.unmountCurrent()` resets
innerHTML cleanly with no style leak to sibling panels.

## 4. UI/UX specification (from the mockups — MUST be preserved)

The mockups define the intended look & feel. **Gap alert:** the current
`ProfilePanel.mjs` hardcodes raw inline styles (e.g. `rgba(255,255,255,.06)`,
explicit `padding:16px 20px`) and has **no hover/focus states, no `.rail-sheet`
chrome, no avatar hero, and no design tokens**. The migration must bring the
panel in line with the mockup's design system, not just rewire the data.

### 4.1 Design tokens (use these, not raw rgba)
From `proposal/dashboard_mockup.html` `:root` / token set:
- Surfaces: `var(--border)`, `var(--text-primary)`, `var(--text-secondary)`,
  `var(--text-tertiary)`, `var(--success)`, `var(--accent)`, `var(--accent-purple)`,
  `var(--bg-dark)`, `var(--radius-xl)`.
- The panel must reference these tokens instead of copying literal colors, so it
  follows the app theme (and any future light/dark adaptation) automatically.

### 4.2 Avatar + tier badge spec (`.up-avatar-lg` / `.up-tier-badge`)
Mockup `dashboard_mockup.html:871-873` + `user_profile_mockup.html:159-163` +
`panels_overview_mockup.html:371-376`:
- Avatar: `width: 76px; height: 76px` (dashboard) / `84px` (profile view);
  `border-radius: 50%`; gradient `linear-gradient(135deg, #06b6d4, #a78bfa)`;
  font `Outfit` weight 850 size 27–30px; `color:#fff`; `box-shadow: 0 8px 24px
  rgba(0,0,0,0.40)`; `border: 3px solid rgba(255,255,255,0.15)`.
  **Current .mjs deviation:** uses 48px avatar + cyan/purple *soft* gradient
  (rgba .25/.15) — the mockup uses a *saturated* gradient and larger size.
- Tier badge (`.up-tier-badge`): `position:absolute; bottom:-4px; right:-8px;
  font-size:9px; font-weight:900; letter-spacing:0.6px; text-transform:uppercase;
  padding:4px 8px; border-radius:99px; box-shadow:0 4px 12px rgba(0,0,0,0.50);
  border:2px solid var(--bg-dark);`. Variants:
  - `.pro` → `linear-gradient(135deg,#f1c40f,#e67e22); color:#1a1a1a;`
    (mockups add `⭐ PRO`).
  - `.dev` → `linear-gradient(135deg,#9b59b6,#6c5ce7); color:#fff;` (panels_overview:375).
  - `.basic` → `rgba(255,255,255,0.10); color:var(--text-secondary); border:1px solid rgba(255,255,255,0.15);` (panels_overview:376).
  **Current .mjs deviation:** renders PRO/DEV as tiny inline corner pills with
  solid `#06b6d4`/`#a78bfa` bg + `border-radius:999px`, no `⭐`, no `.dev` class,
  no `var(--bg-dark)` ring. Align to the mockup badge variants.

### 4.3 Hero / name / handle spec (`.up-hero` / `.up-name` / `.up-handle`)
Mockup `dashboard_mockup.html:869` + lines 4377–4391:
- `.up-hero`: `display:flex; align-items:center; gap:20px; padding:20px;
  background:linear-gradient(135deg, rgba(6,182,212,0.10), rgba(167,139,250,0.06));
  border:1px solid rgba(6,182,212,0.25); border-radius:16px;`.
- `.up-name`: `Outfit` weight 850 size 22px; `color:var(--text-primary)`.
- `.up-handle`: `font-size:12px; color:var(--text-secondary); margin-top:4px;`
  (mockup form: `@handle · email · 📍 location`).
- **Current .mjs gap:** no `.up-hero` card, no handle line, name is plain 14px
  weight 800 `#f8fafc` (hardcoded). Bring in the hero card + handle.

### 4.4 Section / field spec (`.up-section` / `.up-field`)
Mockup `dashboard_mockup.html:883-890`:
- `.up-section`: `background:rgba(15,23,42,0.4); border:1px solid
  rgba(255,255,255,0.06); border-radius:14px; padding:16px;`
- `.up-field`: `display:flex; justify-content:space-between; align-items:center;
  padding:8px 0; border-top:1px solid rgba(255,255,255,0.04); font-size:12px;`
- `.up-field .label { color:var(--text-secondary); }` `.up-field .value {
  color:var(--text-primary); font-weight:600; }`
- **Current .mjs:** detail rows use inline `padding:6px 0; border-bottom` —
  align to `.up-field` and wrap in `.up-section`.

### 4.5 Drawer chrome (`.rail-sheet`) — currently absent in the panel
Mockup `dashboard_mockup.html:640-675` (same system as FavouritesPanel §4.3):
the inspector drawer uses a `.rail-sheet` wrapper with:
- Head: `.rail-sheet-head` (padding 16px 20px; `border-bottom:1px solid var(--border)`),
  title `.h` (Outfit 800 16px) + `.sub` (11px `var(--text-secondary)`).
- Close button: `.rail-sheet-close` (30px, `border-radius:8px`, secondary text,
  `aria-label`).
- Fullscreen toggle: `.rail-sheet-full` (uppercase 10px 800 label, icon rotates
  on `.rail-sheet.fullscreen`, `aria-label="Toggle full screen"`).
- **Condensed vs fullscreen switching:**
  - `.sheet-full-only { display:none; }` by default.
  - `.rail-sheet.fullscreen .sheet-condensed { display:none; }`
  - `.rail-sheet.fullscreen .sheet-full-only { display:block; }`
- The current `.mjs` already emits `.sheet-condensed` / `.sheet-full-only`
  blocks but **without the `.rail-sheet` wrapper or the fullscreen toggle
  button**, so the full-only block is never shown and there is no expand control.
  Migration should wrap the body in `.rail-sheet` and add the `.rail-sheet-full`
  toggle so the condensed→fullscreen UX from the mockup actually works. The
  `id="sheet-profile"` sheet in `dashboard_mockup.html:4366-4460` is the reference
  for the full chrome (head + body + hero + condensed sections + full-only
  sections + danger zone).

### 4.6 Buttons (`.btn` / `.qa-btn`)
Mockup `dashboard_mockup.html:911` + `user_profile_mockup.html:170-171`:
- `.btn`: `background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.08);
  color:var(--text-primary); border-radius:10px; padding:9px 14px; font-size:11px;
  font-weight:700; letter-spacing:0.4px; text-transform:uppercase; cursor:pointer;
  display:inline-flex; align-items:center; gap:6px;`
- Hover (currently MISSING in .mjs): `.qa-btn:hover { color:var(--text-primary);
  border-color:rgba(255,255,255,0.18); }`.
- The current CTA `#profile-panel-open-full` uses a cyan tinted inline button —
  keep its `globalOpenProfileModal` behavior but prefer the shared `.btn` style
  and add a hover state.

### 4.7 Standalone ProfileView (UX reference, separate surface)
`proposal/user_profile_mockup.html` + `proposal/panels_overview_mockup.html:1250-`
show the **full ProfileView** (not the drawer): avatar hero, `.up-stats`
grid (Trips / Gear items / Distance / Member), Account + Subscription
`.up-section`s, `.up-connected-grid` (Connected Services), and `.up-danger`
(Export / Delete). This is the destination of the future Step-7 `ProfileView`.
The migration of `ProfilePanel.mjs` should NOT rebuild this — it is a separate
surface — but the panel's avatar/tier/name rendering and the identity shape
(`_readProfile` output) MUST be shared with it (reuse `_buildHtml` / a shared
profile builder so the two never diverge).

### 4.8 Accessibility (from AGENTS.md §3/§6)
- Avatar is decorative — mark `aria-hidden="true"` on the avatar element (mockups
  do this; current .mjs omits it). Do NOT put a text alternative on the initial.
- Tier badge carries meaning — give it `aria-label="Pro tier"` / `"Dev tier"`
  (mockup pattern; current .mjs has no label).
- Close / fullscreen-toggle buttons need `aria-label` (mockup pattern).
- Drawer open/close driven by `inspector-open` class on `globalRightInspector` —
  ensure focus moves into the drawer on open and returns to the rail trigger on
  close.
- Target sizing: 44×44px minimum hit area (mockup `.rail-sheet-close`/`full` are
  30px → must be padded/up-sized to meet WCAG 2.5.5; avatar + CTA already
  satisfy).
- Use `role="dialog"` + `aria-label="User Profile"` on the `.rail-sheet` (mockup
  pattern at `dashboard_mockup.html:4366`).

## 5. Migration to the data-driven design

Goal: consume the warmed `appDataStore`
Step 1) instead of reading `__userIdentity` / `currentUser` / `localStorage`
at mount time.

### 5.1 Replace the data read
- Delete the `window.__userIdentity` / `window.currentUser` / `localStorage`
  resolution logic in `_readProfile()`.
- New `_readProfile()` returns `window.appDataStore.getProfile()`.
  Keep the same defensive shape (object above; safe defaults on miss).
- The store must resolve the **identical** sources during `preloadAppData()`
  — `window.__userIdentity` → `window.currentUser` → `globalGetUserTier()` /
  `globalIsUserDeveloper()` → `localStorage['td_user_profile']` (the exact
  Priority 1→3 chain from lines 43–80). The panel no longer owns that resolution.

### 5.2 Keep everything else identical
- Markup builder `_buildHtml(props)` (85) — **unchanged** aside from the §4 UI/UX
  alignment (which is styling/markup polish, not data wiring). It renders purely
  from the resolved profile object; swapping the source is invisible.
- Event wiring — the `#profile-panel-open-full` CTA → `window.globalOpenProfileModal()`
  (180–189) — **unchanged**.
- `.sheet-condensed` / `.sheet-full-only` split, `mount` / `unmount` / `refresh` /
  `getContent` contract — **unchanged**.

### 5.3 Refresh wiring
- When the store's profile changes (user edits name / bio / level / avatar in the
  modal), the store's `subscribe()` should call the panel's `refresh()` if it is
  the currently mounted inspector panel. No per-mount re-read.

### 5.4 What NOT to do
- Do NOT move the inline styles into an external sheet (panel is intentionally
  self-contained; matches the other inspector panels). Style polish in §4 should
  stay inline or via the shared `.rail-sheet` / `.up-*` classes that ship in the
  shell chrome.
- Do NOT synthesize identity (no fake name / tier / bio). The store carries the
  real resolved profile from the canonical sources — never invent values.
- Do NOT add `import` statements — GAS include-pipeline gotcha (the file is
  inlined, not bundled). Access the store via `window.appDataStore`.
- Do NOT build the standalone `ProfileView` here — Step 7 is a separate surface;
  only ensure this panel's builder is reusable by it.

## 6. Acceptance for the migration

- [ ] `_readProfile()` reads from `window.appDataStore.getProfile()`, no
      `__userIdentity` / `currentUser` / `localStorage` fallback in the panel.
- [ ] `preloadAppData()` in `appDataStore` resolves the profile ONCE from the
      same Priority 1→3 identity chain (lines 43–80).
- [ ] Mockup UI/UX preserved: design tokens used (not raw rgba), avatar size/
      gradient + `.up-tier-badge` variants (pro/dev/basic) aligned, `.up-hero`
      card present, `.up-field`/`.up-section` used, `.btn` hover state added,
      drawer wrapped in `.rail-sheet` with working fullscreen toggle +
      `.sheet-condensed`/`.sheet-full-only` switch.
- [ ] Rendered markup byte-for-byte equivalent for the same input data (identity
      shape unchanged).
- [ ] CTA → `globalOpenProfileModal` + close + fullscreen toggle still work.
- [ ] `panel-content.tests.js` (ProfilePanel) still passes; add a store-backed
      test asserting the panel renders from `appDataStore.getProfile()`.
- [ ] Avatar marked `aria-hidden`, tier badge has `aria-label`, drawer has
      `role="dialog"` + `aria-label`, 44px targets met.

## 7. Cross-references
- Identity sources (must match exactly): `window.__userIdentity` →
  `window.currentUser` → `window.globalGetUserTier()` / `window.globalIsUserDeveloper()`
  → `localStorage['td_user_profile']` (resolved in `ProfilePanel.mjs:43-80`;
  mirrored by `ChromeMounts.mjs#_resolveUserIdentity`).
- Store: `src/stores/appDataStore.mjs`,
  exposing `getProfile()`.
- Planned standalone ProfileView:  Step 7
  (must reuse this panel's profile builder; currently only `user_profile_mockup.html`
  exists as the visual source).
- Sibling panels following the same adapter pattern: `GearClosetPanel.mjs`,
  `GearOptimizerPanel.mjs`, `CelestialOutlookPanel.mjs`, `PreferencesPanel.mjs`,
  `CrewPanel.mjs`, `FavouritesPanel.mjs`, `ProfilePanel.mjs`, `LunarForecastPanel.mjs`,
  `WidgetPanel.mjs`, `MapPanel.mjs`, `SkytimePanel.mjs`, `StatsPanel.mjs`,
  `DiscoveryPanel.mjs`, `HistoryPanel.mjs`, `SetLocationPanel.mjs`.
- Mockup reference: `proposal/user_profile_mockup.html` (standalone ProfileView +
  `.up-*` tokens), `proposal/dashboard_mockup.html` (`.rail-sheet` chrome +
  `#sheet-profile` drawer at lines 4366–4460 + `.up-hero`/`.btn` tokens),
  `proposal/panels_overview_mockup.html` (`.up-tier-badge.dev`/`.basic` variants +
  profile panel block at 1250–).
