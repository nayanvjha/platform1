import {
  cropVersion,
  keys,
  type CropRect,
  type RemovalSnapshot,
  type Storage,
} from '@tatva/storage';
import { refreshPortfolioCompleteness, reopenPortfolioProject } from '@tatva/db';
import type { Logger } from 'pino';
import type { Sql, TransactionSql } from 'postgres';
import sharp from 'sharp';
import { renderCrop } from '../media/crop-render';
import {
  DERIVATIVES,
  encodeDerivative,
  MAX_INPUT_PIXELS,
  sizesOf,
  type EncodedDerivative,
} from '../media/derivatives';
import { readMediaFeatures } from '../media/media-settings';
import { runnerOf } from '../media/portfolio-hook';
import { readDigitalSourceType, sourceTypeXmp } from '../media/provenance';

/** As the crop render: the `original` derivative is at most 50 megapixels of JPEG. */
const MAX_READ_BYTES = 80_000_000;

/**
 * A removal still keeps this photo down: of the file itself, or of a project it is in. Used under
 * the file's lock, in a statement of its own, so a removal that just committed is seen.
 */
const removalStands = (sql: Sql | TransactionSql, fileId: string) => sql`
  EXISTS (SELECT 1 FROM removal_requests o
           WHERE o.status = 'resolved' AND o.resolution = 'removed'
             AND o.appeal_state IS DISTINCT FROM 'overturned'
             AND ((o.target_kind = 'file' AND o.target_id = ${fileId})
               OR (o.target_kind = 'portfolio_project' AND o.target_id IN
                     (SELECT project_id FROM portfolio_images WHERE file_id = ${fileId}))))`;

export interface RemovalRestoreDeps {
  sql: Sql;
  storage: Storage;
  log: Pick<Logger, 'info' | 'warn'>;
}

export type RemovalRestoreResult =
  { skipped: 'not_overturned' | 'already_restored' | 'no_snapshot' } | { restored: number };

/**
 * One purge or restore of a file's public copies at a time: the purge deletes objects the restore
 * writes. Held until the transaction ends.
 */
export async function lockPublicCopies(tx: TransactionSql, fileId: string): Promise<void> {
  await tx`SELECT pg_advisory_xact_lock(hashtextextended(${`public-copies:${fileId}`}, 0))`;
}

/**
 * PT-10 part 3 (`removal-restore` on the media queue): puts back what an overturned removal took
 * down. For each photo the removal changed, the public copies are made again from the kept
 * `original` (never J-12: it would judge the picture again and delete its source), then the photos,
 * covers and projects return to the state in `restore_snapshot` in one transaction. Nothing is
 * visible before its copies exist. Something that was already down before the removal, or that
 * another standing removal covers, stays down. Safe to run again: `restored_at` is set last.
 */
