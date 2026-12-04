import { Queue } from 'bullmq';
import { newRedis } from '../cache/redis';

export interface InviteEmailJob {
  to: string;
  inviterName: string;
  boardTitle: string;
  link: string;
}

export const EMAIL_QUEUE = 'email';

let queue: Queue | null = null;

// Created lazily so that importing this file does not open a Redis connection.
export function getEmailQueue(): Queue {
  if (!queue) {
    queue = new Queue(EMAIL_QUEUE, {
      connection: newRedis({ forBullMQ: true }),
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: 100,
        removeOnFail: 500,
      },
    });
  }
  return queue;
}

// Emails are sent by a separate worker process, so a slow or failing mail server
// never slows down (or breaks) the API request that triggered it.
export async function enqueueInviteEmail(job: InviteEmailJob): Promise<void> {
  await getEmailQueue().add('invite', job);
}

export async function closeEmailQueue(): Promise<void> {
  if (queue) await queue.close();
  queue = null;
}
