# Achievements, Stats & Notifications — Audit & Roadmap

> **Status:** Draft — 2026-07-21  
> **Scope:** `AchievementRepository`, `StatsPanel`, `NotificationCenter`, `NotificationFeedPanel`, `NotificationsConfigPanel`, `UserStatsRepository`, `TripLogsRepository`  
> **Goal:** Eliminate placeholder data, wire real computed achievements into the notification system, and define a scalable pattern for future gamification.

---

## 1. Current State

### What's Real (Production-Ready)

| Component | Status | Notes |
|---|---|---|
| `AchievementRepository.mjs` | ✅ Solid | 12 badge rules, pure `computeFromLogs()`, `earnedAt` resolution, localStorage caching (`td_achievements`), async `refresh()` from MongoDB |
| `StatsPanel.mjs` | ⚠️ Mixed | Reads real stats from `UserStatsRepository` + `TripLogsRepository`. Falls back to **hardcoded fake badges** with fake 2024 dates when repo is empty. |
| `NotificationCenter.html` | ✅ Solid | 5 notification types (weather, celestial, trip-ready, mission-complete, trip-day). Pro-tier gated, dedup via localStorage, browser Notification API + in-app toast fallback. |
| `NotificationFeedPanel.mjs` | ✅ Solid | Persistent feed (`td_notification_feed`), max 50 entries, 7-day retention, dismiss/read states, unread counter. |
| `NotificationsConfigPanel.mjs` | ✅ Solid | Master toggle + 3 sub-toggles, save-flash feedback, links to feed. |
| Topbar bell badge | ✅ Solid | Counter pill, shake/pulse animation on new notifications, click → opens feed. |
| SVG charts in StatsPanel | ✅ Solid | Distance line chart + elevation histogram rendered from real `monthlyDistance` / `monthlyElevation` arrays. |

### What's Placeholder / Broken

| Issue | File | Line(s) | Severity |
|---|---|---|---|
| **Fake achievement fallback** | `StatsPanel.mjs` | 97–114 | 🔴 High |
| **Sample data fallback** | `StatsPanel.mjs` | 74–82 | 🟡 Medium |
| **`legend` badge placeholder** | `AchievementRepository.mjs` | 137 | 🟡 Medium |
| **No achievement→notification link** | — | — | 🟡 Medium |
| **Achievement detail subpanel is generic** | `StatsPanel.mjs` | 193–221 | 🟢 Low |

---

## 2. Placeholder Deep-Dive

### 2.1 Fake Achievement Fallback (`StatsPanel._readAchievements`)

```javascript
// StatsPanel.mjs lines 97–114
function _readAchievements() {
  if (typeof window !== 'undefined' && window.AchievementRepository) {
    try {
      var badges = window.AchievementRepository.getAll();
      if (Array.isArray(badges) && badges.length > 0) return badges;
    } catch (_) {}
  }
  // ❌ HARDCODED FAKE DATA — 8 badges with 2024 dates, all marked earned:true
  return [
    { id: 'first_step', name: 'First Steps', emoji: '🥾', desc: '...', earned: true, date: '2024-02-10' },
    { id: 'sub_5kg', name: 'Sub-5kg Master', emoji: '🪶', desc: '...', earned: true, date: '2024-03-15' },
    // ... 6 more fake badges
  ];
}
```

**Problem:** When no trips exist, the user sees 8 fake "earned" badges with 2024 dates. This is misleading and creates a perception that data exists when it doesn't.

**Fix:** Replace with empty-state badges (all `earned: false`, `progress: 0`, `earnedAt: null`). The UI already renders locked badges with 🔒.

### 2.2 Sample Data Fallback (`StatsPanel._readStats`)

```javascript
// StatsPanel.mjs lines 74–82
if (!hasMonthlyData) {
  monthlyDist = [18, 34, 42, 68, 85, 92, 45];  // ❌ FAKE SAMPLE
  monthlyElev = [240, 480, 620, 950, 1100, 1260, 500];  // ❌ FAKE SAMPLE
  if (!totalDistance) totalDistance = 384;
  if (!totalElevation) totalElevation = 4650;
  if (!tripsCount) tripsCount = 12;
}
```

**Problem:** Shows fake charts when user has no trips. The charts look real but represent nothing.

**Fix:** Render a "no data yet" empty state with a CTA to log a trip. Charts should only render when `tripsCount > 0`.

