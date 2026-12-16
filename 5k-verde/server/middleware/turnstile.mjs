// TODO: verify Cloudflare Turnstile token server-side.
export async function verifyTurnstile(_token, _ip) {
  return { ok: false, error: 'NOT_IMPLEMENTED' };
}
