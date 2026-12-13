import { NEEDED_ROLES_V14 } from '@tatva/ai';
import type { ReferenceRole, WorkspaceSettings } from '@tatva/contracts';
import { ApiError } from '../../common/errors/api-error';

/**
 * AHS-P06.5 part 2: the redesign-side photo tools (style from a picture, furnish with my items,
 * soft furnishings only) and the sketch or white model base. While `features.ahs_photo_tools` is off
 * the draft loses `room_state`, `photo_tool` and `base_kind`, so a client that sends them early
 * changes nothing and installed phones that parse the project strictly never see them.
 */
export function withoutPhotoTools(settings: WorkspaceSettings): WorkspaceSettings {
  const { room_state: _state, photo_tool: _tool, base_kind: _base, ...rest } = settings;
  return rest;
}

/**
 * A redesign tool that needs a reference picture runs only with a ready one of that role (style from
 * a picture: a style picture; furnish with my items: a furniture picture), else 400
 * `reference_needed`. The references are the project's stored, read and unrefused rows
 * (`forGeneration`), never a client's list, so a Drive-library or rights-blocked picture can never
 * be attached through a tool.
 */
export function checkToolReferences(
  tool: WorkspaceSettings['photo_tool'],
  references: readonly { role: ReferenceRole }[],
): void {
  if (!tool) return;
  const needed = NEEDED_ROLES_V14[tool];
  if (needed.length === 0 || references.some((r) => needed.includes(r.role))) return;
  throw new ApiError('VALIDATION_FAILED', {
    issues: [{ path: '$.settings.references', rule: 'reference_needed', role: needed[0] }],
  });
}

/** The first compiler that states the redesign tool and the base kind. */
export const REDESIGN_TOOLS_MIN_COMPILER = 14;

/**
 * Checked before the run starts (no use spent): a tool or a base kind needs compiler 14 active,
 * else 503 `AI_DISABLED` `not_set_up` (the same answer the locks give for c12), and the tool's
 * reference. With neither it does nothing, so a plain generation is unchanged.
 */
export function checkRedesignTools(
  content: Pick<WorkspaceSettings, 'photo_tool' | 'base_kind'> & {
    references: readonly { role: ReferenceRole }[];
  },
  compilerVersion: number,
): void {
  if (!content.photo_tool && !content.base_kind) return;
  if (compilerVersion < REDESIGN_TOOLS_MIN_COMPILER)
    throw new ApiError('AI_DISABLED', { reason: 'not_set_up' });
  checkToolReferences(content.photo_tool, content.references);
}
