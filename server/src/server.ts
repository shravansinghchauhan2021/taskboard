import http from 'http';
import { createApp } from './app';
import { env } from './config/env';
import { runMigrations } from './db/migrate';
import { initSockets } from './sockets';
import { logger } from './utils/logger';

async function main() {
  const applied = await runMigrations();
  if (applied.length) logger.info({ applied }, 'migrations applied');

  const server = http.createServer(createApp());
  initSockets(server);
  // Free hosts give one process: optionally run the email worker inside it.
  if (env.RUN_WORKER === 'true') await import('./workers/worker');
  server.listen(env.PORT, () => logger.info(`API + WebSocket server listening on :${env.PORT}`));
}

main().catch((err) => {
  logger.error({ err }, 'failed to start');
  process.exit(1);
});
