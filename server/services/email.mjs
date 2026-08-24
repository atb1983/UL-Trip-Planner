'use strict';

/**
 * Email service and Turnstile verification setup.
 * Extracted from server.js to keep the entrypoint thin.
 */

import { Resend } from 'resend';
import { createEmailService, getEmailBaseUrl } from '../email-service.js';
import { externalFetch } from '../external-http.js';

/**
 * Create email service and Turnstile verification function.
 *
 * @param {Object} deps - Dependencies
 * @param {Object} deps.runtimeConfig - Runtime configuration
 * @param {Object} deps.context - Boot-time context (for CONFIG.EMAIL fallback)
 * @param {string} deps.ADMIN_EMAIL - Admin email address
 * @param {Function} deps.bootLog - Boot logging function
 * @returns {Object} { emailService, verifyTurnstileToken, getBaseUrl }
 */
export function createEmailAndTurnstile({
  runtimeConfig,
  context,
  ADMIN_EMAIL,
  bootLog,
}) {
  const productionEnvironment = runtimeConfig.productionEnvironment;

  // Email service
  const resendClient = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;
  const emailService = createEmailService({
    isProduction: productionEnvironment,
    fromAddress: () => process.env.EMAIL_FROM
      || (context.CONFIG && context.CONFIG.EMAIL && context.CONFIG.EMAIL.DEV_onboarding)
      || 'onboarding@resend.dev',
    allowDevSend: process.env.EMAIL_ALLOW_DEV_SEND === 'true',
    client: resendClient,
  });

  bootLog('CONFIG', 'Email provider: ' + (emailService.canSendReal() ? 'Resend (live)' : 'dev simulator')
    + ' (recipients honored, HTML escaped, plain-text alternatives included)');

  const getBaseUrl = (req) => getEmailBaseUrl({ configuredBaseUrl: process.env.APP_BASE_URL, req });

  // Turnstile verification
  async function verifyTurnstileToken(req) {
    const secret = process.env.TURNSTILE_SECRET_KEY;
    if (!secret) {
      if (process.env.NODE_ENV === 'production') {
        console.error('[Turnstile] TURNSTILE_SECRET_KEY is not set in production — captcha is DISABLED. Refusing to authenticate.');
        return { ok: false, error: 'Captcha is not configured on the server. Please contact the site administrator.' };
      }
      console.warn('[Turnstile] TURNSTILE_SECRET_KEY not set — captcha verification skipped (dev only).');
      return { ok: true, skipped: true };
    }

    const token = req.body && req.body.captchaToken;
    if (!token) {
      return { ok: false, error: 'Captcha token is required. Please complete the human verification check.' };
    }

    if (process.env.NODE_ENV !== 'production' && typeof token === 'string' && token.startsWith('XXXX.')) {
      return { ok: true, skipped: true };
    }

    try {
      const remoteIp =
        (req.headers['cf-connecting-ip'] || req.ip || req.connection?.remoteAddress || '').toString();
      const formBody = new URLSearchParams();
      formBody.append('secret', secret);
      formBody.append('response', token);
      if (remoteIp) formBody.append('remoteip', remoteIp);

      const verifyRes = await externalFetch(
        'https://challenges.cloudflare.com/turnstile/v0/siteverify',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: formBody.toString(),
          timeoutMs: 5000
        }
      );
      const verifyData = await verifyRes.json();
      if (!verifyData.success) {
        console.warn('[Turnstile] Verification failed:', verifyData['error-codes'] || verifyData);
        return { ok: false, error: 'Captcha verification failed. Please try again.' };
      }
      return { ok: true };
    } catch (err) {
      console.error('[Turnstile] siteverify request failed:', err.message);
      return { ok: false, error: 'Captcha verification could not be completed. Please try again.' };
    }
  }

  return {
    emailService,
    verifyTurnstileToken,
    getBaseUrl,
    ADMIN_EMAIL,
  };
}