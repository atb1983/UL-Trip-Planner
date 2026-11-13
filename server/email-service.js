'use strict';

/**
 * server/email-service.js — PR-R1.5 single email service.
 * ========================================================
 *
 * Consolidates every transactional email (verification, password reset,
 * feedback confirmation, admin feedback notification) behind one module
 * with explicit recipient behavior:
 *
 *   - Recipients are honored: the requested `to` address is used verbatim
 *     (the legacy inline sender in server.js hardcoded a single
 *     config/dev recipient and ignored `to`).
 *   - Every interpolated user value must be HTML-escaped before it reaches
 *     an HTML body (feedback names/text are the known injection surface).
 *   - Every send carries a plain-text alternative; when a caller does not
 *     provide one it is derived from the HTML (tags stripped, <br> kept as
 *     newlines, <a> labels annotated with their href).
 *   - Development cannot accidentally send to production recipients: real
 *     provider sends require BOTH a client and (isProduction OR an explicit
 *     EMAIL_ALLOW_DEV_SEND=true opt-in). Otherwise the message is only
 *     printed to the log with a visible "NOT SENT" banner.
 *   - Subjects and recipient addresses are guarded against header
 *     injection (newlines rejected).
 *   - Password-reset/verification links resolve against a validated,
 *     normalized base URL (http/https only, trailing slashes stripped).
 *
 * The module has no side effects: the Resend client is injected by the
 * caller so tests can substitute a fake client.
 */

