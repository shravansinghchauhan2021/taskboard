import { NextFunction, Request, Response } from 'express';
import { HttpError } from '../utils/httpError';
import { logger } from '../utils/logger';

export function notFound(_req: Request, _res: Response, next: NextFunction) {
  next(new HttpError(404, 'Route not found'));
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message });
  }
  // Postgres "invalid input syntax for type uuid": the id in the URL is malformed.
  if ((err as { code?: string }).code === '22P02') {
    return res.status(404).json({ error: 'Not found' });
  }
  logger.error({ err, path: req.path }, 'unhandled error');
  res.status(500).json({ error: 'Internal server error' });
}
