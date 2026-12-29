import {
  VISUAL_EMBED_BACKFILL_JOB,
  VISUAL_EMBED_QUEUE,
  type VisualEmbedBackfillData,
} from '@tatva/storage';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';

/**
 * PT-07: queues the library embedding backfill by hand, inside the worker service:
 * `node dist/enqueue-visual-embed-backfill.js [limit]`. It embeds nothing while the switch is off or
 * no model path is set. One run at a time (a fixed job id). Uses `VALKEY_URL` only.
 */
async function main(): Promise<void> {
  const url = process.env.VALKEY_URL;
  if (!url) throw new Error('VALKEY_URL is not set');
  const limit = process.argv[2] ? Number(process.argv[2]) : undefined;
  const connection = new Redis(url, { maxRetriesPerRequest: null });
  const queue = new Queue(VISUAL_EMBED_QUEUE, { connection });
  const data: VisualEmbedBackfillData = limit ? { limit } : {};
  const job = await queue.add(VISUAL_EMBED_BACKFILL_JOB, data, {
    jobId: VISUAL_EMBED_BACKFILL_JOB,
    removeOnComplete: true,
    removeOnFail: true,
  });
  process.stdout.write(`queued ${job.id}\n`);
  await queue.close();
  connection.disconnect();
}

void main().catch((err: unknown) => {
  process.stderr.write(`${(err as Error).message}\n`);
  process.exit(1);
});
