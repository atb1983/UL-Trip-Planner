'use strict';

/**
 * Serving the built client bundle, with a failure an operator can act on.
 *
 * `public/` is GENERATED (vite build + the legacy include pipeline) and is not
 * committed, so a deploy that skipped the build has no bundle at all. The old
 * failure path answered the signed-in USER with a 500 that carried the
 * server's absolute filesystem path and told them to run a build script: a
 * stack trace for the user, and nothing in the deploy log for the operator.
 * Here the response is a plain 503 page and the CALLER logs the actionable
 * line.
 */

const BUNDLE_MISSING_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Trip Dialer is updating</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1220;color:#e2e8f0;font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:46ch;padding:28px}
h1{font-size:1.15rem;margin:0 0 8px}
p{margin:0 0 10px;color:#94a3b8}
code{background:#111c2f;border:1px solid #1e2c44;border-radius:6px;padding:1px 5px;color:#e2e8f0}
</style>
</head>
<body><main>
<h1>The app is updating</h1>
<p>The server has no client bundle right now, so there is nothing to show yet. Try again in a minute.</p>
<p>Operators: build with <code>npm run build</code>, then restart the service. The bundle is generated during deploy and is never committed.</p>
</main></body></html>`;

/**
 * Send the built bundle, or a maintenance page when it is missing.
 *
 * @param {Object} res Express response
 * @param {string} bundlePath absolute path to public/index.html
 * @param {Function} [onMissing] called once with the sendFile error, for logging
 */
function serveBuiltBundle(res, bundlePath, onMissing) {
  return res.sendFile(bundlePath, (err) => {
    if (!err || res.headersSent) return;
    try {
      if (typeof onMissing === 'function') onMissing(err);
    } catch (_) { /* logging must never mask the response */ }
    try {
      if (typeof res.setHeader === 'function') res.setHeader('Retry-After', '300');
    } catch (_) { /* header support is best-effort */ }
    res.status(503).type('html').send(BUNDLE_MISSING_HTML);
  });
}

/**
 * Is the generated client entry actually present?
 *
 * A zero-length or stub file is not a usable bundle, so size is checked
 * rather than existence alone. Used by readiness so a build-less deploy
 * fails loudly instead of serving a maintenance page under a green badge.
 *
 * @param {string} bundlePath absolute path to public/index.html
 * @returns {boolean}
 */
function clientBundlePresent(bundlePath) {
  try {
    const fs = require('node:fs');
    const stat = fs.statSync(bundlePath);
    return stat.isFile() && stat.size > 1024;
  } catch (_) {
    return false;
  }
}

module.exports = { serveBuiltBundle, clientBundlePresent, BUNDLE_MISSING_HTML };
