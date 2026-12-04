import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { query } from '../db/pool';
import { HttpError } from '../utils/httpError';

export interface PublicUser {
  id: string;
  email: string;
  name: string;
}

function signToken(user: PublicUser): string {
  return jwt.sign({ sub: user.id }, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

export async function signup(input: { email: string; name: string; password: string }) {
  const hash = await bcrypt.hash(input.password, 10);
  try {
    const r = await query<PublicUser>(
      'INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id, email, name',
      [input.email.trim(), input.name.trim(), hash],
    );
    return { user: r.rows[0], token: signToken(r.rows[0]) };
  } catch (err) {
    if ((err as { code?: string }).code === '23505') throw new HttpError(409, 'Email already registered');
    throw err;
  }
}

export async function login(input: { email: string; password: string }) {
  const r = await query<PublicUser & { password_hash: string }>(
    'SELECT id, email, name, password_hash FROM users WHERE lower(email) = lower($1)',
    [input.email.trim()],
  );
  const row = r.rows[0];
  // Same message for "no such user" and "wrong password" so emails cannot be probed.
  if (!row || !(await bcrypt.compare(input.password, row.password_hash))) {
    throw new HttpError(401, 'Invalid email or password');
  }
  const user = { id: row.id, email: row.email, name: row.name };
  return { user, token: signToken(user) };
}

export async function findUser(id: string): Promise<PublicUser | null> {
  const r = await query<PublicUser>('SELECT id, email, name FROM users WHERE id = $1', [id]);
  return r.rows[0] ?? null;
}
