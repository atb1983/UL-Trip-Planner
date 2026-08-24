'use strict';

/**
 * scripts/audit-map-entrypoint.tests.mjs — PR-A7 convergence regression gate.
 *
 * Ensures no active (non-deprecated) source file references the legacy
 * `globalOpenMapView` global. The symbol is allowed only in the deprecated
 * alias definition and the legacy DialogSavedLocation surface slated for
 * removal. Any new active caller would be an accidental global map entrypoint
 * and must use `window.MapService.open` / `mapLeaflet.openMap` instead.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { findIllegalReferences } from './audit-map-entrypoint.mjs';

test('no active source references the deprecated globalOpenMapView global', () => {
  const illegal = findIllegalReferences();
  assert.deepEqual(
    illegal,
    [],
    `active source files still reference globalOpenMapView (migrate to MapService.open):\n${illegal.join('\n')}`,
  );
});
