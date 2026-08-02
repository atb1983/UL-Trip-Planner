import express from 'express';
import { z } from 'zod';

const tripPayloadSchema = z.record(z.string(), z.unknown()).superRefine((payload, ctx) => {
  if (Object.keys(payload).length === 0) {
    ctx.addIssue({ code: 'custom', message: 'Payload cannot be empty' });
    return;
  }
  if (Object.keys(payload).length > 200) {
    ctx.addIssue({ code: 'custom', message: 'Trip payload has too many fields.' });
    return;
  }
  try {
    if (Buffer.byteLength(JSON.stringify(payload), 'utf8') > 1024 * 1024) {
      ctx.addIssue({ code: 'custom', message: 'Trip payload is too large.' });
    }
  } catch (_) {
    ctx.addIssue({ code: 'custom', message: 'Trip payload is invalid.' });
  }
});

export function createTripsRouter({ tripsService, ensureAuthenticated, rateLimit }) {
  if (!tripsService || typeof tripsService.save !== 'function') {
    throw new Error('createTripsRouter requires tripsService.save().');
  }
  const router = express.Router();

  router.post('/', ensureAuthenticated, rateLimit, async (req, res) => {
    const parsed = tripPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid trip payload.',
        code: 'VALIDATION_ERROR',
      });
    }

    try {
      const result = await tripsService.save({ user: req.user, payload: parsed.data });
      return res.status(201).json(result);
    } catch (error) {
      if (error.status && error.status < 500) {
        return res.status(error.status).json({ error: error.message, code: 'TRIP_ERROR' });
      }
      console.error('[TRIPS] insert failed:', error.message);
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  return router;
}

export { tripPayloadSchema };
