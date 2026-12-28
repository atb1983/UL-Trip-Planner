import express from 'express';
import crypto from 'node:crypto';
import { emailMatch, normalizeEmail } from './identity.mjs';
import { safeRedirectTarget, safeExternalRedirectTarget } from '../redirect-target.mjs';

function escHtml(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function getBaseUrl(req) {
  const configured = String(process.env.APP_BASE_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  const proto = req.protocol || 'http';
  const host = req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

function resolveConfiguredUrl(value) {
  const raw = String(value || '').trim().replace(/\/+$/, '');
  // Treat unresolved template placeholders (e.g. "${APP_BASE_URL}/...") as unset
  // so the derived default is used instead of leaking a broken literal URL.
  if (!raw || raw.includes('${')) return '';
  return raw;
}

function getConfig(req) {
  const baseUrl = resolveConfiguredUrl(process.env.FIVEK_VERDE_LINK_BASE_URL);
  const clientId = String(process.env.FIVEK_VERDE_LINK_CLIENT_ID || 'tripdialer').trim() || 'tripdialer';
  const clientSecret = String(process.env.FIVEK_VERDE_LINK_CLIENT_SECRET || '').trim();
  const redirectUri = resolveConfiguredUrl(process.env.FIVEK_VERDE_LINK_REDIRECT_URI) || `${getBaseUrl(req)}/api/auth/5kverde/callback`;
  return { baseUrl, clientId, clientSecret, redirectUri };
}

function isConfigured(cfg) {
  return !!(cfg.baseUrl && cfg.clientId && cfg.clientSecret && cfg.redirectUri);
}

function makeState() {
  return crypto.randomBytes(24).toString('base64url');
}

function safeReturnTo(value) {
  const raw = String(value || '').trim();
  if (!raw) return '/landing.html';
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return '/landing.html';
  return raw;
}

function defaultRequireAuth(req, res, next) {
  if (req.isAuthenticated && req.isAuthenticated()) return next();
  return res.status(401).json({ error: 'Authentication required.' });
}

/** Read the runner's email from the 5K exchange payload. The email is the
 *  person's identity across both apps, so different field spellings are all
 *  accepted rather than silently dropping the link. */
function resolveFiveKEmail(data) {
  if (!data || typeof data !== 'object') return '';
  const raw = data.email || data.runnerEmail || data.runner_email || data.emailAddress
    || (data.runner && (data.runner.email || data.runner.emailAddress))
    || (data.user && data.user.email) || '';
  const normalized = normalizeEmail(raw);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) ? normalized : '';
}

export async function findOrCreateFiveKUser(User, runnerId, email) {
  const normalized = String(runnerId || '').trim();
  if (!normalized) throw new Error('MISSING_RUNNER_ID');
  const validEmail = resolveFiveKEmail({ email });

  // 1. Already linked by 5K runner id.
  let user = await User.findOne({ fivekVerdeRunnerId: normalized });
  if (user) {
    // Backfill the email when the account predates email capture, so a later
    // sign-in by email resolves to the same account.
    if (validEmail && !user.email) {
      const other = await User.findOne(emailMatch(validEmail));
      if (!other) {
        user.email = validEmail;
        if (typeof user.save === 'function') await user.save();
      }
    }
    return { user, created: false, linked: false };
  }

  // 2. Login by email: an existing Trip Dialed account with this address is
  //    the same person. Link the 5K identity to it instead of making a
  //    duplicate account.
  if (validEmail) {
    const byEmail = await User.findOne(emailMatch(validEmail));
    if (byEmail) {
      byEmail.fivekVerdeRunnerId = normalized;
      byEmail.fivekVerdeLinkedAt = new Date();
      if (!byEmail.email) byEmail.email = validEmail;
      if (typeof byEmail.save === 'function') await byEmail.save();
      return { user: byEmail, created: false, linked: true };
    }
  }

  // 3. No account yet: create one backed by the 5K identity (no sign-up step),
  //    storing the email when 5K provided it.
  const localPart = validEmail ? validEmail.split('@')[0].replace(/[^a-z0-9_.-]/g, '') : '';
  const usernameBase = (localPart || `5k_${normalized.toLowerCase()}`).slice(0, 40);
  let username = usernameBase;
  for (let i = 0; i < 20; i++) {
    // eslint-disable-next-line no-await-in-loop
    const exists = await User.findOne({ username });
    if (!exists) break;
    username = `${usernameBase}_${crypto.randomInt(1000, 9999)}`;
  }

  user = new User({
    username,
    displayName: validEmail ? validEmail.split('@')[0] : `@${normalized}`,
    email: validEmail || undefined,
    authType: 'fivek_verde',
    isEmailVerified: true,
    fivekVerdeRunnerId: normalized,
    fivekVerdeLinkedAt: new Date(),
  });
  await user.save();
  return { user, created: true, linked: false };
}

export function createFiveKLinkRouter({ requireAuth = defaultRequireAuth, toPublicUser = (u) => u, User }) {
  const router = express.Router();

  router.get('/5kverde/start', (req, res) => {
    const cfg = getConfig(req);
    if (!isConfigured(cfg)) {
      return res.status(503).send('5K link is not configured on the server.');
    }

    const mode = String(req.query.mode || '').trim().toLowerCase() === 'login' ? 'login' : 'link';
    const isAuthed = !!(req.isAuthenticated && req.isAuthenticated());

    // Link mode requires an existing TD session.
    if (mode === 'link' && !isAuthed) {
      const returnTo = encodeURIComponent(req.originalUrl || '/api/auth/5kverde/start');
      return res.redirect(safeRedirectTarget('/login.html?returnTo=' + returnTo, '/login.html'));
    }

    const state = makeState();
    const returnTo = safeReturnTo(req.query.returnTo || (mode === 'login' ? '/' : '/landing.html'));
    req.session.fivekVerdeLinkState = state;
    req.session.fivekVerdeLinkReturnTo = returnTo;
    req.session.fivekVerdeLinkCreatedAt = Date.now();
    req.session.fivekVerdeLinkMode = mode;

    const authorizeUrl = new URL(`${cfg.baseUrl}/api/5k-verde/link/${encodeURIComponent(cfg.clientId)}/authorize`);
    authorizeUrl.searchParams.set('redirect_uri', cfg.redirectUri);
    authorizeUrl.searchParams.set('state', state);

    const save = typeof req.session.save === 'function' ? req.session.save.bind(req.session) : (cb) => cb();
    save((err) => {
      if (err) return res.status(500).send('Could not start 5K link flow.');
      return res.redirect(safeExternalRedirectTarget(authorizeUrl.toString(), cfg.baseUrl, '/landing.html'));
    });
  });

  router.get('/5kverde/callback', async (req, res) => {
    const cfg = getConfig(req);
    const mode = String(req.session?.fivekVerdeLinkMode || 'link').toLowerCase() === 'login' ? 'login' : 'link';
    const returnTo = safeReturnTo(req.session?.fivekVerdeLinkReturnTo || (mode === 'login' ? '/' : '/landing.html'));
    const fail = (msg) => {
      const u = new URL(returnTo, getBaseUrl(req));
      u.searchParams.set('fivekLink', 'error');
      u.searchParams.set('fivekLinkMessage', String(msg || 'No se pudo completar la conexión con 5K.'));
      return res.redirect(safeRedirectTarget(u.pathname + u.search + u.hash, '/landing.html'));
    };

    if (!isConfigured(cfg)) return fail('La conexión con 5K no está configurada.');

    const state = String(req.query.state || '');
    const expectedState = String(req.session?.fivekVerdeLinkState || '');
    const createdAt = Number(req.session?.fivekVerdeLinkCreatedAt || 0);
    req.session.fivekVerdeLinkState = undefined;
    req.session.fivekVerdeLinkReturnTo = undefined;
    req.session.fivekVerdeLinkCreatedAt = undefined;
    req.session.fivekVerdeLinkMode = undefined;

    if (!state || !expectedState || state !== expectedState) return fail('Estado de vinculación inválido. Inténtalo de nuevo.');
    if (!createdAt || Date.now() - createdAt > 10 * 60 * 1000) return fail('La conexión caducó. Inténtalo de nuevo.');

    if (String(req.query.error || '') === 'access_denied') {
      const u = new URL(returnTo, getBaseUrl(req));
      u.searchParams.set('fivekLink', 'cancelled');
      return res.redirect(safeRedirectTarget(u.pathname + u.search + u.hash, '/landing.html'));
    }

    const code = String(req.query.code || '').trim();
    if (!code) return fail('Falta el código de vinculación.');

    try {
      const exchangeRes = await fetch(`${cfg.baseUrl}/api/5k-verde/link/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: cfg.clientId,
          client_secret: cfg.clientSecret,
          code,
          redirect_uri: cfg.redirectUri,
        }),
      });
      const data = await exchangeRes.json().catch(() => ({}));
      if (!exchangeRes.ok || !data || data.ok !== true || !data.runnerId) {
        return fail(data && data.error ? `No se pudo conectar (${data.error}).` : 'No se pudo conectar con 5K.');
      }

      const runnerId = String(data.runnerId);
      const runnerEmail = resolveFiveKEmail(data);

      // LOGIN mode: sign into TD (find or create account by 5K identity).
      // If already logged into TD, treat as link-to-current-account to avoid
      // accidental account switching/duplication.
      if (mode === 'login') {
        if (req.isAuthenticated && req.isAuthenticated() && req.user) {
          req.user.fivekVerdeRunnerId = runnerId;
          req.user.fivekVerdeLinkedAt = new Date();
          await req.user.save();
          const u = new URL(returnTo, getBaseUrl(req));
          u.searchParams.set('fivekLink', 'linked');
          u.searchParams.set('fivekRunnerId', runnerId);
          return res.redirect(safeRedirectTarget(u.pathname + u.search + u.hash, '/landing.html'));
        }
        if (!User) return fail('Configuración interna incompleta (User model).');
        // 5K is a login provider: find the TD account by 5K runner id, then
        // by email (linking both when the email already has an account), and
        // create one only when no account exists. No separate sign-up step.
        const { user, created } = await findOrCreateFiveKUser(User, runnerId, runnerEmail);
        return req.logIn(user, (err) => {
          if (err) {
            console.error('[5K link] login failed:', err?.message || err);
            return fail('No se pudo iniciar sesión con 5K.');
          }
          const u = new URL(returnTo, getBaseUrl(req));
          u.searchParams.set('fivekLink', created ? 'created' : 'linked');
          u.searchParams.set('fivekRunnerId', runnerId);
          return res.redirect(safeRedirectTarget(u.pathname + u.search + u.hash, '/landing.html'));
        });
      }

      // LINK mode: attach 5K identity to the currently logged-in TD user.
      if (!(req.isAuthenticated && req.isAuthenticated()) || !req.user) {
        const returnToLogin = encodeURIComponent(req.originalUrl || '/landing.html');
        return res.redirect(safeRedirectTarget('/login.html?returnTo=' + returnToLogin, '/login.html'));
      }

      req.user.fivekVerdeRunnerId = runnerId;
      req.user.fivekVerdeLinkedAt = new Date();
      await req.user.save();

      const u = new URL(returnTo, getBaseUrl(req));
      u.searchParams.set('fivekLink', 'linked');
      u.searchParams.set('fivekRunnerId', runnerId);
      return res.redirect(safeRedirectTarget(u.pathname + u.search + u.hash, '/landing.html'));
    } catch (err) {
      console.error('[5K link] callback failed:', err?.message || err);
      return fail('No se pudo contactar con 5K. Inténtalo de nuevo.');
    }
  });

  router.post('/5kverde/disconnect', requireAuth, async (req, res) => {
    try {
      // Don't leave a fivek-only account with no way back in.
      const hasPassword = !!(req.user.password);
      const hasGoogle = !!(req.user.googleId);
      const hasEmail = !!(req.user.email);
      const isFiveKOnly = req.user.authType === 'fivek_verde' && !hasPassword && !hasGoogle && !hasEmail;
      if (isFiveKOnly) {
        return res.status(400).json({ error: 'Añade un email y contraseña o Google antes de desvincular 5K.' });
      }
      req.user.fivekVerdeRunnerId = '';
      req.user.fivekVerdeLinkedAt = null;
      await req.user.save();
      return res.json({ success: true, user: toPublicUser(req.user) });
    } catch (err) {
      console.error('[5K link] disconnect failed:', err?.message || err);
      return res.status(500).json({ error: 'No se pudo desvincular la cuenta 5K.' });
    }
  });

  router.get('/5kverde/status', requireAuth, async (req, res) => {
    return res.json({
      ok: true,
      linked: !!(req.user && req.user.fivekVerdeRunnerId),
      runnerId: req.user?.fivekVerdeRunnerId || '',
      linkedAt: req.user?.fivekVerdeLinkedAt || null,
    });
  });

  router.get('/5kverde/pending', (req, res) => {
    const runnerId = String(req.session?.fivekVerdePendingRunnerId || '').trim();
    const createdAt = Number(req.session?.fivekVerdePendingCreatedAt || 0);
    if (!runnerId || !createdAt || Date.now() - createdAt > 10 * 60 * 1000) {
      return res.redirect('/login.html');
    }
    const safeRunner = escHtml(runnerId);
    res.type('html').send(`<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Conectar 5K La Vuelta Verde</title>
<style>
body{font-family:system-ui,-apple-system,sans-serif;background:#0f1a14;color:#ecfdf5;margin:0;padding:24px}
.card{max-width:560px;margin:24px auto;background:#16241d;border:1px solid #2d4a3a;border-radius:14px;padding:24px}
h1{margin:0 0 12px;font-size:1.3rem} p{line-height:1.5;margin:0 0 12px;color:#d6e7dd}
.muted{color:#9fb5a8;font-size:.95rem} code{background:#22362c;padding:2px 6px;border-radius:6px}
.actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:18px}
button,a.btn{appearance:none;border:0;border-radius:10px;padding:12px 16px;font-size:1rem;cursor:pointer;text-decoration:none;display:inline-block}
.primary{background:#1f7a3a;color:#fff}.secondary{background:#22362c;color:#ecfdf5}
</style></head><body><div class="card">
<h1>Conectar con 5K La Vuelta Verde</h1>
<p>Identidad 5K confirmada: <code>@${safeRunner}</code></p>
<p>No encontramos una cuenta de Trip Dialed vinculada a este runner 5K.</p>
<div class="actions">
  <button class="primary" id="createBtn" type="button">Crear cuenta nueva con 5K</button>
  <a class="btn secondary" href="/login.html?returnTo=%2Fapi%2Fauth%2F5kverde%2Fpending%2Flink">Ya tengo cuenta Trip Dialed: iniciar sesión y vincular</a>
</div>
<p id="status" class="muted" style="margin-top:16px">Si ya tenías cuenta en Trip Dialed, elige “iniciar sesión y vincular” para no crear una cuenta duplicada.</p>
<script>
function safeRedirectTarget(v, fb){
  try { var u = new URL(v, location.origin); if (u.origin !== location.origin) return fb; return u.pathname + u.search + u.hash; } catch (e) { return fb; }
}
document.getElementById('createBtn').addEventListener('click', async function(){
  var status = document.getElementById('status');
  status.textContent = 'Creando cuenta...';
  this.disabled = true;
  try {
    const csrfRes = await fetch('/api/auth/csrf', { credentials: 'same-origin' });
    const csrfData = await csrfRes.json().catch(() => ({}));
    const token = csrfData && (csrfData.csrfToken || csrfData.token) ? (csrfData.csrfToken || csrfData.token) : '';
    const res = await fetch('/api/auth/5kverde/pending/create', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token },
      body: '{}'
    });
    if (res.redirected) { window.location.href = safeRedirectTarget(res.url, '/'); return; }
    const data = await res.json().catch(() => ({}));
    if (data && data.redirect) { window.location.href = safeRedirectTarget(data.redirect, '/'); return; }
    window.location.href = '/';
  } catch (e) { status.textContent = 'Error. Inténtalo de nuevo.'; this.disabled = false; }
});
</script>
</div></body></html>`);
  });

  router.post('/5kverde/pending/create', async (req, res) => {
    const runnerId = String(req.session?.fivekVerdePendingRunnerId || '').trim();
    const createdAt = Number(req.session?.fivekVerdePendingCreatedAt || 0);
    const returnTo = safeReturnTo(req.session?.fivekVerdePendingReturnTo || '/');
    if (!runnerId || !createdAt || Date.now() - createdAt > 10 * 60 * 1000) {
      return res.redirect('/login.html');
    }
    if (!User) return res.status(500).send('Configuración interna incompleta (User model).');
    try {
      const { user, created } = await findOrCreateFiveKUser(User, runnerId, resolveFiveKEmail({ email: req.session?.fivekVerdePendingEmail || '' }));
      req.session.fivekVerdePendingRunnerId = undefined;
      req.session.fivekVerdePendingCreatedAt = undefined;
      req.session.fivekVerdePendingReturnTo = undefined;
      return req.logIn(user, (err) => {
        if (err) return res.status(500).send('No se pudo iniciar sesión con 5K.');
        const u = new URL(returnTo, getBaseUrl(req));
        u.searchParams.set('fivekLink', created ? 'created' : 'linked');
        u.searchParams.set('fivekRunnerId', runnerId);
        return res.redirect(safeRedirectTarget(u.pathname + u.search + u.hash, '/landing.html'));
      });
    } catch (err) {
      console.error('[5K link] pending create failed:', err?.message || err);
      return res.status(500).send('No se pudo crear la cuenta con 5K.');
    }
  });

  router.get('/5kverde/pending/link', async (req, res) => {
    const runnerId = String(req.session?.fivekVerdePendingRunnerId || '').trim();
    const createdAt = Number(req.session?.fivekVerdePendingCreatedAt || 0);
    const returnTo = safeReturnTo(req.session?.fivekVerdePendingReturnTo || '/landing.html');
    if (!runnerId || !createdAt || Date.now() - createdAt > 10 * 60 * 1000) {
      return res.redirect('/login.html');
    }
    if (!(req.isAuthenticated && req.isAuthenticated()) || !req.user) {
      return res.redirect('/login.html?returnTo=%2Fapi%2Fauth%2F5kverde%2Fpending%2Flink');
    }
    try {
      req.user.fivekVerdeRunnerId = runnerId;
      req.user.fivekVerdeLinkedAt = new Date();
      await req.user.save();
      req.session.fivekVerdePendingRunnerId = undefined;
      req.session.fivekVerdePendingCreatedAt = undefined;
      req.session.fivekVerdePendingReturnTo = undefined;
      const u = new URL(returnTo, getBaseUrl(req));
      u.searchParams.set('fivekLink', 'linked');
      u.searchParams.set('fivekRunnerId', runnerId);
      return res.redirect(safeRedirectTarget(u.pathname + u.search + u.hash, '/landing.html'));
    } catch (err) {
      console.error('[5K link] pending link failed:', err?.message || err);
      return res.status(500).send('No se pudo vincular la cuenta 5K.');
    }
  });

  return router;
}
