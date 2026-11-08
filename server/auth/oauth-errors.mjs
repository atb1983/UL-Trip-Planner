/**
 * server/auth/oauth-errors.mjs — what a failed Google sign-in actually was.
 *
 * passport-google-oauth20 wraps every provider-side failure in an
 * `InternalOAuthError`: the outer error carries no `code` at all, and the reason
 * lives in `err.oauthError` as `{ statusCode, data }` where `data` is the
 * provider's JSON body as a string. The callback route used to log
 * `err.code || 'OAUTH_ERROR'`, so every failure — an expired code, a reused
 * code, a redirect_uri mismatch, a config error — logged as the same string and
 * the operator had nothing to act on (measured on a production callback that
 * answered 502 with no distinguishable log line).
 *
 * Two things follow, and this module is both of them:
 *
 *   1. DIAGNOSIS: `describeOAuthFailure()` surfaces the provider's own
 *      `error` code and HTTP status, so the log line names the fault.
 *   2. CLASSIFICATION: an authorization code is single-use and short-lived, so
 *      `invalid_grant` / `invalid_request` / a 400 from the token endpoint is
 *      the user's retry to make, not a broken server. Returning 502 ("bad
 *      gateway") for a replayed code told the user the app was down and told
 *      the operator to look for an outage that did not exist. Those answer 400
 *      with a start-again page; genuine upstream/?!config failures stay 502.
 *
 * Pure: no network, no DB, no passport. Safe to unit test.
 */

/** Provider errors that mean "this attempt is spent, start a new one". */
const RETRYABLE_PROVIDER_ERRORS = new Set(['invalid_grant', 'invalid_request']);

/**
 * @param {*} err whatever passport handed the callback
 * @returns {{code: string|null, status: number|null, providerError: string|null, retryable: boolean}}
 */
export function describeOAuthFailure(err) {
  const out = { code: null, status: null, providerError: null, retryable: false };
  if (!err || typeof err !== 'object') return out;

  if (typeof err.code === 'string' && err.code) out.code = err.code;

  const oauthError = err.oauthError;
  if (oauthError && typeof oauthError === 'object') {
    if (typeof oauthError.statusCode === 'number') out.status = oauthError.statusCode;
    let data = oauthError.data;
    if (typeof data === 'string') {
      try { data = JSON.parse(data); } catch (_) { data = null; }
    }
    if (data && typeof data === 'object' && typeof data.error === 'string' && data.error) {
      out.providerError = data.error;
    }
  }

  out.retryable = (out.providerError !== null && RETRYABLE_PROVIDER_ERRORS.has(out.providerError))
    || out.status === 400;
  return out;
}

export { RETRYABLE_PROVIDER_ERRORS };
