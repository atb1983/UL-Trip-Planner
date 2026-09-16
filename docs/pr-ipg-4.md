# PR-IPG-4: Remove ipgeolocation from preferences UI

## Scope

Remove the IP Geolocation plugin card from the Plugins Manager and the IP Geolocation API key entry from the Preferences panel.

## Files changed

| File | Change |
|---|---|
| `src/presenters/PluginsPresenter.js` | Remove `id: 'ipgeolocation'` entry from the plugin catalogue |
| `src/components/PluginsManager.html` | Remove IP Geolocation plugin card |
| `src/panels/PreferencesPanel.html` | Remove IP Geolocation API key entry |
| `src/panels/PreferencesPanel.tests.js` | Update preferences panel tests |
| `src/presenters/PluginsPresenter.tests.js` | Update plugin catalogue tests |

## What users see after this change

- **Plugins Manager:** No IP Geolocation card. The Weather plugin remains (it is still needed for forecasts).
- **Preferences → API Keys:** No IP Geolocation key field. Only OpenWeather (and any other remaining keys) are shown.
- **Route bar / location picker:** No change — the reverse-lookup badge is already simplified in PR-IPG-3.

## Risk

Low — UI cleanup only. No functional changes.

## Validation

- `npm test` — all PluginsPresenter and PreferencesPanel tests pass
- `npm run lint` — no lint errors
- Manual: open Plugins Manager → verify IP Geolocation card is gone
- Manual: open Preferences → API Keys → verify IP Geolocation field is gone