export async function runRemovalRestore(
  deps: RemovalRestoreDeps,
  data: { removalRequestId: string },
): Promise<RemovalRestoreResult> {
  const { sql } = deps;
  const [req] = await sql<
    { overturned: boolean; restored: boolean; snapshot: RemovalSnapshot | null }[]
  >`
    SELECT coalesce(appeal_state = 'overturned' AND resolution = 'removed', false) AS overturned,
           restored_at IS NOT NULL AS restored, restore_snapshot AS snapshot
      FROM removal_requests WHERE id = ${data.removalRequestId}`;
  if (!req?.overturned) return { skipped: 'not_overturned' };
  if (req.restored) return { skipped: 'already_restored' };
  const snapshot = req.snapshot;
  if (!snapshot) return { skipped: 'no_snapshot' };

  const wanted = Object.entries(snapshot.files).filter(
    ([, status]) => status !== 'removed' && status !== 'not_applicable',
  );
  const files = new Map<string, string>();
  for (const [fileId, status] of wanted) {
    if (await makePublicCopies(deps, fileId)) files.set(fileId, status);
  }
  const restored = await sql.begin(async (tx) => {
    // A second worker on the same request waits here and then finds it done.
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${`removal-restore:${data.removalRequestId}`}, 0))`;
    const [again] = await tx`
      SELECT 1 FROM removal_requests WHERE id = ${data.removalRequestId} AND restored_at IS NULL`;
    if (!again) return 0;
    const projectIds = Object.keys(snapshot.projects);
    // Lock order as everywhere else: project rows first, then the file rows.
    const projects = await tx<
      { id: string; professional_id: string; cover_image_id: string | null }[]
    >`
      SELECT id, professional_id, cover_image_id FROM portfolio_projects
       WHERE id = ANY(${projectIds}::uuid[]) AND deleted_at IS NULL ORDER BY id FOR UPDATE`;
    // Every file is locked before the update looks for other removals: an update that waited on a
    // lock would keep the answer it had before the wait.
    await tx`
      SELECT 1 FROM files WHERE id = ANY(${[...files.keys()]}::uuid[]) ORDER BY id FOR UPDATE`;
    let count = 0;
    for (const [fileId, status] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
      const done = await tx`
        UPDATE files f SET moderation_status = ${status}::moderation_status
         WHERE f.id = ${fileId} AND f.moderation_status = 'removed' AND f.deleted_at IS NULL
           AND NOT ${removalStands(tx, fileId)}
        RETURNING f.id`;
      count += done.length;
    }
    const run = runnerOf(tx);
    for (const p of projects) {
      const was = snapshot.projects[p.id]!;
      const [held] = await tx`
        SELECT 1 FROM removal_requests o
         WHERE o.target_kind = 'portfolio_project' AND o.target_id = ${p.id}
           AND o.status = 'resolved' AND o.resolution = 'removed'
           AND o.appeal_state IS DISTINCT FROM 'overturned'`;
      if (held) continue;
      // The owner's own choice of cover since then wins.
      if (was.cover && was.cover !== was.cover_after && p.cover_image_id === was.cover_after) {
        await tx`
          UPDATE portfolio_projects SET cover_image_id = ${was.cover}
           WHERE id = ${p.id} AND EXISTS (SELECT 1 FROM portfolio_images
                                           WHERE id = ${was.cover} AND project_id = ${p.id})`;
      }
      await reopen(tx, data.removalRequestId, p.id, was);
      await refreshPortfolioCompleteness(run, p.professional_id);
    }
    await tx`UPDATE removal_requests SET restored_at = now() WHERE id = ${data.removalRequestId}`;
    await tx`
      INSERT INTO audit_log (actor_type, action, entity_type, entity_id, after)
      VALUES ('system', 'removal.restore', 'removal_request', ${data.removalRequestId},
              ${JSON.stringify({ files_restored: count })}::jsonb)`;
    return count;
  });
  return { restored };
}

/**
 * The project half. A project the removal itself hid is released, and published again only if it
 * was published then; a project that lost its last photo goes through the shared hold rule. A
 * project staff had already hidden stays hidden.
 */
async function reopen(
  tx: TransactionSql,
  requestId: string,
  projectId: string,
  was: RemovalSnapshot['projects'][string],
): Promise<void> {
  if (was.hidden) return;
  const run = runnerOf(tx);
  const [target] = await tx`
    SELECT 1 FROM removal_requests
     WHERE id = ${requestId} AND target_kind = 'portfolio_project' AND target_id = ${projectId}`;
  // Staff also hid the project on a report: that decision has its own appeal, and still stands.
  const [hidden] = await tx`
    SELECT 1 FROM moderation_actions h
     WHERE h.target_type = 'portfolio_project' AND h.target_id = ${projectId}
       AND h.action = 'hide' AND h.source = 'staff'
       AND NOT EXISTS (SELECT 1 FROM moderation_actions r
                        WHERE r.target_type = h.target_type AND r.target_id = h.target_id
                          AND r.action = 'restore' AND r.created_at > h.created_at)`;
  if (hidden) return;
  if (!target) {
    // Only the hold rule moved it, and only if it is not hidden by another decision since.
    const [free] = await tx`
      SELECT 1 FROM portfolio_projects WHERE id = ${projectId} AND moderation_hidden_at IS NULL`;
    if (free) await reopenPortfolioProject(run, projectId, { force: false });
    return;
  }
  if (was.status === 'published') {
    await reopenPortfolioProject(run, projectId, { force: true });
    return;
  }
  await tx`UPDATE portfolio_projects SET moderation_hidden_at = NULL WHERE id = ${projectId}`;
  await reopenPortfolioProject(run, projectId, { force: false });
}

/** Makes every public copy of one photo again; false when it is gone or another removal stands. */
async function makePublicCopies(deps: RemovalRestoreDeps, fileId: string): Promise<boolean> {
  const { sql, storage } = deps;
  const media = await readMediaFeatures(sql);
  return sql.begin(async (tx) => {
    await lockPublicCopies(tx, fileId);
    const [file] = await tx<{ original: string | null }[]>`
      SELECT variants->>'original' AS original FROM files
       WHERE id = ${fileId} AND deleted_at IS NULL AND moderation_status = 'removed'
         AND NOT ${removalStands(tx, fileId)}`;
    if (!file) return false;
    if (!file.original) throw new Error('removal restore: no original');
    const original = await storage.read(file.original, MAX_READ_BYTES);
    const decode = () => sharp(original, { limitInputPixels: MAX_INPUT_PIXELS });
    // A picture that declared itself made with AI keeps that one statement (OD-15, SMC-07).
    const declared = sourceTypeXmp(readDigitalSourceType((await decode().metadata()).xmp));
    const source = () => (declared ? decode().withXmp(declared) : decode());
    const encoded: Record<string, EncodedDerivative> = {
      display: await encodeDerivative(source, DERIVATIVES.display),
      thumb: await encodeDerivative(source, DERIVATIVES.thumb),
    };
    if (media.enabled) {
      encoded.w800 = await encodeDerivative(source, DERIVATIVES.w800);
      encoded.w400 = await encodeDerivative(source, DERIVATIVES.w400);
    }
    const variants: Record<string, string> = {};
    for (const [name, copy] of Object.entries(encoded)) {
      const variant = name as 'display' | 'thumb' | 'w400' | 'w800';
      variants[name] = keys.variant(fileId, variant);
      await storage.write(
        variants[name],
        copy.bytes,
        copy.rendition.format === 'webp' ? 'image/webp' : 'image/jpeg',
      );
    }
    // The crop version is dropped so the render below never trusts a copy the purge deleted. This
    // commits by itself: the file is still `removed`, so nobody can see it yet.
    await sql`
      UPDATE files
         SET variants = (variants - 'crop_display' - 'crop_thumb' - 'crop_version')
                        || ${JSON.stringify(variants)}::jsonb,
             variants_meta = variants_meta || ${JSON.stringify(sizesOf(encoded))}::jsonb
       WHERE id = ${fileId}`;
    const cropped = await sql<{ id: string; crop: CropRect }[]>`
      SELECT id, crop FROM portfolio_images WHERE file_id = ${fileId} AND crop IS NOT NULL`;
    for (const image of cropped) await renderCrop(deps, image.id, cropVersion(image.crop));
    return true;
  });
}

/**
 * With the 15-minute removal sweep: every overturned removal whose content is not back yet, so a
 * lost job is never a lost restore. Does nothing for a removal without a snapshot (a board is put
 * back by the API at once).
 */
export async function runRemovalRestoreSweep(
  deps: RemovalRestoreDeps,
): Promise<{ restored: number; failed: number }> {
  const due = await deps.sql<{ id: string }[]>`
    SELECT id FROM removal_requests
     WHERE appeal_state = 'overturned' AND restored_at IS NULL AND restore_snapshot IS NOT NULL
     ORDER BY resolved_at LIMIT 50`;
  let restored = 0;
  let failed = 0;
  for (const { id } of due) {
    try {
      await runRemovalRestore(deps, { removalRequestId: id });
      restored += 1;
    } catch (err) {
      failed += 1;
      deps.log.warn(
        { removalRequestId: id, error: err instanceof Error ? err.name : 'unknown' },
        'removal restore failed',
      );
    }
  }
  return { restored, failed };
}
