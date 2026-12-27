import { createDb } from '@tatva/db';
import { readStorageEnv, Storage } from '@tatva/storage';
import { replayFirmErasures } from './jobs/firm-erasure';

/**
 * Run by hand after a database backup was restored, before anyone may sign in:
 * `node dist/replay-firm-erasures.js` names the deleted firms the backup brought back, and
 * `node dist/replay-firm-erasures.js --write` deletes them again. Prints ids only.
 */
async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const write = process.argv.includes('--write');
  const db = createDb({ url, max: 2, applicationName: 'tatva-firm-erasures' });
  try {
    const storage = new Storage(readStorageEnv(process.env));
    const { found, erased } = await replayFirmErasures(db.sql, storage, { write });
    for (const id of found) process.stdout.write(`${id}\n`);
    process.stdout.write(
      write ? `${erased} deleted again\n` : `${found.length} found, nothing changed; add --write\n`,
    );
  } finally {
    await db.sql.end();
  }
}

void main().catch((err: unknown) => {
  process.stderr.write(`${(err as Error).message}\n`);
  process.exit(1);
});
