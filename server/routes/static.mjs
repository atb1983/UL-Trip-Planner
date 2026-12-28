'use strict';

/**
 * Static file serving routes.
 * Extracted from server.js to keep the entrypoint thin.
 */

import { readFileSync } from 'fs';
import { join, resolve } from 'path';
import csvDownloadPath from '../csv-download-path.cjs';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { applyTurnstileSiteKey } from '../turnstile-site-key.js';
import { applyClientVersion } from '../client-version.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Register static file serving routes.
 *
 * @param {Object} app - Express application
 * @param {Object} deps - Dependencies
 * @param {Function} deps.ensureAuthenticated - Auth middleware
 * @param {Object} deps.runtimeConfig - Runtime configuration
 * @param {Function} deps.renderTemplate - Template renderer
 * @param {Function} deps.bootLog - Boot logging function
 */
export function registerStaticRoutes(app, { ensureAuthenticated, runtimeConfig, renderTemplate, bootLog }) {
  // Serve root - authenticated users get the built bundle, unauthenticated get landing page
  app.get('/', async (req, res, next) => {
    try {
      if (req.isAuthenticated()) {
        const bundlePath = join(__dirname, '..', '..', 'public', 'index.html');
        return res.sendFile(bundlePath, (err) => {
          if (err && !res.headersSent) {
            console.error('[dev] Failed to send public/index.html:', err.message);
            res.status(500).send(`Build bundle not found at ${bundlePath}. Run \`npm run build\` first.`);
          }
        });
      }
      let html = renderTemplate('src/views/Landing');
      if (global.__viteDevServer) {
        html = await global.__viteDevServer.transformIndexHtml(req.originalUrl, html);
      }
      res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
    } catch (err) {
      if (global.__viteDevServer) global.__viteDevServer.ssrFixStacktrace(err);
      res.status(500).send('Failed to render page: ' + err.message);
    }
  });

  // Serve CSV files from the project root (authenticated). The shared resolver
  // owns containment so this route and the live one in server.js cannot drift.
  const csvRoot = resolve(__dirname, '..', '..');
  const { resolveCsvDownloadPath } = csvDownloadPath;
  app.get(/\.csv$/, ensureAuthenticated, (req, res) => {
    const resolved = resolveCsvDownloadPath(csvRoot, req.path);
    if (!resolved.ok) {
      return res.status(resolved.status).send(resolved.status === 400 ? 'Invalid CSV path' : 'CSV file not found');
    }
    return res.sendFile(resolved.filePath);
  });

  // Serve login page
  app.get('/login.html', async (req, res) => {
    if (req.isAuthenticated()) {
      return res.redirect('/');
    }
    try {
      let html = readFileSync(join(__dirname, '..', '..', 'src', 'auth', 'Login.html'), 'utf8');
      if (global.__viteDevServer) html = await global.__viteDevServer.transformIndexHtml(req.originalUrl, html);
      // Serve-time Turnstile site key: Login.html ships __TURNSTILE_SITE_KEY__;
      // substitute TURNSTILE_SITE_KEY so the Cloudflare demo key never ships.
      res.status(200).set({ 'Content-Type': 'text/html' }).end(applyClientVersion(applyTurnstileSiteKey(html)));
    } catch (err) {
      res.status(500).send('Failed to render login page: ' + err.message);
    }
  });

  // Serve forgot-password page
  app.get('/forgot-password.html', async (req, res) => {
    if (req.isAuthenticated()) {
      return res.redirect('/');
    }
    try {
      let html = readFileSync(join(__dirname, '..', '..', 'src', 'auth', 'ForgotPassword.html'), 'utf8');
      if (global.__viteDevServer) html = await global.__viteDevServer.transformIndexHtml(req.originalUrl, html);
      res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
    } catch (err) {
      res.status(500).send('Failed to render forgot password page: ' + err.message);
    }
  });

  // Serve reset-password page
  app.get('/reset-password.html', async (req, res) => {
    if (req.isAuthenticated()) {
      return res.redirect('/');
    }
    try {
      let html = readFileSync(join(__dirname, '..', '..', 'src', 'auth', 'ResetPassword.html'), 'utf8');
      if (global.__viteDevServer) html = await global.__viteDevServer.transformIndexHtml(req.originalUrl, html);
      res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
    } catch (err) {
      res.status(500).send('Failed to render reset password page: ' + err.message);
    }
  });

  // Serve the marketing page at its own URL.
  //
  // `/` rendered it for unauthenticated visitors, but every link to it points
  // at /landing.html: the page's canonical tag, the auth pages' sponsor pills
  // and shared links. The route table had no entry for it, so those links
  // answered "Cannot GET /landing.html" (user report). Public in BOTH auth
  // states — it is the page someone shares, not an app surface — and served
  // from the build so it matches what `/` renders.
  app.get('/landing.html', async (req, res) => {
    try {
      if (global.__viteDevServer) {
        let html = renderTemplate('src/views/Landing');
        html = await global.__viteDevServer.transformIndexHtml(req.originalUrl, html);
        return res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      }
      const builtPath = join(__dirname, '..', '..', 'public', 'landing.html');
      res.sendFile(builtPath, (err) => {
        if (err && !res.headersSent) {
          res.status(500).send('Landing page is not built. Run `npm run build` first.');
        }
      });
    } catch (err) {
      res.status(500).send('Failed to render landing page: ' + err.message);
    }
  });

  // Serve terms page
  app.get('/terms.html', async (req, res) => {
    try {
      let html = readFileSync(join(__dirname, '..', '..', 'src', 'views', 'Terms.html'), 'utf8');
      if (global.__viteDevServer) html = await global.__viteDevServer.transformIndexHtml(req.originalUrl, html);
      res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
    } catch (err) {
      res.status(500).send('Failed to render terms page: ' + err.message);
    }
  });

  // Serve ApiKeyManager compatibility script
  app.get('/ApiKeyManager.js', ensureAuthenticated, (req, res) => {
    const sourcePath = join(__dirname, '..', '..', 'DEPRECATED', 'src', 'legacy', 'ApiKeyManager.mjs');
    try {
      const source = readFileSync(sourcePath, 'utf8');
      const classicSource = source.replace(/^\s*export\s+/gm, '');
      res.type('application/javascript').send(classicSource);
    } catch (_) {
      res.status(404).send('ApiKeyManager compatibility script is unavailable.');
    }
  });

  // Serve PluginsPresenter client script
  app.get('/src/presenters/PluginsPresenter.js', ensureAuthenticated, (req, res) => {
    res.sendFile(join(__dirname, '..', '..', 'src', 'presenters', 'PluginsPresenter.js'));
  });
}