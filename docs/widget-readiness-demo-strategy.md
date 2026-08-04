# Widget readiness and demo-data strategy

## Purpose

A network-backed widget should remain useful when a prerequisite is missing, without making sample values look like live user data. The Forecast widget is the first implementation of this pattern.

## State contract

Every widget that adopts the pattern should resolve these states before rendering:

1. **Live** — required context exists and the provider returned valid data.
2. **Demo: missing location** — the widget can show representative UI, but the user must set a location.
3. **Demo: missing provider setup** — the widget can show representative UI, but an API key or integration is not configured.
4. **Demo: unavailable** — prerequisites appear present, but the provider failed or returned no usable data.

The state must be visible in the widget itself. Use a short `Demo data` badge and an explanatory status notice; do not rely on a tooltip, color alone, or a dashboard-level banner.

## Interaction contract

- Keep the demo card useful: render deterministic, non-persisted sample data through the normal visual renderer.
- Make the entire demo card actionable, while preserving native control behavior for buttons and links.
- On activation, show a localized warning toast explaining the exact missing prerequisite.
- Route directly to the owning setup surface:
  - location → the canonical Set Location panel;
  - provider key → Preferences → API Keys;
  - unavailable → the nearest retry/setup surface.
- Provide a real `<button>` for the explicit setup action so keyboard and assistive-technology users have a direct target.
- Announce the explanation with a status region where the notice is injected.

## Data and security rules

- Demo values are presentation-only. Never persist them, send them to the server, or merge them into a live response.
- Use centralized availability helpers such as `PluginKeyAvailability.computeStatus(pluginId)`; widgets must not inspect or display raw API keys.
- Caller-supplied data is authoritative. A cache, mock provider, or full-panel caller may intentionally provide data even when the browser cannot determine provider status.
- Keep demo dates relative to the current date, and make the first displayed day agree with the renderer’s “Today” label.
- Preserve the live renderer and use the same mount/unmount lifecycle for both modes.

## Localization and testing

Each state needs English and Spanish entries for:

- the data-source badge;
- the explanation;
- the setup action;
- the warning toast.

Regression coverage should verify:

- missing location renders demo data and routes to Set Location;
- missing provider setup renders demo data and routes to its setup surface;
- provider failure renders the unavailable state;
- live/caller-supplied data remains live and does not acquire a demo badge;
- demo listeners are removed on unmount;
- both supported locales render the correct labels.

## Forecast pilot

`src/views/widgets/ForecastWidget.mjs` implements this contract with a deterministic five-day sample, `PluginKeyAvailability.computeStatus('weather')`, localized English/Spanish copy, and focused coverage in `ForecastWidget.tests.js`. Other widgets should reuse the state contract and setup routing rather than copying Forecast-specific markup or sample values.
