import { VERSION_SUMMARY_MAX, type RedesignVersion } from '@tatva/contracts';
import type { Sql } from 'postgres';

/**
 * G-12 gap: the history line of each workspace version. Built from what is already stored, never
 * invented: the member's words (a region edit's `workspace_edits.instruction`, else the spec's
 * `prompt_text`, else the run's `params.instruction` for the G-11 tools) and the model of the run
 * that made it (`ai_runs.model_id`, `provider`). An original photo and a copy get neither.
 */

/** Whitespace collapsed; cut at a word near `max` characters with an ellipsis; null when empty. */
export function summariseInstruction(text: unknown, max = VERSION_SUMMARY_MAX): string | null {
  if (typeof text !== 'string') return null;
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length === 0) return null;
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(' ');
  // Cut at the last word break when it keeps most of the line; a long single word is cut as is.
  const head = (space >= max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s.,;:!?-]+$/, '');
  return `${head}…`;
}

export interface VersionMeta {
  instruction_summary: string | null;
  model: { provider: string | null; model_id: string } | null;
}

interface MetaRow {
  id: string;
  kind: string;
  made_with_ai: boolean;
  provider: string | null;
  model_id: string | null;
  edit_instruction: string | null;
  prompt_text: string | null;
  run_instruction: string | null;
}

/** One query for every version of `projectId` (the caller has checked the owner). */
export async function versionMeta(sql: Sql, projectId: string): Promise<Map<string, VersionMeta>> {
  const rows = await sql<MetaRow[]>`
    SELECT v.id, v.kind, v.made_with_ai, r.provider, r.model_id,
           (SELECT e.instruction FROM workspace_edits e
             WHERE e.project_id = v.project_id
               AND (e.id = v.edit_id OR (v.edit_id IS NULL AND e.result_version_id = v.id))
             ORDER BY (e.id = v.edit_id) DESC NULLS LAST LIMIT 1) AS edit_instruction,
           s.spec ->> 'prompt_text' AS prompt_text,
           r.params ->> 'instruction' AS run_instruction
      FROM redesign_versions v
      LEFT JOIN ai_runs r ON r.id = v.run_id
      LEFT JOIN workspace_specs s ON s.id = coalesce(v.spec_id, r.spec_id)
     WHERE v.project_id = ${projectId}`;
  const out = new Map<string, VersionMeta>();
  for (const r of rows) {
    if (r.kind === 'original' || r.kind === 'copy') {
      out.set(r.id, { instruction_summary: null, model: null });
      continue;
    }
    const words =
      summariseInstruction(r.edit_instruction) ??
      summariseInstruction(r.prompt_text) ??
      summariseInstruction(r.run_instruction);
    out.set(r.id, {
      instruction_summary: words,
      model:
        r.made_with_ai && r.model_id
          ? {
              provider: r.provider ? r.provider.slice(0, 80) : null,
              model_id: r.model_id.slice(0, 160),
            }
          : null,
    });
  }
  return out;
}

/** The timeline items with their history line (a version the query did not see is unchanged). */
export function withMeta(
  versions: readonly RedesignVersion[],
  meta: Map<string, VersionMeta>,
): RedesignVersion[] {
  return versions.map((v) => {
    const m = meta.get(v.id);
    return m ? { ...v, instruction_summary: m.instruction_summary, model: m.model } : v;
  });
}

// ---- AHS-P06.4: where a picture came from, and whether that plan has moved on ----------------------

export interface VersionSource {
  source: { plan_id: string; plan_version: number } | null;
  stale: boolean;
}

/** A source row: the output's `checks.source` and the plan's current version when the caller can read it. */
export interface SourceRow {
  id: string;
  source: unknown;
  current_version: number | null;
}

/**
 * The stale rule (doc 26 section 2, version half): a picture is out of date when the plan it was
 * made from has a newer saved version. Plan versions never change once saved, so every spec hash
 * change arrives as a new version; the finer per-piece rule (a newer version that left the pieces
 * in view alone) is AHS-P07.3's `pictureStaleness`. A plan the caller cannot read (deleted, or the
 * membership ended) gives no source at all, so nothing about it leaks.
 */
export function sourceOf(row: SourceRow): VersionSource {
  const raw = row.source as { plan_id?: unknown; plan_version?: unknown } | null;
  if (
    !raw ||
    typeof raw !== 'object' ||
    typeof raw.plan_id !== 'string' ||
    typeof raw.plan_version !== 'number' ||
    !Number.isInteger(raw.plan_version) ||
    raw.plan_version < 1 ||
    row.current_version === null
  )
    return { source: null, stale: false };
  return {
    source: { plan_id: raw.plan_id, plan_version: raw.plan_version },
    stale: Number(row.current_version) > raw.plan_version,
  };
}

/**
 * One query for every version of `projectId` (the caller has checked the owner): the `checks.source`
 * of the output that made each version, and the current version of that plan when `userId` can
 * still read it (the plan-access rule: owner, active plan member, or owner or active member of the
 * plan's home project).
 */
export async function versionSources(
  sql: Sql,
  projectId: string,
  userId: string,
): Promise<Map<string, VersionSource>> {
  const rows = await sql<SourceRow[]>`
    SELECT v.id, o.checks -> 'source' AS source,
           (SELECT p.current_version FROM home_plans p
              LEFT JOIN home_projects hp ON hp.id = p.project_id AND hp.deleted_at IS NULL
              LEFT JOIN plan_members m
                ON m.plan_id = p.id AND m.user_id = ${userId} AND m.status = 'active'
              LEFT JOIN project_members pm
                ON pm.project_id = hp.id AND pm.user_id = ${userId} AND pm.status = 'active'
             WHERE p.id::text = o.checks -> 'source' ->> 'plan_id' AND p.deleted_at IS NULL
               AND (p.owner_user_id = ${userId} OR m.id IS NOT NULL OR pm.id IS NOT NULL
                    OR hp.owner_user_id = ${userId})
             LIMIT 1) AS current_version
      FROM redesign_versions v
      JOIN ai_run_outputs o ON o.run_id = v.run_id AND o.file_id = v.file_id
     WHERE v.project_id = ${projectId} AND o.checks ? 'source'`;
  const out = new Map<string, VersionSource>();
  for (const r of rows) out.set(r.id, sourceOf(r));
  return out;
}

/** The timeline items with `source` and `stale` (every item gets both while the switch is on). */
export function withSource(
  versions: readonly RedesignVersion[],
  sources: Map<string, VersionSource>,
): RedesignVersion[] {
  return versions.map((v) => ({ ...v, ...(sources.get(v.id) ?? { source: null, stale: false }) }));
}
