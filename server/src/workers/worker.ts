import { Worker } from 'bullmq';
import nodemailer from 'nodemailer';
import { env } from '../config/env';
import { newRedis } from '../cache/redis';
import { EMAIL_QUEUE, InviteEmailJob } from '../queues/email';
import { logger } from '../utils/logger';

// Standalone process: `npm run dev:worker` / the `worker` service in docker-compose.
const transporter = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  secure: env.SMTP_SECURE === 'true',
  auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
});

const worker = new Worker<InviteEmailJob>(
  EMAIL_QUEUE,
  async (job) => {
    const { to, inviterName, boardTitle, link } = job.data;
    await transporter.sendMail({
      from: env.MAIL_FROM,
      to,
      subject: `${inviterName} invited you to "${boardTitle}"`,
      text: `${inviterName} invited you to collaborate on "${boardTitle}".\n\nAccept the invite: ${link}\n\nThis link expires in 7 days.`,
      html: `<p><b>${inviterName}</b> invited you to collaborate on <b>${boardTitle}</b>.</p><p><a href="${link}">Accept the invite</a></p><p>This link expires in 7 days.</p>`,
    });
    logger.info({ to, jobId: job.id }, 'invite email sent');
  },
  { connection: newRedis({ forBullMQ: true }), concurrency: 5 },
);

worker.on('failed', (job, err) => {
  logger.error({ jobId: job?.id, attempts: job?.attemptsMade, err: err.message }, 'email job failed');
});

const shutdown = async () => {
  await worker.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

logger.info('email worker started');
