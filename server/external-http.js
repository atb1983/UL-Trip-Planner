'use strict';

/**
 * server/external-http.js — PR-R1.6 unified external-provider transport.
 * =====================================================================
 *
 * Every server-side call to an external provider (Turnstile, Wikipedia,
 * Overpass, and any future weather/NASA/IPGeolocation/Unsplash/map client)
 * goes through externalFetch() so the transport policy lives in one place:
 *
 *   - Bounded timeout: every request is aborted after `timeoutMs`
 *     (default 10s) via AbortController. No request can hang the event
 *     loop or a route indefinitely.
 *   - Response-size cap: the body is streamed and counted; a response over
 *     `maxBytes` (default 2MB) is rejected with TOO_LARGE before it can be
 *     buffered into memory.
 *   - Retry with jitter: only idempotent methods (GET/HEAD/OPTIONS) are
 *     retried automatically; callers may pass `retryable: true` for a
 *     non-idempotent method they know to be a safe read (e.g. Overpass
 *     POST queries). Backoff is exponential with jitter, retries are
 *     bounded (default 1).
 *   - Redacted logging: the URL is logged as protocol + host + path only —
 *     query strings (which may carry API keys) and bodies are never
 *     written to the log.
 *   - Stable public errors: failures throw ExternalRequestError with a
 *     stable `code` (TIMEOUT, NETWORK, TOO_LARGE, HTTP_429, HTTP_5XX,
 *     HTTP_ERROR, BAD_JSON) and no upstream secrets or stack traces in the
 *     message.
 *
 * The module is dependency-free (global fetch) and accepts an injectable
 * `fetchImpl` for contract tests.
 */

const DEFAULT_TIMEOUT_MS = 10000;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
const DEFAULT_RETRIES = 1;
const IDEMPOTENT_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Stable, safe error class for upstream failures. Never includes secrets. */
class ExternalRequestError extends Error {
  constructor(code, message, extra) {
    super(message);
    this.name = 'ExternalRequestError';
    this.code = code;
    if (extra && extra.status !== undefined) this.status = extra.status;
    // The provider's OWN error code (OpenRouteService's 2010, for instance),
    // when its failure body states one. It is a bounded token, never the body:
    // a failure body can echo request content, and a code is what names the
    // reason without carrying any of it.
    if (extra && extra.providerCode) this.providerCode = String(extra.providerCode);
  }
}

/** The provider's own error code from a failure body, or ''. Never the body. */
function providerErrorCode(text) {
  if (!text) return '';
  try {
    const data = JSON.parse(text);
    const raw = (data && data.error && data.error.code) || (data && data.code);
    const code = String(raw == null ? '' : raw).trim();
    // Digits/letters/dash/underscore, short: a code, not a message.
    return /^[A-Za-z0-9_-]{1,32}$/.test(code) ? code : '';
  } catch (_) {
    return '';
  }
}

/** protocol + host + path only — query strings (API keys) never logged. */
function redactUrl(url) {
  try {
    const parsed = new URL(String(url));
    return parsed.protocol + '//' + parsed.host + parsed.pathname;
  } catch (_) {
    return '<unparseable-url>';
  }
}

/** Exponential backoff with 50–100% jitter so retry storms desynchronize. */
function jitteredDelay(attempt, baseMs = 250) {
  const exponential = Math.min(Math.pow(2, attempt), 8) * baseMs;
  return Math.floor(exponential * (0.5 + Math.random() * 0.5));
}

/**
 * Stream the response body, rejecting over the size cap.
 *
 * When `binary` is true the raw bytes are returned as a Node Buffer
 * (no UTF-8 conversion) — required for PNG/image tile proxies where a
 * lossy utf8 round-trip would corrupt the payload.
 */
async function readBodyWithLimit(res, maxBytes, url, binary) {
  if (!res || !res.body || typeof res.body.getReader !== 'function') {
    const fallbackText = typeof res.text === 'function' ? await res.text() : '';
    if (Buffer.byteLength(fallbackText) > maxBytes) {
      throw new ExternalRequestError('TOO_LARGE', `Response from ${redactUrl(url)} exceeded ${maxBytes} bytes`);
    }
    const buf = Buffer.from(fallbackText, binary ? 'latin1' : 'utf8');
    return { text: fallbackText, buffer: buf, bytes: buf.length };
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch (_) { /* best-effort */ }
      throw new ExternalRequestError('TOO_LARGE', `Response from ${redactUrl(url)} exceeded ${maxBytes} bytes`);
    }
    chunks.push(value);
  }
  const buf = Buffer.concat(chunks);
  if (binary) return { buffer: buf, bytes: total };
  return { text: buf.toString('utf8'), bytes: total };
}

