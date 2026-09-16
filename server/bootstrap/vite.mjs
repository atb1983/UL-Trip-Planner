import path from 'path';
import { fileURLToPath } from 'url';
import { bootLog } from '../../src/utils/BootLog.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Is this a Vite dev boot?
 *
 * The dev branch below serves the app shell's root-level ESM entry points
 * (`/src/utils/Config.mjs`, `/src/utils/Theme.mjs`, `/src/presenters/PluginsPresenter.js`)
 * from LIVE source. In every OTHER mode those same URLs must be served from the
 * build's mirror instead — server/bootstrap/middleware.mjs mounts it, gated on
 * this predicate so the two decisions cannot drift into serving a stale build
 * in dev (or nothing at all outside it).
 */
export function isViteDevMode(env) {
  return String((env && env.NODE_ENV) || '').trim().toLowerCase() === 'development';
}

export async function setupViteDevMiddleware(app) {
  if (isViteDevMode(process.env)) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      configFile: path.join(__dirname, '..', '..', 'vite.config.mjs'),
      server: { middlewareMode: true },
      appType: 'custom'
    });
    bootLog('CORE', 'Vite dev middleware mounted (same-port, session cookies work natively)');

    const sendRootFile = (urlPath, absPath) => app.get(urlPath, (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(absPath, { dotfiles: 'deny' }, (err) => {
        if (err && !res.headersSent) {
          res.status(err.status || 500).end();
        }
      });
    });

    sendRootFile('/src/utils/Config.mjs',         path.join(__dirname, '..', '..', 'src/utils/Config.mjs'));
    sendRootFile('/src/utils/Theme.mjs',          path.join(__dirname, '..', '..', 'src/utils/Theme.mjs'));
    sendRootFile('/src/presenters/PluginsPresenter.js', path.join(__dirname, '..', '..', 'src/presenters/PluginsPresenter.js'));

    app.use((req, res, next) => {
      const url = (req.url || '').split('?')[0].split('#')[0];
      if (url.endsWith('.mjs') || url.endsWith('.js')) {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      }
      next();
    });

    app.use(vite.middlewares);
    global.__viteDevServer = vite;
    return vite;
  }
  return null;
}
