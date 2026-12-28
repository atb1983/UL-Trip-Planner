import { test, expect } from '@playwright/test';
import express from 'express';
import path from 'node:path';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIVEK_ROOT = path.join(ROOT, '5k-verde');
const WEB_DIR = path.join(FIVEK_ROOT, 'web');
let createPageRoutes = null;
let courseConfig = null;
let hasFiveK = false;
try {
  if (existsSync(path.join(FIVEK_ROOT, 'server/routes/pages.routes.mjs'))
    && existsSync(path.join(FIVEK_ROOT, 'data', 'course-config.json'))) {
    // Computed specifier: no literal path for a loader to resolve statically when
    // the optional 5k-verde app is absent from the checkout.
    const moduleUrl = pathToFileURL(path.join(FIVEK_ROOT, 'server/routes/pages.routes.mjs')).href;
    ({ createPageRoutes } = await import(moduleUrl));
    courseConfig = JSON.parse(readFileSync(path.join(FIVEK_ROOT, 'data', 'course-config.json'), 'utf8'));
    hasFiveK = true;
  }
} catch {
  // Optional app: skip these tests when its code cannot load in this checkout.
}

test.skip(!hasFiveK, '5k-verde app not available in this checkout');

const FINISHERS = [
  {
    position: 1, runnerId: 'A100', displayName: 'Ana Uno', gender: 'Female',
    genderPosition: 1, genderTotal: 2, ageGroup: 'SW30-34', ageGrade: 72.5,
    club: 'Cirineos', timeSeconds: 1200, isPB: true, isFirstTimer: false, userTotalRunsAtEvent: 5,
  },
  {
    position: 2, runnerId: 'B200', displayName: 'Ben Dos', gender: 'Male',
    genderPosition: 1, genderTotal: 1, ageGroup: 'SM35-39', ageGrade: 68.1,
    club: 'Otro Club', timeSeconds: 1100, isPB: false, isFirstTimer: true, userTotalRunsAtEvent: 1,
  },
  {
    position: 3, runnerId: 'C300', displayName: 'Carla Tres', gender: 'Female',
    genderPosition: 2, genderTotal: 2, ageGroup: 'VW40-44', ageGrade: 75.2,
    club: 'Cirineos', timeSeconds: 1500, isPB: false, isFirstTimer: false, userTotalRunsAtEvent: 12,
  },
];

const EVENT_SUMMARY = [
  { editionNumber: 42, date: '2026-01-03T09:00:00.000Z', finishersCount: 3, volunteersCount: 4, maleFirstFinisher: { name: 'Ben Dos', timeSeconds: 1100 }, femaleFirstFinisher: { name: 'Ana Uno', timeSeconds: 1200 } },
];

