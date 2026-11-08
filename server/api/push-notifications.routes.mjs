import express from 'express';
import { z } from 'zod';

const registerSchema = z.object({
  token: z.string().trim().min(1).max(4096),
  platform: z.enum(['android', 'ios', 'web']).optional(),
  deviceId: z.string().trim().max(120).optional(),
});

const unregisterSchema = z.object({
  token: z.string().trim().min(1).max(4096).optional(),
  deviceId: z.string().trim().max(120).optional(),
}).refine((v) => !!v.token || !!v.deviceId, { message: 'token or deviceId is required.' });

const testSchema = z.object({
  title: z.string().trim().max(120).optional(),
  body: z.string().trim().max(1000).optional(),
  dryRun: z.boolean().optional(),
});

function validationError(res, parsed) {
  return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid request.', code: 'VALIDATION_ERROR' });
}

export function createPushNotificationsRouter({ pushService, ensureAuthenticated, rateLimit }) {
  if (!pushService) throw new Error('createPushNotificationsRouter requires pushService.');
  const router = express.Router();
  const limit = rateLimit || ((req, res, next) => next());

  router.post('/register', ensureAuthenticated, limit, async (req, res) => {
    const parsed = registerSchema.safeParse(req.body || {});
    if (!parsed.success) return validationError(res, parsed);
    try {
      const userId = req.user && (req.user._id || req.user.id);
      const result = await pushService.registerToken({ userId, ...parsed.data });
      return res.json(result);
    } catch (error) {
      if (error.status && error.status < 500) return res.status(error.status).json({ error: error.message, code: error.code || 'PUSH_ERROR' });
      console.error('[PUSH] register failed');
      return res.status(500).json({ error: 'Failed to register push token.' });
    }
  });

  router.post('/unregister', ensureAuthenticated, limit, async (req, res) => {
    const parsed = unregisterSchema.safeParse(req.body || {});
    if (!parsed.success) return validationError(res, parsed);
    try {
      const userId = req.user && (req.user._id || req.user.id);
      const result = await pushService.unregisterToken({ userId, ...parsed.data });
      return res.json(result);
    } catch (error) {
      if (error.status && error.status < 500) return res.status(error.status).json({ error: error.message, code: error.code || 'PUSH_ERROR' });
      console.error('[PUSH] unregister failed');
      return res.status(500).json({ error: 'Failed to unregister push token.' });
    }
  });

  // Sends a test notification to the current user's registered tokens.
  router.post('/test', ensureAuthenticated, limit, async (req, res) => {
    const parsed = testSchema.safeParse(req.body || {});
    if (!parsed.success) return validationError(res, parsed);
    try {
      const userId = req.user && (req.user._id || req.user.id);
      const result = await pushService.sendToUser({
        userId,
        title: parsed.data.title || 'Trip Dialed',
        body: parsed.data.body || 'Push notifications are working.',
        dryRun: parsed.data.dryRun === true,
      });
      return res.json(result);
    } catch (error) {
      if (error.status && error.status < 500) return res.status(error.status).json({ error: error.message, code: error.code || 'PUSH_ERROR' });
      console.error('[PUSH] test send failed');
      return res.status(500).json({ error: 'Failed to send test notification.' });
    }
  });

  return router;
}
