export async function verifyTurnstileToken({ token, remoteIp, env }) {
  const secret = String(env.TURNSTILE_SECRET_KEY || '').trim();
  if (!secret) {
    // Fail closed in production; allow local dev when not configured.
    if (String(env.NODE_ENV || '') === 'production') return { ok: false, error: 'TURNSTILE_NOT_CONFIGURED' };
    return { ok: true, skipped: true };
  }
  const body = new URLSearchParams();
  body.set('secret', secret);
  body.set('response', String(token || ''));
  if (remoteIp) body.set('remoteip', String(remoteIp));

  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    return { ok: !!data.success, data };
  } catch {
    return { ok: false, error: 'TURNSTILE_VERIFY_FAILED' };
  } finally {
    clearTimeout(t);
  }
}