// HTML escaping — mirrors the legacy render-template.mjs map so the two output
// boundaries (page templates, email bodies) escape consistently.
function escapeHtml(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Derive a plain-text alternative from an HTML body. Designed for the
 * transactional messages this module sends: <br> and block elements become
 * newlines, anchor labels are annotated with their href, remaining tags are
 * stripped, and common entities are unescaped.
 */
function htmlToText(html) {
  return String(html === undefined || html === null ? '' : html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|blockquote|tr)>/gi, '\n')
    .replace(/<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Newlines in subjects or recipient fields are a header-injection vector;
// strip them from subjects and reject them in recipients.
function stripNewlines(value) {
  return String(value === undefined || value === null ? '' : value).replace(/[\r\n]+/g, ' ');
}

/**
 * Basic single-recipient validation. Strict enough to reject header
 * injection and obvious garbage while allowing the address forms the
 * application produces (local-part@domain.tld).
 */
function isValidRecipient(address) {
  if (typeof address !== 'string' || !address.trim()) return false;
  const value = address.trim();
  if (/[\r\n<>]/.test(value)) return false;
  if (value.length > 320) return false;
  const parts = value.split('@');
  if (parts.length !== 2) return false; // split guarantees no extra @
  const local = parts[0];
  const domain = parts[1];
  if (!local || !domain) return false;
  if (!/^[^\s@]+$/.test(local)) return false;
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) return false;
  return true;
}

/**
 * Validate and normalize a configured base URL used to build password
 * reset / email verification links. Only http(s) is acceptable and the
 * result has no trailing slash so `baseUrl + "/reset-password.html?token=…"`
 * never produces a double slash.
 */
function validateBaseUrl(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error('APP_BASE_URL must be a valid absolute URL.');
  }
  let url;
  try {
    url = new URL(String(value).trim());
  } catch (_) {
    throw new Error('APP_BASE_URL must be a valid absolute URL.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('APP_BASE_URL must use http or https.');
  }
  const normalized = url.origin + url.pathname.replace(/\/+$/, '');
  return normalized || url.origin;
}

/**
 * Resolve the base URL for action links. A configured APP_BASE_URL wins
 * (and must pass validation); the request-derived fallback is used only in
 * local development where no base URL is configured.
 */
function getEmailBaseUrl({
  configuredBaseUrl,
  req,
  production = String(process.env.NODE_ENV || '').trim().toLowerCase() === 'production',
}) {
  if (configuredBaseUrl) {
    return validateBaseUrl(configuredBaseUrl);
  }
  // Production fails CLOSED. The fallback below trusts the request's Host
  // header, which is the classic action-link-poisoning shape: whoever can
  // make the app mail a link with their own host in it receives the reset
  // token. `env-contract.js` already requires APP_BASE_URL in production when
  // mail or Google OAuth is configured, but the link builder must not depend
  // on an unrelated config check being correct — it refuses to build one.
  if (production) {
    throw new Error('APP_BASE_URL must be set in production to build action links.');
  }
  const host = req && typeof req.get === 'function' ? req.get('host') : '';
  if (!host) {
    throw new Error('Cannot determine the request base URL.');
  }
  return `${req.protocol}://${host}`;
}

/**
 * Build the application's email service.
 *
 * @param {Object} options
 * @param {boolean} [options.isProduction] - Whether the process is the
 *   production deployment.
 * @param {string|Function} [options.fromAddress] - Sender address or a
 *   lazy resolver (config may not be loaded when the service is created).
 * @param {boolean} [options.allowDevSend] - Explicit opt-in (EMAIL_ALLOW_DEV_SEND)
 *   to allow real sends from a non-production environment.
 * @param {Object|null} [options.client] - Provider client with
 *   `client.emails.send(payload)` (Resend-shaped). When null, every send is
 *   simulated. This is the capability gate: without a client no real send
 *   is ever attempted.
 * @param {Object} [options.log] - Logger (defaults to console).
 */
function createEmailService(options) {
  const opts = options || {};
  const log = opts.log || console;
  const isProduction = Boolean(opts.isProduction);
  const allowDevSend = Boolean(opts.allowDevSend);
  const client = opts.client || null;

  function resolveFrom() {
    const from = opts.fromAddress;
    if (typeof from === 'function') return from() || 'onboarding@resend.dev';
    return from || 'onboarding@resend.dev';
  }

  /**
   * Real provider sends require BOTH a client and (production OR explicit
   * dev opt-in). This is the guard that stops a development/test process
   * with a real API key from accidentally mailing production recipients.
   */
  function canSendReal() {
    return Boolean(client) && (isProduction || allowDevSend);
  }

  /**
   * Send a transactional email.
   *
   * @param {Object} params
   * @param {string} params.to - Recipient address (honored verbatim).
   * @param {string} params.subject - Subject (newlines stripped).
   * @param {string} params.html - HTML body. User-controlled values must
   *   already be escaped with escapeHtml().
   * @param {string} [params.text] - Optional plain-text body; derived from
   *   the HTML when omitted.
   * @returns {Promise<{simulated: boolean, to: string, subject?: string}|{id: string, to: string}>}
   */
  async function send({ to, subject, html, text }) {
    if (!isValidRecipient(to)) {
      throw new Error('email-service: invalid recipient address.');
    }
    const safeSubject = stripNewlines(subject);
    const from = resolveFrom();
    const textPart = text && text.trim() ? text : htmlToText(html);

    if (!canSendReal()) {
      // Dev simulation — never touches the real provider.
      log.log('\n\n\x1b[33m📧 ========== DEV EMAIL SIMULATION (NOT SENT) ========== 📧\x1b[0m');
      log.log(`\x1b[36mTo:\x1b[0m      ${to}`);
      log.log(`\x1b[36mFrom:\x1b[0m    ${from}`);
      log.log(`\x1b[36mSubject:\x1b[0m ${safeSubject}`);
      const preview = textPart.split('\n').filter(Boolean).slice(0, 3).join(' ');
      if (preview) log.log(`\x1b[36mText:\x1b[0m    ${preview}`);
      const links = [...String(html || '').matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
      if (links.length > 0) {
        log.log('\x1b[32mAction Link:\x1b[0m \x1b[4m' + links[0] + '\x1b[0m');
      }
      log.log('\x1b[33m===========================================================\x1b[0m\n');
      return { simulated: true, to, subject: safeSubject };
    }

    if (!client || typeof client.emails.send !== 'function') {
      // A typed code so callers can tell "delivery is not configured" (an
      // operator fix) from "the provider rejected this message" (a retry or a
      // bad address). Production reported both as a generic 500.
      const notConfigured = new Error('email-service: no email client available for a real send.');
      notConfigured.code = 'EMAIL_NOT_CONFIGURED';
      throw notConfigured;
    }
    const { data, error } = await client.emails.send({
      from,
      to,
      subject: safeSubject,
      html,
      text: textPart,
    });
    if (error) {
      log.error(`📧 Email error sending to ${to}:`, error);
      throw new Error(error.message || 'Email send failed');
    }
    log.log(`📧 Email sent to ${to} via email provider: ${data && data.id}`);
    return { id: data && data.id, to };
  }

  return { canSendReal, escapeHtml, send };
}

module.exports = {
  createEmailService,
  escapeHtml,
  getEmailBaseUrl,
  htmlToText,
  isValidRecipient,
  validateBaseUrl,
};
