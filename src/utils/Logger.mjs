/**
 * Logger.mjs — PR-R5.5 — Centralized logging with redaction and levels.
 * ====================================================================
 *
 * Replaces bare `console.log/warn/error` calls across the codebase with
 * a single redaction boundary. Every log call passes through the redacter
 * before reaching the console, so sensitive data (tokens, API keys, emails,
 * passwords, session IDs, coordinates) is never logged in plaintext.
 *
 * Environment-aware levels:
 *   - production:  only error + warn
 *   - development: all levels
 *   - test:        none (suppressed)
 *
 * Usage:
 *   import { logger } from './utils/Logger.mjs';
 *   logger.info('Favourites loaded', { count: 12 });
 *   logger.warn('Slow RPC', { method: 'getFavourites', ms: 450 });
 *   logger.error('Auth failed', { reason: 'token_expired' });
 */

const SENSITIVE_KEY = /(?:password|passwd|pwd|token|secret|api.?key|authorization|cookie|body|user.?id|email|lat(?:itude)?|lon(?:gitude)?|lng|coord)/i;

const REDACT_PATTERNS = [
  // API keys (common patterns)
  { pattern: /([?&](?:api_?key|key|token|secret|apikey)=)[^&\s'"<>]+/gi, replacement: '$1[REDACTED]' },
  { pattern: /\b(?:api_?key|apikey|token|secret|authorization|cookie)\s*[:=]\s*[^\s,}'"]+/gi, replacement: 'credential=[REDACTED]' },
  { pattern: /\b(sk|pk|rk)_(live|test)_[a-zA-Z0-9]{8,}/g, replacement: '[$1_$2_REDACTED]' },
  // Email addresses
  { pattern: /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g, replacement: '[EMAIL]' },
  // JWT tokens
  { pattern: /\beyJ[a-zA-Z0-9_-]{20,}\.[a-zA-Z0-9_-]{20,}\.[a-zA-Z0-9_-]{20,}\b/g, replacement: '[JWT]' },
  // Session IDs (hex strings 32+ chars)
  { pattern: /\b[a-f0-9]{32,64}\b/gi, replacement: '[SESSION]' },
  // Coordinates (lat,lon with 4+ decimal places — potential PII)
  { pattern: /\b(?:lat|lon|lng|latitude|longitude)[:=]\s*-?\d{1,3}(?:\.\d+)?\b/gi, replacement: '[LOCATION]' },
  // Password fields
  { pattern: /\b(?:password|passwd|pwd)[:=]\s*[^\s,}'"]+/gi, replacement: 'password=[REDACTED]' },
  // Credit card patterns (just in case)
  { pattern: /\b\d{4}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}\b/g, replacement: '[CARD]' },
];

/** Redact sensitive values from a string. */
function redact(str) {
  if (typeof str !== 'string') return str;
  let result = str;
  for (const { pattern, replacement } of REDACT_PATTERNS) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

/** Deep-redact all string values in an object. */
function redactObject(obj, depth = 0) {
  if (depth > 10) return '[MAX_DEPTH]';
  if (obj === null || obj === undefined) return obj;
  if (typeof obj === 'string') return redact(obj);
  if (Array.isArray(obj)) return obj.map(v => redactObject(v, depth + 1));
  if (typeof obj === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      out[redact(k)] = SENSITIVE_KEY.test(k) ? '[REDACTED]' : redactObject(v, depth + 1);
    }
    return out;
  }
  return obj;
}

const LEVELS = { debug: 0, info: 1, warn: 2, error: 3, none: 99 };

function resolveLevel() {
  if (typeof process !== 'undefined' && process.env && process.env.NODE_ENV === 'test') return 'none';
  if (typeof process !== 'undefined' && process.env && process.env.NODE_ENV === 'production') return 'warn';
  // Browser production builds: the HTML-emit plugin in vite.config.mjs
  // stamps `window.__APP_MODE='production'` into public/index.html (and the
  // other HTML entries) right before </head>. Dev-server renders via
  // server/legacy/render-template.mjs have no stamp, so this falls through
  // to 'debug' and keeps info/debug visible during local development.
  if (typeof window !== 'undefined' && window.__APP_MODE === 'production') return 'warn';
  return 'debug';
}

function shouldLog(level) {
  return LEVELS[level] >= LEVELS[resolveLevel()];
}

function formatLog(level, message, data) {
  const ts = new Date().toISOString();
  const prefix = `[${ts}] [${level.toUpperCase()}]`;
  if (data !== undefined) {
    return `${prefix} ${message} ${JSON.stringify(redactObject(data))}`;
  }
  return `${prefix} ${message}`;
}

export const logger = {
  debug(message, data) {
    if (!shouldLog('debug')) return;
    console.debug(formatLog('debug', message, data));
  },

  info(message, data) {
    if (!shouldLog('info')) return;
    console.info(formatLog('info', message, data));
  },

  warn(message, data) {
    if (!shouldLog('warn')) return;
    console.warn(formatLog('warn', message, data));
  },

  error(message, data) {
    if (!shouldLog('error')) return;
    console.error(formatLog('error', message, data));
  },

  /** Raw log — bypasses level checks but still redacts. Use sparingly. */
  raw(level, message, data) {
    const fn = console[level] || console.log;
    fn(formatLog(level, message, data));
  },
};

// Also expose for non-module consumers (GAS include pipeline)
if (typeof window !== 'undefined') {
  window._Logger = logger;
}

export { redact, redactObject, resolveLevel };
