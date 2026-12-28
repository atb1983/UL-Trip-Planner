'use strict';

/**
 * Serve-time client version for auth HTML (Login.html).
 *
 * Login.html ships the token `__CLIENT_VERSION_ID__`; at serve time we
 * substitute the current build stamp from `src/utils/ver.html`. This replaces
 * the old GAS-style include directive, which the static server does not
 * resolve and which read as literal HTML in the served page.
 *
 * The stamp is a numeric timestamp. Fall back to `local-dev` when the file is
 * missing (dev checkouts).
 */

const fs = require('fs');
const path = require('path');

const VERSION_FILE = path.join(__dirname, '..', 'src', 'utils', 'ver.html');

function resolveClientVersion() {
  try {
    const stamp = String(fs.readFileSync(VERSION_FILE, 'utf8')).trim();
    return stamp || 'local-dev';
  } catch (_) {
    return 'local-dev';
  }
}

function applyClientVersion(html) {
  const version = resolveClientVersion().replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return String(html).split('__CLIENT_VERSION_ID__').join(version);
}

module.exports = { applyClientVersion, resolveClientVersion };
