import { buildDesignReport } from '@tatva/ai';
import {
  CONCEPT_SETTINGS_MAX,
  EDIT_DID,
  EditKind,
  GenerationSpec,
  conceptSettings,
  editSurfaces,
  styleSpec,
  type AiSelectionFacts,
} from '@tatva/contracts';
import type { Sql } from 'postgres';

/** What is known about how a picture was made. The caller has already decided who may read it. */
export type ConceptFacts = Pick<AiSelectionFacts, 'style' | 'settings' | 'changed'>;

/** `AiSelectionFacts.changed` holds this many lines; the rest are in Design details. */
const CHANGED_MAX = 5;

interface Step {
  root: string;
  kind: string;
  concept_label: string | null;
  variant_index: number | null;
  checks: unknown;
  params: unknown;
  spec: unknown;
  compiler_version: string | null;
  style_name: string | null;
  edit_kind: string | null;
}

const json = (v: unknown): unknown => {
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v) as unknown;
  } catch {
    return null;
  }
};

/**
 * AI-12 FR-3 and FR-4: the style, the chosen settings and what was changed, for each version. Read
 * from what each run stored; no Tatva AI call. A picture made from an earlier one (an edit, another
 * look, a copy) takes the style and the settings of the nearest one that has them, and says only its
 * own change. The member's typed words are never in the answer.
 */
export async function conceptFacts(
  sql: Sql,
  versionIds: readonly string[],
): Promise<Map<string, ConceptFacts>> {
  const out = new Map<string, ConceptFacts>();
  if (versionIds.length === 0) return out;
  const steps = await sql<Step[]>`
    WITH RECURSIVE chain AS (
      SELECT v.id AS root, v.id, v.run_id, v.source_version_id, 1 AS step
        FROM redesign_versions v WHERE v.id = ANY(${[...versionIds]}::uuid[])
      UNION ALL
      SELECT c.root, v.id, v.run_id, v.source_version_id, c.step + 1
        FROM chain c
        LEFT JOIN room_redesigns made ON made.run_id = c.run_id
        JOIN redesign_versions v
          ON v.id = COALESCE((made.request->>'variations_of')::uuid, c.source_version_id)
       WHERE c.step < 10
    )
    SELECT c.root, v.kind, o.concept_label, o.variant_index, o.checks, r.params, s.spec,
           s.compiler_version, st.name AS style_name, e.kind AS edit_kind
      FROM chain c
      JOIN redesign_versions v ON v.id = c.id
      LEFT JOIN ai_runs r ON r.id = v.run_id
      LEFT JOIN workspace_specs s ON s.id = COALESCE(v.spec_id, r.spec_id)
      LEFT JOIN room_redesigns made ON made.run_id = v.run_id
      LEFT JOIN styles st ON st.id::text = made.request->>'style_id'
      LEFT JOIN LATERAL (
        SELECT x.concept_label, x.variant_index, x.checks FROM ai_run_outputs x
         WHERE x.run_id = v.run_id AND x.file_id = v.file_id LIMIT 1) o ON true
      LEFT JOIN LATERAL (
        SELECT w.kind FROM workspace_edits w
         WHERE w.id = v.edit_id OR (v.edit_id IS NULL AND w.result_version_id = v.id)
         LIMIT 1) e ON true
     ORDER BY c.root, c.step`;
  for (const id of versionIds) {
    const mine = steps.filter((s) => s.root === id);
    if (mine.length > 0) out.set(id, factsOf(mine));
  }
  return out;
}

/** `steps`: the picture itself first, then what it was made from. */
function factsOf(steps: Step[]): ConceptFacts {
  let style: string | null = null;
  let settings: string[] | null = null;
  for (const s of steps) {
    const spec = specOf(s);
    style ??= styleOf(s, spec);
    if (spec) settings ??= conceptSettings(spec).slice(0, CONCEPT_SETTINGS_MAX);
  }
  // A copy is the picture it was copied from.
  const own = steps.find((s) => s.kind !== 'copy') ?? steps[0]!;
  return { style, settings: settings ?? [], changed: changedBy(own).slice(0, CHANGED_MAX) };
}

function specOf(s: Step): GenerationSpec | null {
  const parsed = GenerationSpec.safeParse(json(s.spec));
  return parsed.success ? parsed.data : null;
}

function directionOf(s: Step, spec: GenerationSpec) {
  const index = Number(s.variant_index) || 0;
  return spec.directions.find((d) => d.index === index + 1) ?? spec.directions[index];
}

function styleOf(s: Step, spec: GenerationSpec | null): string | null {
  const slug = spec ? (directionOf(s, spec)?.style_slug ?? spec.style_slug) : null;
  return (slug ? styleSpec(slug)?.display_name : null) ?? s.style_name;
}

function changedBy(s: Step): string[] {
  if (s.edit_kind) {
    const surfaces = editSurfaces(json(s.params), json(s.checks));
    if (surfaces) return surfaces.changes;
    const kind = EditKind.safeParse(s.edit_kind);
    return kind.success ? [EDIT_DID[kind.data]] : [];
  }
  const spec = specOf(s);
  if (!spec) return [];
  const params = (json(s.params) ?? {}) as { keep_list?: unknown; locks?: unknown };
  return buildDesignReport({
    outputId: '',
    conceptLabel: s.concept_label,
    spec,
    index: Number(s.variant_index) || 0,
    style: styleSpec(directionOf(s, spec)?.style_slug ?? spec.style_slug ?? null),
    reading: null,
    keepList: Array.isArray(params.keep_list) ? (params.keep_list as string[]) : [],
    locks: Array.isArray(params.locks) ? (params.locks as string[]) : [],
    compilerVersion: Number(s.compiler_version) || null,
  }).changes.map((c) => c.text);
}
