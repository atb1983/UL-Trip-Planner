'use strict';

/**
 * Mongoose schemas and models.
 * Extracted from server.js to keep the entrypoint thin.
 */

import mongoose from 'mongoose';

/**
 * API Keys schema (embedded in User)
 */
const apiKeysSchema = new mongoose.Schema({
  openweather: String,
  nasa: String,
  unsplash: String,
  openrouteservice: String,
  opentripmap: String,
  garmin: String
}, { _id: false });

/**
 * User schema
 */
const userSchema = new mongoose.Schema({
  googleId: String,
  displayName: String,
  // ONE account per email (see server/auth/identity.mjs for the write spelling
  // and server/mongo-indexes.js for the boot-time index declaration).
  email: { type: String, trim: true, lowercase: true, unique: true, sparse: true },
  photo: String,
  username: { type: String, unique: true, sparse: true },
  password: { type: String, select: false },
  authType: { type: String, enum: ['google', 'local', 'fivek_verde'], default: 'local' },
  // Email verification
  isEmailVerified: { type: Boolean, default: false },
  emailVerifyToken: { type: String, select: false },
  emailVerifyExpires: { type: Date, select: false },
  // Password reset
  passwordResetToken: { type: String, select: false },
  passwordResetExpires: { type: Date, select: false },
  preferences: { type: mongoose.Schema.Types.Mixed, default: {} },
  isDeveloper: { type: Boolean, default: false },
  recentLocations: { type: [{ name: String, lat: Number, lon: Number }], default: [], select: false },
  // Monotonic counter bumped by every password change or reset. It is copied
  // into the session at sign-in and re-checked on every request, so a password
  // change invalidates every OTHER session (a stolen cookie stops working) and
  // the session that made the change re-stamps itself. Deliberately NOT
  // `select: false`: it is a counter, not a secret, and all three readers
  // (passport's serializer, the deserializer, both password paths) need the
  // real value — a reader that got `undefined` would read it as epoch 0 and
  // either never invalidate or invalidate every sign-in.
  sessionEpoch: { type: Number, default: 0 },
  // Secret provider credentials are excluded from normal User queries.
  // Any server-side provider path must explicitly opt in with .select('+apiKeys').
  apiKeys: { type: apiKeysSchema, select: false }
});

const User = mongoose.model('User', userSchema);

export {
  apiKeysSchema,
  userSchema,
  User,
};