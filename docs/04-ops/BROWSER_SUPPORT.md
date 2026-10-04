# Browser Support Matrix — Trip Dialed

**Date:** August 3, 2026  
**Version:** 1.0  
**Owner:** Platform/Infrastructure

---

## Supported browsers

Trip Dialed targets modern evergreen browsers. The policy is the **latest two stable releases** of each major engine, plus reasonable legacy floors for features the app depends on (CSS Grid, Custom Properties, `backdrop-filter`, `:focus-visible`, WOFF2 variable fonts).

| Browser | Minimum Version | Notes |
|---|---|---|
| **Chrome** (Windows, macOS, Linux) | 90+ | Primary development browser |
| **Edge** (Windows, macOS) | 90+ | Chromium engine — parity with Chrome |
| **Firefox** (Windows, macOS, Linux) | 90+ | Secondary engine for cross-engine testing |
| **Safari** (macOS) | 15+ | Requires `-webkit-backdrop-filter` prefix |
| **Safari iOS** (iPhone, iPad) | 15+ | Primary mobile target; safe-area inset support from 15+ |
| **Android Chrome** | 90+ | Primary Android target |

### Current browserslist configuration

From `.browserslistrc`:

```
last 2 versions
> 1%
not dead
Chrome >= 90
Firefox >= 90
Safari >= 15
iOS >= 15
Edge >= 90
```

### Unsupported environments

| Environment | Policy |
|---|---|
| **Internet Explorer** (any version) | Not supported. No polyfills provided. |
| **Embedded/webview browsers** (in-app browsers, Facebook, Instagram, etc.) | Not officially supported. Users should open in their system browser. The app should detect non-standard environments and show a gentle fallback message. |
| **Opera, Samsung Internet, UC Browser** | Not explicitly tested. May work if they meet the minimum engine version. |
| **Older Safari (< 15)** | Not supported. `:has()` selector and some CSS features won't work. |

---

## Viewport and breakpoint targets

| Breakpoint | Width | Target |
|---|---|---|
| Phone (small) | 320px | Narrowest supported phone |
| Phone (standard) | 375px | iPhone SE / common Android |
| Tablet portrait | 768px | iPad mini / small tablet |
| Tablet landscape / small laptop | 1024px | iPad / small laptop |
| Desktop | 1440px | Standard desktop monitor |
| Wide desktop | 1920px+ | Full HD and above |

### Responsive behavior by width

| Width | Shell Layout | Inspector | Rail |
|---|---|---|---|
| ≤ 480px | Full-screen inspector, canvas hidden when inspector open | 100vw slide-over | Bottom tab bar (future) |
| 481px–768px | Rail + canvas or full inspector | 100vw slide-over | Collapsible 56px |
| 769px–1024px | Rail + canvas + slide-over inspector | min(480px, 92vw) | Always visible 56px |
| 1025px+ | Rail + canvas + side inspector | 480px | Always visible 56px |

---

## Fallback and detection

### Browser-feature detection

The app should detect critical CSS/JS features at boot and show a helpful message if the browser doesn't support them. Critical features:

- CSS Grid (`display: grid`)
- CSS Custom Properties (`var(--accent)`)
- `backdrop-filter` (with `-webkit-` prefix)
- `IntersectionObserver`
- `AbortController`

### Unsupported-browser message

When critical features are missing, show a non-blocking banner:

> "Trip Dialed works best in a modern browser like Chrome, Firefox, Edge, or Safari 15+. [Learn more]"

### WebView / embedded browser detection

Detect via `navigator.userAgent` for known embedded browser patterns (FBAN, FBAV, Instagram, etc.) and show:

> "Open in your system browser for the best experience. [Open in browser]"

---

## Exception process

Every browser-support exception must be:

1. **Documented** with the specific browser + version
2. **Owned** by a named engineer
3. **Time-bound** with a review/expiry date
4. **Measured** — what percentage of users does this affect?

Example:

```
Exception: Firefox < 90 — backdrop-filter fallback
Owner: @platform
Expiry: 2027-01-01
Impact: < 0.5% of traffic
Fallback: Solid background-color instead of glass effect
```
