// Probe: does normalizing CRLF in MapView.html reads clear the 9 failures?
const fs = require('fs');
const orig = fs.readFileSync;
fs.readFileSync = function (p, ...rest) {
  const out = orig.call(fs, p, ...rest);
  if (typeof out === 'string' && /MapView\.html$/.test(String(p))) {
    return out.replace(/\r\n/g, '\n');
  }
  return out;
};
require('../src/panels/panel-content.tests.js');
