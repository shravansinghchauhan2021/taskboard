// Runs before every test file: point the app at the test database and Redis DB 1.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://taskboard:taskboard@localhost:5432/taskboard_test';
process.env.REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/1';
process.env.JWT_SECRET = 'test-secret-test-secret';
process.env.CLIENT_URL = 'http://localhost:5173';
