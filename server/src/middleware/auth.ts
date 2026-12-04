import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { HttpError } from '../utils/httpError';
import { findUser, PublicUser } from '../services/auth';

declare module 'express-serve-static-core' {
  interface Request {
    user: PublicUser;
  }
}

// Reads "Authorization: Bearer <jwt>", verifies it and attaches the user to req.
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new HttpError(401, 'Missing token');
    let sub: string;
    try {
      sub = (jwt.verify(header.slice(7), env.JWT_SECRET) as { sub: string }).sub;
    } catch {
      throw new HttpError(401, 'Invalid or expired token');
    }
    const user = await findUser(sub);
    if (!user) throw new HttpError(401, 'User no longer exists');
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}
