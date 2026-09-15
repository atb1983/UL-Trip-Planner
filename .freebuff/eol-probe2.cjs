// Probe 2: normalize CRLF for EVERY source read, to separate CRLF artifacts
// from real regressions/behavior changes.
const fs = require('fs');
const orig = fs.readFileSync;
fs.readFileSync = function (p, ...rest) {
  const out = orig.call(fs, p, ...rest);
  if (typeof out === 'string') return out.replace(/\r\n/g, '\n');
  return out;
};
require('../src/panels/panel-content.tests.js');
