import 'dotenv/config';
import { z } from 'zod';

// All configuration comes from environment variables and is validated at startup,
// so a missing setting fails fast with a clear message instead of crashing later.
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  CLIENT_URL: z
    .string()
    .trim()
    .url()
    .transform((v) => new URL(v).origin) // strips stray slashes/whitespace -> clean CORS origin
    .default('http://localhost:5173'),
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().default(1025),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_SECURE: z.enum(['true','false']).default('false'),
  API_RATE_LIMIT: z.coerce.number().int().positive().default(300), // requests/min/IP; raise only for load tests
  RUN_WORKER: z.enum(['true','false']).default('false'),
  CLIENT_DIST: z.string().optional(),
  MAIL_FROM: z.string().default('TaskBoard <no-reply@taskboard.local>'),
  LOG_LEVEL: z.string().default('info'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:');
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = parsed.data;
