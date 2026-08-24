#!/usr/bin/env node
/**
 * audit-legacy-manifest.mjs
 *
 * Validates docs/legacy-manifest.json as an executable migration inventory.
 * The manifest is intentionally JSON (not JSON5), so parsing failures are
 * reported directly instead of being silently normalized.
 *
 * Checks:
 *   - every declared disposition has a non-empty description;
 *   - active entry paths exist and removed paths do not exist;
 *   - paths stay inside the repository and are not duplicated;
 *   - entries have ownership, callers, replacement, risk, and removal data;
 *   - patterns have ownership, replacement, risk, and removal data;
 *   - every disposition used by an entry is declared (including canonical);
 *   - declared source-to-generated mappings point to existing files, stay
 *     inside the repository, and do not reuse a source or output path.
 *   - removed paths must not reappear as live dependency references
 *     (include/import/require targets scanned across src/, js/, server/,
 *     Utils/);
 *   - entry callers and replacements must not reference a removed path, and a
 *     replacement must not equal the entry's own path.
 *
 * Usage: node scripts/audit-legacy-manifest.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import Ajv from 'ajv';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST_PATH = path.join(PROJECT_ROOT, 'docs', 'legacy-manifest.json');
const ALLOWED_RISKS = new Set(['low', 'medium', 'high', 'critical']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateRelativePath(value, label, projectRoot, errors) {
  if (typeof value !== 'string' || value.trim() === '') {
    errors.push(`${label}: path must be a non-empty string`);
    return null;
  }
  const normalized = value.replaceAll('\\', '/');
  const resolvedRoot = path.resolve(projectRoot);
  const resolved = path.resolve(resolvedRoot, normalized);
  const isWindowsAbsolute = /^[A-Za-z]:[\\\\/]/.test(normalized);
  const insideRoot = resolved === resolvedRoot || resolved.startsWith(`${resolvedRoot}${path.sep}`);
  if (path.isAbsolute(normalized) || isWindowsAbsolute || normalized.split('/').includes('..') || !insideRoot) {
    errors.push(`${label}: path must remain inside the repository: ${value}`);
    return null;
  }
  if (fs.existsSync(resolved)) {
    const realRoot = fs.realpathSync(resolvedRoot);
    const realPath = fs.realpathSync(resolved);
    if (realPath !== realRoot && !realPath.startsWith(`${realRoot}${path.sep}`)) {
      errors.push(`${label}: path resolves outside the repository through a symlink: ${value}`);
      return null;
    }
  }
  return { normalized, resolved };
}

function requireString(object, key, label, errors) {
  if (typeof object[key] !== 'string' || object[key].trim() === '') {
    errors.push(`${label}: ${key} must be a non-empty string`);
  }
}

function requireStringArray(object, key, label, errors) {
  if (!Array.isArray(object[key]) || object[key].length === 0) {
    errors.push(`${label}: ${key} must be a non-empty array`);
    return;
  }
  object[key].forEach((item, index) => {
    if (typeof item !== 'string' || item.trim() === '') {
      errors.push(`${label}: ${key}[${index}] must be a non-empty string`);
    }
  });
}

function validateRisk(value, label, errors) {
  if (!ALLOWED_RISKS.has(value)) {
    errors.push(`${label}: risk must be one of ${[...ALLOWED_RISKS].join(', ')}`);
  }
}

function canonicalRepoPath(value, projectRoot) {
  const resolvedRoot = path.resolve(projectRoot);
  return path.relative(resolvedRoot, path.resolve(resolvedRoot, value)).replaceAll('\\', '/');
}

// ---------------------------------------------------------------------------
// Live dependency reference scan (PR-A2: removed-entry reappearance check)
// ---------------------------------------------------------------------------
// Walks the source tree (not docs/tests/generated output) and collects every
// `include('X')`, `import ... 'X'`, and `require('X')` target. A removed
// manifest path that still appears here is a regression: the legacy surface
// was supposedly retired, yet a file still depends on it.
const REF_SCAN_DIRS = ['src', 'js', 'server', 'Utils'];
const REF_SCAN_SKIP = new Set(['node_modules', '.git', 'public', 'dist', '.kilo', 'mobile', 'desktop', '.next', 'tmp', 'build']);
const INCLUDE_TARGET_RE = /<\?!= include\(['"]([^'"]+)['"]\)/g;
const IMPORT_TARGET_RE = /\bimport\s+(?:[^;]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const REQUIRE_TARGET_RE = /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g;

function collectReferencedTargets(projectRoot) {
  const raw = new Set();
  for (const dir of REF_SCAN_DIRS.map((d) => path.join(projectRoot, d))) {
    if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) walkReferenced(dir, raw);
  }
  return raw;
}

function walkReferenced(dir, raw) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (REF_SCAN_SKIP.has(e.name)) continue;
      walkReferenced(full, raw);
    } else if (e.isFile() && /\.(js|mjs|html)$/.test(e.name)) {
      let content;
      try {
        content = fs.readFileSync(full, 'utf8');
      } catch {
        continue;
      }
      for (const m of content.matchAll(INCLUDE_TARGET_RE)) raw.add(m[1]);
      for (const m of content.matchAll(IMPORT_TARGET_RE)) raw.add(m[1]);
      for (const m of content.matchAll(REQUIRE_TARGET_RE)) raw.add(m[1]);
    }
  }
}

/**
 * Pure reappearance check. Returns violations for any removed entry whose path
 * still shows up as a live dependency target (exact path or path-without-ext).
 * @param {Array<object>} removed
 * @param {Set<string>} referenced  raw include/import/require targets
 * @returns {string[]}
 */
