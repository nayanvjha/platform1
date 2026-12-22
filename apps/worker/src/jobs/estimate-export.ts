import { createHash } from 'node:crypto';
import { QuoteDocument } from '@tatva/contracts';
import type { Storage } from '@tatva/storage';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Sql } from 'postgres';
import sharp from 'sharp';
import { renderEstimatePdf, type EstimateFonts } from '../exports/estimate-pdf';
import { loadFonts } from './board-export';

/** Noto Sans Devanagari (OFL 1.1, `assets/fonts`): Plex cannot draw Hindi names or terms. */
const noto = (weight: 400 | 500) =>
  readFileSync(join(__dirname, `../../assets/fonts/NotoSansDevanagari-${weight}.ttf`));
let fonts: EstimateFonts | null = null;
export const estimateFonts = (): EstimateFonts =>
  (fonts ??= { ...loadFonts(), devanagari: { regular: noto(400), medium: noto(500) } });

const MAX_LOGO_BYTES = 15 * 1024 * 1024;

/**
 * The logo as it was chosen when the version was sent: the professional's own approved image, small
 * enough to print. One that is missing, removed or unreadable is left out; the estimate never waits
 * for it.
 */
async function logoOf(
  { sql, storage, log }: EstimateExportDeps,
  exportId: string,
): Promise<Uint8Array | null> {
  try {
    const [file] = await sql<{ storage_key: string }[]>`
      SELECT f.storage_key
        FROM project_estimate_exports x
        JOIN project_estimates e ON e.project_id = x.project_id AND e.version = x.version
        JOIN projects p ON p.id = e.project_id
        JOIN professionals pr ON pr.id = p.professional_id AND pr.deleted_at IS NULL
        JOIN files f ON f.id::text = e.business_snapshot->>'logo_file_id'
         AND f.owner_user_id = pr.user_id AND f.purpose = 'cover' AND f.deleted_at IS NULL
         AND f.scan_status = 'clean' AND f.exif_stripped AND f.moderation_status = 'approved'
       WHERE x.id = ${exportId}`;
    if (!file) return null;
    const bytes = await storage.read(file.storage_key, MAX_LOGO_BYTES);
    return await sharp(bytes)
      .rotate()
      .resize({ width: 480, height: 192, fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
  } catch (err) {
    log?.warn(
      { exportId, err: err instanceof Error ? err.name : 'Error' },
      'estimate logo skipped',
    );
    return null;
  }
}

/**
 * INT-04 FR-10 (`estimate-export` on the `exports` queue). Draws the document the API stored on the
 * request, saves it as a private file owned by the requester and empties the stored document. A row
 * that has gone (account erasure) or is already finished is skipped. Logs carry the id and the error
 * name only.
 */
export interface EstimateExportDeps {
  sql: Sql;
  storage: Pick<Storage, 'read' | 'write' | 'remove'>;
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
    const doc = QuoteDocument.parse(row.document);
    const result = await renderEstimatePdf(doc, estimateFonts(), await logoOf(deps, exportId));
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
