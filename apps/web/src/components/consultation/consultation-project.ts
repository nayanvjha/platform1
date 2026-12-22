import type { ConsultationCreate } from '@tatva/contracts';

/** HZ-09 FR-2, FR-3 (web): the pure rules behind the project part of the request. */
export interface ShareOptions {
  brief: boolean;
  boards: { id: string; title: string }[];
  plans: { id: string; title: string }[];
  /** The owner's Tatva AI versions of a room design on this project. */
  concepts: { id: string; title: string }[];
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
