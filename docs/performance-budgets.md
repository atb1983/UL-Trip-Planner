# Performance Budgets — Trip Dialed

**Date:** August 3, 2026  
**Version:** 1.0  
**Owner:** Platform/Frontend

---

## 1. Proposed budgets

These are **proposed starting budgets** to be ratified against measured production baselines. Until measured, they serve as a ceiling that changes must not exceed without explicit review.

### Asset size budgets (compressed/gzip)

| Asset | Budget | Rationale |
|---|---|---|
| **Initial HTML** | ≤ 250 KB | Includes inlined CSS/JS from GAS include pipeline |
| **First-party JavaScript** (total) | ≤ 500 KB | All app JS across initial + lazy-loaded bundles |
| **First-party CSS** (total) | ≤ 200 KB | All CSS partials composed into Styles.html |
| **Fonts** (WOFF2) | ≤ 100 KB | Inter + Outfit variable fonts |
| **Images** (hero / inline) | ≤ 50 KB each | SVG preferred for icons; WebP for photos |

### Performance metrics (mobile baseline: 375px, 4G throttled)

| Metric | Target | Notes |
|---|---|---|
| **LCP** (Largest Contentful Paint) | ≤ 2.5s | Dashboard first meaningful paint |
| **FCP** (First Contentful Paint) | ≤ 1.8s | Shell visible |
| **TTI** (Time to Interactive) | ≤ 3.5s | Dashboard responsive |
| **First usable dashboard render** | ≤ 3s | User can interact with widgets |
| **Boot-blocking long task** | ≤ 200ms | No single task blocks the main thread for > 200ms |
| **CLS** (Cumulative Layout Shift) | ≤ 0.1 | No visible layout jumps during load |
| **Uncaught boot errors** | 0 | No red console errors on clean boot |

### Runtime budgets

| Metric | Budget |
|---|---|
| **Dashboard memory** (heap) | ≤ 50 MB |
| **Panel open time** (after registration) | ≤ 300ms |
| **RPC response time** (p95) | ≤ 500ms |
| **Mongo query time** (p95) | ≤ 200ms |

---

## 2. Current known performance characteristics

### What's working

| Feature | Status |
|---|---|
| RPC batching / deduplication | ✅ `cached-rpc.mjs` deduplicates in-flight requests |
| TTL-based cache | ✅ `app-cache.mjs` with versioned keys |
| RPC abort timeout | ✅ 60s timeout in `api.service.mjs` |
| Fixed shell layout (no layout shift) | ✅ CSS Grid with fixed rows/columns |
| WOFF2 variable fonts | ✅ Inter + Outfit loaded as variable fonts |
| Lazy panel registration | ✅ `registerIfReady` pattern avoids boot-blocking |

### Known concerns

| Concern | Impact |
|---|---|
| Large inlined CSS (Styles.html ~9,200 lines) | Slows initial parse; could be split into critical/non-critical |
| All panels register at boot | Memory pressure; could lazy-load rarely-used panels |
| No code splitting | All JS is inlined or loaded as a single module |
| No asset compression measurement | No CI step measures gzip/brotli sizes |
| No performance CI gate | No Lighthouse or Web Vitals check in CI |

---

## 3. Enforcement strategy

### Phase 1 — Measure (now)

- Add `scripts/measure-bundle-sizes.mjs` — measures compressed sizes of key assets
- Run Lighthouse CI on critical flows (dashboard load, panel open)
- Record baselines before enforcing budgets

### Phase 2 — Warn (short term)

- CI reports bundle sizes and Lighthouse scores as non-blocking warnings
- PRs that increase sizes by > 10% get a visible comment

### Phase 3 — Enforce (medium term)

- CI blocks PRs that exceed ratified budgets
- Exceptions require explicit review and documented justification

---

## 4. Optimization strategies (when budgets are exceeded)

| Problem | Strategy |
|---|---|
| CSS too large | Split critical/non-critical CSS; inline critical, defer rest |
| JS too large | Code-split panels/widgets; lazy-load non-critical modules |
| Slow dashboard LCP | Defer non-critical RPC calls; show skeleton UI immediately |
| Boot-blocking tasks | Move heavy work to `requestIdleCallback` or Web Workers |
| Large fonts | Subset to Latin + common symbols; use `unicode-range` |

---

## 5. Exception process

Every performance budget exception must be:

1. **Documented** with the specific metric and budget exceeded
2. **Owned** by a named engineer
3. **Time-bound** with a review/expiry date
4. **Measured** — current value vs. budget vs. target
5. **Justified** — why the budget can't be met now

Example:

```
Exception: Initial CSS budget exceeded (320 KB vs. 200 KB target)
Owner: @styles
Expiry: 2027-01-01
Current: 320 KB compressed
Target: 200 KB compressed
Justification: GAS include pipeline inlines all CSS; splitting requires
              build-pipeline changes. Tracked in PR-R3.7 migration.
Mitigation: CSS is cacheable; repeat visits are fast.
```
