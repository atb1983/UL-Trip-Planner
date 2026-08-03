'use strict';

/**
 * Structured operational logging seam.
 *
 * Callers provide a small event code and safe context. This module owns the
 * privacy policy and output shape so operational logs cannot accidentally
 * grow request bodies, credentials, user identifiers, or precise locations.
 * The sink is injectable for tests and alternate transports.
 */

const SENSITIVE_KEY = /(?:password|passwd|pwd|token|secret|api.?key|authorization|cookie|body|user.?id|email|lat(?:itude)?|lon(?:gitude)?|lng|coord)/i;
const MAX_DEPTH = 6;
const MAX_STRING = 500;
const MAX_IDENTIFIER = 120;
const REDACT_STRING_PATTERNS = [
  { pattern: /([?&](?:api_?key|key|token|secret|apikey)=)[^&\s'"<>]+/gi, replacement: '$1[REDACTED]' },
  { pattern: /\beyJ[a-zA-Z0-9_-]{20,}\.[a-zA-Z0-9_-]{20,}\.[a-zA-Z0-9_-]{20,}\b/g, replacement: '[JWT]' },
  { pattern: /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g, replacement: '[EMAIL]' },
  { pattern: /\b((?:lat|lon|lng|latitude|longitude)\s*[:=]\s*)-?\d{1,3}(?:\.\d+)?/gi, replacement: '$1[LOCATION]' },
  { pattern: /\b-?\d{1,3}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}\b/g, replacement: '[LOCATION]' },
];

function safeLogIdentifier(value, fallback = null) {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().replace(/[\r\n\t]+/g, ' ');
  return trimmed ? trimmed.slice(0, MAX_IDENTIFIER) : fallback;
}

function redactString(value) {
  let result = value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  for (const { pattern, replacement } of REDACT_STRING_PATTERNS) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

function redactValue(value, depth = 0, key = '', seen = new WeakSet()) {
  if (depth > MAX_DEPTH) return '[MAX_DEPTH]';
  if (SENSITIVE_KEY.test(key)) return '[REDACTED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactString(value);
  if (typeof value === 'bigint') return String(value);
  if (typeof value !== 'object') return value;
  if (seen.has(value)) return '[CIRCULAR]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => redactValue(item, depth + 1, key, seen));
  }

  const output = Object.create(null);
  for (const [childKey, childValue] of Object.entries(value).slice(0, 50)) {
    output[childKey] = redactValue(childValue, depth + 1, childKey, seen);
  }
  return output;
}

function safeOperationalEntry(entry = {}) {
  const source = entry && typeof entry === 'object' ? entry : {};
  return {
    ts: new Date().toISOString(),
    event: safeLogIdentifier(source.event, 'unknown'),
    requestId: safeLogIdentifier(source.requestId),
    code: safeLogIdentifier(source.code, undefined),
    data: redactValue(source.data || {}, 0, 'data'),
  };
}

function logOperationalEvent(entry, sink = console.error) {
  const line = `[OPERATIONAL] ${JSON.stringify(safeOperationalEntry(entry))}`;
  sink(line);
  return line;
}

module.exports = {
  logOperationalEvent,
  redactValue,
  safeLogIdentifier,
  safeOperationalEntry,
};