### 2.3 `legend` Badge Placeholder

```javascript
// AchievementRepository.mjs line 137
{ id: 'legend', emoji: '🔒', test: function () { return false; } }
```

**Problem:** The `test` function always returns `false`. It's overridden post-hoc in `computeFromLogs()` (`earnedCount >= 11`), but the rule definition itself is a placeholder.

**Fix:** Replace with a proper test function or a sentinel that computes from `stats`.

---

## 3. Integration with Notification System

### Current State: Achievements and Notifications Are Independent

- `AchievementRepository` computes badges from trip logs → caches in `localStorage.td_achievements`
- `NotificationCenter` dispatches 5 event types → logs to `td_notification_feed`
- **No cross-link:** A newly earned badge does NOT trigger a notification.

### Proposed: Achievement Unlock Notifications

Add a new notification type: `achievement_unlock`.

**Trigger:** After `AchievementRepository.refresh()` computes new badges, compare with previous cached state. If any badge transitioned from `earned: false` → `earned: true`, fire a notification.

**Notification payload:**
```javascript
{
  type: 'achievement_unlock',
  id: 'achievement_' + badge.id + '_' + badge.earnedAt,  // dedup by badge + date
  title: '🏅 Achievement Unlocked: ' + badge.name,
  body: badge.desc,
  icon: badge.emoji,
  dedupTtlMs: 7 * 24 * 60 * 60 * 1000  // 7 days — don't re-notify for same badge
}
```

**Dispatch path:**
1. `AchievementRepository.refresh()` → computes badges → compares with previous cache
2. For each newly earned badge → `NotificationCenter._send('achievement_unlock', ...)`
3. `NotificationCenter` applies Pro-tier gate, pref gate, dedup
4. If browser permission granted → `new Notification()`
5. Fallback → `NotificationFeed.log()` + `globalShowToast()`

**Preference key:** `achievementUnlocks` (master toggle under Notifications config)

**Dedup key:** `notif_dedup_achievement_<badgeId>_<earnedAt>` — prevents re-notifying if the user already saw it.

---

## 4. Recommendations

### Immediate (P0 — Fix Broken)

1. **Remove fake fallback data** from `StatsPanel._readAchievements()`  
   Replace with empty-state badges from `AchievementRepository.BADGE_RULES` (all `earned: false`).

2. **Remove fake sample data** from `StatsPanel._readStats()`  
   Add a `hasData` flag. When `false`, render an empty-state card: "Log your first trip to see lifetime stats" with a CTA to `TripDesignerView`.

3. **Fix `legend` badge rule**  
   Replace `test: function () { return false }` with `test: function (_logs, stats) { return stats.tripsCount >= 11; }` or compute from `earnedCount`.

4. **Verify data pipeline**  
   Ensure `DashboardView.mjs` boot calls `AchievementRepository.refresh()` and `UserStatsRepository.refresh()`. If not wired, add it.

### Short-Term (P1 — Meaningful Data)

5. **Add "nearest unlock" progress**  
   In `StatsPanel`, find the first `earned: false` badge in the sorted list. Show: "3 more trips to unlock Pathfinder". Requires computing the gap (e.g., `nextTripsTarget - tripsCount`).

6. **Enhance achievement detail subpanel**  
   Show exact criteria, current progress, and the trip that earned it (link to trip log). Use `_resolveEarnedAt()` data already computed by `AchievementRepository`.

7. **Add achievement unlock notifications**  
   Wire `AchievementRepository.refresh()` → `NotificationCenter._send('achievement_unlock', ...)` as described in §3.

### Medium-Term (P2 — Expand)

8. **New badge criteria** (add to `BADGE_RULES`):
   - `night_owl` — trip with `isOvernight: true`
   - `gear_minimalist` — base weight ≤ 3.0 kg
   - `century_single` — single trip ≥ 100 km
   - `weather_warrior` — trip with `weatherAlertCount ≥ 3`
   - `elevation_beast` — single trip elevation ≥ 2000m
   - `social_butterfly` — trip with crew size ≥ 4

9. **Badge rarity tiers**  
   Add `tier: 'common' | 'rare' | 'epic' | 'legendary'` to each badge rule. Render with tier-colored borders (gray / blue / purple / gold).

10. **Achievement streak tracking**  
    Track consecutive months with trips. Badge: "Consistency King" — 3 months in a row.

