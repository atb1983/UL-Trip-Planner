# Map & Route Preview Consistency Audit

**Date:** 2026-09-18
**Scope:** every surface that draws a map or a route line; the mode it opens the full map in; and
what a preview is allowed to inherit from a map session that already ended
**Status:** four defects fixed and pinned, one dead surface retired; three items remain open (two need a product decision)

---

## 1. Why this audit exists

Two user reports, one root cause each:

1. *"we open the full mapview in view mode"* — some surfaces presented the map as a **preview**
   (a place, a route) and then handed the user an **editable planning canvas**; the deployed rail
   tab was already read-only, so the rule was not applied consistently.
2. *"if we just did a route in the create route mapview, then we go to the dashboard or other
   place to see a map preview, that route can't be shown if we are just seeing the map"* — a
   **preview inherited a closed session's route**, because the working route is module state that
   deliberately outlives the panel.

Both are contracts, not one-off bugs: they decide what a preview *is*. They are written down here so
the next surface cannot re-introduce either.

---

## 2. Inventory — everything that draws a map or a route line

Ten live surfaces plus one retired (row 9).

| # | Surface | What it draws | How the shared map is reached | Full-map destination |
|---|---|---|---|---|
| 1 | `src/panels/MapPanel.mjs` | the canonical canvas — condensed card (one place) or full (route editor **or** read-only viewer) | `mapLeaflet.mapPreviewHtml` + `bootInlineMap` → the shared singleton map | itself |
| 2 | `src/panels/SavedRoutesPanel.mjs` | list-row preview + the map editor as its own full view | `mapPreviewHtml` (+ `newRoute: true` to give the panel the drawing canvas) | `MapPanel` |
| 3 | `src/components/TripMapPreviewCard.mjs` | designer/Briefing **and** the AT canvas card (Leaflet up, SVG fallback) | `mapPreviewHtml` + `renderMiniRouteMap` (private instance) | read-only `MapPanel` (`tdOpenCanvasMapReadOnly`) |
| 4 | `src/views/widgets/TripRouteWidget.mjs` + `TripRouteFullWidget.mjs` | the trip's route line in the AT Focus grid card and its full panel | `mapPreviewHtml` + `renderMiniRouteMap` (private) | its own full widget |
| 5 | `src/views/widgets/MapWidget.mjs` ("My Location") | one place: home base (dashboard) or the trip's current location (AT) | `mapLeaflet.renderLocationPreview` (private instance, passive pin) — *see 5.5* | generic `map` panel — *see 6.2* |
| 6 | `src/components/SetLocationPicker.mjs` / `src/panels/SetLocationPanel.mjs` | the canonical location picker preview | `mapPreviewHtml` + `bootMapPreview`; ⛶ = `mapLeaflet.expandMapPreview` (legacy `#map-view-modal`, in place) | itself (a picker is an edit surface by definition) |
| 7 | `src/panels/DiscoveryPanel.mjs`, `src/panels/FavouritesPanel.mjs` | place previews in the detail subpanels | `mapPreviewHtml` + `renderLocationPreview` (private instance) + the ⋯ "Open on map" | `mapLeaflet.openReadOnlyLocationsMap` (forces `readOnly: true`) |
| 8 | `src/views/widgets/ActiveTripFullWidget.mjs` | Points card locations | `mapLeaflet.openReadOnlyLocationsMap` | read-only `MapPanel` |
| ~~9~~ | ~~`src/panels/QuickMapPanel.mjs`~~ | ~~a standalone overlay map~~ | ~~**its own** tile vocabulary (`TILE_IDS`/`TILE_LABELS`, local `_createTileLayer`)~~ | **RETIRED** — no live caller and no unique capability; see 6.5 |
| 10 | `src/components/MapView.html` (`#map-view-modal`) | the legacy fullscreen preview modal + the shared inline map host | relocated into whichever host is current (`inlineMapModal`) | n/a (it *is* the preview surface) |
| 11 | `js/views/trip-designer/map.mjs` | the designer's origin/destination thumbnail + the canvas drill-in | private Leaflet instance for the thumbnail; `mountPanel('map', …)` for the drill-in | read-only `MapPanel` |

**Verdict on consistency:** good. Seven surfaces build their preview through the one
`mapLeaflet.mapPreviewHtml` host, route lines through one `renderMiniRouteMap`, the basemap through
one `createBaseLayer` + `activeTileId()`, and every *location* viewer through one read-only opener
that forces the mode itself. Three leaks broke that, all fixed (§5).

---

## 3. Contract A — a preview opens the full map in VIEW mode

A surface that shows a *thing* (a place, a route, a trip) hands off a **reader**, never a canvas:

