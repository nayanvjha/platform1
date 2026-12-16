import { schema, type DbHandle } from '@tatva/db';
import type { Storage } from '@tatva/storage';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { isReady } from '../files/files.service';

/**
 * The two images of a professional, the profile image (cover) and the logo, are files of purpose
 * `cover` and follow one rule (08 §2.6, D-PM-07): own file, clean and approved (422 `FILE_NOT_READY`
 * otherwise), and never the same file twice, because replacing either one deletes its old file.
 */
export async function checkProfileImage(
  tx: Tx,
  userId: string,
  fileId: string,
  /** The request field, and the file the other image uses now. */
  opts: { field: 'cover_file_id' | 'file_id'; other: string | null },
): Promise<void> {
  const invalid = (rule: string) =>
    new ApiError('VALIDATION_FAILED', { fields: [{ field: opts.field, rule }] });
  const [file] = await tx
    .select()
    .from(schema.files)
    .where(
      and(
        eq(schema.files.id, fileId),
        eq(schema.files.ownerUserId, userId),
        eq(schema.files.purpose, 'cover'),
        isNull(schema.files.deletedAt),
      ),
    );
  if (!file) throw invalid('not_own_cover_file');
  if (fileId === opts.other) throw invalid('already_used');
  if (!isReady(file)) {
    throw new ApiError('FILE_NOT_READY', {
      scan_status: file.scanStatus,
      moderation_status: file.moderationStatus,
    });
  }
}

/**
 * The owner changed or removed the picture itself: one still waiting for staff (0202) must not take
 * its place hours later. The caller holds the professional row and clears the waiting column.
 */
export async function dropWaitingFile(tx: Tx, fileId: string | null): Promise<void> {
  if (!fileId) return;
  await tx
    .update(schema.files)
    .set({ deletedAt: sql`now()` })
    .where(and(eq(schema.files.id, fileId), isNull(schema.files.deletedAt)));
}

/** The owner's view: a fresh 5-minute signed link to the display derivative (10 §6.3). */
export async function ownImageUrl(
  runner: DbHandle['db'] | Tx,
  storage: Storage,
  fileId: string | null,
): Promise<string | null> {
  if (!fileId) return null;
  const [file] = await runner.select().from(schema.files).where(eq(schema.files.id, fileId));
  if (!file || file.deletedAt || !isReady(file) || !file.variants.display) return null;
  return (await storage.signedRead(file.variants.display, 'image/jpeg')).url;
}
