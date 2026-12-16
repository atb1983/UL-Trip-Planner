import express from 'express';
import { createAuthRoutes } from './routes/auth.routes.mjs';
import { createPublicRoutes } from './routes/public.routes.mjs';
import { createFieldRoutes } from './routes/field.routes.mjs';
import { createPageRoutes } from './routes/pages.routes.mjs';

export function createFiveKVerdeRouter(deps = {}) {
  const router = express.Router();
  router.use('/api/5k-verde', createAuthRoutes(deps));
  router.use('/api/5k-verde', createPublicRoutes(deps));
  router.use('/api/5k-verde', createFieldRoutes(deps));
  router.use('/5k-verde', createPageRoutes(deps));
  return router;
}
