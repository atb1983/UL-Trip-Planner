import express from 'express';
import crypto from 'node:crypto';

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

function getConfig(req) {
  const baseUrl = String(process.env.FIVEK_VERDE_LINK_BASE_URL || '').trim().replace(/\/+$/, '');
  const clientId = String(process.env.FIVEK_VERDE_LINK_CLIENT_ID || 'tripdialer').trim() || 'tripdialer';
  const clientSecret = String(process.env.FIVEK_VERDE_LINK_CLIENT_SECRET || '').trim();
  const redirectUri = String(process.env.FIVEK_VERDE_LINK_REDIRECT_URI || '').trim() || `${getBaseUrl(req)}/api/auth/5kverde/callback`;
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
  if (!raw) return '/landing.html#profile';
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return '/landing.html#profile';
  return raw;
}

function defaultRequireAuth(req, res, next) {
  if (req.isAuthenticated && req.isAuthenticated()) return next();
  return res.status(401).json({ error: 'Authentication required.' });
}

export function createFiveKLinkRouter({ requireAuth = defaultRequireAuth, toPublicUser = (u) => u }) {
  const router = express.Router();

  router.get('/5kverde/start', (req, res) => {
    if (!(req.isAuthenticated && req.isAuthenticated())) {
      const returnTo = encodeURIComponent(req.originalUrl || '/api/auth/5kverde/start');
      return res.redirect('/login.html?returnTo=' + returnTo);
    }
    const cfg = getConfig(req);
    if (!isConfigured(cfg)) {
      return res.status(503).send('5K link is not configured on the server.');
    }
    const state = makeState();
    const returnTo = safeReturnTo(req.query.returnTo);
    req.session.fivekVerdeLinkState = state;
    req.session.fivekVerdeLinkReturnTo = returnTo;
    req.session.fivekVerdeLinkCreatedAt = Date.now();

    const authorizeUrl = new URL(`${cfg.baseUrl}/api/5k-verde/link/${encodeURIComponent(cfg.clientId)}/authorize`);
    authorizeUrl.searchParams.set('redirect_uri', cfg.redirectUri);
    authorizeUrl.searchParams.set('state', state);

    const save = typeof req.session.save === 'function' ? req.session.save.bind(req.session) : (cb) => cb();
    save((err) => {
      if (err) return res.status(500).send('Could not start 5K link flow.');
      return res.redirect(authorizeUrl.toString());
    });
  });

  router.get('/5kverde/callback', async (req, res) => {
    if (!(req.isAuthenticated && req.isAuthenticated())) {
      const returnTo = encodeURIComponent(req.originalUrl || '/landing.html');
      return res.redirect('/login.html?returnTo=' + returnTo);
    }
    const cfg = getConfig(req);
    const returnTo = safeReturnTo(req.session?.fivekVerdeLinkReturnTo || '/landing.html#profile');
    const fail = (msg) => {
      const u = new URL(returnTo, getBaseUrl(req));
      u.searchParams.set('fivekLink', 'error');
      u.searchParams.set('fivekLinkMessage', String(msg || 'No se pudo vincular la cuenta 5K.'));
      return res.redirect(u.pathname + u.search + u.hash);
    };

    if (!isConfigured(cfg)) return fail('La vinculación con 5K no está configurada.');

    const state = String(req.query.state || '');
    const expectedState = String(req.session?.fivekVerdeLinkState || '');
    const createdAt = Number(req.session?.fivekVerdeLinkCreatedAt || 0);
    req.session.fivekVerdeLinkState = undefined;
    req.session.fivekVerdeLinkReturnTo = undefined;
    req.session.fivekVerdeLinkCreatedAt = undefined;

    if (!state || !expectedState || state !== expectedState) return fail('Estado de vinculación inválido. Inténtalo de nuevo.');
    if (!createdAt || Date.now() - createdAt > 10 * 60 * 1000) return fail('La vinculación caducó. Inténtalo de nuevo.');

    if (String(req.query.error || '') === 'access_denied') {
      const u = new URL(returnTo, getBaseUrl(req));
      u.searchParams.set('fivekLink', 'cancelled');
      return res.redirect(u.pathname + u.search + u.hash);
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
        return fail(data && data.error ? `No se pudo vincular (${data.error}).` : 'No se pudo vincular la cuenta 5K.');
      }

      req.user.fivekVerdeRunnerId = String(data.runnerId);
      req.user.fivekVerdeLinkedAt = new Date();
      await req.user.save();

      const u = new URL(returnTo, getBaseUrl(req));
      u.searchParams.set('fivekLink', 'linked');
      u.searchParams.set('fivekRunnerId', String(data.runnerId));
      return res.redirect(u.pathname + u.search + u.hash);
    } catch (err) {
      console.error('[5K link] exchange failed:', err?.message || err);
      return fail('No se pudo contactar con 5K. Inténtalo de nuevo.');
    }
  });

  router.post('/5kverde/disconnect', requireAuth, async (req, res) => {
    try {
      req.user.fivekVerdeRunnerId = '';
      req.user.fivekVerdeLinkedAt = null;
      await req.user.save();
      return res.json({ success: true, user: toPublicUser(req.user) });
    } catch (err) {
      console.error('[5K link] disconnect failed:', err?.message || err);
      return res.status(500).json({ error: 'No se pudo desvincular la cuenta 5K.' });
    }
  });

  return router;
}