function createFixtureApp() {
  const app = express();
  app.use(express.json());
  app.get('/api/5k-verde/config', (_req, res) => res.json({ ok: true, config: { turnstileSiteKey: null, eventName: '5K Verde' } }));
  app.get('/api/5k-verde/course', (_req, res) => res.json({ ok: true, course: courseConfig }));
  app.get('/api/5k-verde/courses', (_req, res) => res.json({ ok: true, courses: [{ id: 'ciudad-real-playa-park', name: 'Ciudad Real - Playa Park', locationName: 'Ciudad Real - Playa Park', distanceKm: 5 }] }));
  app.get('/api/5k-verde/summary', (_req, res) => res.json({
    ok: true,
    latest: EVENT_SUMMARY[0],
    totals: { totalEvents: 1, totalRunners: 3, totalFinishes: 3, recordSeconds: 1100 },
  }));
  app.get('/api/5k-verde/results', (_req, res) => res.json({ ok: true, results: EVENT_SUMMARY }));
  app.get('/api/5k-verde/results/:date', (req, res) => {
    if (req.params.date === '2026-01-03') return res.json({ ok: true, event: { editionNumber: 42, date: '2026-01-03T09:00:00.000Z', locationName: 'Ciudad Real - Playa Park', distanceKm: 5, finishers: FINISHERS } });
    if (/^\d{4}-\d{2}-\d{2}$/.test(req.params.date)) return res.json({ ok: true, event: { editionNumber: 1, date: `${req.params.date}T09:00:00.000Z`, locationName: 'Ciudad Real - Playa Park', distanceKm: 5, finishers: [] } });
    return res.status(404).json({ ok: false, error: 'NOT_FOUND' });
  });
  app.get('/api/auth/csrf', (_req, res) => res.json({ token: 'e2e-csrf-token' }));
  app.post('/api/5k-verde/auth/register', (req, res) => {
    if (req.body?.runnerId === 'taken') return res.status(409).json({ ok: false, error: 'RUNNER_ID_TAKEN' });
    return res.status(201).json({ ok: true, user: { runnerId: req.body?.runnerId || '' } });
  });
  app.post('/api/5k-verde/auth/forgot-password', (_req, res) => res.json({ ok: true }));
  app.post('/api/5k-verde/auth/reset-password', (req, res) => {
    if (req.body?.token === 'valid' && String(req.body?.newPassword || '').length >= 8) return res.json({ ok: true });
    return res.status(400).json({ ok: false, error: 'INVALID_OR_EXPIRED_TOKEN' });
  });
  function e2eRole(req) {
    const m = String(req.headers.cookie || '').match(/(?:^|;\s*)e2e_role=([^;]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  }
  app.get('/api/5k-verde/me', (req, res) => {
    const role = e2eRole(req);
    if (role === 'admin') return res.json({ ok: true, user: { runnerId: 'ADMIN1', displayName: 'Admin', isAdmin: true, isVolunteer: true, isRaceDirector: true } });
    if (role === 'volunteer') return res.json({ ok: true, user: { runnerId: 'VOL1', displayName: 'Voluntario', isAdmin: false, isVolunteer: true, isRaceDirector: false } });
    return res.status(401).json({ ok: false, error: 'UNAUTHORIZED' });
  });
  app.post('/api/5k-verde/auth/logout', (_req, res) => {
    res.setHeader('Set-Cookie', 'e2e_role=; Path=/; Max-Age=0');
    return res.json({ ok: true });
  });
  function hasFieldAuth(req) {
    const role = e2eRole(req);
    return role === 'admin' || role === 'volunteer' || ['Bearer field-token', 'Bearer admin-token', 'Bearer session'].includes(req.headers.authorization);
  }
  function hasAdminAuth(req) {
    const role = e2eRole(req);
    return role === 'admin' || req.headers.authorization === 'Bearer admin-token' || (req.headers.authorization === 'Bearer session' && role === 'admin');
  }
  app.post('/api/5k-verde/admin/simulate-runners', (req, res) => {
    if (!hasAdminAuth(req)) return res.status(401).json({ ok: false, error: 'UNAUTHORIZED' });
    return res.json({ ok: true, runners: 8 });
  });
  app.get('/api/5k-verde/field/runners', (req, res) => {
    if (!hasFieldAuth(req)) return res.status(401).json({ ok: false, error: 'UNAUTHORIZED' });
    return res.json({ ok: true, runners: [{ runnerId: 'A100', displayName: 'Ana Uno' }] });
  });
  const syncedDrafts = new Set();
  const auditLogs = [
    { id: 'audit-1', createdAt: '2026-01-03T10:00:00.000Z', actorType: 'admin', action: 'event.correct', targetType: 'event', targetId: '42', summary: 'Admin corrected event #42', eventDate: '2026-01-03', url: '/5k-verde/results/2026-01-03/' },
  ];
  app.post('/api/5k-verde/field/events/sync', (req, res) => {
    if (!hasFieldAuth(req)) return res.status(401).json({ ok: false, error: 'UNAUTHORIZED' });
    const draftId = String(req.body?.draftId || '');
    const idempotent = syncedDrafts.has(draftId);
    syncedDrafts.add(draftId);
    if (!idempotent) {
      auditLogs.unshift({
        id: `audit-${auditLogs.length + 1}`,
        createdAt: new Date().toISOString(),
        actorType: 'admin',
        action: 'event.sync',
        targetType: 'event',
        targetId: String(req.body?.editionNumber || ''),
        summary: `Synced event #${req.body?.editionNumber || ''}`,
        eventDate: String(req.body?.date || '').slice(0, 10),
        url: `/5k-verde/results/${String(req.body?.date || '').slice(0, 10)}/`,
      });
    }
    return res.status(idempotent ? 200 : 201).json({
      ok: true,
      idempotent,
      event: { editionNumber: req.body?.editionNumber, date: req.body?.date },
    });
  });
  app.get('/api/5k-verde/admin/audit-logs', (req, res) => {
    if (!hasAdminAuth(req)) return res.status(401).json({ ok: false, error: 'UNAUTHORIZED' });
    return res.json({ ok: true, logs: auditLogs });
  });
  app.use('/vendor', express.static(path.join(ROOT, 'public', 'vendor')));
  app.use('/5k-verde', express.static(WEB_DIR, { index: false }));
  app.use('/5k-verde', createPageRoutes());
  return app;
}

let server;
let base;

test.beforeAll(async () => {
  server = await new Promise((resolve) => {
    const s = createFixtureApp().listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

test.afterAll(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

test.use({ serviceWorkers: 'block' });

test('5K event detail supports help, compact density, search and time sorting', async ({ page }) => {
  await page.goto(`${base}/5k-verde/results/2026-01-03/`);
  await expect(page.locator('#event-title')).toContainText('#42');
  await expect(page.locator('#event-course-name')).toContainText('Ciudad Real - Playa Park (5 km)');
  await expect(page.locator('#event-course-link')).toHaveText('Ver recorrido');
  await expect(page.locator('#event-course-link')).toHaveAttribute('href', '/5k-verde/course');
  await expect(page.locator('#results-tbody tr')).toHaveCount(3);
  await expect(page.locator('#results-tbody')).toContainText('Ana Uno');

  await page.locator('details.vk-help-box summary').click();
  await expect(page.locator('details.vk-help-box')).toBeVisible();
  await expect(page.locator('details.vk-help-box')).toContainText('Age Grade');

  await page.selectOption('#results-density', 'compact');
  await expect(page.locator('#results-table')).toHaveClass(/vk-table--compact/);

  await page.fill('#results-search', 'ana');
  await expect(page.locator('#results-tbody tr')).toHaveCount(1);
  await expect(page.locator('#results-tbody')).toContainText('Ana Uno');

  await page.fill('#results-search', '');
  await page.selectOption('#results-sort', 'time');
  await expect(page.locator('#results-tbody tr').first()).toContainText('Ben Dos');
});

test('5K results history rows open the event when tapping anywhere on the row', async ({ page }) => {
  await page.goto(`${base}/5k-verde/results/`);
  const row = page.locator('#events-tbody tr[data-event-url="/5k-verde/results/2026-01-03/"]');
  await expect(row).toBeVisible();
  await row.locator('td').nth(1).click();
  await expect(page).toHaveURL(/\/5k-verde\/results\/2026-01-03\/$/);
  await expect(page.locator('#event-title')).toContainText('#42');
});

test('5K registration requires terms and shows RUNNER_ID_TAKEN error', async ({ page }) => {
  await page.goto(`${base}/5k-verde/register`);
  const passwordInput = page.locator('#register-form input[name="password"]');
  const passwordToggle = page.locator('#register-form .vk-password-toggle');
  await expect(passwordInput).toHaveAttribute('type', 'password');
  await expect(passwordToggle).toHaveAttribute('aria-label', 'Mostrar contraseña');
  await passwordToggle.click();
  await expect(passwordInput).toHaveAttribute('type', 'text');
  await expect(passwordToggle).toHaveText('Ocultar');
  await expect(passwordToggle).toHaveAttribute('aria-pressed', 'true');
  await passwordToggle.click();
  await expect(passwordInput).toHaveAttribute('type', 'password');
  await expect(passwordToggle).toHaveText('Mostrar');
  await page.fill('input[name="runnerId"]', 'taken');
  await page.fill('input[name="password"]', 'password123');
  expect(await page.locator('#register-form').evaluate((form) => form.checkValidity())).toBe(false);

  await page.check('input[name="acceptTerms"]');
  await page.click('#register-form button[type="submit"]');
  await expect(page.locator('#register-status')).toBeVisible();
  await expect(page.locator('#register-status')).toContainText('Ese ID de corredor ya existe');
});

test('5K event setup collapses into field mode with editable arrival fields and offline sync', async ({ page }) => {
  await page.context().addCookies([{ name: 'e2e_role', value: 'volunteer', url: base }]);
  await page.goto(`${base}/5k-verde/admin`);
  await expect(page.locator('#field-auth-card')).toBeHidden();
  await expect(page.locator('#field-session-role')).toContainText('Voluntario');
  await expect(page.locator('#field-tools')).toBeVisible();
  await expect(page.locator('#runners-cache-status')).toContainText('1 corredores en caché');
  await expect(page.locator('#draft-course')).toHaveValue('ciudad-real-playa-park');
  await expect(page.locator('#event-setup-form-wrap')).toBeVisible();
  await expect(page.locator('#field-mode')).toBeHidden();
  await expect(page.locator('#tab-admin')).toBeHidden();
  await expect(page.locator('#simulate-event')).toBeHidden();
  await expect(page.locator('#audit-section')).toBeHidden();

  await page.fill('#draft-vols', '3');
  await page.click('#event-accept');
  await expect(page.locator('#event-setup-summary')).toBeVisible();
  await expect(page.locator('#event-setup-form-wrap')).toBeHidden();
  await expect(page.locator('#event-summary-text')).toContainText('Edición #1');
  await expect(page.locator('#event-summary-text')).toContainText('3 voluntarios');
  await expect(page.locator('#field-mode')).toBeVisible();
  await expect(page.locator('#stopwatch')).toBeVisible();

  await page.click('#event-edit');
  await expect(page.locator('#event-setup-form-wrap')).toBeVisible();
  await expect(page.locator('#field-mode')).toBeHidden();
  await page.click('#event-accept');
  await expect(page.locator('#field-mode')).toBeVisible();

  await page.click('#tab-arrivals');
  await expect(page.locator('#arrivals-panel')).toBeVisible();
  await page.fill('#manual-runner', 'A100');
  await page.click('#manual-add');
  const rows = page.locator('#finishers-draft table tbody tr');
  await expect(rows).toHaveCount(1);
  await expect(rows.first().locator('input[data-edit-field="runnerId"]')).toHaveValue('A100');

  await rows.first().locator('input[data-edit-field="timeSeconds"]').fill('1:05');
  await rows.first().locator('input[data-edit-field="timeSeconds"]').press('Tab');
  await expect(rows.first().locator('input[data-edit-field="timeSeconds"]')).toHaveValue('1:05');
  await rows.first().locator('input[data-edit-field="runnerId"]').fill('B200');
  await rows.first().locator('input[data-edit-field="runnerId"]').press('Tab');
  await rows.first().locator('input[data-edit-field="tokenCode"]').fill('5KVERDE:B200');
  await rows.first().locator('input[data-edit-field="tokenCode"]').press('Tab');
  let saved = await page.evaluate(() => JSON.parse(localStorage.getItem('draft_5k_verde_v1')));
  assert.equal(saved.finishers[0].timeSeconds, 65);
  assert.equal(saved.finishers[0].runnerId, 'B200');
  assert.equal(saved.finishers[0].isUnknown, false);
  assert.equal(saved.finishers[0].tokenCode, '5KVERDE:B200');

  await page.fill('#manual-runner', 'C300');
  await page.click('#manual-add');
  await expect(rows).toHaveCount(2);
  await rows.nth(1).locator('input[data-edit-field="position"]').fill('1');
  await rows.nth(1).locator('input[data-edit-field="position"]').press('Tab');
  await expect(rows.first().locator('input[data-edit-field="runnerId"]')).toHaveValue('C300');
  await expect(rows.nth(1).locator('input[data-edit-field="runnerId"]')).toHaveValue('B200');
  saved = await page.evaluate(() => JSON.parse(localStorage.getItem('draft_5k_verde_v1')));
  assert.equal(saved.finishers.length, 2);
  assert.deepEqual(saved.finishers.map((f) => f.position), [1, 2]);

  await page.reload();
  await expect(page.locator('#event-setup-summary')).toBeVisible();
  await expect(page.locator('#field-mode')).toBeVisible();
  await page.click('#tab-arrivals');
  await expect(page.locator('#finishers-draft table tbody tr').first().locator('input[data-edit-field="runnerId"]')).toHaveValue('C300');

  await page.context().setOffline(true);
  await page.click('#sync-draft');
  await expect(page.locator('#draft-msg')).toContainText('Sin conexión');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('draft_5k_verde_v1')).pendingSync)).toBe(true);

  await page.context().setOffline(false);
  await expect(page.locator('#draft-msg')).toContainText('Resultados sincronizados correctamente.');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('draft_5k_verde_v1')).pendingSync)).toBe(false);

  await page.click('#sync-draft');
  await expect(page.locator('#draft-msg')).toContainText('Borrador ya sincronizado (idempotente).');
});

test('5K stopwatch shows split and links pending arrival to a runner', async ({ page }) => {
  await page.context().addCookies([{ name: 'e2e_role', value: 'volunteer', url: base }]);
  await page.goto(`${base}/5k-verde/admin`);
  await expect(page.locator('#field-tools')).toBeVisible();
  await expect(page.locator('#draft-course')).toHaveValue('ciudad-real-playa-park');
  await page.click('#event-accept');
  await expect(page.locator('#stopwatch')).toBeVisible();

  await page.click('#sw-start');
  await page.waitForTimeout(1050);
  await page.click('#sw-lap');
  await expect(page.locator('#sw-split')).toContainText('Llegada #1');
  await expect(page.locator('#sw-split')).toContainText('Parcial');

  await page.waitForTimeout(1050);
  await page.click('#sw-lap');
  await expect(page.locator('#sw-split')).toContainText('Llegada #2');
  const rows = page.locator('#finishers-draft table tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.first().locator('input[data-edit-field="runnerId"]')).toHaveValue('');
  await expect(rows.first().locator('input[data-edit-field="runnerId"]')).toHaveAttribute('placeholder', 'Pendiente');

  await page.click('#tab-arrivals');
  await page.fill('#manual-runner', 'A100');
  await page.click('#manual-add');
  await expect(rows.first().locator('input[data-edit-field="runnerId"]')).toHaveValue('A100');
  await expect(rows.nth(1).locator('input[data-edit-field="runnerId"]')).toHaveValue('');
  await expect(page.locator('#sw-split')).toContainText('Llegada #1 asignada a A100');
  // The first arrival time is kept and linked to the runner.
  const draft = await page.evaluate(() => JSON.parse(localStorage.getItem('draft_5k_verde_v1')));
  assert.equal(draft.finishers[0].runnerId, 'A100');
  assert.equal(draft.finishers[0].position, 1);
  assert.ok(draft.finishers[1].timeSeconds >= draft.finishers[0].timeSeconds);

  await page.click('#tab-timer');
  await page.click('#sw-reset');
  await expect(page.locator('#stopwatch')).toHaveText('00:00');
  await expect(page.locator('#sw-start')).toHaveText('Iniciar');
  await expect(page.locator('#sw-split')).toContainText('Cronómetro reiniciado');

  await page.click('#field-logout');
  await expect(page.locator('#field-auth-card')).toBeVisible();
  await expect(page.locator('#field-tools')).toBeHidden();
  await expect(page.locator('#field-login-link')).toBeVisible();
});

test('5K admin can select a course, simulate a completed event and submit it', async ({ page }) => {
  await page.context().addCookies([{ name: 'e2e_role', value: 'admin', url: base }]);
  await page.goto(`${base}/5k-verde/admin`);
  await expect(page.locator('#field-auth-card')).toBeHidden();
  await expect(page.locator('#field-session-role')).toContainText('Admin');
  await expect(page.locator('#field-tools')).toBeVisible();
  await expect(page.locator('#draft-course')).toHaveValue('ciudad-real-playa-park');
  await expect(page.locator('#tab-admin')).toBeVisible();
  await expect(page.locator('#field-panel')).toBeVisible();
  await expect(page.locator('#field-mode')).toBeHidden();
  await page.click('#event-accept');
  await expect(page.locator('#event-setup-summary')).toBeVisible();
  await expect(page.locator('#field-mode')).toBeVisible();

  await page.click('#tab-admin');
  await expect(page.locator('#admin-panel')).toBeVisible();
  await expect(page.locator('#field-panel')).toBeHidden();
  await expect(page.locator('#audit-section')).toBeVisible();
  await expect(page.locator('#audit-logs')).toContainText('Admin corrected event #42');
  await expect(page.locator('#audit-logs a[href="/5k-verde/results/2026-01-03/"]')).toHaveText('Admin corrected event #42');

  await page.click('#simulate-event');
  await expect(page.locator('#vk-dialog')).toBeVisible();
  await expect(page.locator('#vk-dialog-title')).toHaveText('Simular evento completado');
  await page.click('#vk-dialog-cancel');
  await expect(page.locator('#vk-dialog')).toBeHidden();
  await expect(page.locator('#finishers-draft')).toContainText('Sin llegadas.');

  await page.click('#simulate-event');
  await page.click('#vk-dialog-confirm');
  await expect(page.locator('#field-panel')).toBeVisible();
  await expect(page.locator('#admin-panel')).toBeHidden();
  await expect(page.locator('#finishers-draft table tbody tr')).toHaveCount(8);
  await expect(page.locator('#finishers-draft table tbody tr').first().locator('input[data-edit-field="runnerId"]')).toHaveValue('SIM01');
  await expect(page.locator('#draft-msg')).toContainText('8 corredores ficticios');

  const draft = await page.evaluate(() => JSON.parse(localStorage.getItem('draft_5k_verde_v1')));
  assert.equal(draft.finishers.length, 8);
  assert.equal(draft.courseId, 'ciudad-real-playa-park');
  assert.equal(draft.locationName, 'Ciudad Real - Playa Park');
  assert.ok(draft.draftId.startsWith('draft_sim_'));
  assert.match(draft.notes, /Evento simulado/);
  assert.deepEqual(draft.finishers.map((f) => f.timeSeconds), [1110, 1200, 1295, 1380, 1475, 1560, 1655, 1740]);

  await page.click('#sync-draft');
  await expect(page.locator('#draft-msg')).toContainText('Resultados sincronizados correctamente.');
  await page.click('#tab-admin');
  await expect(page.locator('#audit-logs')).toContainText('Synced event #1');
  const expectedUrl = `/5k-verde/results/${draft.date}/`;
  const syncedRow = page.locator(`#audit-logs tr[data-audit-url="${expectedUrl}"]`).first();
  await expect(syncedRow.locator('a')).toHaveAttribute('href', expectedUrl);
  await syncedRow.locator('td').first().click();
  await expect(page).toHaveURL(new RegExp(`${expectedUrl.replace(/\//g, '\\/')}$`));
  await expect(page.locator('#event-title')).toContainText('#1');
  await expect(page.locator('#event-course-name')).toContainText('Ciudad Real - Playa Park (5 km)');
});

test('5K forgot and reset password flows handle valid and invalid tokens', async ({ page }) => {
  await page.goto(`${base}/5k-verde/forgot-password`);
  await page.fill('#forgot-form input[name="identifier"]', 'A1002966');
  await page.click('#forgot-form button[type="submit"]');
  await expect(page.locator('#forgot-msg')).toContainText('instrucciones');

  await page.goto(`${base}/5k-verde/reset-password?token=valid`);
  const passwordInput = page.locator('#reset-form input[name="password"]');
  await expect(page.locator('#reset-form .vk-password-toggle')).toBeVisible();
  await page.fill('#reset-form input[name="password"]', 'newpass123');
  await page.click('#reset-form button[type="submit"]');
  await expect(page.locator('#reset-msg')).toContainText('Contraseña actualizada');
  await expect(passwordInput).toHaveValue('');
  await expect(page.locator('#reset-form .vk-password-toggle')).toHaveText('Mostrar');

  await page.goto(`${base}/5k-verde/reset-password?token=bad`);
  await page.fill('#reset-form input[name="password"]', 'newpass123');
  await page.click('#reset-form button[type="submit"]');
  await expect(page.locator('#reset-msg')).toContainText('No se pudo restablecer');
});

test('5K course page renders map, km markers, direction arrows and sponsor', async ({ page }) => {
  await page.route('https://server.arcgisonline.com/**', (route) => route.fulfill({
    status: 200,
    contentType: 'image/png',
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+2y8fAAAAAElFTkSuQmCC', 'base64'),
  }));
  await page.goto(`${base}/5k-verde/course`);
  await expect(page.locator('#course-overview-title')).toHaveText('Ciudad Real - Playa Park');
  await expect(page.locator('#course-steps li').first()).toBeVisible();
  await expect(page.locator('.vk-km-marker')).toHaveCount(5);
  await expect(page.locator('.vk-km-marker').last()).toContainText('5K');
  expect(await page.locator('.vk-route-arrow').count()).toBeGreaterThan(0);
  await expect(page.locator('#course-map-osm-link')).toHaveAttribute('href', /openstreetmap/);
  await expect(page.locator('#vk-sponsors a[href="https://cirineosrunningclub.es/"]')).toHaveCount(1);
});
