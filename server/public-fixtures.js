'use strict';

const path = require('node:path');

const PUBLIC_FIXTURE_FILES = new Set([
  'UL Hiking System - Clothing & Activities.csv',
  'UL Hiking System - Sleep System.csv',
  "atb1983's Pack.csv",
]);

function decodeFixtureFilename(rawFilename) {
  try {
    return decodeURIComponent(String(rawFilename || ''));
  } catch (_) {
    return null;
  }
}

function resolvePublicFixturePath(fixturesRoot, rawFilename) {
  const filename = decodeFixtureFilename(rawFilename);
  if (!filename || !PUBLIC_FIXTURE_FILES.has(filename)) return null;
  return path.join(fixturesRoot, filename);
}

function createPublicFixtureHandler({ fixturesRoot, sendFile }) {
  return (req, res) => {
    const fixturePath = resolvePublicFixturePath(fixturesRoot, req.params.filename);
    if (!fixturePath) return res.status(404).send('Fixture not found');
    return sendFile.call(res, fixturePath, (error) => {
      if (error && !res.headersSent) {
        res.status(error.status || 404).send('Fixture not found');
      }
    });
  };
}

module.exports = {
  PUBLIC_FIXTURE_FILES,
  createPublicFixtureHandler,
  decodeFixtureFilename,
  resolvePublicFixturePath,
};
