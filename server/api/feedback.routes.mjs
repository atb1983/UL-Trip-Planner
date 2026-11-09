import express from 'express';
import { z } from 'zod';

const feedbackDiagnosticsSchema = z.object({
  buildVersion: z.string().max(80).optional(),
  buildMode: z.string().max(32).optional(),
  osPlatform: z.string().max(80).optional(),
  userAgent: z.string().max(500).optional(),
  appLocale: z.string().max(20).optional(),
  browserLocale: z.string().max(32).optional(),
  timezone: z.string().max(64).optional(),
  screen: z.string().max(32).optional(),
  viewport: z.string().max(32).optional(),
  dpr: z.string().max(16).optional(),
  online: z.string().max(16).optional(),
  effectiveType: z.string().max(20).optional(),
  shellMode: z.string().max(32).optional(),
  page: z.string().max(128).optional(),
  capturedAt: z.string().max(40).optional(),
}).optional();

const feedbackSchema = z.object({
  text: z.string().trim().min(1, 'Feedback text is required.').max(10000, 'Feedback text is too long.'),
  type: z.string().trim().min(1).max(80).optional(),
  diagnostics: feedbackDiagnosticsSchema,
});

export function createFeedbackRouter({ feedbackService, ensureAuthenticated, rateLimit }) {
  if (!feedbackService || typeof feedbackService.submit !== 'function') {
    throw new Error('createFeedbackRouter requires feedbackService.submit().');
  }
  const router = express.Router();

  router.post('/', ensureAuthenticated, rateLimit, async (req, res) => {
    const parsed = feedbackSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid feedback payload.',
        code: 'VALIDATION_ERROR',
      });
    }

    try {
      const result = await feedbackService.submit({
        user: req.user,
        text: parsed.data.text,
        type: parsed.data.type || 'feedback',
        diagnostics: parsed.data.diagnostics,
      });
      return res.json(result);
    } catch (error) {
      if (error.status && error.status < 500) {
        return res.status(error.status).json({ error: error.message, code: 'VALIDATION_ERROR' });
      }
      console.error('[FEEDBACK] submission failed:', error.message);
      return res.status(500).json({ error: 'Failed to submit feedback.' });
    }
  });

  return router;
}

export { feedbackSchema, feedbackDiagnosticsSchema };
