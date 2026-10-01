/**
 * Utils/Net.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Drop-in replacement for server/gas-shim.js's `UrlFetchApp.fetch()` —
 * the GAS-shaped HTTP helper the Phase 22 final sweep left behind in
 * three .mjs holdouts (src/services/WeatherService.mjs, src/services/WeatherCoordinator.mjs,
 * src/services/JournalService.mjs).
 *
 * Why sync instead of Node's built-in `fetch` (which is async):
 *   - The shim's UrlFetchApp.fetch was sync, and the three holdouts
 *     chained it inside synchronous methods (WeatherInteractor
 *     .getWeatherData, JournalService.searchUnsplash, etc.). Going
 *     async would cascade `await` requirements up through
 *     MissionPlanner / SituationReportPresenter / WeatherCoordinator
 *     and through the /api/rpc dispatcher — outside this PR.
 *   - execFileSync('curl', ...) round-trips through the system `curl`
 *     binary the same way the shim's curlFetch did, so error
 *     handling / status-code parsing / headers map identically. No
 *     behavioral drift vs the gas-shim version.
 *
 * Returns the same object shape the shim exposed:
 *
 *   {
 *     getResponseCode: () => number,
 *     getContentText:  () => string,
 *   }
 *
 * Usage:
 *   import { httpFetch } from './Utils/Net.mjs';
 *   const res = httpFetch('https://example.com/api', { muteHttpExceptions: true });
 *   if (res.getResponseCode() === 200) {
 *     const data = JSON.parse(res.getContentText());
 *   }
 */
import { execFileSync } from 'child_process';

/**
 * A URL with its SECRET query values masked, for logs.
 *
 * The error path below used to print the whole URL. For the live weather
 * provider that URL is
 * `https://api.openweathermap.org/data/2.5/weather?lat=..&lon=..&appid=<KEY>`
 * — so every failed fetch wrote the user's OpenWeatherMap key into the server
 * log, which is precisely what AGENTS §3.1/§3.4 forbid (user-supplied provider
 * keys are encrypted at rest and must never be exposed). The rest of the URL
 * is kept because it is what makes the log line useful.
 */
export function redactUrl(url) {
  const s = String(url == null ? '' : url);
  const q = s.indexOf('?');
  if (q < 0) return s;
  const head = s.slice(0, q);
  const tail = s.slice(q + 1);
  const hash = tail.indexOf('#');
  const query = hash < 0 ? tail : tail.slice(0, hash);
  const frag = hash < 0 ? '' : tail.slice(hash);
  const secret = /^(appid|api_?key|key|token|access_?token|secret|sig|signature)$/i;
  const masked = query.split('&').map((pair) => {
    if (!pair) return pair;
    const eq = pair.indexOf('=');
    if (eq < 0) return pair;
    const name = pair.slice(0, eq);
    return secret.test(decodeURIComponent(name)) ? (name + '=[redacted]') : pair;
  });
  return head + '?' + masked.join('&') + frag;
}

export function httpFetch(url, options = {}) {
  const args = ['-s', '-i', '-L'];
  // GAS's `muteHttpExceptions: true` maps to `curl` continuing past
  // 4xx/5xx so we always parse the status from the response headers
  // instead of throwing. The shim default was `--max-time 10` (≈10s),
  // callers can override via `options.timeout` (in milliseconds, the
  // GAS-unit) — anything <1000 is treated as seconds to curl.
  args.push('--max-time', String(options.timeout && options.timeout >= 1000 ? Math.ceil(options.timeout / 1000) : (options.timeout || 10)));

  const method = (options.method || 'GET').toUpperCase();
  if (method !== 'GET') args.push('-X', method);

  if (options.headers) {
    for (const [k, v] of Object.entries(options.headers)) args.push('-H', `${k}: ${v}`);
  }
  if (options.contentType) args.push('-H', `Content-Type: ${options.contentType}`);
  if (options.payload !== undefined) {
    args.push('--data-raw', typeof options.payload === 'string' ? options.payload : JSON.stringify(options.payload));
  }
  args.push(url);

  try {
    const output = execFileSync('curl', args, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
    // curl -i writes headers + a blank line + the body. The shim's
    // parser split on \r\n\r\n and took the last part as the body
    // and the second-to-last part's first line as the status. Same
    // logic here so any status that 302-redirect-follows cleanly.
    const splitIdx = output.indexOf('\r\n\r\n');
    const headerLines = splitIdx >= 0 ? output.slice(0, splitIdx).split('\r\n') : [];
    const body = splitIdx >= 0 ? output.slice(splitIdx + 4) : output;
    const statusLine = headerLines[0] || '';
    const statusCode = parseInt(statusLine.split(' ')[1]) || 200;
    return {
      getResponseCode() { return statusCode; },
      getContentText() { return body; }
    };
  } catch (e) {
    // Mirror server/gas-shim.js's curlFetch error path: log the url
    // and message at error level, then rethrow so the caller's
    // try/catch can degrade gracefully.
    // REDACTED: this URL carries the provider key in its query string (see
    // redactUrl), and a credential belongs in no log line.
    console.error(`Local sync fetch failed for ${redactUrl(url)}:`, e.message);
    throw e;
  }
}
