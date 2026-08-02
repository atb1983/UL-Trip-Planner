'use strict';

const crypto = require('crypto');

const DEV_SESSION_SECRET_WARNING =
  'SESSION_SECRET is not set; using an ephemeral development-only session secret. Set SESSION_SECRET for persistent local sessions.';

function isProduction(env) {
  return String((env && env.NODE_ENV) || '').trim().toLowerCase() === 'production';
}

function hasValue(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isPlaceholder(value) {
  if (!hasValue(value)) return true;
  return /^(?:change[-_ ]?me|replace[-_ ]?(?:with|me)?|your[-_ ]|example|placeholder|test|dummy|xxxx|<[^>]+>)/i.test(String(value).trim());
}

/**
 * Validate deployment configuration without logging any secret values.
 *
 * MONGO_URI is required in every server environment. Production also
 * requires an explicitly supplied session secret; development/test may use
 * an ephemeral secret so a missing local .env never turns into a reusable
 * production credential.
 */
function validateEnvironment(env = process.env) {
  const production = isProduction(env);
  const errors = [];
  const warnings = [];

  if (!hasValue(env.MONGO_URI)) {
    errors.push('MONGO_URI is required.');
  }

  if (production && (!hasValue(env.SESSION_SECRET) || isPlaceholder(env.SESSION_SECRET))) {
    errors.push('SESSION_SECRET must be explicitly configured in production.');
  } else if (production && env.SESSION_SECRET.trim().length < 32) {
    errors.push('SESSION_SECRET must contain at least 32 characters in production.');
  } else if (!hasValue(env.SESSION_SECRET)) {
    warnings.push(DEV_SESSION_SECRET_WARNING);
  }

  const googleIdSet = hasValue(env.GOOGLE_AUTH_CLIENT_ID);
  const googleSecretSet = hasValue(env.GOOGLE_AUTH_CLIENT_SECRET);
  if (googleIdSet !== googleSecretSet) {
    errors.push('GOOGLE_AUTH_CLIENT_ID and GOOGLE_AUTH_CLIENT_SECRET must be configured together.');
  }

  if (hasValue(env.RESEND_API_KEY) && !hasValue(env.APP_BASE_URL) && production) {
    errors.push('APP_BASE_URL is required in production when RESEND_API_KEY is configured.');
  }

  if (production && !hasValue(env.RESEND_API_KEY)) {
    warnings.push('RESEND_API_KEY is not set; transactional email (verification, password reset, feedback) will be simulated to the log and never delivered.');
  }

  // Password-reset/verification links are built from APP_BASE_URL (PR-R1.5);
  // it must be a valid http(s) absolute URL when configured.
  if (hasValue(env.APP_BASE_URL)) {
    try {
      const parsedBaseUrl = new URL(env.APP_BASE_URL.trim());
      if (parsedBaseUrl.protocol !== 'http:' && parsedBaseUrl.protocol !== 'https:') {
        errors.push('APP_BASE_URL must use http or https.');
      }
    } catch (_) {
      errors.push('APP_BASE_URL must be a valid absolute URL.');
    }
  }

  if (hasValue(env.PORT)) {
    const port = Number(env.PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      errors.push('PORT must be an integer between 1 and 65535.');
    }
  }

  // The current production login/register UI always renders Turnstile and
  // the server rejects production authentication without its secret. Fail at
  // startup instead of waiting for the first user login to discover it.
  if (production && !hasValue(env.TURNSTILE_SECRET_KEY)) {
    errors.push('TURNSTILE_SECRET_KEY is required in production because Turnstile protects authentication.');
  }

  // User-supplied provider keys are encrypted at rest (PR-R1.1) with an
  // application key managed outside MongoDB. Fail closed in production so
  // secrets can never be stored in plaintext by a misconfigured deployment.
  if (production && (!hasValue(env.API_KEY_ENCRYPTION_KEY) || isPlaceholder(env.API_KEY_ENCRYPTION_KEY))) {
    errors.push('API_KEY_ENCRYPTION_KEY must be explicitly configured in production (used to encrypt user API keys at rest).');
  } else if (production && env.API_KEY_ENCRYPTION_KEY.trim().length < 32) {
    errors.push('API_KEY_ENCRYPTION_KEY must contain at least 32 characters in production.');
  }

  return { ok: errors.length === 0, errors, warnings };
}

function getSessionSecret(env = process.env, randomBytes = crypto.randomBytes) {
  if (hasValue(env.SESSION_SECRET)) {
    const value = env.SESSION_SECRET.trim();
    if (isProduction(env) && (isPlaceholder(value) || value.length < 32)) {
      throw new Error('SESSION_SECRET must be a non-placeholder value with at least 32 characters in production.');
    }
    return value;
  }
  if (isProduction(env)) {
    throw new Error('SESSION_SECRET must be explicitly configured in production.');
  }
  return randomBytes(32).toString('hex');
}

function getRuntimeConfig(env = process.env) {
  const validation = validateEnvironment(env);
  if (!validation.ok) {
    throw new Error(`Invalid environment configuration: ${validation.errors.join(' ')}`);
  }

  return {
    mongoUri: env.MONGO_URI.trim(),
    mongoDb: hasValue(env.MONGO_DB) ? env.MONGO_DB.trim() : 'trip-planner',
    port: hasValue(env.PORT) ? Number(env.PORT) || 3000 : 3000,
    sessionSecret: getSessionSecret(env),
    apiKeyEncryptionKey: hasValue(env.API_KEY_ENCRYPTION_KEY) ? env.API_KEY_ENCRYPTION_KEY.trim() : '',
    production: isProduction(env),
    warnings: validation.warnings,
  };
}

module.exports = {
  DEV_SESSION_SECRET_WARNING,
  getRuntimeConfig,
  getSessionSecret,
  isPlaceholder,
  isProduction,
  validateEnvironment,
};
