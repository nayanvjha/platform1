import { CLIENT_FEATURE, HEADER } from '@tatva/contracts';
import type { Harness } from './harness';

/** SMC-07 C: the switch, a file's recorded facts, and what a client that reads the label sends. */
export const READS_LABEL = { [HEADER.clientFeatures]: CLIENT_FEATURE.declaredAi };

export const setLabels = (h: Harness, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb
            WHERE key = 'features.smc_provenance_labels'`;

export async function saidByFile(
  h: Harness,
  fileId: string,
  type: 'trained_algorithmic' | 'composite_trained_algorithmic' | 'other' | null,
  run: { id: string; matched: boolean } | null = null,
): Promise<void> {
  await h.db.sql`
    INSERT INTO file_provenance (file_id, digital_source_type, tatva_run_id, tatva_run_matched)
    VALUES (${fileId}, ${type}, ${run?.id ?? null}, ${run?.matched ?? false})
    ON CONFLICT (file_id) DO UPDATE SET digital_source_type = EXCLUDED.digital_source_type,
      tatva_run_id = EXCLUDED.tatva_run_id, tatva_run_matched = EXCLUDED.tatva_run_matched`;
}
