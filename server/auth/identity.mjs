'use strict';

/**
 * ONE identity spelling for every auth read and write.
 *
 * Registration, login, forgot-password, and verification resend all have to ask
 * the same question about the same address. When they spell it differently the
 * mismatch is invisible: a stored `Sam@Example.com` does not answer a lookup for
 * `sam@example.com`, so a registration pre-check misses it, the unique index
 * rejects the save with a raw 11000 (reported as "Registration failed"), and a
 * later sign-in reads as a wrong password.
 *
 * `normalizeEmail` is the WRITE spelling (trimmed, lowercased). `emailMatch` is
 * the READ query: it matches the normalized spelling case-insensitively, so
 * accounts created before normalization still answer to it. The regex is
 * escaped — an address is user input and `.`/`+` must stay literal.
 */

export function normalizeEmail(value) {
  return String(value == null ? '' : value).trim().toLowerCase();
}

export function normalizeUsername(value) {
  return String(value == null ? '' : value).trim();
}

export function emailMatch(value) {
  const literal = normalizeEmail(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return { email: { $regex: '^' + literal + '$', $options: 'i' } };
}