/**
 * Perform an external request with the unified policy.
 *
 * @param {string} url - Absolute URL.
 * @param {Object} [options]
 * @param {string} [options.method] - HTTP method (default GET).
 * @param {Object} [options.headers]
 * @param {string|Buffer} [options.body]
 * @param {number} [options.timeoutMs] - Abort timeout (default 10000).
 * @param {number} [options.maxBytes] - Response-size cap (default 2MB).
 * @param {number} [options.retries] - Retry attempts after the first
 *   (default 1). Only idempotent methods are retried unless retryable is
 *   set.
 * @param {boolean} [options.retryable] - Allow retries for a non-idempotent
 *   method the caller knows is a safe read.
 * @param {boolean} [options.binary] - Return the body as a raw Buffer
 *   (`buffer`) instead of a UTF-8 string (image/tile proxies).
 * @param {Function} [options.fetchImpl] - Injectable fetch (tests).
 * @param {Object} [options.logger] - Logger (default console).
 * @returns {Promise<{status: number, ok: boolean, text?: string, buffer?: Buffer, bytes: number, json(): object}>}
 */
async function externalFetch(url, options = {}) {
  const {
    method = 'GET',
    headers = {},
    body,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxBytes = DEFAULT_MAX_BYTES,
    retries = DEFAULT_RETRIES,
    retryable = false,
    binary = false,
    fetchImpl = globalThis.fetch,
    logger = console,
  } = options;

  const safeUrl = redactUrl(url);
  const upperMethod = String(method).toUpperCase();
  const attempts = 1 + Math.max(0, retries || 0);
  let lastError = null;

  for (let attempt = 0; attempt < attempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        method: upperMethod,
        headers,
        body,
        signal: controller.signal,
      });
      // Keep the abort timer armed through the body read: the timeout must
      // bound the whole operation, not just the request-headers phase, so a
      // slow-drip body under the size cap cannot outlive the timeout.
      let bodyRead;
      try {
        bodyRead = await readBodyWithLimit(res, maxBytes, url, binary);
      } finally {
        clearTimeout(timer);
      }
      const { text, buffer, bytes } = bodyRead;
      logger.log(`[external-http] ${upperMethod} ${safeUrl} → ${res.status} (${bytes} bytes)`);
      if (res.status === 429) {
        throw new ExternalRequestError('HTTP_429', `Rate limited by ${safeUrl}`, { status: 429 });
      }
      if (res.status >= 500) {
        throw new ExternalRequestError('HTTP_5XX', `Upstream error from ${safeUrl} (HTTP ${res.status})`,
          { status: res.status, providerCode: providerErrorCode(text) });
      }
      if (res.status >= 400) {
        throw new ExternalRequestError('HTTP_ERROR', `Upstream error from ${safeUrl} (HTTP ${res.status})`,
          { status: res.status, providerCode: providerErrorCode(text) });
      }
      const result = {
        status: res.status,
        ok: res.ok,
        bytes,
        json() {
          if (text === undefined) {
            throw new ExternalRequestError('BAD_JSON', `Binary response from ${safeUrl} has no text body`);
          }
          try {
            return JSON.parse(text);
          } catch (_) {
            throw new ExternalRequestError('BAD_JSON', `Non-JSON response from ${safeUrl}`);
          }
        },
      };
      if (binary) result.buffer = buffer;
      else result.text = text;
      return result;
    } catch (err) {
      clearTimeout(timer);
      const isTimeout = err && (err.name === 'AbortError' || err.code === 'TIMEOUT');
      const isNetwork = err && (err instanceof TypeError || err.code === 'NETWORK');
      const retriableStatus = err && (err.code === 'HTTP_429' || err.code === 'HTTP_5XX');
      const mayRetry = (isTimeout || isNetwork || retriableStatus)
        && (retryable || IDEMPOTENT_METHODS.has(upperMethod));
      if (mayRetry && attempt < attempts - 1) {
        lastError = err;
        const delay = jitteredDelay(attempt);
        logger.log(`[external-http] ${upperMethod} ${safeUrl} retry ${attempt + 1}/${attempts - 1} in ${delay}ms (${err.code || err.name || 'error'})`);
        await new Promise((resolve) => setTimeout(resolve, delay));
        continue;
      }
      if (isTimeout) {
        throw new ExternalRequestError('TIMEOUT', `Request to ${safeUrl} timed out after ${timeoutMs}ms`);
      }
      if (err instanceof ExternalRequestError) throw err;
      if (isNetwork) {
        throw new ExternalRequestError('NETWORK', `Network error for ${safeUrl}: ${err.message}`);
      }
      throw err;
    }
  }
  // Unreachable when attempts >= 1; defensive fallback.
  throw lastError || new ExternalRequestError('NETWORK', `Request to ${safeUrl} failed`);
}

module.exports = {
  DEFAULT_MAX_BYTES,
  DEFAULT_RETRIES,
  DEFAULT_TIMEOUT_MS,
  ExternalRequestError,
  externalFetch,
  jitteredDelay,
  redactUrl,
};
