import {
  outputLevel,
  outputLevelHint,
  unscaledNote,
  type OutputLevelResult,
  type PlanScene,
} from '@tatva/contracts';
import { scaleKnown } from '@tatva/design';
import type { Sql } from 'postgres';

/**
 * W1.01: the output level of one saved plan version, from its status and whether a professional's
 * approval of that exact version is recorded (W0.04 `approvals`, not superseded). Printed on the
 * sheets and stored on the export row at issue time.
 */
export async function planVersionLevel(
  sql: Sql,
  planId: string,
  version: number,
  status: string | null,
  scene: PlanScene,
): Promise<OutputLevelResult> {
  const [row] = await sql<{ ok: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM approvals a
       WHERE a.subject_kind = 'plan_version' AND a.subject_id = ${planId}
         AND a.subject_version = ${version} AND a.approver_role = 'professional'
         AND a.decision = 'approved'
         AND NOT EXISTS (SELECT 1 FROM approvals b WHERE b.supersedes_id = a.id)
    ) AS ok`;
  return outputLevel({
    planStatus: status,
    hasApproval: row?.ok === true,
    scaleKnown: scaleKnown(scene),
  });
}

/** PS-05 (FR-8): the one line under the level words; above level 2 it also says "not measured". */
export function planHint(
  level: OutputLevelResult,
  scene: PlanScene,
  status: string | null,
): string {
  const note = unscaledNote(level, scaleKnown(scene));
  const hint = outputLevelHint(level, status);
  return note ? `${note}. ${hint}` : hint;
}
