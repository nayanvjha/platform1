import { createHash } from 'node:crypto';
import { QuoteDocument } from '@tatva/contracts';
import type { Storage } from '@tatva/storage';
import type { Sql } from 'postgres';
import { renderEstimatePdf } from '../exports/estimate-pdf';
import { loadFonts } from './board-export';

/**
 * INT-04 FR-10 (`estimate-export` on the `exports` queue). Draws the document the API stored on the
 * request, saves it as a private file owned by the requester and empties the stored document. A row
 * that has gone (account erasure) or is already finished is skipped. Logs carry the id and the error
 * name only.
 */
export interface EstimateExportDeps {
  sql: Sql;
  storage: Pick<Storage, 'write' | 'remove'>;
  log?: { warn: (obj: object, msg: string) => void };
  onRendered?: (result: Awaited<ReturnType<typeof renderEstimatePdf>>) => void;
}

export async function runEstimateExport(
  deps: EstimateExportDeps,
  exportId: string,
  opts: { final: boolean } = { final: true },
): Promise<'ready' | 'failed' | 'skipped'> {
  const { sql, storage } = deps;
  const [row] = await sql<{ requested_by_user_id: string | null; document: unknown }[]>`
    UPDATE project_estimate_exports SET status = 'rendering', updated_at = now()
     WHERE id = ${exportId} AND status IN ('queued', 'rendering')
    RETURNING requested_by_user_id, document`;
  if (!row) return 'skipped';
  const fail = async (code: 'gone' | 'render') => {
    await sql`
      UPDATE project_estimate_exports
         SET status = 'failed', error_code = ${code}, document = NULL, updated_at = now()
       WHERE id = ${exportId} AND status = 'rendering'`;
    return 'failed' as const;
  };
  const requester = row.requested_by_user_id;
  if (!requester || !row.document) return fail('gone');
  const key = `exports/estimates/${exportId}.pdf`;
  try {
    const result = await renderEstimatePdf(QuoteDocument.parse(row.document), loadFonts());
    deps.onRendered?.(result);
    const bytes = Buffer.from(result.bytes);
    const hash = createHash('sha256').update(bytes).digest('hex');
    await storage.write(key, bytes, 'application/pdf');
    const kept = await sql.begin(async (tx) => {
      const [file] = await tx<{ id: string }[]>`
        INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, scan_status, exif_stripped,
                           moderation_status)
        VALUES (${requester}, 'project_export', ${key}, 'application/pdf', ${bytes.byteLength},
                'clean', true, 'approved')
        RETURNING id`;
      const done = await tx`
        UPDATE project_estimate_exports
           SET status = 'ready', document = NULL, file_id = ${file!.id}, content_hash = ${hash},
               page_count = ${result.pageCount}, byte_size = ${bytes.byteLength}, updated_at = now()
         WHERE id = ${exportId} AND status = 'rendering' RETURNING id`;
      if (done.length > 0) return true;
      await tx`UPDATE files SET deleted_at = now() WHERE id = ${file!.id}`;
      return false;
    });
    if (kept) return 'ready';
    await storage.remove(key);
    return 'skipped';
  } catch (err) {
    await storage.remove(key).catch(() => undefined);
    deps.log?.warn(
      { exportId, err: err instanceof Error ? err.name : 'Error' },
      'estimate pdf failed',
    );
    if (opts.final) await fail('render');
    else
      await sql`UPDATE project_estimate_exports SET status = 'queued', updated_at = now()
                 WHERE id = ${exportId} AND status = 'rendering'`;
    throw err;
  }
}
