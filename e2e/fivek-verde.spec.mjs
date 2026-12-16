import { test, expect } from '@playwright/test';
import express from 'express';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createPageRoutes } from '../5k-verde/server/routes/pages.routes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB_DIR = path.join(ROOT, '5k-verde', 'web');
const courseConfig = JSON.parse(readFileSync(path.join(ROOT, '5k-verde', 'data', 'course-config.json'), 'utf8'));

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
  app.get('/api/5k-verde/summary', (_req, res) => res.json({
    ok: true,
    latest: EVENT_SUMMARY[0],
    totals: { totalEvents: 1, totalRunners: 3, totalFinishes: 3, recordSeconds: 1100 },
  }));
  app.get('/api/5k-verde/results', (_req, res) => res.json({ ok: true, results: EVENT_SUMMARY }));
  app.get('/api/5k-verde/results/:date', (req, res) => {
    if (req.params.date !== '2026-01-03') return res.status(404).json({ ok: false, error: 'NOT_FOUND' });
    return res.json({ ok: true, event: { editionNumber: 42, date: '2026-01-03T09:00:00.000Z', finishers: FINISHERS } });
  });
  app.get('/api/auth/csrf', (_req, res) => res.json({ token: 'e2e-csrf-token' }));
  app.post('/api/5k-verde/auth/register', (req, res) => {
    if (req.body?.runnerId === 'taken') return res.status(409).json({ ok: false, error: 'RUNNER_ID_TAKEN' });
    return res.status(201).json({ ok: true, user: { runnerId: req.body?.runnerId || '' } });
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

test('5K registration requires terms and shows RUNNER_ID_TAKEN error', async ({ page }) => {
  await page.goto(`${base}/5k-verde/register`);
  await page.fill('input[name="runnerId"]', 'taken');
  await page.fill('input[name="password"]', 'password123');
  expect(await page.locator('#register-form').evaluate((form) => form.checkValidity())).toBe(false);

  await page.check('input[name="acceptTerms"]');
  await page.click('#register-form button[type="submit"]');
  await expect(page.locator('#register-status')).toBeVisible();
  await expect(page.locator('#register-status')).toContainText('Ese ID de corredor ya existe');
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
