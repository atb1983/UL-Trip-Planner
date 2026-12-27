import test from 'node:test';
import assert from 'node:assert/strict';
import { findOrCreateFiveKUser } from './fivek-link.routes.mjs';

// Minimal in-memory User model: enough for findOrCreateFiveKUser's queries
// (exact fivekVerdeRunnerId match; case-insensitive email regex match).
function makeUserModel(initial = []) {
  const rows = initial.map((u) => ({ ...u }));
  function User(data) {
    Object.assign(this, data);
    this._id = 'id-' + (rows.length + 1);
  }
  User.prototype.save = async function save() {
    if (!rows.includes(this)) rows.push(this);
    return this;
  };
  User.rows = rows;
  User.findOne = async function findOne(query) {
    if (query && typeof query.fivekVerdeRunnerId === 'string') {
      return rows.find((u) => u.fivekVerdeRunnerId === query.fivekVerdeRunnerId) || null;
    }
    if (query && query.email && query.email.$regex) {
      const re = new RegExp(query.email.$regex, query.email.$options || '');
      return rows.find((u) => u.email && re.test(u.email)) || null;
    }
    return null;
  };
  return User;
}

test('existing 5K runner links to the TD account with the same email', async () => {
  const User = makeUserModel([
    { _id: 'td1', username: 'runner', email: 'Runner@Example.com', authType: 'local' },
  ]);
  const { user, created, linked } = await findOrCreateFiveKUser(User, 'A123', 'runner@example.com');
  assert.equal(created, false);
  assert.equal(linked, true);
  assert.equal(user._id, 'td1');
  assert.equal(user.fivekVerdeRunnerId, 'A123');
  assert.ok(user.fivekVerdeLinkedAt instanceof Date);
  assert.equal(User.rows.length, 1, 'no duplicate account is created');
});

test('email match is case-insensitive', async () => {
  const User = makeUserModel([
    { _id: 'td2', email: 'Mixed@Example.com', authType: 'local' },
  ]);
  const { user, linked } = await findOrCreateFiveKUser(User, 'B456', 'mixed@example.com');
  assert.equal(linked, true);
  assert.equal(user._id, 'td2');
});

test('returning 5K runner signs into the already linked account', async () => {
  const User = makeUserModel([
    { _id: 'td3', email: 'a@example.com', fivekVerdeRunnerId: 'C789' },
  ]);
  const { user, created, linked } = await findOrCreateFiveKUser(User, 'C789', 'other@example.com');
  assert.equal(created, false);
  assert.equal(linked, false);
  assert.equal(user._id, 'td3');
});

test('no existing account: creates one with email and username from the email', async () => {
  const User = makeUserModel([]);
  const { user, created } = await findOrCreateFiveKUser(User, 'D111', 'New.Runner@Example.com');
  assert.equal(created, true);
  assert.equal(user.email, 'new.runner@example.com');
  assert.equal(user.username, 'new.runner');
  assert.equal(user.authType, 'fivek_verde');
  assert.equal(user.isEmailVerified, true);
  assert.equal(user.fivekVerdeRunnerId, 'D111');
});

test('no email from 5K: falls back to runner-id identity (existing behaviour)', async () => {
  const User = makeUserModel([]);
  const { user, created } = await findOrCreateFiveKUser(User, 'E222', '');
  assert.equal(created, true);
  assert.equal(user.username, '5k_e222');
  assert.equal(user.email, undefined);
  assert.equal(user.fivekVerdeRunnerId, 'E222');
});
