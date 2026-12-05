import fs from 'fs';
import path from 'path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { env } from './config/env';
import { logger } from './utils/logger';
import { router, authRouter, protectedRouter } from './routes';
import { notFound, errorHandler } from './middleware/errors';
import { apiLimiter, authLimiter } from './middleware/rateLimit';

export interface AppOptions {
  apiLimit?: number; // requests per minute per IP, whole API
  authLimit?: number; // requests per minute per IP, signup/login
}

// Builds the Express app WITHOUT calling listen(), so tests can import it
// directly (see server.ts for the real HTTP + WebSocket server).
export function createApp(opts: AppOptions = {}) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: env.CLIENT_URL, credentials: true, exposedHeaders: ['X-Cache'] }));
  app.use(express.json({ limit: '100kb' }));
  app.use(pinoHttp({ logger, autoLogging: env.NODE_ENV !== 'test' }));

  app.use('/api', apiLimiter(opts.apiLimit ?? env.API_RATE_LIMIT));
  app.use('/api', router);
  app.use('/api/auth', authLimiter(opts.authLimit ?? 20), authRouter);
  app.use('/api', protectedRouter);

  // Single-container deploy: serve the built React app and fall back to index.html.
  const dist = env.CLIENT_DIST ? path.resolve(env.CLIENT_DIST) : '';
  if (dist && fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/^\/(?!api|socket\.io).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
