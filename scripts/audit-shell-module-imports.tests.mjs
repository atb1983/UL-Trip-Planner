'use strict';

/**
 * scripts/audit-shell-module-imports.tests.mjs — regression gate for the
 * by-path module request contract.
 *
 * The failure this exists for is silent by construction: the shell asks for a
 * module with an absolute path, the dev server answers 403, and a refused
 * import never throws — so the module's side effects never happen and every
 * consumer falls back to a private copy. Nothing else in the suite notices,
 * because the URL is a runtime request rather than a reference anything
 * resolves at build time. `src/utils/WeatherGrades.mjs` shipped exactly that
 * way: three of its four registrations were correct, the dev one was missing.
 *
 * These tests pin the audit's two halves:
 *   1. The real tree has no unservable by-path request.
 *   2. The audit would actually notice one — a gate that cannot fail is worse
 *      than no gate, so `diagnoseUrl` is exercised directly against a stubbed
 *      dev server, and the closure walk is proved to reach a file (Theme.mjs)
 *      that NO scan of the HTML could ever see.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { findUnservableImports, diagnoseUrl } from './audit-shell-module-imports.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('no by-path module request in the sources is unservable in the dev server', async () => {
  const { findings } = await findUnservableImports();
  assert.deepEqual(
    findings,
    [],
    'these by-path module requests would 403 in dev (a refused import never throws, so the ' +
    'module silently never evaluates):\n' +
    findings.map((f) => `  • ${f.url} — ${f.why}\n      requested by: ${f.origins.join('; ')}`).join('\n'),
  );
});

test('the shell still requests its root-level ESM entries by path (guard against a vacuous pass)', async () => {
  const { requested } = await findUnservableImports();
  // If the scan ever stops finding these, the audit above would pass trivially.
  for (const url of ['/src/utils/Config.mjs', '/src/utils/WeatherGrades.mjs']) {
    assert.ok(requested.has(url), `expected the shell to still request ${url} by path`);
  }
});

test('the closure walk reaches Theme.mjs, which no HTML scan could see', async () => {
  const { requested } = await findUnservableImports();
  assert.ok(
    requested.has('/src/utils/Theme.mjs'),
    'Theme.mjs is never requested by path in the HTML — the browser only learns it from ' +
    "Config.mjs's own relative `import { THEME } from './Theme.mjs'`. It still needs the " +
    'dev allow-list, so the closure walk is the only thing that can catch its absence.',
  );
  const origins = Array.from(requested.get('/src/utils/Theme.mjs'));
  assert.ok(
    origins.some((o) => o.includes('Config.mjs') && o.includes('./Theme.mjs')),
    `expected Theme.mjs provenance to name Config.mjs's relative import, got: ${origins.join('; ')}`,
  );
});

test('diagnoseUrl: a URL with no dev answer at all is reported as unservable', () => {
  // The exact 403 condition, measured against a real dev server: with NEITHER
  // sendRootFile nor fs.allow+resolver, Vite answers 403.
  const answers = {
    servedDirectly: new Set(),
    allow: [],
    resolver: { resolveId: () => null },
  };
  const verdict = diagnoseUrl('/src/utils/Nope.mjs', answers);
  assert.equal(verdict.ok, false);
  assert.match(verdict.why, /does not map/);
});

test('diagnoseUrl: either dev answer alone is enough, and fs.allow is enforced', () => {
  const file = path.join(ROOT, 'src', 'utils', 'Theme.mjs');

  // (a) sendRootFile answers before Vite is consulted — no allow-list needed.
  assert.deepEqual(
    diagnoseUrl('/src/utils/Theme.mjs', {
      servedDirectly: new Set(['/src/utils/Theme.mjs']),
      allow: [],
      resolver: { resolveId: () => null },
    }),
    { ok: true, via: 'sendRootFile' },
  );

  // (b) fs.allow + the resolver serve it with no sendRootFile route.
  assert.deepEqual(
    diagnoseUrl('/src/utils/Theme.mjs', {
      servedDirectly: new Set(),
      allow: [file],
      resolver: { resolveId: () => file },
    }),
    { ok: true, via: 'fs.allow' },
  );

  // (c) resolved but NOT allow-listed — the 403 half that a resolver-only
  //     check would miss.
  const denied = diagnoseUrl('/src/utils/Theme.mjs', {
    servedDirectly: new Set(),
    allow: [],
    resolver: { resolveId: () => file },
  });
  assert.equal(denied.ok, false);
  assert.match(denied.why, /fs\.allow does not permit/);
});

test('diagnoseUrl: a resolver that maps to a missing file is not counted as served', () => {
  const ghost = path.join(ROOT, 'src', 'utils', 'DoesNotExist.mjs');
  const verdict = diagnoseUrl('/src/utils/DoesNotExist.mjs', {
    servedDirectly: new Set(),
    allow: [ROOT],
    resolver: { resolveId: () => ghost },
  });
  assert.equal(verdict.ok, false);
  assert.match(verdict.why, /does not exist/);
});
