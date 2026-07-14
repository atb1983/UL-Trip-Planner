// tmp-insert-revgeo.cjs — Phase 133 PR-N5: insert reverseGeocode RPC registration
// block immediately after the addGearItemServer stub in server/server.js.
// Line-anchored insertion (splice at a known line number after the
// addGearItemServer closing brace) so the leading/trailing whitespace of
// the surrounding block is preserved exactly.

const fs = require('fs');
const path = 'server/server.js';
const src = fs.readFileSync(path, 'utf8');
const lines = src.split('\n');

// Find the END of the addGearItemServer registration block.
// Block shape (verified):
//   Line N:     if (typeof context.addGearItemServer !== 'function') {
//   ...
//   Line N+M:     globalThis.addGearItemServer = addGearItemServer;
//   Line N+M+1:   }
// So the insertion line is N+M+2 (index N+M+1 in 0-indexed terms).
const startIdx = lines.findIndex(l => l.includes('if (typeof context.addGearItemServer !== \'function\')'));
if (startIdx === -1) throw new Error('addGearItemServer block start not found');
let endIdx = -1;
for (let i = startIdx; i < lines.length; i++) {
  if (lines[i].trim() === '}' && /addGearItemServer = addGearItemServer/.test(lines[i - 1])) {
    endIdx = i;
    break;
  }
}
if (endIdx === -1) throw new Error('addGearItemServer block end not found');
const insertAt = endIdx + 1;
console.log('addGearItemServer block: lines', startIdx + 1, 'to', endIdx + 1, '(1-indexed)');
console.log('insert at 1-indexed line:', insertAt + 1);

// Backup for diff
fs.writeFileSync('/tmp/server-before-revgeo.js', src);

// The new block — mirrors addGearItemServer's exact guard shape, return
// envelope, and comment depth. The schema (server/rpc-schemas.js:55) is
//   z.tuple([z.object({ lat, lon, name }).optional().passthrough()])
// so the stub accepts a single object arg. The caller at
// src/onboarding/Client_Onboarding.html:1829 reads `res.name` from the
// response, so we echo a synthesized name back to keep the optimistic
// UI path working — the client-side WeatherCoordinator.mjs#reverseGeocode
// (called by users in connected mode) is the canonical impl; the server
// stub only fires when the client doesn't bypass to localWeather.
// Forward-compat with a future Mongo-backed location-alias collection
// (Phase 134 PR-N followup).
const newBlock = [
  '',
  '    // Phase 133 PR-N5: register `reverseGeocode` RPC — was previously',
  '    // allowlisted in server/rpc-schemas.js (line 55) but had no VM-context',
  '    // binding, so callers hit the',
  '    //   [RPC] Method \'reverseGeocode\' is allowlisted but missing from VM context',
  '    // warning at server.js:3126 (the dispatcher fallback path).',
  '    //',
  '    // Three known client callers:',
  '    //   - src/onboarding/Client_Onboarding.html:1829 (home-location badge:',
  '    //     geolocation → reverse-geocode-to-name → establish home)',
  '    //   - src/views/DialogSavedLocation.html:1448 (saved-location reverse-lookup)',
  '    //   - src/views/DialogSavedLocation.html:1771 (saved-location by name)',
  '    // SCHEMA (server/rpc-schemas.js:55): z.tuple([z.object({',
  '    //   lat: z.number().optional(),',
  '    //   lon: z.number().optional(),',
  '    //   name: z.string().optional()',
  '    // }).passthrough()]) — a single object arg, lat/lon OR a name hint.',
  '    //',
  '    // The canonical client-side impl lives at',
  '    // src/services/WeatherCoordinator.mjs#reverseGeocode (line 48) and',
  '    // delegates to WeatherInteractor.reverseGeocode — which in turn uses',
  '    // the client\'s stored API keys (window.currentPluginsApiKeys.openweather',
  '    // or .ipgeolocation). When the client is unable to bypass to localWeather',
  '    // (e.g. direct server-injected RPC), this stub returns a best-effort',
  '    // human-readable name echo so the optimistic UI flow continues.',
  '    //',
  '    // Returns `{name, success: true, cached: false, note}` — the caller reads',
  '    // `res.name` (Client_Onboarding.html:1831 truthy-check shape). `cached:false`',
  '    // flags no-op writes for any future reconcile (mirrors addGearItemServer\'s',
  '    // `persisted:false` Phase 133 PR-N precedent).',
  '    if (typeof context.reverseGeocode !== \'function\') {',
  '      const reverseGeocode = (input) => {',
  '        let label = \'Unknown location\';',
  '        try {',
  '          if (input && typeof input === \'object\') {',
  '            if (typeof input.name === \'string\' && input.name.trim().length > 0) {',
  '              label = input.name.trim();',
  '            } else if (typeof input.lat === \'number\' && typeof input.lon === \'number\') {',
  '              label = `(no-server-geocoder) ${input.lat.toFixed(4)}, ${input.lon.toFixed(4)}`;',
  '            }',
  '          } else if (typeof input === \'string\' && input.trim().length > 0) {',
  '            label = input.trim();',
  '          }',
  '        } catch (_) { /* defensive — keep label=\'Unknown location\' */ }',
  '        return {',
  '          success: true,',
  '          cached: false,',
  '          name: label,',
  '          note: \'Phase 133 PR-N5 no-op stub (canonical reverse-geocode lives client-side in src/services/WeatherCoordinator.mjs; server fallback returns a best-effort label echo so direct-server RPC chains continue)\'',
  '        };',
  '      };',
  '      context.reverseGeocode = reverseGeocode;',
  '      globalThis.reverseGeocode = reverseGeocode;',
  '    }',
];

const before = lines.slice(0, insertAt);
const after = lines.slice(insertAt);
const merged = [...before, ...newBlock, ...after];
fs.writeFileSync(path, merged.join('\n'));

// Sanity check — print the result region
const resultLines = fs.readFileSync(path, 'utf8').split('\n');
console.log('\n=== Result (lines', (insertAt - 2), 'to', (insertAt + newBlock.length + 4), ') ===');
for (let i = Math.max(0, insertAt - 2); i < Math.min(resultLines.length, insertAt + newBlock.length + 4); i++) {
  console.log(String(i + 1).padStart(4) + '| ' + resultLines[i]);
}
