'use strict';

/**
 * server/csv-download-path.mjs — resolve one authenticated CSV download.
 *
 * The requested path comes straight from the URL. `decodeURIComponent` turns
 * `%2F` back into a separator and a plain `../` survives URL parsing, so
 * joining the decoded value onto a root let `/..%2F..%2Fetc%2Fpasswd.csv`
 * normalise out of the project and read any `.csv` file on the host.
 *
 * The resolver is the single containment decision for both route copies
 * (`server/server.js` and `server/routes/static.mjs`): resolve against the
 * root, reject anything that leaves it, reject dot-segments, and require a
 * regular file. It returns a status instead of throwing so the route layer
 * owns the response, and it never exposes the resolved absolute path.
 */

const path = require('node:path');
const fs = require('node:fs');

/**
 * @param {string} root Absolute directory the download must stay inside.
 * @param {string} rawRequestPath `req.path` — attacker-controlled.
 * @returns {{ok: true, filePath: string} | {ok: false, status: 400|404}}
 */
function resolveCsvDownloadPath(root, rawRequestPath) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(String(rawRequestPath || ''));
  } catch (_) {
    return { ok: false, status: 400 };
  }

  const filePath = path.resolve(root, '.' + decodedPath);
  const relativePath = path.relative(root, filePath);
  const escapesRoot = !relativePath || relativePath.startsWith('..') || path.isAbsolute(relativePath);
  const hasDotSegment = relativePath.split(path.sep).some((part) => part.startsWith('.'));
  if (escapesRoot || hasDotSegment) return { ok: false, status: 404 };

  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch (_) {
    return { ok: false, status: 404 };
  }
  if (!stat.isFile()) return { ok: false, status: 404 };
  return { ok: true, filePath };
}

module.exports = { resolveCsvDownloadPath };
