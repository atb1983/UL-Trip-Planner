#!/usr/bin/env node
/**
 * Verify the server's public static surface stays intentionally narrow.
 *
 * This is a source/tree audit, not a live deployment scan. It prevents a
 * future express.static mount or accidental secret file from turning source
 * fixtures/configuration into a public download surface.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER_FILE = path.join(ROOT, 'server', 'server.js');
const require = createRequire(import.meta.url);
const { PUBLIC_FIXTURE_FILES } = require('../server/public-fixtures.js');
const SECRET_PATTERNS = [
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/,
  /(?:MONGO_URI|SESSION_SECRET|GOOGLE_AUTH_CLIENT_SECRET|RESEND_API_KEY|TURNSTILE_SECRET_KEY)\s*=\s*['"][^'"\r\n]+['"]/i,
];

function walkFiles(relativeRoot) {
  const absoluteRoot = path.join(ROOT, relativeRoot);
  if (!fs.existsSync(absoluteRoot)) return [];
  const output = [];
  const stack = [absoluteRoot];
  while (stack.length) {
    const current = stack.pop();
    const stat = fs.statSync(current);
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(current)) stack.push(path.join(current, entry));
    } else if (stat.isFile()) {
      output.push(path.relative(ROOT, current));
    }
  }
  return output;
}

function readText(relativeFile) {
  try {
    return fs.readFileSync(path.join(ROOT, relativeFile), 'utf8');
  } catch (_) {
    return null;
  }
}

function audit() {
  const violations = [];
  const server = readText('server/server.js') || '';
  const middleware = readText('server/bootstrap/middleware.mjs') || '';
  const fixtureRoute = readText('server/public-fixtures.js') || '';
  const compositionSource = server + '\n' + middleware;

  if (/app\.use\(['"]\/fixtures['"],\s*express\.static\(/.test(compositionSource)) {
    violations.push('server composition exposes the entire fixtures directory through express.static');
  }
  if (!compositionSource.includes("app.get('/fixtures/:filename'")) {
    violations.push('server composition is missing the explicit /fixtures/:filename route');
  }
  for (const filename of PUBLIC_FIXTURE_FILES) {
    if (!fixtureRoute.includes(filename)) {
      violations.push(`server/public-fixtures.js is missing allowlisted fixture: ${filename}`);
    }
  }

  // These compatibility modules may contain environment-sensitive code and
  // must remain behind the authenticated route guard.
  for (const route of [
    "app.get('/ApiKeyManager.js', ensureAuthenticated",
    "app.get('/src/presenters/PluginsPresenter.js', ensureAuthenticated",
  ]) {
    if (!server.includes(route)) violations.push(`protected compatibility route missing guard: ${route}`);
  }

  // Scan every generated/public root plus explicitly served source assets.
  // public/ is included because the server serves index/fragments and the
  // build can copy source material into generated output.
  const servedFiles = [
    ...walkFiles('public'),
    ...walkFiles('assets'),
    ...[...PUBLIC_FIXTURE_FILES].map((file) => path.join('fixtures', file)),
  ];
  for (const relativeFile of servedFiles) {
    const content = readText(relativeFile);
    if (content === null) continue;
    for (const pattern of SECRET_PATTERNS) {
      if (pattern.test(content)) {
        violations.push(`${relativeFile}: obvious secret material pattern detected`);
        break;
      }
    }
  }

  if (violations.length) {
    console.error('[audit-static-surface] FAIL');
    for (const violation of violations) console.error(`  ${violation}`);
    process.exitCode = 1;
    return;
  }

  console.log('[audit-static-surface] OK: public roots, route guards, and fixture allowlist passed');
}

audit();
