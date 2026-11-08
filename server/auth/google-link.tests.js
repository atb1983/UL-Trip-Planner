'use strict';

const assert = require('node:assert/strict');

(async () => {
  const { googleIdentityFromProfile, linkGoogleAccount } = await import('./google-link.mjs');

  const profile = (over = {}) => ({
    id: 'google-1',
    displayName: 'Hiker',
    emails: [{ value: 'Hiker@Example.com', verified: true }],
    photos: [{ value: 'https://example.com/me.jpg' }],
    ...over,
  });

  const identity = googleIdentityFromProfile(profile());
  assert.equal(identity.email, 'hiker@example.com', 'the address is normalized like login expects');
  assert.equal(identity.verified, true);

  // A proven local account: link, keep the password, both doors work.
  {
    const user = { isEmailVerified: true, password: 'hash' };
    const r = linkGoogleAccount(user, profile());
    assert.equal(r.action, 'linked');
    assert.equal(r.changed, true);
    assert.equal(user.googleId, 'google-1');
    assert.equal(user.isEmailVerified, true);
    assert.equal(user.password, 'hash', 'a proven local password survives the link');
    assert.equal(user.photo, 'https://example.com/me.jpg');
  }

  // An UNPROVEN local account (pending verification record): Google just
  // proved the mailbox, which the registrar never did. Their password must not
  // survive as a second way in.
  {
    const user = { isEmailVerified: false, emailVerifyToken: 't', emailVerifyExpires: 1, password: 'hash' };
    const r = linkGoogleAccount(user, profile());
    assert.equal(r.action, 'linked');
    assert.equal(user.isEmailVerified, true, 'Google proves the address');
    assert.equal(user.password, undefined, 'the unproven password is cleared');
    assert.equal(user.emailVerifyToken, undefined, 'the pending token is retired');
    assert.equal(user.emailVerifyExpires, undefined);
  }

  // Pre-verification (grandfathered) account: no pending record, so its
  // password was never "unproven" — keep it.
  {
    const user = { isEmailVerified: false, password: 'hash' };
    const r = linkGoogleAccount(user, profile());
    assert.equal(r.action, 'linked');
    assert.equal(user.password, 'hash', 'a legacy password is never silently dropped');
  }

  // Two Google identities on one address is a conflict, not a merge.
  {
    const user = { googleId: 'google-other', isEmailVerified: true, password: 'hash' };
    const r = linkGoogleAccount(user, profile());
    assert.equal(r.action, 'conflict');
    assert.equal(user.googleId, 'google-other', 'the existing link is not overwritten');
    assert.equal(user.password, 'hash');
  }

  // Same Google id: settle what the account is missing, and report whether a
  // write is needed at all.
  {
    // Complete account: nothing to settle, so no write is issued on a login.
    const user = {
      googleId: 'google-1', isEmailVerified: true, password: 'hash',
      photo: 'https://example.com/old.jpg',
    };
    const r = linkGoogleAccount(user, profile());
    assert.equal(r.action, 'already-linked');
    assert.equal(r.changed, false, 'an already-settled account is not rewritten on every login');
    assert.equal(user.password, 'hash');
  }
  {
    const user = { googleId: 'google-1', isEmailVerified: false, emailVerifyToken: 't', password: 'hash' };
    const r = linkGoogleAccount(user, profile());
    assert.equal(r.action, 'already-linked');
    assert.equal(r.changed, true);
    assert.equal(user.isEmailVerified, true);
    assert.equal(user.password, undefined, 'the unproven password is cleared here too');
  }

  // Google saying the address is NOT verified is a refusal (no link, no
  // mutate), and a profile with no usable address cannot be linked at all.
  {
    const user = { isEmailVerified: true, password: 'hash' };
    const r = linkGoogleAccount(user, profile({ emails: [{ value: 'hiker@example.com', verified: false }] }));
    assert.equal(r.action, 'refuse');
    assert.match(r.message, /not verified/);
    assert.equal(user.googleId, undefined, 'a refused profile mutates nothing');
  }
  {
    const user = { isEmailVerified: true, password: 'hash' };
    const r = linkGoogleAccount(user, profile({ emails: [] }));
    assert.equal(r.action, 'refuse');
    assert.equal(user.googleId, undefined);
  }

  console.log('google-link.tests.js: all assertions passed');
})().catch((error) => {
  console.error('google-link.tests.js FAILED:', error);
  process.exitCode = 1;
});
