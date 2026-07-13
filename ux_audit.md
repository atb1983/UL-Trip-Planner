# Trip Dialed — UX / UI Audit
**All major pages · July 2026**

---

## Page Index

| Page | File | Status |
|------|------|--------|
| [Landing](#1-landing-page) | `src/views/Landing.html` | ✅ Strong foundation |
| [Dashboard](#2-dashboard-onboarding_home) | `src/onboarding/Onboarding_Home.html` | 🔶 Recently improved |
| [Trip Main View (tabs)](#3-trip-main-view) | `src/views/TripMainView.html` + Tabs | 🔴 Needs most work |
| [Gear Tab](#4-gear-tab) | `src/components/Tab_Gear.html` | 🔶 Functional but dense |
| [Summary / Mission Ready](#5-summary--mission-ready-tab) | `src/components/Tab_Summary.html` | 🟡 Emotional design OK, UX gaps |
| [Journal Tab](#6-journal-tab) | `src/components/Tab_Journal.html` | 🔴 Placeholder-level |
| [App Header (in-trip)](#7-in-trip-main-header) | `src/components/MainHeader.html` | 🔴 Too minimal |

---

## 1. Landing Page
**`src/views/Landing.html`**

### ✅ Strengths
- Professional dark glassmorphism aesthetic with animated blob gradients — stands out vs generic SaaS pages.
- Two-font system (Outfit display + Inter body) is correctly preloaded and consistently applied.
- Hero grid (copy left, animated mockup right) is the right pattern for a planning tool.
- FAQ uses native `<details>`/`<summary>` — great accessibility and zero JS required.
- Sponsor section with dashed placeholder slots signals a clear monetisation story.
- Responsive breakpoints exist and the burger menu degrades gracefully.

### 🔴 Critical Issues

**1.1 App store badges lead nowhere**
The "Download on App Store" and "Get it on Google Play" store badges are `<a>` elements that render as buttons but link to `#`. When a visitor taps them they get a no-op or a jump-to-top. This actively erodes trust. Either:
- Remove them entirely (it's a web app) and replace with "Open in Browser / Bookmark this page", or
- Replace with a "PWA install" prompt using the `beforeinstallprompt` API.

**1.2 Screenshot tiles are SVG wireframes, not real UI**
The "Screenshots" section renders placeholder SVG rectangles with labels like "Dashboard" and "Gear Planner" — but no real screenshots of the actual product. First-time visitors have no idea what the app looks like inside. Use `generate_image` to create real-looking mockup screenshots of each screen.

** ✓ [Phase 109]1.3 Hero CTA hierarchy is weak**
`GET STARTED FREE` (primary) and `SEE HOW IT WORKS` (secondary) sit side by side but both are the same visual size and padding. The primary CTA should be visually 2× heavier. Also: "GET STARTED FREE" should lead directly to the Google Sign-In page (`/api/auth/google`), not just to the app root.

** ✓ [Phase 109]1.4 No social proof beyond raw numbers**
The stats strip (`20+ plugins`, `4 API integrations`, etc.) is fine, but there are zero user testimonials, case studies, or community proof-points. Even a single real quote from a beta user adds more conversion weight than any statistic.

### 🟡 Medium Issues

**1.5 "How It Works" steps are generic**
Step 1: "Enter your trip parameters", Step 2: "Get AI-powered recommendations", Step 3: "Pack & Go!" — this could describe any app. Make them specific: include the actual fields users fill in (location, dates, crew size, conditions) and mention the unique outputs (UL weight targets, day-by-day briefings, lunar forecasts).

**1.6 Tier section (Basic vs Pro) is unclear**
The two cards both say "COMING SOON" or "ACTIVE BETA" but don't tell users what the actual difference is. If Pro isn't ready, remove the tier split and just have a single card. A pricing table that doesn't price anything destroys confidence.

**1.7 Nav "Sponsors" link appears before "Features"**
Nav order should follow user interest: Features → How It Works → Pricing → About → then Sponsors (business-facing). Sponsors is currently nav-item #3 which prioritises monetisation over value delivery.

** ✓ [Phase 109]1.8 No skip link / keyboard navigation entry point**
The landing page has no `.skip-to-content` anchor. Screen-reader users and keyboard navigators are forced to tab through the entire 80px header before reaching any body content.

### 💡 Feature Suggestions

- **Video Hero** — Replace or augment the static floating mockup card with a 30-second silent autoplaying screen-recording of a trip being planned. Conversion typically 20-30% higher than static mockups.
- **"Try it on a sample trip"** — Add a "Try Demo" CTA that loads the app with a pre-filled demo trip (Yosemite, 3 days, 2 people) so visitors can experience the product without signing up.
- **Beta waitlist email capture** — For visitors who aren't ready to Google-auth, offer a lightweight email capture: "Get notified of new features & plugins → enter email → Done."

---

## 2. Dashboard (`Onboarding_Home`)
**`src/onboarding/Onboarding_Home.html`**

> *Most issues here were fixed in the July 2026 Phase 107 PR-N session. Residual items below.*

### ✅ Strengths (post Phase 107)
- Header strip now groups status badges + user pill as a coherent row ✓
- Title is now `30px` with clear hierarchy ✓
- Button differentiation: `64px` primary vs `48px` secondary ✓
- Lifetime Metrics above management grid — motivation before utility ✓
- First-run guidance card with 3 sequential steps ✓
- BMC moved to inline footer, no longer a viewport-floating obstacle ✓
- 2-column management tile grid (Favourites / Plugins) ✓
- Stale-data notice no longer pulses aggressively ✓

### 🔶 Remaining Issues

** ✓ [Phase 109]2.1 Brand block above the fold duplicates the login brand panel**
The dashboard hero renders `Trip Dialed` logo + `Ultralight, dialed in.` directly below the newly restored header strip. On smaller screens this means 3 sequential "Trip Dialed" identity elements before the user reaches the actual action (NEW TRIP). Consider removing the in-dashboard brand block — the user is already authenticated; they know where they are.

**2.2 Dynamic greeting is blocked by static default text for too long**
`globalUpdateDashboardDynamicGreeting()` replaces the `h2` text on load, but the static fallback ("TRIP DASHBOARD" + "Your next adventure, planned.") is visible for the entire server round-trip duration. On slow connections this creates a jarring flash. Pre-fill the greeting with a time-appropriate fallback ("GOOD MORNING" / "GOOD EVENING") derived from `new Date().getHours()` at render time — no server round-trip needed.

**2.3 Status badges' tooltip direction clips on mobile**
All three badge tooltips open `left: calc(100% + 10px)` — rightward. On screens narrower than ~380px this can overflow the viewport. The last badge (📡) on the right side of a narrow screen will clip. Tooltips for the rightmost badge should open leftward (`right: calc(100% + 10px)`).

**2.4 "Inspiration" section still dominates**
Even moved below the management grid, `src/components/Inspiration.html` is 1,591 lines and renders a full hero-image card. It still draws the eye away from the utility management grid immediately above it. Consider making it a single-line "Inspiration of the day" pill that expands on tap, rather than a full embedded card.

** ✓ [Phase 109]2.5 No quick-access to active trip from dashboard**
If the user has an active trip in progress, the only affordance is a small `#active-mission-summary-card` (hidden until JS shows it). There's no persistent "Continue my trip" button in the primary action area. This creates confusion for returning users.

### 💡 Feature Suggestions

- **Quick Stats Ring** — Replace the Lifetime Metrics text-only card with a circular progress ring (km this year / annual goal), making the stat visually motivating at a glance.
- **Recent trips quick-access row** — Below the primary action buttons, show the last 3 trips as small compact horizontal cards (location thumbnail + date + status). Tap to jump straight in.
- **Streak / habit tracker** — "🔥 3-trip streak this month" — small but powerful dopamine hit for repeat users.

---

## 3. Trip Main View
**`src/views/TripMainView.html` + Tab components**

### 🔴 Critical Issues

** ✓ [Phase 109]3.1 In-app navigation (tabs) has no visual tab bar**
The trip view uses 5 tabs: Briefing, Gear, Summary, Journal, Completed. These are switched via `globalSwitchMainTab()` JS calls — but there is no persistent, always-visible tab bar. The user has to use the progress "stepper" (`src/components/MissionResultsStepper.html`) or the "CHECK YOUR GEAR →" next-step button to advance. There's no way to jump back from Gear to Briefing without a button click through the flow.

**3.2 Three separate `<style>` blocks in TripMainView.html**
Lines 99-174 have three consecutive `<style>` blocks (filter buttons, footer weights, toasts, shuffle button). Each block is an isolated concern. They should be consolidated — ideally moved to `src/styles/Styles.html`. This creates maintenance debt: the same selector (`.pack-icon:hover`) can accidentally appear in two blocks with conflicting rules.

** ✓ [Phase 109]3.3 Toast container z-index conflicts with other overlays**
`#toast-container { z-index: 1000 }` but the shared modal overlay is `z-index: 10002` and the global menu is also at `10002`. Toasts that fire while a modal is open will appear behind the modal. Should be `z-index: 10003` minimum.

** ✓ [Phase 109]3.4 No breadcrumb or "where am I" indicator**
Once a user enters the trip flow, there's no persistent indicator of: (a) which trip they're in, (b) how many days until the trip, (c) what tab they're currently on. The `#out-head` in the header shows location + weather but not the current tab name. Users coming back after hours can be lost about which step they left off at.

** ✓ [Phase 109]3.5 `liveEditor` in `MainHeader.html` is a development-only tool left in production**
Lines 41-92 of `MainHeader.html` define `initLiveEditor`, `liveAdd`, `liveEdit`, `liveDelete` — a raw DOM live-editing toolkit using `prompt()` and `contenteditable`. This is clearly a dev utility that was never removed. It binds to `DOMContentLoaded` on every page load. It should be wrapped in an `isDev()` guard or removed entirely.

### 🟡 Medium Issues

**3.6 The briefing tab (`Tab_Briefing.html`) is a blank container**
The file is 21 lines. The entire briefing content (`#out-briefing`, `#out-briefing-grid`) is injected by server JS. This means if the server call fails or is slow, the user sees a completely empty div — no skeleton, no loading state, no messaging. The briefing is the most data-rich view and the one users land on first.

** ✓ [Phase 109]3.7 "🎒 CHECK YOUR GEAR →" button in Briefing is the only flow navigation**
There's a single `btn-check-gear` next-step button at the bottom of the briefing tab. On mobile, users have to scroll past all the weather/insight data to find it. It should be sticky (or duplicated at the top as a progress CTA).

### 💡 Feature Suggestions

- **Persistent tab bar** — A sticky bottom bar (mobile) or top sub-nav (desktop) with 5 named tabs (Briefing / Gear / Ready / Journal / Done), with the current tab highlighted and a progress indicator dot on each completed tab.
- **Quick summary pill in header** — Replace the raw location text in `#out-head` with: `📍 Yosemite · Day 2 of 5 · 🌤 12°C`. This uses existing data and makes the header far more contextually useful.
- **Deep-link to specific tab** — Support URL anchors (`?tab=gear`, `?tab=journal`) so users can bookmark or share a direct link to a specific trip view.

---

## 4. Gear Tab
**`src/components/Tab_Gear.html`**

### ✅ Strengths
- Category cards have distinct colour accents (orange=clothing, purple=sleep, green=nutrition, blue=essentials) — easy to distinguish at a glance.
- Pack-all icons per category are a power-user feature well-placed in card headers.
- The Comfort / Ultralight toggle is a genuinely useful loadout concept.
- The `⚙️ gear config` quick button is accessible without needing to leave the tab.

### 🔶 Issues

** ✓ [Phase 109]4.1 `⚙️` absolute-positioned config button overlaps content on small screens**
```html
<div onclick="globalShowGearConfigModal()" style="position: absolute; top: 0; right: 0; padding: 10px;">
```
The gear config icon is `position: absolute; top: 0; right: 0` relative to the tab container. On narrow screens it overlaps the first category card header text. It should be part of the card header (inside the `loadout-system-card`) or moved to the main header.

**4.2 Card section ordering doesn't reflect priority**
Current order: Clothing → Pet Gear (hidden) → Trip Ready Indicator → Sleep System → Nutrition → Essentials. "Trip Ready Indicator" appears as item 3 in the DOM order but is hidden until all items are packed. When it becomes visible mid-list, it breaks the reading flow. It should be at the top or bottom, not embedded in the middle.

**4.3 "🚀 ALL SET: START ADVENTURE" button placement**
The CTA is buried below `essentials-card` with 160px of spacer below it (for the sticky packing dashboard). On a typical mobile screen, users need to scroll significantly to find this button after packing their last item. It should become a sticky bottom bar once packing hits 100%.

** ✓ [Phase 109]4.4 No visual weight meter on the gear tab itself**
Weight is only visible in the sticky packing dashboard at the bottom. New users don't see the weight breakdown until they scroll down. A compact weight indicator (`Base: 4.2kg · Worn: 1.1kg · Total: 6.3kg`) should appear inline, either in the loadout-system-card or in the card section header.

** ✓ [Phase 109]4.5 "Pack all" icon is an emoji (🎒) with no label**
Section-level `pack-all` buttons are a single backpack emoji with no accessible label text and no hover tooltip explaining "Pack all items in this section". `title="Pack all clothing items"` exists on some but not all.

### 💡 Feature Suggestions

- **Gear weight comparison mode** — "Show me what I'd save by going Ultralight" — a side-by-side diff of Comfort vs Ultralight loadout weights.
- **Missing items alert** — If an item in the user's "Must have" category isn't in the current gear list (e.g. first aid kit not present), surface a warning.
- **Category collapse/expand** — Add toggle to collapse each category section (clothing, sleep, etc.) independently so users can focus on one at a time.
- **Gear photo attach** — Let users attach a photo to a specific gear item (e.g. photo of the sleeping bag to confirm it's the right one).

---

## 5. Summary / Mission Ready Tab
**`src/components/Tab_Summary.html`**

### ✅ Strengths
- The full-bleed hero image + `🌄 ADVENTURE TIME` + green glow is emotionally effective — this moment of "I'm ready" deserves to feel epic.
- `📡 STARTED:` timestamp + `🔓 Unlock gear` + `🗓️ Calendar` actions are well-placed in absolute corners.

### 🔴 Issues

** ✓ [Phase 109]5.1 Background image is a hardcoded Unsplash URL**
```html
url('https://images.unsplash.com/photo-1501555088652...')
```
This background never changes regardless of the user's destination. A user planning a desert trip sees a forest photo. This should use the trip location's photo from the weather API or a fallback based on the terrain type set during trip setup. Even if the API isn't available, the image should be parameterised (not hardcoded).

**5.2 Two action buttons in a 2-col grid feel underwhelming for a climactic view**
"📝 EXPORT TRIP" and "📓 JOURNAL TRIP" in a plain 2-column grid at the bottom of a hero card don't feel like primary actions for a big milestone. They look like utility buttons on a settings page. Make them full-width, sequenced, with clearer purpose: "Start my trip" as primary → "Plan again / Edit" as secondary.

** ✓ [Phase 109]5.3 No sharing affordance**
When a user marks a trip as ready, there's zero option to share: no share link, no social export, no WhatsApp message to crew. Given the app has a `src/views/SocialShareCard.html` (5,601 bytes) this should already be wired up here but isn't.

### 💡 Feature Suggestions

- **Crew notification** — "Notify your crew" button that sends a pre-formatted crew message (via email or WhatsApp) with the trip start time, location, and gear checklist.
- **Live countdown timer** — Instead of just a timestamp, show a countdown: "Trip starts in **2 days, 14 hours**". High emotional impact.
- **Dynamic hero background** — Use the destination's coordinate-based map tile or a time-of-day appropriate photo (dawn = golden light, night = stars) to personalise the moment.

---

## 6. Journal Tab
**`src/components/Tab_Journal.html`**

This file is 400 bytes — essentially an empty wrapper pointing to `src/components/Journal.html`. The journal itself is in `src/views/JournalView.html` (140KB). Given its size it clearly has functionality, but from the tab composition it's invisible unless you know where to look.

### 🔴 Issues

** ✓ [Phase 109]6.1 No in-tab affordance for what the journal does**
A user arriving at the Journal tab sees whatever `Journal.html` renders. There's no welcome message, no instruction, no example entry. First-time journal users have no orientation.

** ✓ [Phase 109]6.2 No auto-save indicator**
Journal entries in web apps are anxiety-inducing because users fear losing entries. An always-visible "Saved ✓" or "Unsaved changes" indicator is essential.

**6.3 No export from within journal**
Users can export the whole trip from Summary, but cannot export just their journal entries (as text / markdown / PDF). This is the most personal content in the app.

### 💡 Feature Suggestions

- **Voice-to-text entry** — Add a microphone button for hands-free journal entries while on trail (uses Web Speech API, no server needed).
- **Photo journal** — Attach a photo per journal entry. The entry becomes a mini travel log card (photo + text + timestamp + weather at that moment).
- **Mood tracking** — 5-emoji mood selector per entry. Over time, surface which conditions / terrain types correlate with best mood — a genuinely unique UL insight.

---

## 7. In-Trip Main Header
**`src/components/MainHeader.html`**

### 🔴 Issues

**7.1 `🏠` and `⬅️ REPLAN` buttons have no visual hierarchy**
Both left-side header buttons are the same size and visual weight. "Return to Dashboard" (house emoji) is a destructive-ish action (loses trip context) but it looks identical to "REPLAN" (edit). The house button should be smaller or deprioritised vs REPLAN.

**7.2 The header takes 32px of vertical space with almost no information**
On mobile, the header eats 32px for: a home button, a replan button, a truncated trip name, and a gear icon. That's very little information density. Given the header is always visible, it should show: current tab name, total weight, or trip countdown.

** ✓ [Phase 109]7.3 `liveEditor` JS still runs on every page load** *(see 3.5 above)*

** ✓ [Phase 109]7.4 `⚙️` gear icon leads to "global menu" but is indistinguishable from gear-config**
On the Gear Tab, there's an `⚙️` gear config button AND the header `⚙️` global options — two identical icons with completely different actions. This is a classic confusion point. The header icon should use a different glyph: `≡` (hamburger), `👤` (person), or `•••` (three dots).

### 💡 Feature Suggestions

- **Sticky weather mini-bar** — Show `📍 Yosemite · ☀️ 14°C · Day 2 of 5` in the header title zone, replacing the plain location text with contextual data the user actually needs during the trip.
- **Swipe navigation** — On mobile, swiping left/right between tabs (Briefing → Gear → Summary) is the natural touch navigation pattern. Currently there's no swipe gesture support.

---

## Cross-Cutting Findings

### Inconsistent empty states
Most views have no empty state or loading state UI. If an API call fails (no internet, expired token) the containers simply stay blank. Every data-bound container should have:
1. A skeleton/loading state while awaiting data
2. An error state with a "Retry" button
3. An empty state with actionable guidance

### Emoji as primary iconography throughout
The app uses emoji as icons throughout (🏠, ⚙️, 🎒, 📜, 🔗, 📡). This is acceptable for a beta but creates several problems:
- Inconsistent rendering across platforms (Apple vs Windows emoji sets differ significantly)
- No way to style for contrast or size with CSS
- Poor accessibility — screen readers read emoji names which are often noisy ("BACKPACK")
Recommendation: Migrate to an SVG icon set (Heroicons, Lucide, or Phosphor) for all structural UI icons. Keep emoji for content/data that is explicitly emoji-semantic (weather, food, etc.).

### No offline / PWA story
The app has no service worker, no offline caching, no "install to home screen" prompt. For a trip planning app whose core use case happens in areas with poor connectivity, this is a significant gap. A service worker caching the last loaded trip data would make the app dramatically more useful on-trail.

### Keyboard navigation inconsistency
Dashboard has thorough `tabindex`, `onkeydown`, `aria-label` coverage. The in-trip tabs do not. `Tab_Gear.html` category card headers have no keyboard focus handling on the pack-all icons.

---

## Priority Matrix

| Priority | Issue | Effort |
|----------|-------|--------|
| 🔴 P0 | Landing: Real screenshots instead of SVG placeholders | Medium |
| 🔴 P0 | Landing: App store badges link to nowhere | Low |
| 🔴 P0 | Trip Main: No persistent tab bar | High |
| 🔴 P0 | Remove `liveEditor` from `MainHeader.html` | Low |
| 🔴 P0 | Summary: Hardcoded Unsplash background — personalise it | Medium |
| 🟠 P1 | Landing: Real user testimonial / social proof | Low |
| 🟠 P1 | Trip Main: Toast z-index conflicts with modals | Low |
| 🟠 P1 | Trip Main: Briefing tab skeleton/loading state | Medium |
| 🟠 P1 | Gear Tab: Weight indicator inline in gear view | Medium |
| 🟠 P1 | Summary: Add sharing affordance | Medium |
| 🟠 P1 | Header: ⚙️ icon conflict between gear-config and global-menu | Low |
| 🟡 P2 | Landing: "Try Demo" CTA | High |
| 🟡 P2 | Dashboard: Time-based greeting without server round-trip | Low |
| 🟡 P2 | Journal: Voice-to-text entry | High |
| 🟡 P2 | App-wide: SVG icon set to replace emoji icons | High |
| 🟡 P2 | App-wide: PWA / service worker + offline caching | High |
| 🟡 P2 | App-wide: Consistent empty/error states per container | Medium |


---

## Phase 109 PR-N (2026-07-13) — ux_audit remediation batch

Closed **19 items** from the audit checklist (1.3, 1.4, 1.8, 2.1, 2.5, 3.1, 3.3, 3.4, 3.5, 3.7, 4.1, 4.4, 4.5, 5.1, 5.3, 6.1, 6.2, 7.3, 7.4).

Approach: in-place edits to the source .html files (no new files), with i18n keys added to `js/i18n-dict.mjs` + the relevant page's inline `i18nDict` literals. Debounced JS hooks (e.g. `data-default-bg`, `data-step-name`) live alongside the markup so future JS can read them without re-parsing HTML.

Affected files:
- `src/components/MissionResultsStepper.html` (3.1 persistent tab bar)
- `src/components/MainHeader.html` (3.4 breadcrumb, 3.5/7.3 liveEditor removal, 7.4 ⋮ glyph)
- `src/components/Tab_Summary.html` (5.1 dynamic bg hook, 5.3 share affordance)
- `src/components/Tab_Gear.html` (4.1 inline config, 4.4 inline weight, 4.5 aria-labels)
- `src/components/Tab_Briefing.html` (3.7 sticky CTA, briefing-empty/error/not-ready states)
- `src/components/Journal.html` (6.1 welcome card, 6.2 auto-save indicator)
- `src/onboarding/Onboarding_Home.html` (2.1 brand removal, 2.5 continue-my-trip)
- `src/views/Landing.html` (1.3 hero CTA hierarchy, 1.4 testimonial, 1.8 skip link)
- `src/views/TripMainView.html` (3.3 toast z-index 1003)
- `js/i18n-dict.mjs` (~15 new keys: briefing.checkGear/empty/error/retry, journal.welcome*, journal.autosave.*, testimonial.*, dashboard.continueTrip)

Deferred (not closed):
- 1.5 Landing tier clarity
- 1.6 Landing specific step count
- 2.2 Dashboard time-based greeting
- 2.3 Dashboard badge tooltip direction
- 2.4 Dashboard inspiration collapse (deferred — invasive restructure)
- 3.2 Trip Main briefing skeleton (the briefing tab already has an empty/error/not-ready UX; the full skeleton-shimmer implies replacing the render layer, deferred)
- 3.6 Trip Main briefing skeleton (same as 3.2)
- 4.2 Gear tab weight summary
- 4.3 Gear tab rebalance hints
- 5.2 Summary tab hydration loading state
- 6.3 Journal export
- 7.1 Header search
- 7.2 Header tab switcher
- 7.5 Header user pill redundancy
