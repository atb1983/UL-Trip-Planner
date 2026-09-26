import path from 'path';
import { fileURLToPath } from 'url';
import { bootLog } from '../../src/utils/BootLog.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Is this a Vite dev boot?
 *
 * The dev branch below serves the app shell's root-level ESM entry points
 * (`/src/utils/Config.mjs`, `/src/utils/Theme.mjs`, `/src/utils/WeatherGrades.mjs`,
 * `/src/presenters/PluginsPresenter.js`)
 * from LIVE source. In every OTHER mode those same URLs must be served from the
 * build's mirror instead — server/bootstrap/middleware.mjs mounts it, gated on
 * this predicate so the two decisions cannot drift into serving a stale build
 * in dev (or nothing at all outside it).
 *
 * A root-level ESM entry point needs FOUR registrations, not three, and the
 * fourth is this file: the shell's include/import block asks for it BY PATH, so
 * a URL the dev server does not answer does not degrade — Vite's fs allow-list
 * rejects the read and answers 403, and the importing module never evaluates.
 * That is how `src/utils/WeatherGrades.mjs` (imported by the shell module block
 * as `/src/utils/WeatherGrades.mjs`) 403'd in dev while working in production:
 * the build mirror, the `/src/utils` mount and SHELL_MODULE_PATHS all knew it,
 * and this list did not. Register it in ALL of —
 *   1. this list (dev: live source, before vite.middlewares),
 *   2. vite.config.mjs `server.fs.allow` (Vite may still read the file itself),
 *   3. vite.config.mjs `ul-dev-url-resolve` (maps the URL to a real path),
 *   4. the build mirror / mount / SHELL_MODULE_PATHS (outside dev).
 * src/utils/Config.mjs, Theme.mjs and WeatherGrades.mjs are the modules the
 * shell requests; keep the three lists in step.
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
    sendRootFile('/src/utils/WeatherGrades.mjs',  path.join(__dirname, '..', '..', 'src/utils/WeatherGrades.mjs'));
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
