import operationalLog from '../../../server/operational-log.js';

const { logOperationalEvent, redactValue } = operationalLog;
const SENSITIVE_5K_KEY = /(runner|user|email|token|secret|password|passwd|hash|pin|cookie|authorization|api.?key|reset|url|body)/i;

function clean(value, depth = 0, key = '') {
  if (depth > 4) return '[MAX_DEPTH]';
  if (SENSITIVE_5K_KEY.test(key)) return '[REDACTED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return String(redactValue(value, 0, 'safe')).slice(0, 200);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => clean(item, depth + 1, 'item'));
  if (typeof value === 'object') {
    const output = {};
    for (const [childKey, childValue] of Object.entries(value).slice(0, 20)) {
      output[childKey] = clean(childValue, depth + 1, childKey);
    }
    return output;
  }
  return String(value);
}

export function logFiveKEvent(event, data = {}, sink = console.error) {
  return logOperationalEvent({ event: `5kverde.${event}`, data: clean(data, 0, 'data') }, sink);
}