export function detectReappearance(removed, referenced) {
  const errors = [];
  const referencedNoExt = new Set([...referenced].map((t) => t.replace(/\.(html|mjs|js)$/i, '')));
  for (const [index, entry] of removed.entries()) {
    if (!isPlainObject(entry)) continue;
    const p = entry.path;
    if (typeof p !== 'string' || p.trim() === '') continue;
    const pNorm = p.replaceAll('\\', '/');
    const pNoExt = pNorm.replace(/\.(html|mjs|js)$/i, '');
    if (referenced.has(pNorm) || referencedNoExt.has(pNoExt)) {
      errors.push(`removed[${index}]: removed path reappears as a live dependency reference: ${p}`);
    }
  }
  return errors;
}

/**
 * Read the build declarations rather than trusting the manifest to describe
 * them correctly. The two build pipelines intentionally share these source /
 * output contracts, so a mapping that points at another existing file must
 * still fail the audit.
 */
function readConfiguredMappings(projectRoot) {
  const configured = new Map();
  const viteConfig = fs.readFileSync(path.join(projectRoot, 'vite.config.mjs'), 'utf8');
  const legacyPipeline = fs.readFileSync(path.join(projectRoot, 'server', 'build-legacy-pipeline.js'), 'utf8');
  const bundleBlock = viteConfig.match(/const HTML_BUNDLES = \[([\s\S]*?)\n\];/);
  const bundlePattern = /input:\s*'([^']+)'\s*,\s*output:\s*'([^']+)'/g;
  for (const match of (bundleBlock ? bundleBlock[1].matchAll(bundlePattern) : [])) {
    configured.set(`bundle:${match[1]}`, `public/${match[2]}`);
  }
  const fragmentBlock = legacyPipeline.match(/const FRAGMENTS = \[([\s\S]*?)\n\];/);
  const fragmentPattern = /source:\s*'([^']+)'\s*,\s*output:\s*'([^']+)'/g;
  for (const match of (fragmentBlock ? fragmentBlock[1].matchAll(fragmentPattern) : [])) {
    configured.set(`fragment:${match[1]}`, `public/${match[2]}`);
  }
  return configured;
}

/**
 * Validate a parsed legacy manifest.
 * @param {unknown} manifest
 * @param {string} [projectRoot=PROJECT_ROOT]
 * @returns {string[]} human-readable violations; empty means valid
 */
export function validateManifest(manifest, projectRoot = PROJECT_ROOT) {
  const errors = [];
  if (!isPlainObject(manifest)) return ['manifest must be an object'];

  let schemaPath = null;
  if (typeof manifest.$schema !== 'string' || manifest.$schema.trim() === '') {
    errors.push('$schema must be a non-empty relative path');
  } else {
    // `$schema` is resolved relative to the manifest file (`docs/`), while
    // entry paths remain repository-relative.
    schemaPath = validateRelativePath(manifest.$schema, '$schema', path.join(projectRoot, 'docs'), errors);
    if (schemaPath && !fs.existsSync(schemaPath.resolved)) {
      errors.push(`$schema: referenced schema does not exist: ${manifest.$schema}`);
      schemaPath = null;
    }
  }

  if (schemaPath) {
    try {
      const schema = JSON.parse(fs.readFileSync(schemaPath.resolved, 'utf8'));
      const ajv = new Ajv({ allErrors: true, strict: false, meta: false, validateSchema: false });
      const validator = ajv.compile({ ...schema, $schema: undefined });
      if (!validator(manifest)) {
        for (const issue of validator.errors || []) {
          errors.push(`schema${issue.instancePath || '(root)'} ${issue.message}`);
        }
      }
    } catch (error) {
      errors.push(`$schema: cannot validate manifest against ${manifest.$schema}: ${error.message}`);
    }
  }

  if (!isPlainObject(manifest.dispositions) || Object.keys(manifest.dispositions).length === 0) {
    errors.push('dispositions must be a non-empty object');
  }
  const dispositions = isPlainObject(manifest.dispositions) ? manifest.dispositions : {};
  for (const [name, description] of Object.entries(dispositions)) {
    if (!/^[a-z][a-z0-9-]*$/.test(name)) errors.push(`dispositions: invalid name: ${name}`);
    if (typeof description !== 'string' || description.trim() === '') {
      errors.push(`dispositions.${name}: description must be a non-empty string`);
    }
  }
  const knownDispositions = new Set(Object.keys(dispositions));

  if (!Array.isArray(manifest.generatedMappings)) {
    errors.push('generatedMappings must be an array');
  }
  const generatedMappings = Array.isArray(manifest.generatedMappings) ? manifest.generatedMappings : [];
  const mappingSources = new Set();
  const mappingOutputs = new Set();
  const allowedMappingKinds = new Set(['bundle', 'fragment', 'style']);
  const configuredMappings = readConfiguredMappings(projectRoot);
  for (const [index, mapping] of generatedMappings.entries()) {
    const label = `generatedMappings[${index}]`;
    if (!isPlainObject(mapping)) {
      errors.push(`${label} must be an object`);
      continue;
    }
    const sourceInfo = validateRelativePath(mapping.source, `${label}.source`, projectRoot, errors);
    const outputInfo = validateRelativePath(mapping.output, `${label}.output`, projectRoot, errors);
    const canonicalSource = sourceInfo ? canonicalRepoPath(mapping.source, projectRoot) : null;
    const canonicalOutput = outputInfo ? canonicalRepoPath(mapping.output, projectRoot) : null;
    if (sourceInfo) {
      if (mappingSources.has(canonicalSource)) errors.push(`${label}: duplicate source path: ${mapping.source}`);
      mappingSources.add(canonicalSource);
      if (!fs.existsSync(sourceInfo.resolved)) errors.push(`${label}: source path does not exist: ${mapping.source}`);
      else if (!fs.statSync(sourceInfo.resolved).isFile()) errors.push(`${label}: source path is not a file: ${mapping.source}`);
    }
    if (outputInfo) {
      if (mappingOutputs.has(canonicalOutput)) errors.push(`${label}: duplicate output path: ${mapping.output}`);
      mappingOutputs.add(canonicalOutput);
      if (!fs.existsSync(outputInfo.resolved)) errors.push(`${label}: generated output does not exist: ${mapping.output}`);
      else if (!fs.statSync(outputInfo.resolved).isFile()) errors.push(`${label}: generated output is not a file: ${mapping.output}`);
    }
    if (mapping.source === mapping.output) errors.push(`${label}: source and output must be different paths`);
    if (mapping.kind === 'bundle' || mapping.kind === 'fragment') {
      const expectedOutput = configuredMappings.get(`${mapping.kind}:${canonicalRepoPath(mapping.source, projectRoot)}`);
      if (!expectedOutput) {
        errors.push(`${label}: source is not declared by the ${mapping.kind} build configuration: ${mapping.source}`);
      } else if (canonicalRepoPath(mapping.output, projectRoot) !== expectedOutput) {
        errors.push(`${label}: output does not match the ${mapping.kind} build configuration: expected ${expectedOutput}, got ${mapping.output}`);
      }
    } else if (mapping.kind === 'style') {
      const styleSource = canonicalRepoPath(mapping.source, projectRoot);
      const styleOutput = canonicalRepoPath(mapping.output, projectRoot);
      if (styleSource !== 'src/styles/Styles.html' || styleOutput !== 'public/Styles.html') {
        errors.push(`${label}: Styles mapping must be src/styles/Styles.html → public/Styles.html`);
      }
    }
    if (!allowedMappingKinds.has(mapping.kind)) {
      errors.push(`${label}: kind must be one of ${[...allowedMappingKinds].join(', ')}`);
    }
    requireString(mapping, 'owner', label, errors);
    requireString(mapping, 'verification', label, errors);
  }

  for (const collection of ['entries', 'patterns', 'removed']) {
    if (!Array.isArray(manifest[collection])) {
      errors.push(`${collection} must be an array`);
    }
  }
  const entries = Array.isArray(manifest.entries) ? manifest.entries : [];
  const patterns = Array.isArray(manifest.patterns) ? manifest.patterns : [];
  const removed = Array.isArray(manifest.removed) ? manifest.removed : [];

  // PR-A2: scan the source tree once for live dependency references so the
  // removed-entry reappearance check can compare against real code, not just
  // the manifest's own claims.
  const referenced = collectReferencedTargets(projectRoot);

  const activePaths = new Set();
  const removedPaths = new Set();
  // Pre-collect removed paths so the entries loop's caller/replacement checks
  // can reference them. This is a separate set from `removedPaths`, which the
  // removed loop populates for its own duplicate detection.
  const removedPathLookup = new Set();
  for (const entry of removed) {
    if (isPlainObject(entry)) {
      const pi = validateRelativePath(entry.path, 'removed.path', projectRoot, []);
      if (pi) removedPathLookup.add(pi.normalized);
    }
  }
  for (const [index, entry] of entries.entries()) {
    const label = `entries[${index}]`;
    if (!isPlainObject(entry)) {
      errors.push(`${label} must be an object`);
      continue;
    }
    const pathInfo = validateRelativePath(entry.path, `${label}.path`, projectRoot, errors);
    if (pathInfo) {
      if (activePaths.has(pathInfo.normalized)) errors.push(`${label}: duplicate active path: ${entry.path}`);
      activePaths.add(pathInfo.normalized);
      if (!fs.existsSync(pathInfo.resolved)) errors.push(`${label}: active path does not exist: ${entry.path}`);
      else if (!fs.statSync(pathInfo.resolved).isFile()) errors.push(`${label}: active path is not a file: ${entry.path}`);
    }
    if (!knownDispositions.has(entry.disposition)) errors.push(`${label}: undeclared disposition: ${entry.disposition}`);
    requireString(entry, 'owner', label, errors);
    requireString(entry, 'description', label, errors);
    requireStringArray(entry, 'callers', label, errors);
    requireString(entry, 'replacement', label, errors);
    requireString(entry, 'risk', label, errors);
    validateRisk(entry.risk, label, errors);
    requireString(entry, 'removalCondition', label, errors);
    requireString(entry, 'phase', label, errors);

    // PR-A2: caller/replacement consistency. A replacement must not point back
    // at the entry itself, nor at a path that has already been removed; a
    // caller must not reference a removed path.
    if (typeof entry.replacement === 'string' && entry.replacement === entry.path) {
      errors.push(`${label}: replacement must not equal the entry path`);
    }
    if (typeof entry.replacement === 'string' && removedPathLookup.has(entry.replacement.replaceAll('\\', '/'))) {
      errors.push(`${label}: replacement points to a removed path: ${entry.replacement}`);
    }
    for (const caller of (Array.isArray(entry.callers) ? entry.callers : [])) {
      if (typeof caller === 'string' && removedPathLookup.has(caller.replaceAll('\\', '/'))) {
        errors.push(`${label}: caller references a removed path: ${caller}`);
      }
    }
  }

  for (const [index, entry] of removed.entries()) {
    const label = `removed[${index}]`;
    if (!isPlainObject(entry)) {
      errors.push(`${label} must be an object`);
      continue;
    }
    const pathInfo = validateRelativePath(entry.path, `${label}.path`, projectRoot, errors);
    if (pathInfo) {
      if (removedPaths.has(pathInfo.normalized)) errors.push(`${label}: duplicate removed path: ${entry.path}`);
      removedPaths.add(pathInfo.normalized);
      if (activePaths.has(pathInfo.normalized)) errors.push(`${label}: path appears in both entries and removed: ${entry.path}`);
      if (fs.existsSync(pathInfo.resolved)) errors.push(`${label}: removed path still exists: ${entry.path}`);
    }
    if (!knownDispositions.has(entry.disposition)) errors.push(`${label}: undeclared disposition: ${entry.disposition}`);
    requireString(entry, 'removedIn', label, errors);
    requireString(entry, 'note', label, errors);
  }

  // PR-A2: a removed path must not reappear as a live dependency reference.
  errors.push(...detectReappearance(removed, referenced));

  const patternIds = new Set();
  for (const [index, pattern] of patterns.entries()) {
    const label = `patterns[${index}]`;
    if (!isPlainObject(pattern)) {
      errors.push(`${label} must be an object`);
      continue;
    }
    requireString(pattern, 'id', label, errors);
    if (typeof pattern.id === 'string' && pattern.id.trim() !== '') {
      if (patternIds.has(pattern.id)) errors.push(`${label}: duplicate pattern id: ${pattern.id}`);
      patternIds.add(pattern.id);
    }
    requireString(pattern, 'description', label, errors);
    requireString(pattern, 'owner', label, errors);
    requireString(pattern, 'replacement', label, errors);
    requireString(pattern, 'risk', label, errors);
    validateRisk(pattern.risk, label, errors);
    requireString(pattern, 'removalCondition', label, errors);
    requireString(pattern, 'phase', label, errors);
  }

  return errors;
}

function main() {
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  } catch (error) {
    console.error(`[audit:legacy-manifest] FAIL — cannot parse ${path.relative(PROJECT_ROOT, MANIFEST_PATH)}: ${error.message}`);
    process.exit(1);
  }

  const errors = validateManifest(manifest);
  if (errors.length > 0) {
    console.error(`[audit:legacy-manifest] FAIL — ${errors.length} violation(s)`);
    for (const error of errors) console.error(`  ✗ ${error}`);
    process.exit(1);
  }

  console.log(`[audit:legacy-manifest] OK — ${manifest.entries.length} active entries, `
    + `${manifest.patterns.length} patterns, ${manifest.removed.length} removed paths, `
    + `${manifest.generatedMappings.length} generated mappings, `
    + `${Object.keys(manifest.dispositions).length} dispositions`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
