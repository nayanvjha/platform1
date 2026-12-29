import { validVector, vectorLiteral, type ImageEmbedder } from '@tatva/ai/clip';
import type { Storage } from '@tatva/storage';
import type { Logger } from 'pino';
import type { Sql } from 'postgres';
import { switchOn } from '../switch-on';

/**
 * PT-07 "Find this look": the vectors of the content library. Only pictures in
 * `visual_search_eligible` (0481: licence allows Tatva AI features; never a professional's
 * portfolio) are read. Nothing starts this by itself: it is queued by hand
 * (`enqueue-visual-embed-backfill.ts`), and it embeds nothing unless the switch
 * `mvx_visual_search` is on and a model path is configured. One picture is in memory at a time.
 */

/** A display derivative is at most 2048 px on its long edge, far below this. */
const MAX_READ_BYTES = 20_000_000;
/** A run stops after this many failures in a row, such as a model file that is not there. */
const MAX_FAILURES_IN_A_ROW = 5;

export interface EmbedDeps {
  sql: Sql;
  storage: Pick<Storage, 'read'>;
  log: Pick<Logger, 'info' | 'warn'>;
  embedder: ImageEmbedder | null;
}

export type EmbedOutcome = 'embedded' | 'already' | 'ineligible';

export interface EmbedRunResult {
  embedded: number;
  failed: number;
  pruned: number;
  /** Why nothing (more) was embedded. */
  stopped?: 'no_index' | 'switch_off' | 'no_model' | 'failing';
}

/** False on a database without pgvector, where 0281 made no table. */
async function hasIndex(sql: Sql): Promise<boolean> {
  const [row] = await sql<{ ok: boolean }[]>`
    SELECT to_regclass('public.file_embeddings') IS NOT NULL AS ok`;
  return row?.ok === true;
}

/**
 * Embeds one picture for the current model, once. The insert re-checks eligibility, so a picture
 * withdrawn while it was being encoded gets no vector; an older model's vector goes afterwards.
 */
export async function embedFile(
  deps: EmbedDeps & { embedder: ImageEmbedder },
  fileId: string,
): Promise<EmbedOutcome> {
  const { sql, storage, embedder } = deps;
  const model = embedder.modelVersion;
  const [file] = await sql<{ display_key: string; done: boolean }[]>`
    SELECT v.display_key,
           EXISTS (SELECT 1 FROM file_embeddings fe
                    WHERE fe.file_id = v.file_id AND fe.model = ${model}) AS done
      FROM visual_search_eligible v WHERE v.file_id = ${fileId}`;
  if (!file) return 'ineligible';
  if (file.done) return 'already';
  const bytes = await storage.read(file.display_key, MAX_READ_BYTES);
  // Derivatives are JPEG; the encoder reads the bytes' own format.
  const vector = await embedder.embed(bytes, 'image/jpeg');
  if (!validVector(vector, embedder.dimensions)) throw new Error('unusable vector');
  const added = await sql`
    INSERT INTO file_embeddings (file_id, model, embedding)
    SELECT ${fileId}, ${model}, ${vectorLiteral(vector)}::vector
     WHERE EXISTS (SELECT 1 FROM visual_search_eligible v WHERE v.file_id = ${fileId})
    ON CONFLICT (file_id, model) DO NOTHING`;
  if (added.count === 0) return 'ineligible';
  await sql`DELETE FROM file_embeddings WHERE file_id = ${fileId} AND model <> ${model}`;
  return 'embedded';
}

/**
 * The manual backfill: first drops vectors whose picture may no longer be used (a lapse by date
 * fires no trigger), then embeds the eligible pictures with none for this model, one after another.
 */
export async function runVisualEmbedBackfill(
  deps: EmbedDeps,
  options: { limit?: number } = {},
): Promise<EmbedRunResult> {
  const { sql, embedder, log } = deps;
  const result: EmbedRunResult = { embedded: 0, failed: 0, pruned: 0 };
  if (!(await hasIndex(sql))) return { ...result, stopped: 'no_index' };
  const gone = await sql`
    DELETE FROM file_embeddings fe
     WHERE NOT EXISTS (SELECT 1 FROM visual_search_eligible v WHERE v.file_id = fe.file_id)`;
  result.pruned = gone.count;
  if (!embedder) return { ...result, stopped: 'no_model' };

  const limit = options.limit ?? Number.MAX_SAFE_INTEGER;
  let cursor: string | null = null;
  let inARow = 0;
  while (result.embedded + result.failed < limit) {
    // Asked before every picture, so switching off stops a running backfill.
    if (!(await switchOn(sql, 'mvx_visual_search'))) return { ...result, stopped: 'switch_off' };
    const after: string | null = cursor;
    const [next]: { file_id: string }[] = await sql<{ file_id: string }[]>`
      SELECT v.file_id FROM visual_search_eligible v
       WHERE NOT EXISTS (SELECT 1 FROM file_embeddings fe
                          WHERE fe.file_id = v.file_id AND fe.model = ${embedder.modelVersion})
         ${after ? sql`AND v.file_id > ${after}` : sql``}
       ORDER BY v.file_id LIMIT 1`;
    if (!next) break;
    cursor = next.file_id;
    try {
      const outcome = await embedFile({ ...deps, embedder }, next.file_id);
      if (outcome === 'embedded') result.embedded += 1;
      inARow = 0;
    } catch (err) {
      result.failed += 1;
      inARow += 1;
      log.warn(
        { fileId: next.file_id, err: { type: (err as Error).name } },
        'picture not embedded',
      );
      if (inARow >= MAX_FAILURES_IN_A_ROW) return { ...result, stopped: 'failing' };
    }
  }
  return result;
}
