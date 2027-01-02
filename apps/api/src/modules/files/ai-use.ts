import type { DbHandle } from '@tatva/db';
import { ApiError } from '../../common/errors/api-error';
import { pgArray } from '../ai/sql-values';

/**
 * AI-07 (FR-7), the one rule for a picture Tatva AI may take as a reference: the member's own file,
 * or one whose rights record allows Tatva AI use now (`asset_rights_v`, the view every other AI path
 * reads). A professional's portfolio picture has no such record, so it is refused. Without a member
 * (`userId` null) only the rights record counts.
 */
export async function usableAsReference(
  db: DbHandle,
  userId: string | null,
  fileIds: string[],
): Promise<Set<string>> {
  if (fileIds.length === 0) return new Set();
  const rows = await db.sql<{ id: string }[]>`
    SELECT f.id FROM files f
     WHERE f.id = ANY (${pgArray(fileIds)}::uuid[]) AND f.deleted_at IS NULL
       AND f.scan_status = 'clean' AND f.moderation_status NOT IN ('flagged', 'removed')
       AND f.mime LIKE 'image/%' AND (f.exif_stripped OR f.variants ? 'display')
       AND (f.owner_user_id = ${userId}::uuid
            OR EXISTS (SELECT 1 FROM asset_rights_v r
                        WHERE r.file_id = f.id AND r.ai_use AND r.current))`;
  return new Set(rows.map((r) => r.id));
}

/**
 * Rights can be withdrawn after a picture was added to a design, so a run asks again before it uses
 * one: 403 `library_rights` until the member removes it. Nothing is spent, and nothing is left out
 * silently. `fileIds` are the references' `rights_file_id`; empty is the member's own upload, and a
 * file that is gone counts as withdrawn.
 */
export async function assertRightsStand(
  db: DbHandle,
  fileIds: (string | null | undefined)[],
): Promise<void> {
  const ids = [...new Set(fileIds.filter((i): i is string => !!i))];
  const ok = await usableAsReference(db, null, ids);
  if (ids.some((id) => !ok.has(id))) throw new ApiError('FORBIDDEN', { reason: 'library_rights' });
}
