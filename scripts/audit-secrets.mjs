#!/usr/bin/env node
/**
 * audit-secrets.mjs — repository secret-hygiene gate.
 *
 * This is intentionally conservative and dependency-free. It checks the
 * tracked working-tree files, not ignored files such as a developer's local
 * .env. Credential rotation for values that appeared in Git history remains
 * an operational task and is documented in the remediation roadmap.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWED_ENV_FILES = new Set(['.env.example']);
const SECRET_LITERAL_ASSIGNMENT = /(?:^|[;,{\n])\s*(?:const|let|var)\s+(?:MONGO_URI|SESSION_SECRET|GOOGLE_AUTH_CLIENT_SECRET|RESEND_API_KEY|TURNSTILE_SECRET_KEY|NASA_API_KEY|OPENWEATHER_KEY|IPGEOLOCATION_KEY|OPEN_ROUTE_KEY|OPENTRIPMAP_KEY)\s*=\s*(['"])[^'"\r\n]+\1/im;
const PRIVATE_KEY_BLOCK = /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/;

function trackedFiles() {
  const output = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT });
  return output.toString('utf8').split('\0').filter(Boolean);
}

function isAllowedEnvFile(file) {
  if (ALLOWED_ENV_FILES.has(file) || file.endsWith('/.env.example')) return true;
  const base = path.basename(file);
  return base.startsWith('.env') && base.endsWith('.example');
}

function isDeletedFromWorkingTree(file) {
  return !fs.existsSync(path.join(ROOT, file));
}

const violations = [];
for (const file of trackedFiles()) {
  const base = path.basename(file);
  if ((base === '.env' || base.startsWith('.env.')) && !isAllowedEnvFile(file)) {
    // A locally deleted tracked secret is intentionally allowed to let the
    // hygiene gate run before the deletion is committed. A clean checkout
    // after the PR will no longer list the file at all.
    if (isDeletedFromWorkingTree(file)) continue;
    violations.push(`${file}: environment files must not be tracked (keep only .env.example)`);
    continue;
  }

  // Avoid generated mirrors, dependencies, binary fixtures, and this local
  // app's ignored desktop database. Source and configuration files are the
  // meaningful secret-leak surface for this gate.
  if (file.startsWith('public/') || file.startsWith('.freebuff/')) continue;
  const absolute = path.join(ROOT, file);
  let content;
  try {
    content = fs.readFileSync(absolute, 'utf8');
  } catch (_) {
    continue;
  }
  if (PRIVATE_KEY_BLOCK.test(content)) {
    violations.push(`${file}: private-key material detected`);
  }
  if (!isAllowedEnvFile(file) && SECRET_LITERAL_ASSIGNMENT.test(content)) {
    violations.push(`${file}: possible hardcoded secret literal assignment detected`);
  }
}

if (violations.length) {
  console.error('[audit-secrets] FAIL');
  for (const violation of violations) console.error(`  ${violation}`);
  process.exit(1);
}

console.log('[audit-secrets] OK: no tracked environment files or obvious secret material found');
