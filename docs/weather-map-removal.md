# The Weather Map widget was removed (2026-09-13)

**Status:** removed on user request — "we are not using it for now". One commit,
fully recoverable (`git revert <sha>` or `git show <sha>^:path`).

## What it was

A compact OpenWeatherMap tile-overlay card (precipitation / clouds / temperature
/ wind / pressure) on a dark Leaflet base, with a full right-panel variant. It
had three surfaces:

| Surface | Mount point |
|---|---|
| Dashboard grid | `<div id="slot-weather-map" data-widget="WeatherMap">` |
| Trip Designer right inspector | `#td-insp-weathermap-host`, mounted on open |
| Full panel | `globalOpenWidgetFullPanel('WeatherMap')` from the card body |

Tiles never reached the browser with the raw OWM key: a server-owned adapter
fetched them with the resolved key and streamed the PNG back.

## What was deleted

Client:

- `src/views/widgets/WeatherMapWidget.mjs` + `.tests.js` (the compact card)
- `src/views/widgets/WeatherMapFullWidget.mjs` (the full panel)
- `js/weather-map-tiles.mjs` — the shared layer catalogue + tile-URL builder,
  which only those two modules imported
- the dashboard slot, its four DashboardView registries (`DW_ALL_SLOTS`,
  `WIDGET_PLUGIN_MAP`, `WIDGET_NAME_TO_SLOTID`, `DASHBOARD_SLOT_WIDGET_NAMES`,
  `DASHBOARD_SLOT_CATEGORIES`) and its entries in the three
  `DW_SCENARIO_*_ORDER` focus profiles
- the Trip Designer inspector card (`WEATHER_MAP_PREVIEW_TEMPLATE`, the
  open/close mount wiring) and the two `designer.insp.weathermap.*` keys
- the catalogue entry in `src/widgets/widget-catalogue.mjs`, its
  `CANONICAL_IDS` slot in `src/widgets/ids.mjs`, the `registerMeta` entry in
  `src/views/widgets/WidgetCatalogue.mjs`, and the
  `fixtures/plugin-surfaces.json5` surface (which regenerates
  `PluginCatalog.generated.html`)

i18n (EN + ES): `widget.title.weatherMap`, `widget.weatherMap.*` (16 keys),
`widget.gallery.w.slot-weather-map.*`, `designer.insp.weathermap.*` — plus the
duplicate copy of the last two in `TripDesignerView.html`'s inline dict.

Server:

- `GET /api/providers/weather-map/tile/:layer/:z/:x/:y.png` and its
  `WEATHER_MAP_LAYERS` / `WEATHER_MAP_MAX_ZOOM` constants, bounded tile cache
  and cache helpers in `server/api/providers.routes.mjs`, including the
  module's export list

Bookkeeping: the two `WeatherMap*Widget.mjs` entries in
`scripts/window-namespace-repo-baseline.json`.

## What deliberately stayed

- **The `weather` plugin and its data services.** `WeatherService`,
  `OpenWeatherMapProvider`, `js/point-forecast.mjs`, the Forecast / Weather
  Timeline / Weather Full / Hydration widgets and the OpenWeather key panel all
  read live weather and are untouched. Only the *tile overlay* went away.
- **The Open-Meteo `om://` rain layer** (`src/vendor/om-weather-map-layer.js`,
  `scripts/build-om-vendor.mjs`, `mapLeaflet.toggleOmRainLayer` /
  `omRainLayerState`, the CSP entry in `server/bootstrap/middleware.mjs`, the
  `@openmeteo/weather-map-layer` devDependency). It is a *different* feature
  (PR-TF.27) and was already unreachable — `toggleOmRainLayer` has no caller in
  the shipping app, only its own tests. Removing it is its own change, not part
  of this one; it is the largest single piece of dead weight left in the client.
- **`MapPanel`'s RainViewer radar overlay**, which is the live radar surface and
  shares nothing with the removed widget.

## Verification

- `providers.routes.tests.js` passes, now asserting the tile path returns **404**
  rather than 401 — the request runs after `authenticated = false`, so the
  assertion fails if the route is ever re-mounted. The harness's binary/`raw`
  response mode and its two tile stub branches went with the route.
- `TripDesignerView.tests.js` asserts the inverse of the old contract: the
  inspector bundle carries no `WEATHER_MAP_PREVIEW_TEMPLATE`, no
  `td-insp-weathermap` host, and no mount/unmount call.
- `node scripts/audit-widget-plugin-mappings.mjs` and the panel-content
  gallery-key check keep the catalogue, the plugin surfaces and the i18n keys in
  step — the catalogue entry and both gallery keys were removed together, so
  neither reports a dangling id or a missing label.
- `npm run build:plugins` regenerated `PluginCatalog.generated.html` (21.5 →
  21.3 KB) with the `slot-weather-map` surface gone.

## Persisted state: nothing to migrate

A user who had toggled the card had `td_widget_visibility: {"slot-weather-map":
…}` in browser storage. Measured rather than assumed — `src/widgets/ids.mjs` run
in a sandbox against a store holding `slot-weather-map`, a live slot and a bogus
key:

- `load()` returns only canonical ids; the removed slot is absent and every
  other widget keeps its stored value. No throw.
- `save()` re-persists canonical ids only, so the stale key is dropped from the
  store on the next write rather than lingering.
- `isCanonicalId('slot-weather-map')` is `false`, so `toggle()` is a no-op for
  it — nothing can re-add the key.
- `td_widget_order` filters the removed slot the same way.

This is the correct outcome for a *removed* widget: the id is gone from the
catalogue, so the persisted flag for it is meaningless. It is not a key rename
(where the user's explicit toggle must be carried over, as the `slot-trip-prep-at
→ slot-trip-dialer-at` remap above it does), so no migration entry is needed.

## Bringing it back

The removal commit is the reference. Because the surface was wired through the
canonical slot registries rather than a bespoke path, restoring it means
reverting that commit: the widget modules, the catalogue entry, the slot id, the
plugin surface (then `npm run build:plugins`), the i18n keys and the server
route all move together. The server route is the one piece worth re-checking
against OWM's current tile terms before re-enabling.
