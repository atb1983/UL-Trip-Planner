'use strict';

/**
 * server/api-keys-dto.tests.js — PR-R1.1 masked status DTO tests.
 *
 * The DTO is the safe way for non-key responses to answer "is this provider
 * configured?" without exposing usable key material. These tests assert the
 * redaction contract: the DTO can never contain a full key value.
 */

const assert = require('node:assert/strict');
const { API_KEY_NAMES, buildApiKeyStatusDto, maskKey } = require('./api-keys-dto');

// ─── Masking ─────────────────────────────────────────────────────────────────
assert.equal(maskKey('abcdefgh1234'), '••••1234', 'maskKey shows only the last 4 characters');
assert.equal(maskKey('abcd'), '••••', 'maskKey of a short key is fully masked');
assert.equal(maskKey(''), '', 'maskKey of empty input is empty');
assert.equal(maskKey('  abcdefgh  '), '••••efgh', 'maskKey trims whitespace first');
assert.equal(maskKey(undefined), '', 'maskKey handles undefined');
assert.ok(!maskKey('supersecretvalue').includes('supersecret'), 'masked output never contains the full key');

// ─── DTO shape ───────────────────────────────────────────────────────────────
const dto = buildApiKeyStatusDto({
  openweather: 'ow_real_key_1234',
  nasa: '',
  ipgeolocation: 'ip_key_abcd',
});
for (const name of API_KEY_NAMES) {
  assert.equal(typeof dto[name], 'object', 'DTO has an entry for every canonical provider (' + name + ')');
  assert.equal(typeof dto[name].configured, 'boolean', 'configured is a boolean for ' + name);
  assert.equal(typeof dto[name].masked, 'string', 'masked is a string for ' + name);
}
assert.equal(dto.openweather.configured, true, 'configured=true for a set key');
assert.equal(dto.openweather.masked, '••••1234', 'masked shows last 4 of the set key');
assert.equal(dto.nasa.configured, false, 'configured=false for an empty key');
assert.equal(dto.nasa.masked, '', 'masked is empty for an unconfigured key');
assert.equal(dto.ipgeolocation.masked, '••••abcd', 'masked for ipgeolocation');
assert.ok(!Object.values(dto).some(entry => Object.prototype.hasOwnProperty.call(entry, 'value')),
  'status DTO has no raw value field');

// ─── NASA demo fallback flag ────────────────────────────────────────────────
const demoDto = buildApiKeyStatusDto({ nasa: 'DEMO_KEY' });
assert.equal(demoDto.nasa.configured, true, 'DEMO_KEY counts as configured');
assert.equal(demoDto.nasa.masked, '••••_KEY', 'DEMO_KEY masks to its last 4 characters');
assert.equal(demoDto.nasa.demo, true, 'nasa entry flags the public DEMO_KEY fallback');
const personalDto = buildApiKeyStatusDto({ nasa: 'AbCdEfGh1234' });
assert.equal(personalDto.nasa.demo, false, 'a personal NASA key is not flagged as demo');
const emptyNasaDto = buildApiKeyStatusDto({ nasa: '' });
assert.equal(emptyNasaDto.nasa.demo, false, 'an unconfigured nasa entry is not flagged as demo');
const otherDto = buildApiKeyStatusDto({ openweather: 'DEMO_KEY', nasa: 'DEMO_KEY' });
assert.equal(otherDto.openweather.demo, false,
  'the demo flag is NASA-specific (other providers never flag it)');

// ─── Redaction guarantee ─────────────────────────────────────────────────────
const serialized = JSON.stringify(dto);
assert.ok(!serialized.includes('ow_real_key_1234'), 'DTO JSON never contains a full key value');
assert.ok(!serialized.includes('ip_key_abcd'), 'DTO JSON never contains a full key value');

// ─── Input normalization ─────────────────────────────────────────────────────
const emptyDto = buildApiKeyStatusDto(undefined);
assert.ok(emptyDto.openweather.configured === false && emptyDto.openweather.masked === '',
  'undefined input yields all-unconfigured entries');
const whitespaceDto = buildApiKeyStatusDto({ openweather: '   ' });
assert.equal(whitespaceDto.openweather.configured, false,
  'whitespace-only values are treated as unconfigured');
const mergedShape = buildApiKeyStatusDto({ openweather: 'dev-priority-key_77', openrouteservice: '' });
assert.equal(mergedShape.openweather.masked, '••••y_77', 'merged effective shape masks correctly');

console.log('api-keys-dto.tests.js: all assertions passed');