### Long-Term (P3 — Polish)

11. **Share achievements**  
    Generate a shareable image/card for each earned badge (like Spotify wrapped). Use existing `generate-brand-assets.py` pipeline.

12. **Achievement hunt mode**  
    A "next achievement" widget on the dashboard that surfaces the nearest unearned badge with actionable advice ("One more trip this month for Year-Round!").

---

## 5. Data Flow Diagram

```
TripLogsRepository (MongoDB)
        │
        ▼
AchievementRepository.refresh()
        │
        ├─► computeFromLogs(logs) → 12 badges with earned/earnedAt
        │         │
        │         ├─► cache → localStorage.td_achievements
        │         │
        │         └─► [NEW] compare with previous → detect unlocks
        │                   │
        │                   └─► NotificationCenter._send('achievement_unlock', ...)
        │                             │
        │                             ├─► Pro-tier gate
        │                             ├─► Pref gate (achievementUnlocks)
        │                             ├─► Dedup gate
        │                             │
        │                             ├─► Browser Notification API
        │                             └─► Fallback: NotificationFeed.log() + globalShowToast()
        │
        ▼
StatsPanel.mjs
        │
        ├─► _readStats() → UserStatsRepository + TripLogsRepository
        │         │
        │         └─► SVG charts (real data) OR empty state
        │
        └─► _readAchievements() → AchievementRepository.getAll()
                  │
                  └─► Badges grid + donut + detail subpanel
```

---

## 6. Implementation Order

| Priority | Task | Files | Effort |
|---|---|---|---|
| P0 | Remove fake achievement fallback | `StatsPanel.mjs` | 30 min |
| P0 | Remove fake sample data fallback | `StatsPanel.mjs` | 30 min |
| P0 | Fix `legend` badge placeholder | `AchievementRepository.mjs` | 10 min |
| P0 | Verify `AchievementRepository.refresh()` wired on boot | `DashboardView.mjs` | 15 min |
| P1 | Add "nearest unlock" progress row | `StatsPanel.mjs` | 1 hr |
| P1 | Enhance badge detail subpanel | `StatsPanel.mjs` | 1 hr |
| P1 | Achievement unlock notifications | `NotificationCenter.html`, `AchievementRepository.mjs` | 2 hrs |
| P2 | New badge criteria (6 badges) | `AchievementRepository.mjs` | 2 hrs |
| P2 | Badge rarity tiers | `AchievementRepository.mjs`, `StatsPanel.mjs` | 1.5 hrs |
| P3 | Shareable achievement cards | New component | 3 hrs |
| P3 | Achievement hunt widget | New widget file | 3 hrs |

---

## 7. Risks & Dependencies

| Risk | Mitigation |
|---|---|
| `TripLogsRepository` fields missing (`baseWeight`, `durationDays`, `weatherAlertCount`) | Audit MongoDB schema; add fallback extraction (already partially done in `_extract*` helpers) |
| Notification permission denied by user | In-app toast + feed fallback already implemented |
| `AchievementRepository.refresh()` not called on boot | Add to `DashboardView.mjs` mount sequence + `globalRefreshDashboardView()` |
| localStorage quota (`td_achievements` cache) | Cache is small (~2KB); `_cache()` already swallows quota errors |
| Pro-tier gating blocks achievement notifications for free users | Make `achievementUnlocks` available to all tiers (achievements are a core feature, not a Pro upsell) |

---

## 8. Open Questions

1. **Should achievement notifications be Pro-only?**  
   Current notification types (weather, celestial, trip-ready) are Pro-gated. Achievements feel like core gamification — likely should be free-tier too. Decision needed.

2. **Should the "nearest unlock" progress be in the condensed panel or only full?**  
   Condensed panel is tight (420px). Could show a single progress row. Full panel has room for a full "next achievement" card.

3. **Should badge emojis be customizable?**  
   Current system uses fixed emojis per badge. Could allow users to pick from a set in Preferences.

4. **Should achievements have social sharing?**  
   If yes, what platforms? (App-wide share sheet, copy-to-clipboard, image generation)

5. **Should the `legend` badge be the only "meta" badge, or add more meta badges?**  
   E.g., "Completionist" (all badges), "Seasoned" (badges across 4+ seasons), "Variety" (trips in 3+ activity types).
