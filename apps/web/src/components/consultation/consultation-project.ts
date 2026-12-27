import {
  consultationPrefill,
  type ConsultationCreate,
  type ErrorCode,
  type ProjectContext,
  type RoomType,
} from '@tatva/contracts';
import type { FormDraft } from './consultation-draft';
import { CONSULT_COPY } from './consultation-copy';

/** HZ-09 FR-2, FR-3 (web): the pure rules behind the project part of the request. */
export interface ShareOptions {
  brief: boolean;
  boards: { id: string; title: string }[];
  plans: { id: string; title: string; version: number }[];
  /** The owner's Tatva AI versions of a room design on this project. */
  /** `picture`: the project's own signed read of it. */
  concepts: { id: string; title: string; picture?: string }[];
}
export interface Ticks {
  brief: boolean;
  boards: string[];
  plans: string[];
  concepts: string[];
}
export const NO_TICKS: Ticks = { brief: false, boards: [], plans: [], concepts: [] };

export type ProjectBody = Pick<
  ConsultationCreate,
  'home_project_id' | 'update_project' | 'project_share' | 'concept_version_ids'
>;
export const NO_PROJECT: ProjectBody = {};

/** Only what is ticked and really offered; the project changes only with its own tick. */
export function projectBody(
  projectId: string,
  update: boolean,
  options: ShareOptions | null,
  ticks: Ticks,
): ProjectBody {
  const offered = (list: { id: string }[], ids: string[]) =>
    list.filter((x) => ids.includes(x.id)).map((x) => x.id);
  const brief = Boolean(options?.brief && ticks.brief);
  const boards = offered(options?.boards ?? [], ticks.boards);
  const plans = offered(options?.plans ?? [], ticks.plans);
  const concepts = offered(options?.concepts ?? [], ticks.concepts);
  return {
    home_project_id: projectId,
    ...(update ? { update_project: true } : {}),
    ...(brief || boards.length || plans.length
      ? { project_share: { project_id: projectId, brief, board_ids: boards, plan_ids: plans } }
      : {}),
    ...(concepts.length ? { concept_version_ids: concepts } : {}),
  };
}

/** The answers a project can fill, as the form holds them (the phone's rule). */
export type PrefillField = 'room' | 'area' | 'band' | 'timeline' | 'locality' | 'pincode';
export type FormPrefill = Partial<Pick<FormDraft, PrefillField>>;
export function formPrefill(context: ProjectContext | null, room: RoomType | ''): FormPrefill {
  if (!context) return {};
  const p = consultationPrefill(context, room || null);
  return {
    ...(p.room_type ? { room: p.room_type } : {}),
    ...(p.area_sqft ? { area: String(p.area_sqft) } : {}),
    ...(p.budget_band ? { band: p.budget_band } : {}),
    ...(p.timeline ? { timeline: p.timeline } : {}),
    ...(p.locality_id ? { locality: p.locality_id } : {}),
    ...(p.pincode ? { pincode: p.pincode } : {}),
  };
}

const PROJECT_WORDS: Partial<Record<ErrorCode, string>> = {
  AI_OUTPUT_UNDER_REVIEW: CONSULT_COPY.conceptChecking,
  PROJECT_ARCHIVED: CONSULT_COPY.archived,
};

/**
 * The words for a refusal about the project part, or null when the refusal is about something else.
 * A 404 with a project may be the project (removed, or no longer the member's), so it says so.
 */
export function projectRefusal(
  r: { status: number; code: string; details: Record<string, unknown> },
  project: ProjectBody,
): string | null {
  const words = PROJECT_WORDS[r.code as ErrorCode];
  if (words) return words;
  if (r.code === 'VALIDATION_FAILED' && JSON.stringify(r.details).includes('not_on_project'))
    return CONSULT_COPY.notOnProject;
  return r.status === 404 && project.home_project_id ? CONSULT_COPY.projectGone : null;
}
