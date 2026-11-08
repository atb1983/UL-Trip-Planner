'use strict';

const assert = require('node:assert/strict');
const { serveBuiltBundle, BUNDLE_MISSING_HTML } = require('./app-bundle.js');

function fakeRes() {
  return {
    headersSent: false,
    code: null,
    contentType: null,
    body: null,
    headers: {},
    sendFile(p, cb) { this.path = p; this.cb = cb; return this; },
    status(c) { this.code = c; return this; },
    type(t) { this.contentType = t; return this; },
    send(b) { this.body = b; return this; },
    setHeader(k, v) { this.headers[k] = v; return this; },
  };
}

// A present bundle is sent and nothing is logged.
{
  const res = fakeRes();
  let logged = 0;
  serveBuiltBundle(res, '/srv/app/public/index.html', () => { logged += 1; });
  res.cb();
  assert.equal(logged, 0, 'no missing-bundle log on a successful send');
  assert.equal(res.code, null, 'a successful send leaves the status alone');
}

// The user-facing failure: 503 + a maintenance page, no server path and no
// build-script instruction leaking into the browser.
{
  const res = fakeRes();
  const seen = [];
  serveBuiltBundle(res, '/opt/render/project/src/public/index.html', (err) => seen.push(err));
  res.cb(Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' }));
  assert.equal(seen.length, 1, 'the caller is told once, for its log line');
  assert.equal(seen[0].code, 'ENOENT', 'the real error reaches the caller');
  assert.equal(res.code, 503, 'a missing bundle is a temporary outage, not a 500');
  assert.equal(res.contentType, 'html');
  assert.equal(res.headers['Retry-After'], '300');
  assert.equal(res.body, BUNDLE_MISSING_HTML);
  assert.match(res.body, /npm run build/, 'the page names the build an operator needs');
  assert.doesNotMatch(res.body, /\/opt\/|\/srv\/|\.html/, 'no server path or file name reaches the user');
  assert.doesNotMatch(res.body, /build:legacy/, 'the stale script name is gone');
}

// Headers already flushed (streamed error) → never attempt a second response.
{
  const res = fakeRes();
  res.headersSent = true;
  serveBuiltBundle(res, '/x/index.html', () => { throw new Error('should not be reached'); });
  res.cb(new Error('late failure'));
  assert.equal(res.code, null, 'no second response after headers are sent');
}

console.log('app-bundle.tests: ok');