| Opener | Mode |
|---|---|
| condensed card → expand | read-only viewer (`_viewerOnExpand`) — **unless the session has work in progress** (§5.2) |
| designer / AT canvas route card (⛶ or surface tap) | read-only viewer with the applied route |
| Favourites / Discovery / Active Trip Points ("Open on map") | read-only viewer (`openReadOnlyLocationsMap`) |
| Active Trip MAP button, the deployed rail's Map tab | read-only viewer of the trip's route (`globalOpenActiveTripMap`) |
| Trip Dialer on-trail Map actions | the same seam as the rail tab (§5.3) |
| Saved Routes → New Route, Discovery/Favourites → Create route, the designer route ✎ | **editable** — these are drafting entries, not previews |

The reader gets the *reading half* of the map: basemap picker, ⋮ with export / "Plan a trip", the
**POIs list** (always — it is what the map is drawing), the **Stops list only when the mount carries
a route** (§5.7), Details & Elevation. It gets no waypoint tools, no commit CTA, no drag handles,
and it marks itself with an element (`· VIEW ONLY`), not a pseudo-element.

**What leaves the reader's ⋮ menu is a WRITE, not a feature.** Import was withheld first (its confirm
handler assigns the panel's waypoint list outright). Download map followed (user request): warming an
area stores tiles *and* records their window on the route's record (`_persistMapCacheHint`), so a
reader's map neither offers it nor attaches the shared controller (`_attachedRouteId` is the edit
target alone now). The saved route a reader is looking at still has its own Download / "💾 Cached"
control on the Saved Routes detail — the surface that owns that record — and the trip designer's
preview keeps the card's own action bar. Withholding it in the *markup* is the whole guard:
`_wireMorePopover` / `OfflineMapAction` are null-safe, so a missing item is inert everywhere. `scripts/audit-map-overlay-ownership.mjs` and `MapPanel.tests.js` groups 38–39
pin the split; 39b pins the sidebar.

---

## 4. Contract B — a preview starts CLEAN

**A map surface must never show a route, a marker or a session the user has finished with.**

This already holds for *overlays*: the shared inline map is ONE Leaflet instance the shell never
rebuilds, so `MapView.html` runs the full teardown on **every open** —
`clearConsumerOverlays()` drops everything the ownership registry marks `route` (waypoint pins, the
polyline, step/distance markers, consumer preview groups) and `open` (measurement, locate, draft
pins, GPS trail, sight lines), while `preference` members (basemap, precipitation, radar) are
deliberately **not** touched. That table is `js/components/map-leaflet/overlay-ownership.mjs`, and a
new member without an entry fails the build.

What was missing is the **panel's own working state**. The editable session's `waypoints`,
`routeFeature`, elevation cache, transport mode, pending draft and edit target are module level and
`unmount()` only clears them for a *viewer* — by design, so an inspector re-mount can keep a draft
alive. So a session that had ENDED still described itself as current, and the next route-less mount
re-drew it.

**The rule now:**

- A mount that carries **no route context** (`waypoints` / `routeFeature` / `routeId` absent, and
  neither `readOnly` nor `newRoute`) is a *"show me the map"* request → the previous session's
  working route is **retired**: the rail's Map tab, the dashboard "My Location" card, the Trip
  Dialer's generic fallback.
- A session **left with unsaved work** is *not* wiped. It is either kept (a `refresh()`/`goBack()`
  re-mount of the same session) or discarded only through the leave guard's own dialog.
