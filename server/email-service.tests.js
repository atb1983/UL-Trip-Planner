'use strict';

/**
 * server/email-service.tests.js — PR-R1.5 unit tests.
 *
 * Covers the security-relevant contracts of the single email service:
 *   - HTML escaping of user content before interpolation.
 *   - Plain-text alternatives (explicit and derived).
 *   - Recipient routing: the requested `to` is honored, never a hardcoded
 *     dev/config recipient.
 *   - Dev simulation cannot accidentally send to production recipients,
 *     even when a real API key / client is present.
 *   - Subject/recipient header-injection guards.
 *   - Password-reset base-URL validation and normalization.
 */

const assert = require('node:assert/strict');
const {
  createEmailService,
  escapeHtml,
  getEmailBaseUrl,
  htmlToText,
  isValidRecipient,
  validateBaseUrl,
} = require('./email-service');

// ─── HTML escaping ───────────────────────────────────────────────────────────
assert.equal(escapeHtml('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;',
  'escapeHtml escapes angle brackets (script injection)');
assert.equal(escapeHtml('a&b"c\'d'), 'a&amp;b&quot;c&#39;d',
  'escapeHtml escapes ampersand, quotes, and apostrophes');
assert.equal(escapeHtml('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;',
  'escapeHtml neutralizes event-handler HTML injection');
assert.equal(escapeHtml(null), '', 'escapeHtml maps null to empty string');
assert.equal(escapeHtml(undefined), '', 'escapeHtml maps undefined to empty string');

// ─── Plain-text derivation ───────────────────────────────────────────────────
const derived = htmlToText('<div><h2>Welcome</h2><p>Click to verify:</p>'
  + '<a href="https://tripdialed.app/api/auth/verify-email/abc123">Verify Email</a>'
  + '<p>Line one<br>Line two</p></div>');
assert.ok(derived.includes('Welcome'), 'htmlToText keeps visible text');
assert.ok(derived.includes('Verify Email (https://tripdialed.app/api/auth/verify-email/abc123)'),
  'htmlToText annotates action links with their href (got: ' + derived + ')');
assert.ok(derived.includes('Line two'), 'htmlToText converts <br> to a line break');
assert.ok(!/<[a-z/][^>]*>/i.test(derived), 'htmlToText leaves no tags behind');
assert.equal(htmlToText('<p>Tom &amp; Jerry &#39;the cat&#39; &lt; 6</p>'), 'Tom & Jerry \'the cat\' < 6',
  'htmlToText unescapes common entities');

// ─── Recipient validation ────────────────────────────────────────────────────
assert.equal(isValidRecipient('user@example.com'), true, 'accepts a normal address');
assert.equal(isValidRecipient('user@example.co.uk'), true, 'accepts a multi-label domain');
assert.equal(isValidRecipient(''), false, 'rejects an empty address');
assert.equal(isValidRecipient('user@example.com\r\nBcc: evil@example.net'), false,
  'rejects a CRLF header-injection recipient');
assert.equal(isValidRecipient('user@example.com\nbcc:evil@example.net'), false,
  'rejects an LF header-injection recipient');
assert.equal(isValidRecipient('Name <user@example.com>'), false,
  'rejects display-name wrapping (service takes a bare address)');
assert.equal(isValidRecipient('not-an-address'), false, 'rejects an address without @');

// ─── Base URL validation ─────────────────────────────────────────────────────
assert.equal(validateBaseUrl('https://tripdialed.app'), 'https://tripdialed.app',
  'validates a plain https base URL');
assert.equal(validateBaseUrl('https://tripdialed.app/'), 'https://tripdialed.app',
  'strips the trailing slash from the root');
assert.equal(validateBaseUrl('https://tripdialed.app/sub/'), 'https://tripdialed.app/sub',
  'strips trailing slashes from a path');
assert.throws(() => validateBaseUrl('javascript:alert(1)'), /http or https/,
  'rejects a javascript: scheme (link-injection guard)');
assert.throws(() => validateBaseUrl('ftp://files.example.net'), /http or https/,
  'rejects a non-http(s) scheme');
assert.throws(() => validateBaseUrl('not a url'), /valid absolute URL/,
  'rejects a value that does not parse as an absolute URL');
assert.equal(getEmailBaseUrl({ configuredBaseUrl: 'https://tripdialed.app/' }), 'https://tripdialed.app',
  'getEmailBaseUrl prefers and normalizes the configured base URL');
assert.equal(getEmailBaseUrl({ req: { protocol: 'http', get: () => 'localhost:3000' } }), 'http://localhost:3000',
  'getEmailBaseUrl falls back to the request host for local development');

// ─── Service behavior ────────────────────────────────────────────────────────
const silentLog = { log() {}, error() {}, warn() {} };

(async () => {
  // Dev simulation: no client → simulated regardless of a configured key.
  let providerCalls = 0;
  const provider = {
    emails: {
      send: async () => { providerCalls += 1; return { data: { id: 'never' } }; },
    },
  };
  const sim = createEmailService({
    isProduction: false,
    client: null,
    log: silentLog,
  });
  const simResult = await sim.send({
    to: 'dev@example.com',
    subject: 'Dev-only subject',
    html: '<p>Hello</p>',
  });
  assert.equal(simResult.simulated, true, 'simulation marks the result as simulated');
  assert.equal(simResult.to, 'dev@example.com', 'simulation honors the requested recipient');
  assert.equal(providerCalls, 0, 'simulation never calls the provider');

  // Dev with a client but no explicit allowDevSend → still simulated.
  const guarded = createEmailService({
    isProduction: false,
    allowDevSend: false,
    client: provider,
    log: silentLog,
  });
  const guardedResult = await guarded.send({
    to: 'dev@example.com',
    subject: 'Guarded subject',
    html: '<p>Hi</p>',
  });
  assert.equal(guardedResult.simulated, true,
    'a real key + client in non-production still simulates without EMAIL_ALLOW_DEV_SEND (no accidental sends)');
  assert.equal(providerCalls, 0, 'guarded dev process does not touch the provider');

  // Explicit dev opt-in → real send path.
  const optIn = createEmailService({
    isProduction: false,
    allowDevSend: true,
    client: provider,
    fromAddress: 'onboarding@resend.dev',
    log: silentLog,
  });
  await optIn.send({ to: 'dev@example.com', subject: 'Opt-in', html: '<p>Hi</p>' });
  assert.equal(providerCalls, 1, 'EMAIL_ALLOW_DEV_SEND=true permits a real send from dev');

  // Real send: honors the requested recipient + derives plain text + strips
  // newlines from the subject.
  let lastPayload = null;
  const realProvider = {
    emails: {
      send: async (payload) => {
        lastPayload = payload;
        return { data: { id: 'msg_123' } };
      },
    },
  };
  const real = createEmailService({
    isProduction: true,
    client: realProvider,
    fromAddress: 'noreply@tripdialed.app',
    log: silentLog,
  });
  const result = await real.send({
    to: 'alice@example.com',
    subject: 'Reset your password\r\nBcc: evil@example.net',
    html: '<p>Click <a href="https://tripdialed.app/reset-password.html?token=abc">Reset Password</a>.</p>',
  });
  assert.equal(result.id, 'msg_123', 'real send returns the provider message id');
  assert.equal(lastPayload.to, 'alice@example.com',
    'real send honors the requested recipient (not a hardcoded dev address)');
  assert.equal(lastPayload.from, 'noreply@tripdialed.app', 'real send uses the configured sender');
  assert.equal(lastPayload.subject, 'Reset your password Bcc: evil@example.net',
    'subject newlines are stripped (header-injection guard)');
  assert.ok(lastPayload.text.includes('https://tripdialed.app/reset-password.html?token=abc'),
    'plain-text alternative includes the action URL');

  // Explicit text is preferred over derivation.
  const explicit = createEmailService({
    isProduction: true,
    client: realProvider,
    fromAddress: 'noreply@tripdialed.app',
    log: silentLog,
  });
  await explicit.send({
    to: 'bob@example.com',
    subject: 'Verify',
    html: '<p>HTML only</p>',
    text: 'Plain text only.',
  });
  assert.equal(lastPayload.to, 'bob@example.com', 'second real send routes to its own recipient');
  assert.equal(lastPayload.text, 'Plain text only.', 'explicit plain-text is preferred');

  // Invalid recipients throw instead of sending.
  await assert.rejects(
    () => real.send({ to: 'user@example.com\r\nBcc: evil@example.net', subject: 's', html: '<p>h</p>' }),
    /invalid recipient/,
    'send rejects a header-injection recipient'
  );

  // Simulated send also validates the recipient.
  await assert.rejects(
    () => sim.send({ to: '', subject: 's', html: '<p>h</p>' }),
    /invalid recipient/,
    'simulation still rejects an empty recipient'
  );

  console.log('email-service.tests.js: all assertions passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
