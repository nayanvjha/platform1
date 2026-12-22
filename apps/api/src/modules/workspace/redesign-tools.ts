import { NEEDED_ROLES_V14 } from '@tatva/ai';
import {
  TWO_PASS_PHOTO_FLOWS,
  type ReferenceRole,
  type WorkspacePhotoFlow,
  type WorkspacePhotoPass,
  type WorkspaceSettings,
} from '@tatva/contracts';
import { ApiError } from '../../common/errors/api-error';

/**
 * AHS-P06.5 part 2: the redesign-side photo tools (style from a picture, furnish with my items,
 * soft furnishings only) and the sketch or white model base. While `features.ahs_photo_tools` is off
 * the draft loses `room_state`, `photo_tool` and `base_kind`, so a client that sends them early
 * changes nothing and installed phones that parse the project strictly never see them.
 */
export function withoutPhotoTools(settings: WorkspaceSettings): WorkspaceSettings {
  // AHS-P06.6: the guided photo flow goes the same way.
  const {
    room_state: _state,
    photo_tool: _tool,
    base_kind: _base,
    photo_flow: _flow,
    ...rest
  } = settings;
  // AI-04: the job fields belong to the photo tools too.
  return withoutJob(rest);
}

/** AI-04: the draft without the job cards' own fields (`mvx_ai_modes` off). */
export function withoutJob(settings: WorkspaceSettings): WorkspaceSettings {
  const { job: _job, keep_furniture: _keep, ...rest } = settings;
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
/** AHS-P06.6: the first compiler that states the guided photo flows. */
export const PHOTO_FLOWS_MIN_COMPILER = 15;

/**
 * Checked before the run starts (no use spent): a tool or a base kind needs compiler 14 active,
 * else 503 `AI_DISABLED` `not_set_up` (the same answer the locks give for c12), and the tool's
 * reference. With neither it does nothing, so a plain generation is unchanged.
 */
export function checkRedesignTools(
  content: Pick<WorkspaceSettings, 'photo_tool' | 'base_kind' | 'photo_flow'> & {
    references: readonly { role: ReferenceRole }[];
  },
  compilerVersion: number,
): void {
  // AHS-P06.6: a guided flow needs compiler 15 (c14 has no words for it).
  if (content.photo_flow && compilerVersion < PHOTO_FLOWS_MIN_COMPILER)
    throw new ApiError('AI_DISABLED', { reason: 'not_set_up' });
  if (!content.photo_tool && !content.base_kind) return;
  if (compilerVersion < REDESIGN_TOOLS_MIN_COMPILER)
    throw new ApiError('AI_DISABLED', { reason: 'not_set_up' });
  checkToolReferences(content.photo_tool, content.references);
}

const flowIssue = (path: string, rule: string) =>
  new ApiError('VALIDATION_FAILED', { issues: [{ path, rule }] });

/**
 * AHS-P06.6: the first pass and "Continue from this" belong to a two-pass flow only (room
 * renovation, old home renewal; the front of a house is one pass), never to the same request, and
 * never to a locked regenerate (that has its own base). 400 otherwise. With neither it does nothing.
 */
export function checkPhotoFlow(r: {
  flow: WorkspacePhotoFlow | undefined;
  pass: WorkspacePhotoPass | undefined;
  baseVersionId: string | undefined;
  locked: boolean;
}): void {
  if (!r.pass && !r.baseVersionId) return;
  const path = r.pass ? '$.photo_pass' : '$.base_version_id';
  if (!r.flow || !TWO_PASS_PHOTO_FLOWS.includes(r.flow))
    throw flowIssue(path, 'two_pass_flow_only');
  if (r.pass && r.baseVersionId) throw flowIssue('$.base_version_id', 'first_pass_has_no_base');
  if (r.locked) throw flowIssue(path, 'not_with_locks');
}

/**
 * AHS-P06.6: the design pass starts from a chosen picture only when that picture is a Tatva AI
 * version of this project (not held), made by the first pass of the same flow. Anything else is 400
 * `not_a_first_pass_picture`, so the second pass can never start from a picture the person did not
 * get from the first pass, and never on its own: it needs this request.
 */
export function flowBaseOf(
  version: { id: string; file_id: string } | null,
  made: { flow: string | null; pass: string | null } | null,
  flow: WorkspacePhotoFlow | undefined,
): { versionId: string; fileId: string } {
  if (!version || !made || made.pass !== 'clear' || !flow || made.flow !== flow)
    throw flowIssue('$.base_version_id', 'not_a_first_pass_picture');
  return { versionId: version.id, fileId: version.file_id };
}
