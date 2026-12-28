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
  // Every failure names the environment variable(s) it is about, so the boot
  // log can list what a deployment is missing instead of leaving an operator to
  // decode a sentence. Names only — never a value (AGENTS.md §3.1).
  const variables = [];
  const fail = (names, message) => {
    errors.push(message);
    for (const name of names) {
      if (!variables.includes(name)) variables.push(name);
    }
  };

  if (!hasValue(env.MONGO_URI)) {
    fail(['MONGO_URI'], 'MONGO_URI is required.');
  }

  if (production && (!hasValue(env.SESSION_SECRET) || isPlaceholder(env.SESSION_SECRET))) {
    fail(['SESSION_SECRET'], 'SESSION_SECRET must be explicitly configured in production.');
  } else if (production && env.SESSION_SECRET.trim().length < 32) {
    fail(['SESSION_SECRET'], 'SESSION_SECRET must contain at least 32 characters in production.');
  } else if (!hasValue(env.SESSION_SECRET)) {
    warnings.push(DEV_SESSION_SECRET_WARNING);
  }

  const googleIdSet = hasValue(env.GOOGLE_AUTH_CLIENT_ID);
  const googleSecretSet = hasValue(env.GOOGLE_AUTH_CLIENT_SECRET);
  if (googleIdSet !== googleSecretSet) {
    fail(['GOOGLE_AUTH_CLIENT_ID', 'GOOGLE_AUTH_CLIENT_SECRET'], 'GOOGLE_AUTH_CLIENT_ID and GOOGLE_AUTH_CLIENT_SECRET must be configured together.');
  }

  // WeatherNext (the optional second live provider) is configured by a PAIR +
  // an optional horizon. A half-configured provider silently reports itself
  // disabled, so the pair must move together and the horizon must be usable.
  const weatherNextProjectSet = hasValue(env.WEATHER_NEXT_PROJECT_ID);
  const weatherNextDatasetSet = hasValue(env.WEATHER_NEXT_DATASET_ID);
  if (weatherNextProjectSet !== weatherNextDatasetSet) {
    fail(['WEATHER_NEXT_PROJECT_ID', 'WEATHER_NEXT_DATASET_ID'], 'WEATHER_NEXT_PROJECT_ID and WEATHER_NEXT_DATASET_ID must be configured together.');
  }
  if (hasValue(env.WEATHER_NEXT_MAX_HOURS)) {
    const weatherNextHours = Number(env.WEATHER_NEXT_MAX_HOURS);
    if (!Number.isInteger(weatherNextHours) || weatherNextHours < 1) {
      fail(['WEATHER_NEXT_MAX_HOURS'], 'WEATHER_NEXT_MAX_HOURS must be a positive integer.');
    }
  }

  const googleConfigured = googleIdSet && googleSecretSet;
  if (production && googleConfigured && !hasValue(env.APP_BASE_URL)) {
    fail(['APP_BASE_URL'], 'APP_BASE_URL is required in production when Google OAuth is configured.');
  }

  if (hasValue(env.RESEND_API_KEY) && !hasValue(env.APP_BASE_URL) && production) {
    fail(['APP_BASE_URL'], 'APP_BASE_URL is required in production when RESEND_API_KEY is configured.');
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
        fail(['APP_BASE_URL'], 'APP_BASE_URL must use http or https.');
      } else if (production && googleConfigured && parsedBaseUrl.protocol !== 'https:') {
        fail(['APP_BASE_URL'], 'APP_BASE_URL must use https in production when Google OAuth is configured.');
      }
    } catch (_) {
      fail(['APP_BASE_URL'], 'APP_BASE_URL must be a valid absolute URL.');
    }
  }

  if (hasValue(env.PORT)) {
    const port = Number(env.PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      fail(['PORT'], 'PORT must be an integer between 1 and 65535.');
    }
  }

  // The current production login/register UI always renders Turnstile and
  // the server rejects production authentication without its secret. Fail at
  // startup instead of waiting for the first user login to discover it.
  if (production && !hasValue(env.TURNSTILE_SECRET_KEY)) {
    fail(['TURNSTILE_SECRET_KEY'], 'TURNSTILE_SECRET_KEY is required in production because Turnstile protects authentication.');
  }

  // The login page injects TURNSTILE_SITE_KEY into data-sitekey at serve
  // time. Without it, production falls through to Cloudflare's demo key,
  // which paints "For testing only. If seen, report to site owner" on the
  // form. Site keys are public, but the demo key must never ship.
  const turnstileSiteKey = hasValue(env.TURNSTILE_SITE_KEY) ? env.TURNSTILE_SITE_KEY.trim() : '';
  if (production && !turnstileSiteKey) {
    fail(['TURNSTILE_SITE_KEY'], 'TURNSTILE_SITE_KEY is required in production (public Turnstile site key for the login form).');
  } else if (production && turnstileSiteKey === '1x00000000000000000000AA') {
    fail(['TURNSTILE_SITE_KEY'], 'TURNSTILE_SITE_KEY must not be the Cloudflare demo key (1x00000000000000000000AA) in production.');
  }

  // Turnstile siteverify requires an expected frontend hostname. Production
  // must name it explicitly and must never accept a loopback host.
  const turnstileHostnames = hasValue(env.TURNSTILE_HOSTNAMES)
    ? env.TURNSTILE_HOSTNAMES.split(',').map((hostname) => hostname.trim().toLowerCase()).filter(Boolean)
    : [];
  if (production && turnstileHostnames.length === 0) {
    fail(['TURNSTILE_HOSTNAMES'], 'TURNSTILE_HOSTNAMES is required in production (comma-separated hostnames siteverify accepts, e.g. trip-dialed-app.onrender.com).');
  } else if (production && turnstileHostnames.some((hostname) => hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1')) {
    fail(['TURNSTILE_HOSTNAMES'], 'TURNSTILE_HOSTNAMES must not include localhost or 127.0.0.1 in production.');
  }

  // User-supplied provider keys are encrypted at rest (PR-R1.1) with an
  // application key managed outside MongoDB. Fail closed in production so
  // secrets can never be stored in plaintext by a misconfigured deployment.
  if (production && (!hasValue(env.API_KEY_ENCRYPTION_KEY) || isPlaceholder(env.API_KEY_ENCRYPTION_KEY))) {
    fail(['API_KEY_ENCRYPTION_KEY'], 'API_KEY_ENCRYPTION_KEY must be explicitly configured in production (used to encrypt user API keys at rest).');
  } else if (production && env.API_KEY_ENCRYPTION_KEY.trim().length < 32) {
    fail(['API_KEY_ENCRYPTION_KEY'], 'API_KEY_ENCRYPTION_KEY must contain at least 32 characters in production.');
  }

  return { ok: errors.length === 0, errors, warnings, variables };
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

function getMongoDatabaseName(uri, configuredName) {
  if (hasValue(configuredName)) return configuredName.trim();
  try {
    const raw = String(uri || '').replace(/^mongodb(?:\+srv)?:\/\//, '');
    const slashIndex = raw.indexOf('/');
    if (slashIndex >= 0) {
      const pathPart = raw.slice(slashIndex + 1).split('?')[0].trim();
      if (pathPart) return decodeURIComponent(pathPart);
    }
  } catch (_) {
    // Fall back to the documented local database name below.
  }
  return 'trip-planner';
}

// Secrets an operator has to GENERATE (rather than paste from a provider), and
// the only variables whose hint line carries a command.
const SECRET_VARIABLES = new Set(['SESSION_SECRET', 'API_KEY_ENCRYPTION_KEY']);

/**
 * Turn the variables a failed validation names into the short actionable lines
 * a boot log prints after the errors themselves, so a deployment that exits on
 * a bad contract says which variables to add and how to make a valid value.
 * Variable NAMES only — a hint line never carries a value.
 */
function describeConfigFailure(variables = []) {
  const names = [...new Set(variables)];
  if (names.length === 0) return [];
  const lines = [`Missing or invalid: ${names.join(', ')}`];
  const secrets = names.filter((name) => SECRET_VARIABLES.has(name));
  if (secrets.length > 0) {
    lines.push(`Generate ${secrets.join(' and ')} with: openssl rand -hex 32 (at least 32 characters, never a placeholder value)`);
  }
  if (names.includes('APP_BASE_URL')) {
    lines.push('APP_BASE_URL is the absolute http(s) origin users reach the app on (https in production when Google OAuth is configured).');
  }
  if (names.includes('TURNSTILE_SECRET_KEY')) {
    lines.push('TURNSTILE_SECRET_KEY is the Cloudflare Turnstile secret for this site.');
  }
  if (names.includes('WEATHER_NEXT_PROJECT_ID') || names.includes('WEATHER_NEXT_DATASET_ID')) {
    lines.push('WEATHER_NEXT_PROJECT_ID and WEATHER_NEXT_DATASET_ID configure the optional WeatherNext BigQuery provider and must be set together.');
  }
  if (names.includes('WEATHER_NEXT_MAX_HOURS')) {
    lines.push('WEATHER_NEXT_MAX_HOURS is a positive integer hour horizon for the WeatherNext provider (default 120).');
  }
  if (names.includes('TURNSTILE_SITE_KEY')) {
    lines.push('TURNSTILE_SITE_KEY is the public Cloudflare Turnstile site key injected into /login.html (not the VITE_ prefix — this is a Node serve-time value).');
  }
  if (names.includes('TURNSTILE_HOSTNAMES')) {
    lines.push('TURNSTILE_HOSTNAMES is the comma-separated list of frontend hostnames Turnstile siteverify accepts in production (never localhost/127.0.0.1).');
  }
  lines.push('Documented in .env.example and docs/runbooks/production-deploy.md.');
  return lines;
}

function getRuntimeConfig(env = process.env) {
  const validation = validateEnvironment(env);
  if (!validation.ok) {
    // The phrase lives here ONCE; callers log `[CONFIG] ` + message rather than
    // re-stating it (the boot log used to print it twice).
    const error = new Error(`Invalid environment configuration: ${validation.errors.join(' ')}`);
    error.variables = validation.variables;
    error.errors = validation.errors;
    throw error;
  }

  return {
    mongoUri: env.MONGO_URI.trim(),
    // One canonical database name is shared by Mongoose and MongoStore. If
    // MONGO_DB is omitted, honor the database component in MONGO_URI rather
    // than silently placing sessions in a different database.
    mongoDb: getMongoDatabaseName(env.MONGO_URI, env.MONGO_DB),
    appBaseUrl: hasValue(env.APP_BASE_URL) ? env.APP_BASE_URL.trim().replace(/\/+$/, '') : '',
    port: hasValue(env.PORT) ? Number(env.PORT) || 3000 : 3000,
    sessionSecret: getSessionSecret(env),
    apiKeyEncryptionKey: hasValue(env.API_KEY_ENCRYPTION_KEY) ? env.API_KEY_ENCRYPTION_KEY.trim() : '',
    production: isProduction(env),
    warnings: validation.warnings,
  };
}

module.exports = {
  DEV_SESSION_SECRET_WARNING,
  describeConfigFailure,
  getMongoDatabaseName,
  getRuntimeConfig,
  getSessionSecret,
  isPlaceholder,
  isProduction,
  validateEnvironment,
};
