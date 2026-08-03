'use strict';

const crypto = require('crypto');
const { redactValue, safeLogIdentifier } = require('./operational-log');

/**
 * server/request-context.js — PR-R0.3 request IDs and safe logging.
 *
 * Adds a per-request correlation ID (header `X-Request-Id`) and a tiny
 * structured logger for security events. Log lines are single-line JSON
 * and must never contain credentials, tokens, request bodies, or full
 * URLs with query credentials — security events only carry stable
 * identifiers and non-sensitive metadata.
 */

function createRequestIdMiddleware() {
  return function requestIdMiddleware(req, res, next) {
    const id = crypto.randomUUID();
    req.requestId = id;
    res.setHeader('X-Request-Id', id);
    next();
  };
}

/**
 * Emit a structured security log line.
 *
 * @param {Object} entry Event fields; `event` is required and `requestId`
 *   is included when provided.
 */
function logSecurityEvent(entry = {}) {
  const source = entry && typeof entry === 'object' ? entry : {};
  const line = {
    ts: new Date().toISOString(),
    event: safeLogIdentifier(source.event, 'unknown'),
    requestId: safeLogIdentifier(source.requestId),
  };
  for (const [key, value] of Object.entries(source)) {
    if (key === 'event' || key === 'requestId') continue;
    line[key] = redactValue(value, 0, key);
  }
  console.warn('[SECURITY] ' + JSON.stringify(line));
}

module.exports = {
  createRequestIdMiddleware,
  logSecurityEvent,
};