- A **confirmed discard** (the leave guard's onConfirm — "Discard" on *"You have unsaved changes"*)
  retires the route there and then, so the promise the dialog made is the state the app keeps.
- **Preferences persist.** The basemap choice, the precipitation overlay and the radar are the
  user's global choices and *must* survive every open and re-mount. "Cleaning" a preview is about
  session content, never about the user's settings.

`unmount()` captures the *"left with unsaved work"* flag because it also clears
`_originalWaypoints` — the baseline `_hasUnsavedChanges()` compares against — so a later mount can
still tell a finished session (saved / pristine / explicitly discarded) from an interrupted one.

---

## 5. Fixes landed

### 5.1 The designer's origin/destination thumbnail bypassed the shared basemap (`9ac699d4`)

`js/views/trip-designer/map.mjs` pinned raw OpenStreetMap tiles for the keyless origin/destination
thumbnail: the ONE preview that ignored the user's tile choice and went blank offline while every
panel kept working. It now draws `mapLeaflet.createBaseLayer(L, activeTileId())` (the same seam, and
the same tile hosts the service worker whitelists) with raw OSM only as the pre-bridge fallback.

### 5.2 Re-expanding a condensed card downgraded an editor to a viewer (`e2fff63d`)

The sheet's ⛶ collapses an editor into the inspector slot — that is how an edit drill-in reaches the
condensed view — and `_viewerOnExpand()` ran unconditionally, so `New Route`, an existing route
being edited, or any unsaved stop change came back as a read-only viewer with no editing kit, no
commit CTA and no leave guard. It now returns early when the session has something to edit.
Pinned by `MapPanel.tests.js` group 38, driven through the real `MutationObserver`.

### 5.3 The Trip Dialer's on-trail Map actions opened an empty editor (`90ec6112`)

The three on-trail progress cards (Check In fallback, window Check In, behind pace) and the full
panel's MAP action called `globalOpenWidgetFullPanel('Map')`, which mounts the generic canvas with
EMPTY waypoints and the EDITABLE kit — mid-trip. They now share one deployed-aware opener that
prefers `globalOpenActiveTripMap()` (read-only, the trip's route, the seam the deployed rail tab
runs) and keeps the generic panel as the dashboard / pre-boot fallback.
Pinned by `TripDialerWidget.tests.js` (k/k2/k3) and `TripDialerFullWidget.tests.js`.

### 5.4 A route-less mount re-drew a closed route

See Contract B. `mount()`'s route-less branch now retires the finished working route; the leave
guard retires it on a confirmed discard; `unmount()` captures whether the session was left with
unsaved work so an interrupted draft is preserved rather than silently wiped. Pinned by
`MapPanel.tests.js` group 40 — all three cases fail with the fix reverted.

### 5.5 The dashboard Map widget built its own preview (`map-basemap-one-source-2026-09`)

The last surface hand-rolling a map: `MapWidget` created its own `L.map`, called
`ensureLeaflet` itself, painted the basemap with its own `createBaseLayer(L, activeTileId())` call
(with a raw-OSM fallback), and built a bespoke **`dash-map-pin`** divIcon whose monogram was the
place name's first character — a second pin vocabulary and a second basemap call to keep in sync with
the shared map, which is exactly the drift this audit exists to end. (That monogram was also the
source of the "the dashboard pin shows 3" report: a coordinate-fallback home name painted its own
first digit, reading as a waypoint/count badge.)

It now draws through the canonical private single-location seam —
`mapLeaflet.renderLocationPreview({ host, lat, lon, zoom, interactive: false })` — and releases it
through `destroyLocationPreview` on unmount, so the basemap (the user's ACTIVE tile, i.e. the tiles
the service worker has cached), the canonical `.mapview-loc-pin` and the teardown are all the seam's.
A GPS fix on the Active Trip re-renders the same host through the same seam, so the in-place update
(one instance, one marker) is the seam's too. Retired with the widget's map: the `dash-map-pin` CSS
+ its pulse keyframes, the name-initial glyph helper, and the private `_leaflet_map` /
`_leaflet_gpsMarker` handles.

Two deliberate notes: the pin can no longer carry an initial (the canonical pin is text-free by
contract — the place name is printed once, in the card's own name line below the map, and the host's
`role="img"` aria-label already carries it), and `interactive: false` is forwarded to the seam for
this card because the whole card is one tap target: a pin offering a pointer cursor for nothing
would be a small trap. Pinned by `MapWidget.tests.js` (the seam call and its arguments, the GPS
move, the unmount teardown, and a source contract forbidding a local map/pin/basemap vocabulary) and
by `mapLeaflet.tests.js` (`interactive` forwarding, forward-compatible default).

### 5.5b A collapsed widget's preview stayed measured at 0×0 (`dash-map-expand-2026-09`)

Reported twice: *"if this widget was collapsed and then we expand it, the map shows cutoff"* — the DOM
pasted both times is a Leaflet instance whose **marker and map pane sit at `translate3d(0,0,0)`**,
whose tile container holds one tile, on a visible 200px-tall host. That is the signature of a map
MEASURED at a 0×0 box: the collapsed card hides the preview with `display:none` (the widget's own
`[data-widget-state="mini"]` rule plus the registry's `data-widget-state-hidden` marker on
`.dash-map-root`), so any instance created — or re-created by a render — while the widget is collapsed
is laid out for nothing, and the tiles/marker then have to be re-derived when the box returns.

The first fix (`07698608`) made the **seam** re-measure itself: `renderLocationPreview` compares
`map.getSize()` against `host.clientWidth/Height` on every render, and a per-host `ResizeObserver`
re-measures when the box changes. That is correct, and measured in the real app
(`.freebuff/dash-map-remeasure.cjs`, 10/10 in headless Chromium). It is also **not sufficient on its
own**, because it makes a visible defect depend on an observation being delivered: the widget's own
collapse/expand is a state change, and that is a signal the app owns regardless of the browser.

The rule now: **a widget's state change is the deterministic repair moment.** `MapWidget` registers
`onStateChange` on its `WidgetRegistry` lifecycle, and on any non-mini state it re-renders the preview
through the same seam call the mount uses — the seam does the repair (re-measure + re-apply the stored
view), the widget only says "now". The collapsed half is a no-op, and a slot with no rendered place
(or the empty card) is left alone rather than drawn.

Why the location preview needed this and the ROUTE previews did not: `renderMiniRouteMap` calls
`fitBounds` on every render, which re-derives the view from the **live** container size, so a stale
measurement is corrected by the next render. A location preview `setView`s a fixed centre/zoom, which
`invalidateSize()` cannot fix on its own (it re-measures, then re-centres on the OLD box) — the seam's
`remeasurePreview` exists for exactly that, and something has to call it.

**Reproduced, not inferred.** `.freebuff/dash-map-expand.cjs` walks the orders the earlier harness did
not (expanded-first mount, real header taps, the grid-span width change a mini slot takes, a re-mount
while collapsed, a hidden host revealed) and reports each one in step. Its last scenario neuters
`ResizeObserver` so no observation can arrive: **before the hook the instance stays 0×0 on a visible
1224×198 host — byte for byte the reported DOM — and after it the same sequence is repaired to
1224×198.** Pinned by `MapWidget.tests.js` (the registered hook, the mini no-op, the same
target/zoom/place, and the two no-place cases) with both halves mutation-checked.

**Still open, deliberately:** a collapsed dashboard SECTION (`.dw-section.collapsed
.dashboard-widget-grid { display:none }`) is not a widget state change, so a map inside it still
relies on the seam's own observation — and the same is true of any other ancestor-driven hide. The
canonical fix for that is a shared "re-measure the previews under this root" seam call the section
toggle can make; it is not added here because the report is the widget's own collapse.

### 5.6 The detail place previews painted a fixed OSM raster (`map-preview-consistency-2026-09`)

See 6.4. Favourites and Discovery drew a static `tile.openstreetmap.org` background instead of a map,
so neither honoured the basemap preference and both went blank offline; Favourites' version was also
a link out of the app. They now use the canonical host on a private instance
(`renderLocationPreview`) and hand off the in-app read-only viewer.
Pinned by `panel-content.tests.js` (both panels), `mapLeaflet.tests.js` (the seam's behaviour:
private instance, in-place place swap, teardown, fail-closed, the ACTIVE basemap layer, the canonical
pin) and `js/components/map-leaflet/{preview,index}.tests.js`.

### 5.7 A viewer's sidebar is folded — and it lists the places on the map

A bare viewer (Favourites / Discovery "Open on map", the Active Trip Points handoff, a private preview
drill-in) had **no sidebar at all** — the CSS hid it for every mode except the route preview — while
its map drew the very places it then refused to enumerate. Reported as *"the map is showing in a
column because to the right we should show the sidebar. can we make the sidebar collapsed but the
user can also expand it? we should show the available POIs. if route is not loaded we do not show
Stops"*.

The rule now:

- **Every viewer keeps the sidebar, folded.** `.mp-readonly-mode .mp-sidebar` is `display: flex` in
  both variants; only the *starting* state differs by mode: a viewer opens on the 45px rail, an
  editor opens with its column out, and a stored choice (either direction) wins over both
  (`_syncSidebarCollapsedToMode` ← `td_map_sidebar_collapsed`, whose third "never chosen" answer is
  what lets the mode pick the default). The grip is wired in the shared READ-surface block, above the
  viewer return — below it, a viewer's rail opened folded with a **dead** grip and the lists were
  unreachable.
- **The POIs tab is filled in a viewer.** A read-only mount used to fill only the Stops list, so its
  POIs badge and list sat empty. `_renderReadOnlyPois` lists what the mount IS: a route viewer's
  **tagged places** (the `_isRoutingWaypoint` split the editor uses, so one route reads the same in
  both modes), and every point of a **places viewer** (no route ⇒ nothing can be a stop). Rows are
  the editor's read-only vocabulary — icon, name, type label, coordinates in the title — with no type
  picker, no ✏️/🗑️ and no `role="button"`; the empty state uses `panel.map.noPoisViewerDesc` instead
  of the editor's "tag a stop with the ⋮ menu" (a viewer has no ⋮ menu).
- **The panel's other switches are live.** The `Map markers` switch and the hidden-markers explainer's "Show my places" button are rendered inside the POIs panel, so a viewer shows them too — and both were wired below the viewer return (dead controls), with the remembered OFF preference never applied, so a viewer drew the very markers the user had switched off. Both moved into the shared READ-surface block; the switch is a reading action (a map preference, not route content), so it is available in both modes, and the explainer's button rides it.
- **No route ⇒ no Stops.** `showStopsTab` follows the one predicate that answers "does this mount
  carry a route" (`_readOnlyHasRoute`: ≥2 routing waypoints, or supplied geometry). With the Stops tab
  gone a lone POIs tab would be chrome that says nothing, so the strip is skipped entirely and the
  POIs panel becomes a `role="region"`; `_activateSidebarTab` also falls back to POIs, so a remembered
  `stops` tab can never hide both panels.

This also fixed a **data** bug the tests uncovered: the read-only mount built its waypoint records by
hand and dropped the POI identity (`pointType` / `customPointType` / the legacy `routing` flag), which
the editable paths had already been fixed for (`_seedWaypoint`). A saved route containing a water
cache or a camp marker therefore opened in a viewer with that place **promoted to a routing stop** —
in the route line, in the Stops list, and with no POI badge. The viewer branch now seeds through the
same helper (taking only the caller's `origin`/`dest` role verbatim).

Pinned by `MapPanel.tests.js` 39b (folded default, the grip's expansion + persistence, a stored
choice in both directions, no Stops tab/panel/count in a route-less viewer, the `role="region"`
fallback, the POI rows and their read-only shape, the empty-state copy in both locales, the markers
switch applying a remembered OFF and turning it back on from the sidebar, its explainer's button,
and the route viewer's Stops-vs-POIs split) and by 3 + 30 (the CSS rule and the stored-collapse
contract).

### 5.8 A stop pin was clickable on ONE preview and inert on every other (`stop-pin-nav-2026-09`)

A numbered stop chip is drawn by ONE seam (`mapLeaflet.renderMiniRouteMap` → `syncMiniRouteStops`),
so it appears on every private preview that passes `stops:` — the Trip Route panel's own map and the
trip designer's preview card. The click wiring, though, was bound **per host inside the panel**, so:

- a pin on the **designer's card** announced nothing (no listener on that host at all),
- the panel's own press only **flashed the row** — it never reached the stop's check-in,
- and every chip announced the **last** stop: the detail was captured with a `var` inside the drawing
  loop, so all three closures shared one binding (`fresh[0]` reported stop 4's ordinal).

A second defect surfaced from the same place: the pointer cursor was registered as a *second*
`marker.on('add', …)`, and on the pin stubs (which replace rather than append a handler list) it ate
the accessible name — the enriched `aria-label` / `title` that carry the stop's **name, day and
arrival time** never landed.

The rule now:

- **The seam ANNOUNCES; one listener elsewhere decides.** `announceStopPress(host, marker, stop)`
  dispatches exactly one bubbled `td-stop-pin-click` on the host, carrying the chip's own **ordinal**
  (its position in the whole chain — the number it paints, and the only identity a chip and a waypoint
  row state identically), the chain index and the stop's name. The chip learns nothing about panels,
  so a pin on any present or future private preview reaches the same destination for free.
- **The destination is the Trip Route panel, and it is opened only when it is not already up.**
  `TripRouteFullWidget` installs ONE document-level listener at load (the sheet mounts and unmounts
  many times; the pins that reach it live on other surfaces, so the wiring cannot belong to a panel
  lifetime). It reveals the row in the mounted panel, and calls `globalOpenWidgetFullPanel('TripRoute')`
  only when no panel carries that row — re-mounting to reach a row the panel already shows would
  rebuild the Leaflet preview under the user (`mountPanel()` is synchronous, so no polling is needed).
- **"…and check-in" is literal.** The revealed row flashes, then the focus moves to **that row's**
  check-in button (`{ preventScroll: true }`). A stop already checked in has no button, so the row
  itself takes the focus instead of the press landing nowhere.
- **One press opens one thing.** The chip's own DOM click is `stopPropagation()`-ed on the way out,
  because the chip sits inside hosts that are themselves one big tap target (the designer's card opens
  the Map panel from a press anywhere on it) — without it, one press opened two different panels.
- **The press stays a shortcut, not a control.** The chip keeps `role="img"` + its spoken name; the
  keyboard path to a check-in is the row list, which is a real list of real buttons. Making a 20px map
  chip the primary control would also have failed the touch-target floor.

Pinned by `js/components/map-leaflet/preview.tests.js` (the announcement, its bubble, the per-chip
closure, the propagation stop) and `TripRouteFullWidget.tests.js` group 10 (reveal in place, no
remount, focus the check-in, the row fallback, open-when-closed, refusal and no-op paths), with
real-browser proof in `.freebuff/stop-pin-nav.cjs` (20/20: the chips and their names, a real Leaflet
press, the row flash, the focus, the surviving map instance, no second panel, and a foreign host's
announcement reaching the same row).

---

### 5.9 A live trip's own map drew no covered track — and the panel's split was a stop ahead (`covered-track-2026-09-20`)

**Report:** "so a live trip shows the track actually behind the user."

**What was there.** The covered/remaining split existed, but only in `preview.mjs` and only
one surface asked for it. Two defects sat under that:

1. **The Active Trip Trip Route card (`TripRouteWidget`) — the live trip's OWN map — drew
   one private solid polyline.** It built the line itself (`createRoutePolyline`) instead of
   going through a shared track, so the one place a trip is actually being walked was the
   one place the walked track was invisible.
2. **`TripRouteFullWidget` split on the stop still AHEAD.** It took the vertex of
   `WaypointCheckins.currentWaypoint` — the first waypoint with NO check-in, i.e. the one
   the user is walking TOWARD — so the leg in progress was painted as already behind them.

**The rule now.** WHERE the covered track ends is one shared answer,
`RouteUiHelpers.routeCoveredEndIndex({ stopPositions, doneIndices, lineLength, complete,
stopChain })`: the last stop the user CHECKED IN (a check-in is the fact the user asserted;
with none there is no split), the last vertex when every stop is checked in, and — on a
manual route with no calculated geometry — the stop's position on the stop chain, because
`geoIndex` is -1 for every stop there. Stops are matched by their ORIGINAL waypoint index:
`routeStopPositions` drops a stop with no coordinates, so array position would slide every
later stop by one and put the split on the wrong vertex.

HOW it is drawn is the other half, in the `preview.mjs` seam: `buildRouteTrackLayers` /
`addRouteTrackLayers` / `updateRouteTrack` / `removeRouteTrackLayers`, exposed as
`mapLeaflet.drawRouteTrack`. The covered half is the shared cyan, the remaining half the
lighter dashed slate, both pivot on the SAME vertex (no gap), and the position dot marks
that vertex. A split at either END of the line is not a split (one half would be empty), so
the plain line is drawn — `normalizeRouteSplitIndex` owns that test, for both surfaces.

**Consequence to know:** checking in at the ORIGIN answers vertex 0, which the seam refuses
as a split — correct (nothing is behind you yet), and why the panel now forwards the rule's
answer verbatim: its old `> 0` guard silently restated the "is this a usable split" rule.

**Tests:** `js/route-ui-helpers.tests.js` ("routeCoveredEndIndex — the walked track ends at
the last CHECK-IN"), `js/components/map-leaflet/preview.tests.js` (the track group),
`TripRouteWidget.tests.js` 16c (the card asks the seam, and a new check-in reaches the map
on the next read), `TripRouteFullWidget.tests.js` 10b (the off-by-one: two check-ins end on
vertex 2, never the next stop's 4).

### 5.10 A view-only map showed no POIs at all (`viewer-pois-2026-09-20`)

**Report:** "Map view - view only, on the POI tab or mapview the pois are not shown."

**What was there.** The panel's viewer branch already goes to some trouble to keep a
place's POI identity (`_seedWaypoint` copies `pointType` / `customPointType` / the legacy
`routing:false` mark, and migrates a legacy type key to the canonical one). Everything
upstream of it threw that away:

1. **`mapLeaflet.openReadOnlyLocationsMap` rebuilt every point as `{lat, lon, name,
   type}`.** That is the seam Favourites, Discovery and the Active Trip panel's own
   fallback all open through, so every tagged place arrived as a ROUTING stop:
   `_isRoutingWaypoint` returned true, `_renderReadOnlyPois` skipped it (`hasRoute &&
   _isRoutingWaypoint(wp) → continue`), the POI tab read "No points of interest yet", and
   the pin on the map was an anonymous numbered stop instead of the 💧 / 🛖 the user
   tagged. `notes` and `elev` rode the same way.
2. **`ActiveTripFullWidget._atfRouteMapPoints` did the same**, and additionally derived
   each point's ROLE from its ARRAY POSITION — so a tagged place at either end was handed
   `origin` / `dest`.
3. **The panel took the caller's role verbatim for every point.** Right for a routing
   stop; for a tagged place it made a water cache at the end of the array read ⛶ / 🏁,
   because `_renderWaypointMarkers` gives the role icon priority over the point-type icon
   — listed under POIs yet painted as an endpoint.

**The rule now.** A seam PASSES THE RECORD THROUGH and overrides only what it owns: the
numeric coordinates, a display name, a default role. A caller that needs to add a role
still may — but the PANEL owns the one rule that a POI is never an endpoint: the caller's
`type` is applied only when `_isRoutingWaypoint` agrees. Same shape as the rest of this
document: one owner per decision, and the surface that draws it decides nothing.

**Consequence to know:** a viewer handed only TAGGED places has no route at all
(`_readOnlyHasRoute()` is false), so the Stops tab drops out and every point is a POI —
that is the documented "if route is not loaded we do not show Stops" split, not a missing
list.

**Tests:** `src/components/mapLeaflet.tests.js` (the tagged-point group: a place's
`pointType`, a custom label, `routing:false` + notes + elevation, and the fields the seam
still normalizes), `MapPanel.tests.js` ("A POI is never crowned an endpoint" — a tagged
place at either end of the array stays `waypt`, a routing stop keeps its role, and the
rows land in the right list), `ActiveTripFullWidget.tests.js` (the map handoff carries the
POI identity). Real-browser proof: `.freebuff/viewer-pois.cjs` (5/5) — the Active Trip's
Open-full-map viewer AND the reference-location seam both list the tagged places and draw
them with their POI glyphs.

## 6. Open items

### 6.1 The rail's Map tab cannot draft (needs a decision)

In a non-deployed shell the rail Map tab runs `globalShowPanel('map')` with **no props** → condensed
card → read-only canvas. There is no route to edit and the POI library is withheld from a viewer, so
the planning user's only drafting entries are *Saved Routes → New Route* and Discovery/Favourites →
*Create route*. Either the tab should open the empty **editable** canvas, or the viewer should offer a
**New Route** door.

### 6.2 The dashboard "My Location" card opens an editable canvas (needs a decision)

A preview of ONE place taps through to the generic canvas — an editable planning surface centred on
home. Every other preview hands off a read-only viewer for what it showed. The likely target is the
same read-only location viewer Favourites uses.

### 6.3 Basemap-id drift — FIXED (`map-basemap-one-source-2026-09`)

`MAP_CONFIG.tiles` owns the basemap list, but `MapPanel` hardcoded
`['osm','topo','satellite','terrain']` for its picker **plus** its own `TILE_LABELS`/`TILE_ICONS`
maps. It agreed with the config on the day; a fifth configured tile would have been invisible in the
picker, and the labels could drift from the config silently. (The second hardcoded copy was
`QuickMapPanel`'s; that panel is gone — see 6.5.)

**The contract now:** `MAP_CONFIG.tiles` is the ONE basemap list, and it carries its own
presentation — `label` (short picker label, falls back to `name`) and `icon` (optional; an entry with
no icon renders label-only rather than an invented glyph). It reaches every picker through a new
shared seam, `mapLeaflet.tileOptions()`, which returns `[{ id, label, icon, name }]` **in config
order** and skips entries with no id. Adding a basemap is therefore a config-only edit: it appears in
the picker, in the drawn layer (`createBaseLayer` → `activeTileId`, both already config-driven) and
in the previews.

Two supporting rules fell out of it:

- **Order decides the default.** The FIRST configured tile is the default basemap, so
  `MAP_CONFIG.defaults.tileId` is gone — a second declaration could only disagree with the array. A
  persisted `mp_activeTile` that is no longer configured now adopts the first configured tile
  (`_resolvePanelTile`), because that is the layer the map itself already falls back to; the pill must
  not claim a basemap nothing is drawing.
- **`MapView.html`'s modal** (the fullscreen *preview* modal) now boots on `mapLeaflet.activeTileId()`
  instead of the legacy `mapview_base_tile` key (which had **no writer anywhere** — the canonical key
  is `mp_activeTile`) or `defaults.tileId`. With its old literal `'osm'` fallback, a config whose first
  tile was not `osm` re-created the modal on a layer no other surface was showing.

**The one remaining manual mirror, and why it stays manual:** `js/offline-cache.mjs`
`TILE_HOST_PATTERNS` lists the tile hosts the worker may cache cache-first. It is *not* derived from
`MAP_CONFIG`: it is the allowlist that decides the worker's caching surface, and a map-config edit
must not be able to widen it on its own. The cost of that choice is a mirror, so the mirror is now
**guarded** — `js/offline-cache.tests.js` fails with the tile id when a configured basemap's host is
missing from the list (proven by mutation: a `tiles.example.com` basemap fails the run). A new basemap
is one reviewed line there, never a silent blank grid offline.

### 6.4 Preview tiles that ignore the preference — FIXED (`map-preview-consistency-2026-09`)

The Favourites/Discovery detail previews were a static `tile.openstreetmap.org` image built from a
hand-rolled Slippy formula (duplicated in both panels), so they ignored the basemap choice — a
topo-warmed offline route still showed an empty box. Favourites' tile also linked *out* to
openstreetmap.org while the ⋯ next to it opened the canonical read-only viewer.

Both now build the canonical host (`mapPreviewHtml({ id: null })`) and draw through the new
`mapLeaflet.renderLocationPreview` / `destroyLocationPreview` seam — a PRIVATE single-place instance
that paints `createBaseLayer(L, activeTileId())` (the user's basemap, and the tiles the service
worker has cached) and marks the place with the canonical location pin. Private rather than shared
because the detail subpanel STACKS: the Add/Edit subpanel's `SetLocationPicker` preview holds the
shared `#map-view-modal`, so a second shared host would strand the modal in whichever booted last.
Favourites' preview also stopped linking out — its tap now runs the same in-app read-only viewer as
its ⋯ "Open on map" item, which retires the second half of this item.

**Still open (minor):** `js/route-actions.mjs` `_pdfTileTemplate()` exports the PDF over
`cfg.tiles[0]`, never `activeTileId()`.

### 6.5 `QuickMapPanel` retired (`map-preview-consistency-2026-09`)

**Was:** `globalThis.QuickMapPanel.show({ title, lat, lon, name, points, onClose })` — a lightweight
modal overlay map with its own tile picker. **Finding:** no live caller (only the shell include, the
i18n dictionary and the legacy manifest carried it) and a duplicated vocabulary — its own
`TILE_IDS`/`TILE_LABELS`/`_createTileLayer`, a **private** `L.map()` instance outside the shared
singleton, its own marker icons, and no `mp_activeTile` persistence (so the basemap choice it made
was invisible to every other surface).

**Decision: retire, do not fold.** I checked each capability against the canonical map before
deleting, and every one already exists in a seam a real surface uses:

| `QuickMapPanel` behaviour | Canonical owner |
|---|---|
| view one place / a list of points on a map | `mapLeaflet.openReadOnlyLocationsMap` → read-only `MapPanel` viewer |
| click on the map to place a point, then act on it | `MapPanel` editor draft pin (+ commit as a stop); `SetLocationPicker` for "give me the coordinates" |
| switch basemap | `createBaseLayer(L, activeTileId())` — shared, and **persisted** |
| close and hand a result back | `MapPanel`'s `beforeShellNav` leave guard + commit CTA |

What it did *not* have — the drawing kit, the route/step/distance overlays, elevation, the offline
tile warm and the read-only mode — was exactly what its absence of callers made moot. There was no
unique behaviour left to fold, so folding one would have been inventing a caller for a dead surface.

**Removed with it:** `src/panels/QuickMapPanel.mjs`, `src/panels/QuickMapPanel.css`, both
`index-shell.html` includes, its `quickmap.title` / `quickmap.close` / `quickmap.youAreHere` /
`quickmap.addWaypoint` i18n keys (EN + ES — no other surface referenced them) and its
`src/panels/QuickMapPanel.mjs` row in `scripts/window-namespace-repo-baseline.json`. The legacy
manifest moved its entry from `entries` to `removed`, which is now the pin: `audit:legacy-manifest`
fails if the path reappears. Comments that named the panel as a peer consumer
(`mapLeaflet.js`, `SavedRoutesPanel.mjs`, `audit-map-overlay-ownership.mjs`) were reworded.

---

## 7. How this is enforced

| Contract | Where it is pinned |
|---|---|
| overlay ownership / open-time teardown | `scripts/audit-map-overlay-ownership.mjs` (+ `.tests.js`), `js/components/map-leaflet/overlay-ownership.mjs` |
| a retired map surface stays retired | `docs/legacy-manifest.json` `removed[]` → `audit:legacy-manifest` (fails if the path exists again) |
| a detail place preview draws the canonical host, privately | `panel-content.tests.js` ("Favourites + Discovery detail map previews…"), `mapLeaflet.tests.js`, `js/components/map-leaflet/preview.tests.js` |
| condensed card expands as a viewer | `MapPanel.tests.js` 38 |
| a viewer reads and does not edit | `MapPanel.tests.js` 39 |
| a viewer's POI list holds the tagged places it was handed, and never crowns one an endpoint | `MapPanel.tests.js` ("A POI is never crowned an endpoint"), `mapLeaflet.tests.js` (tagged-point group), `ActiveTripFullWidget.tests.js`; real-browser proof in `.freebuff/viewer-pois.cjs` |
| a viewer's sidebar is folded but expandable, lists its POIs, hides Stops with no route, and keeps its markers switch live | `MapPanel.tests.js` 3, 30, 39b |
| a plain mount starts clean; a draft survives; a discard is not resurrected | `MapPanel.tests.js` 40 |
| on-trail Map opens the trip's route read-only | `TripDialerWidget.tests.js` (k/k2/k3), `TripDialerFullWidget.tests.js` |
| the designer/Briefing/AT preview draws a real route (and its geometry) | `TripRouteWidget.tests.js`, `TripRouteFullWidget.tests.js`, `TripMapPreviewCard.tests.js` |
| a stop pin announces the stop it names, once, from any preview | `js/components/map-leaflet/preview.tests.js` ("a pin press ANNOUNCES the stop it names") |
| a pin press reaches that stop's row and check-in, without remounting the panel | `TripRouteFullWidget.tests.js` 10; real-browser proof in `.freebuff/stop-pin-nav.cjs` |
| a live trip's line splits at the last CHECK-IN (never the stop ahead) | `js/route-ui-helpers.tests.js` ("routeCoveredEndIndex"), `TripRouteFullWidget.tests.js` 10b |
| both live surfaces draw that track through the shared seam | `js/components/map-leaflet/preview.tests.js` (the covered/remaining group), `TripRouteWidget.tests.js` 16c, `TripRouteFullWidget.tests.js` 10b |
| one map surface, one seam | `js/components/map-leaflet/index.tests.js` (static cross-seam imports) |
| a preview shares the basemap, pin and teardown contract | `MapWidget.tests.js` ("the preview is drawn by the canonical location seam"), `mapLeaflet.tests.js`, `js/components/map-leaflet/preview.tests.js` |
| a collapsed widget's preview is repaired when it is expanded | `MapWidget.tests.js` ("a collapse → expand repairs the preview (WidgetRegistry onStateChange)"); real-browser proof in `.freebuff/dash-map-expand.cjs` |
| the configured basemap list is the ONE source of the tile picker | `js/components/map-leaflet/tile-cache.tests.js` (`tileOptions`), `MapPanel.tests.js` 41, `src/components/mapLeaflet.tests.js` (`tileOptions` on the real stack) |
| every configured basemap is actually cacheable offline | `js/offline-cache.tests.js` ("every configured basemap host is on the tile allowlist") |

## 8. References

- `js/components/map-leaflet/overlay-ownership.mjs` — who may paint what on the shared map
- `docs/saved-routes-and-map-view-architecture.md` — Saved Routes / Map view architecture
- `docs/god-file-decomposition-plan.md` — MapPanel + SavedRoutesPanel extraction sequencing
- `AGENTS.md` §8 — Map module, one route preview per surface region
- `TODO` — the audit entry with the per-surface inventory and the same open items
