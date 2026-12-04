import request from 'supertest';
import { Express } from 'express';
import { randomUUID } from 'crypto';
import { runMigrations } from '../src/db/migrate';
import { pool } from '../src/db/pool';
import { redis } from '../src/cache/redis';
import { closeEmailQueue } from '../src/queues/email';

export async function setup() {
  await runMigrations();
}

export async function teardown() {
  await closeEmailQueue();
  await redis.quit();
  await pool.end();
}

export interface TestUser {
  id: string;
  email: string;
  name: string;
  token: string;
}

// Unique emails mean test files never collide, so no table truncation is needed.
export async function makeUser(app: Express, name = 'Test User'): Promise<TestUser> {
  const email = `${randomUUID()}@example.com`;
  const res = await request(app).post('/api/auth/signup').send({ email, name, password: 'password123' });
  if (res.status !== 201) throw new Error(`signup failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { ...res.body.user, token: res.body.token };
}

export const bearer = (u: TestUser) => ({ Authorization: `Bearer ${u.token}` });
