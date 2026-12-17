import type { SqlRunner } from './portfolio-hold';

/** The two pictures of a professional that can wait for a check (0202). */
export type ProfileImageKind = 'profile_photo' | 'logo';

const COLUMN = {
  profile_photo: { now: 'cover_file_id', waiting: 'waiting_cover_file_id' },
  logo: { now: 'logo_file_id', waiting: 'waiting_logo_file_id' },
} as const;

export interface WaitingImage {
  professionalId: string;
  ownerUserId: string;
  kind: ProfileImageKind;
  /** The picture shown before, if any. */
  previousFileId: string | null;
}

/**
 * Locks the professional a file waits for, before the file row is locked: the owner's own writes take
 * the professional first and the files second, so a decision must too.
 */
export async function lockWaitingProfessional(run: SqlRunner, fileId: string): Promise<void> {
  await run(
    `SELECT id FROM professionals
      WHERE waiting_cover_file_id = $1::uuid OR waiting_logo_file_id = $1::uuid
      FOR UPDATE`,
    [fileId],
  );
}

/**
 * The file was decided: nothing waits for it any more. When it was approved it becomes the profile
 * photo or the logo, the picture it replaces is deleted (as an owner's own change does, D-P5-09), and
 * the profile is touched so the marketplace revision moves. Returns null when nobody waited for it.
 * The caller has updated the file row in the same transaction. Running it twice changes nothing more.
 */
export async function settleWaitingImage(
  run: SqlRunner,
  fileId: string,
  approved: boolean,
): Promise<WaitingImage | null> {
  const [row] = (await run(
    `SELECT p.id, p.user_id, p.cover_file_id, p.logo_file_id,
            p.waiting_cover_file_id, p.waiting_logo_file_id
       FROM professionals p
       JOIN files f ON f.id = $1::uuid AND f.owner_user_id = p.user_id AND f.deleted_at IS NULL
      WHERE (p.waiting_cover_file_id = $1::uuid OR p.waiting_logo_file_id = $1::uuid)
        AND p.deleted_at IS NULL
      FOR UPDATE OF p`,
    [fileId],
  )) as {
    id: string;
    user_id: string;
    cover_file_id: string | null;
    logo_file_id: string | null;
    waiting_cover_file_id: string | null;
    waiting_logo_file_id: string | null;
  }[];
  if (!row) return null;
  const kind: ProfileImageKind = row.waiting_cover_file_id === fileId ? 'profile_photo' : 'logo';
  const { now, waiting } = COLUMN[kind];
  const previousFileId = row[now];
  // One file is one picture (professionals_logo_not_cover_ck).
  const usable = approved && row.cover_file_id !== fileId && row.logo_file_id !== fileId;
  await run(
    `UPDATE professionals
        SET ${waiting} = NULL${usable ? `, ${now} = $2::uuid` : ''}, updated_at = now()
      WHERE id = $1::uuid`,
    usable ? [row.id, fileId] : [row.id],
  );
  if (usable) {
    if (previousFileId) {
      await run(`UPDATE files SET deleted_at = now() WHERE id = $1::uuid AND deleted_at IS NULL`, [
        previousFileId,
      ]);
    }
    await run(
      `INSERT INTO audit_log (actor_type, action, entity_type, entity_id, after)
       VALUES ('system', 'professional.image_attached', 'professional', $1::uuid, $2::jsonb)`,
      [row.id, JSON.stringify({ kind, file_id: fileId })],
    );
  }
  return { professionalId: row.id, ownerUserId: row.user_id, kind, previousFileId };
}
