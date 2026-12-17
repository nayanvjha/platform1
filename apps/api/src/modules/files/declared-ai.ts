import { CLIENT_FEATURE, type DeclaredAi } from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { clientHasFeature } from '../../common/request-context';
import { SETTING } from '../settings/keys';
import type { SettingsService } from '../settings/settings.service';

/** SMC-07 C: whether pictures may say what their own file declared about AI. */
export async function declaredAiOn(settings: SettingsService): Promise<boolean> {
  const { key, schema } = SETTING.smcProvenanceLabelsFeatures;
  return (await settings.get(key, schema)).enabled;
}

/**
 * What these files' own data declared about AI (migration 0211), only for those that declared it. A
 * run id that matched a run of ours makes it Tatva AI; an unmatched one is only a claim, so the file
 * is labelled by its source type. The caller has already checked the person may see the files.
 */
export async function declaredAiOf(
  db: DbHandle,
  fileIds: readonly string[],
): Promise<Map<string, DeclaredAi>> {
  if (fileIds.length === 0) return new Map();
  const rows = await db.sql<{ file_id: string; value: DeclaredAi }[]>`
    SELECT file_id,
           CASE WHEN tatva_run_matched THEN 'tatva_ai'
                WHEN digital_source_type = 'trained_algorithmic' THEN 'other_tool'
                ELSE 'other_tool_edited' END AS value
      FROM file_provenance
     WHERE file_id = ANY(${[...new Set(fileIds)]}::uuid[])
       AND (tatva_run_matched
            OR digital_source_type IN ('trained_algorithmic', 'composite_trained_algorithmic'))`;
  return new Map(rows.map((r) => [r.file_id, r.value]));
}

/**
 * The `declared_ai` key of a detail answer, or no key at all: while switched off, and for a client
 * that did not say it can read it (installed apps refuse a key they do not know).
 */
export async function declaredAiField(
  db: DbHandle,
  settings: SettingsService,
  fileId: string,
): Promise<{ declared_ai?: DeclaredAi | null }> {
  if (!clientHasFeature(CLIENT_FEATURE.declaredAi) || !(await declaredAiOn(settings))) return {};
  return { declared_ai: (await declaredAiOf(db, [fileId])).get(fileId) ?? null };
}
