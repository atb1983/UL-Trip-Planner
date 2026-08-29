# Network Monitoring & Bandwidth Management Architecture

## 1. Overview & Core Architecture

The Trip Dialed network architecture provides real-time connection telemetry, bandwidth tracking, cellular data conservation gates, and offline field simulation. It operates under a strict **Zero-Telemetry Policy (ADR-001)**: all bandwidth samples and session counters remain 100% local on the client device.

```
┌───────────────────────────────────────────────────────────────────┐
│                       Browser Fetch Stream                         │
└─────────────────────────────────┬─────────────────────────────────┘
                                  │
                                  ▼
┌───────────────────────────────────────────────────────────────────┐
│              WindowNetworkMonitorService.mjs                      │
│  - Wraps window.fetch (counts upBytes & downBytes)                │
│  - Enforces Gate: Blocks cellular data when WiFi-only             │
│  - Enforces Gate: Blocks all network calls when Flight Mode       │
│  - 1Hz broadcast accumulator to subscribers                      │
│  - 5s local storage fold (TripDialedStorage 'network')            │
└──────────────┬──────────────────┬───────────────────┬─────────────┘
               │                  │                   │
               ▼                  ▼                   ▼
┌───────────────────────┐ ┌───────────────┐ ┌───────────────────────┐
│   ChromeMounts.mjs    │ │ NetworkConfig │ │   ConnectionMonitor   │
│  - Footer LED Dot     │ │   Panel.mjs   │ │  - Online / Offline   │
│  - Popover Telemetry  │ │  - Hero Header│ │  - Heartbeat status   │
│  - Quick 3-Way Mode   │ │  - Toggles    │ │  - Error collection   │
│  - Live Latency Ping  │ │  - Resets     │ │  - Event bus emission │
└───────────────────────┘ └───────────────┘ └───────────────────────┘
```

---

## 2. Key Components & Responsibilities

| Component | Path | Responsibility |
|---|---|---|
| **Network Monitor Service** | `src/services/WindowNetworkMonitorService.mjs` | Singleton (`window.NetworkMonitor`) hooking `window.fetch`. Gathers upload/download byte counts non-blockingly via asynchronous response cloning. |
| **Connection Monitor** | `src/services/ConnectionMonitor.mjs` | Tracks connectivity state (`online`, `offline`, `degraded`), listens to `navigator.onLine` / `window.online/offline`, and accepts dev/flight forced overrides. |
| **Footer Popover Mount** | `src/shell/chrome/ChromeMounts.mjs` | Renders footer status dot, real-time speed/latency ping (`Fast (24ms)`), database status (`Connected`/`Unavailable`), error state, and 3-way segmented switcher. |
| **Network Config Panel** | `src/panels/NetworkConfigPanel.mjs` | Right-rail inspector panel for granular control over network gates, session resets, and opening the live bandwidth tracker. |
| **Network Config Styles** | `src/panels/NetworkConfigPanel.css` | Scoped design tokens, 44×44px touch targets, and resets neutralizing legacy button form leaks. |
| **Bandwidth Tracker Modal** | `src/components/NetworkStats.html` | Modal visualizer providing session graphs, throughput gauges (Kbps), and historical counters. |

---

## 3. Network Modes & Behavior

### 1. 📶+📱 WiFi + Mobile Data (`all`)
- **Default State**: All network traffic flows unrestricted.
- **Behavior**: Standard web app behavior across both cellular connections and broadband WiFi.

### 2. 📶 WiFi Only (`wifi`)
- **Cellular Gate Active**: When on cellular (detected via `navigator.connection.type === 'cellular'` or `effectiveType === 'slow-2g' | '2g'`), any `fetch()` attempt is immediately intercepted and rejected with a `NetworkGatedError` (`NETWORK_GATED`).
- **Use Case**: Saves mobile data plan allowances when tethering or traveling abroad.

### 3. ✈️ Flight Mode / Offline (`offline`)
- **Complete Fetch Interception**: All outgoing requests are intercepted and rejected with a `NetworkGatedError`.
- **System Sync**: Instructs `ConnectionMonitor.setForcedStatus('offline')` to trigger offline UI states across the app.
- **Use Case**: Field testing offline route maps, cached gear closets, and packing checklists without needing to toggle physical device radios.

---

## 4. Telemetry & Metrics Display

| Metric | Source | Display Format |
|---|---|---|
| **Connection Speed** | `navigator.connection.effectiveType` + Round-trip ping to `/api/health` | `4G (32ms)` or `Fast (18ms)` (or `Offline` when disconnected) |
| **Database** | GET `/api/health` status response (`body.db === true`) | `Connected` or `Unavailable` |
| **Last Error** | `ConnectionMonitor.getSnapshot().lastError` | `None` when healthy, or the last caught network exception message |
| **Live Throughput** | `_session._windowDownBytes` & `_windowUpBytes` / elapsed time | Measured in `Kbps` inside `NetworkStats.html` modal |

---

## 5. Browser Compatibility & Fallbacks

- **Chromium / Chrome / Edge**: Full support for Network Information API (`navigator.connection.type`, `effectiveType`, `downlink`, `rtt`).
- **Safari / macOS / iOS / Firefox**: Network Information API is restricted or absent for fingerprinting protection.
  - *Fallback*: The system measures real HTTP ping round-trip times to calculate latency classes (`Fast < 80ms`, `Good < 250ms`, `Slow >= 250ms`), ensuring the user always sees a meaningful connection status.

---

## 6. Implemented Advancements

1. **Payload Category Telemetry**:
   - `WindowNetworkMonitorService` now automatically inspects and attributes bandwidth to 5 discrete categories: `map` (tile & vector GIS), `weather` (meteorology feeds), `api` (RPC & JSON endpoints), `media` (images & icons), and `other`.
   - Surfaced directly in the `NetworkConfigPanel` breakdown view.

2. **Save-Data Compression Header Injection**:
   - When in `WiFi only` or `Data saver mode`, the fetch interceptor automatically injects `Save-Data: on` into request headers to signal servers and CDN caches to transmit compressed assets.

3. **Offline Mutation Queue (`OfflineQueueService.mjs`)**:
   - Persistent client-side queue for recording user mutations during disconnected / Flight mode field use.
   - Automatically subscribes to `ConnectionMonitor` and drains/replays enqueued mutations when connectivity is restored.
