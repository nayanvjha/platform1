import type { MaterialSpecLine } from '@tatva/design';
import { sql } from 'drizzle-orm';
import type { Tx } from '../../common/database/transaction';

type Runner = Pick<Tx, 'execute'>;

/**
 * AHS-P09.1: a plan's W3.01 lines on `element` subjects (a piece, or `<furnitureId>:<partId>` for
 * one part), with each line's code (maker SKU, variant code or colour code, as `lineFacts`), oldest
 * first per subject. Read on every call, never cached. No price column is read.
 */
export async function elementSpecLines(db: Runner, planId: string): Promise<MaterialSpecLine[]> {
  const rows = (await db.execute(sql`
    SELECT s.id AS line_id, s.subject_id, coalesce(v.maker_sku, v.code, c.code) AS code
      FROM spec_items s
      LEFT JOIN catalogue_variants v ON v.id = s.variant_id
      LEFT JOIN spec_colours c ON c.id = s.colour_id
     WHERE s.plan_id = ${planId} AND s.subject_kind = 'element'
     ORDER BY s.subject_id, s.created_at, s.id
     LIMIT 5000`)) as unknown as MaterialSpecLine[];
  return rows.map((r) => ({ line_id: r.line_id, subject_id: r.subject_id, code: r.code ?? null }));
}
