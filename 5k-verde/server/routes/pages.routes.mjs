import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(__dirname, '../../web');

export function createPageRoutes(_deps = {}) {
  const router = express.Router();
  const page = (file) => (_req, res) => res.sendFile(path.join(webDir, file));
  router.get('/', page('index.html'));
  router.get('/results', page('events.html'));
  router.get('/results/latest', page('event-detail.html'));
  router.get('/results/:date', page('event-detail.html'));
  router.get('/events', (_req, res) => res.redirect(301, '/5k-verde/results/'));
  router.get('/events/:editionNumber', page('event-detail.html'));
  router.get('/course', page('course.html'));
  router.get('/parkrunner/:runnerId', page('runner-profile.html'));
  router.get('/runners/:runnerId', (req, res) => res.redirect(301, `/5k-verde/parkrunner/${encodeURIComponent(req.params.runnerId)}/`));
  router.get('/me', page('me.html'));
  router.get('/me/', page('me.html'));
  router.get('/my-profile', page('me.html'));
  router.get('/my-profile/', page('me.html'));
  router.get('/login', page('login.html'));
  router.get('/register', page('register.html'));
  router.get('/forgot-password', page('forgot-password.html'));
  router.get('/reset-password', page('reset-password.html'));
  router.get('/reset-password/:token', page('reset-password.html'));
  router.get('/volunteer', page('volunteer.html'));
  router.get('/admin', page('admin.html'));
  router.get('/about', page('about.html'));
  router.get('/privacy', page('privacy.html'));
  router.get('/cookies', page('cookies.html'));
  router.get('/terms', page('terms.html'));
  router.get('/contact', page('contact.html'));
  router.get('/safeguarding', page('safeguarding.html'));
  return router;
}
