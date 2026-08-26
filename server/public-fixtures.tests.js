'use strict';

const assert = require('node:assert/strict');
const {
  PUBLIC_FIXTURE_FILES,
  createPublicFixtureHandler,
  decodeFixtureFilename,
  resolvePublicFixturePath,
} = require('./public-fixtures');

assert.equal(PUBLIC_FIXTURE_FILES.size, 2);
assert.equal(decodeFixtureFilename('UL%20Hiking%20System%20-%20Sleep%20System.csv'), 'UL Hiking System - Sleep System.csv');
assert.equal(decodeFixtureFilename('%E0%A4%A'), null);

const fixturesRoot = '/project/fixtures';
assert.equal(
  resolvePublicFixturePath(fixturesRoot, 'UL%20Hiking%20System%20-%20Sleep%20System.csv'),
  `${fixturesRoot}/UL Hiking System - Sleep System.csv`
);
assert.equal(resolvePublicFixturePath(fixturesRoot, 'gear-optimizer-engine.json5'), null);
assert.equal(resolvePublicFixturePath(fixturesRoot, '../server.js'), null);
assert.equal(resolvePublicFixturePath(fixturesRoot, '%2e%2e%2fserver.js'), null);

function makeResponse() {
  return {
    statusCode: 200,
    body: '',
    status(code) {
      this.statusCode = code;
      return this;
    },
    send(body) {
      this.body = body;
      return this;
    },
    sendFile(filePath, callback) {
      this.filePath = filePath;
      callback(null);
      return this;
    },
    headersSent: false,
  };
}

const handler = createPublicFixtureHandler({
  fixturesRoot,
  sendFile: function sendFile(filePath, callback) {
    this.filePath = filePath;
    callback(null);
    return this;
  },
});

const validResponse = makeResponse();
handler({ params: { filename: 'UL%20Hiking%20System%20-%20Clothing%20%26%20Activities.csv' } }, validResponse);
assert.equal(validResponse.statusCode, 200);
assert.equal(validResponse.filePath, `${fixturesRoot}/UL Hiking System - Clothing & Activities.csv`);

const privateResponse = makeResponse();
handler({ params: { filename: 'gear-optimizer-engine.json5' } }, privateResponse);
assert.equal(privateResponse.statusCode, 404);
assert.equal(privateResponse.body, 'Fixture not found');

const traversalResponse = makeResponse();
handler({ params: { filename: '%2e%2e%2fserver.js' } }, traversalResponse);
assert.equal(traversalResponse.statusCode, 404);

console.log('public-fixtures.tests.js: all assertions passed');
