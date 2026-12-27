import {
  ConversationPlan,
  EnquiryProjectShare,
  HomeProjectDetail,
  PlanVersionDetailWithLocks,
  type BoardCard,
  type EnquiryProjectShareInput,
  type HomeRequirements,
  type PlanBrief,
  type PlanScene,
  type SpineProject,
} from '@tatva/contracts';
import { evaluateRequirements } from '@tatva/design';
import { api, ApiError } from './api';
import { boardsApi } from './boards';
import { featureState, type Features } from './features';
import { spineApi, spineOn } from './project-spine';

/**
 * P2.5 design parity (screens 083 to 087): share parts of one of the homeowner's home projects with
 * the enquiry they are writing. Behind `enquiry_project_share` (a legal gate, off everywhere until
 * the founder signs off the sharing words) and the project spine. Reads only existing routes for
 * the choices: `/me/projects`, `/home-projects/{id}` (the brief and plans) and the project's board
 * assets. The server checks every id again; these reads only decide what to offer.
 */
const enc = encodeURIComponent;

export function enquiryShareOn(f: Features): boolean {
  return featureState(f, 'enquiry_project_share') === 'on' && spineOn(f);
}

/** A concept goes with an enquiry only where room designs and sharing them are on too. */
export function enquiryConceptsOn(f: Features): boolean {
  return (
    enquiryShareOn(f) &&
    featureState(f, 'ai_redesign') === 'on' &&
    featureState(f, 'sharing') === 'on'
  );
}

/** Projects the person owns and has not archived away; only the owner can share. */
export function ownedProjects(list: SpineProject[]): SpineProject[] {
  return list.filter((p) => p.role === 'owner');
}

export interface ShareOptions {
  projectId: string;
  projectName: string;
  brief: PlanBrief | null;
  /**
   * What the owner wrote in the project's brief ("3 bedrooms", "A study") when the project holds no
   * plan brief to share: it goes into the message, in view, instead of "no brief yet".
   */
  needs: string[];
  boards: { id: string; title: string }[];
  /** Saved plans only (version 1 or later): an unsaved plan has nothing to show. */
  plans: { id: string; title: string; version: number }[];
  /**
   * HZ-09 FR-3: the owner's Tatva AI concepts on the project (each one room design version). Offered
   * only with a consultation request; empty for a plain enquiry.
   */
  concepts: {
    id: string;
    title: string;
    /** The picture, read through the project's own signed link. */
    picture?: { assetId: string; fileId: string };
  }[];
}

/**
 * What exists on the project, so the checklist offers nothing that is not there (084: "This
 * project has no brief yet."). The plans read is behind Plan Studio: when it is off (404), the
 * project simply offers no brief and no plans.
 */
export async function loadShareOptions(
  projectId: string,
  projectName: string,
  withConcepts = false,
): Promise<ShareOptions> {
  const [detail, boards, concepts] = await Promise.all([
    api
      .request(`/home-projects/${enc(projectId)}`, { schema: HomeProjectDetail, screenId: 'M-03' })
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }),
    spineApi.assets(projectId, 'kind=board&limit=60'),
    withConcepts
      ? spineApi.assets(projectId, 'kind=redesign_version&made_with_ai=true&limit=60')
      : null,
  ]);
  return {
    projectId,
    projectName: detail?.name ?? projectName,
    brief: detail?.brief ?? null,
    needs: detail && !detail.brief ? needsOf(detail.requirements) : [],
    boards: boards.data
      .filter((a) => a.kind === 'board' && a.available && a.ref_id)
      .map((a) => ({ id: a.ref_id!, title: a.title })),
    plans: (detail?.plans ?? [])
      .filter((p) => p.current_version >= 1)
      .map((p) => ({ id: p.id, title: p.title, version: p.current_version })),
    concepts: (concepts?.data ?? [])
      .filter((a) => a.kind === 'redesign_version' && a.made_with_ai && a.available && a.ref_id)
      .map((a) => ({
        id: a.ref_id!,
        title: a.title,
        ...(a.file_id ? { picture: { assetId: a.id, fileId: a.file_id } } : {}),
      })),
  };
}

/**
 * HZ-09 FR-3: what the small picture beside a tick draws. Read after the list is on screen, and a
 * picture that cannot be read leaves an icon: the ticks never wait for it.
 */
export const sharePreviews = {
  boards: async (): Promise<Map<string, BoardCard>> =>
    new Map((await boardsApi.list()).data.map((b) => [b.id, b])),
  plan: async (id: string, version: number): Promise<PlanScene> =>
    (
      await api.request(`/plans/${enc(id)}/versions/${version}`, {
        schema: PlanVersionDetailWithLocks,
        screenId: 'M-03',
      })
    ).scene,
};

/** The owner's own answers, never what Tatva assumed. */
function needsOf(req: HomeRequirements | null): string[] {
  if (!req) return [];
  return evaluateRequirements(req, null, [])
    .filter((r) => !r.assumed)
    .map((r) => r.label);
}

const NEEDS_LEAD = 'What I need: ';

/** The message with the needs line added, replaced or taken out; the person's own words are kept. */
export function withNeeds(text: string, o: ShareOptions, c: ShareChoice): string {
  const own = text
    .split('\n')
    .filter((l) => !l.startsWith(NEEDS_LEAD))
    .join('\n')
    .trimEnd();
  if (!c.needs || o.needs.length === 0) return own;
  const line = `${NEEDS_LEAD}${o.needs.join('; ')}.`;
  return own ? `${own}\n\n${line}` : line;
}

export interface ShareChoice {
  brief: boolean;
  needs: boolean;
  boardIds: string[];
  planIds: string[];
  conceptIds: string[];
}

export const emptyChoice = (): ShareChoice => ({
  brief: false,
  needs: false,
  boardIds: [],
  planIds: [],
  conceptIds: [],
});

/** Everything that exists starts ticked (083 shows all three ticked); the person unticks. */
export function defaultChoice(o: ShareOptions): ShareChoice {
  return {
    brief: o.brief !== null,
    needs: o.needs.length > 0,
    boardIds: o.boards.map((b) => b.id),
    planIds: o.plans.map((p) => p.id),
    // A concept is only ever ticked by hand.
    conceptIds: [],
  };
}

export function choiceCount(c: ShareChoice): number {
  return (
    (c.brief ? 1 : 0) +
    (c.needs ? 1 : 0) +
    c.boardIds.length +
    c.planIds.length +
    c.conceptIds.length
  );
}

/** The concepts ticked and still offered. */
export const conceptBody = (o: ShareOptions, c: ShareChoice): string[] =>
  o.concepts.filter((x) => c.conceptIds.includes(x.id)).map((x) => x.id);

/** Only what is ticked and still offered; never an id the options do not hold. */
export function shareBody(o: ShareOptions, c: ShareChoice): EnquiryProjectShareInput {
  return {
    project_id: o.projectId,
    brief: c.brief && o.brief !== null,
    board_ids: o.boards.filter((b) => c.boardIds.includes(b.id)).map((b) => b.id),
    plan_ids: o.plans.filter((p) => c.planIds.includes(p.id)).map((p) => p.id),
  };
}

/** The "{name} will see" lines (083 to 085), in the order the server stores them. */
export function willSeeLines(o: ShareOptions, c: ShareChoice): string[] {
  const body = shareBody(o, c);
  return [
    ...(body.brief ? [`Brief, ${o.projectName}`] : []),
    ...(c.needs ? ['What you need, in your message'] : []),
    ...o.boards.filter((b) => body.board_ids.includes(b.id)).map((b) => `Board, ${b.title}`),
    ...o.plans
      .filter((p) => body.plan_ids.includes(p.id))
      .map((p) => `Plan version ${p.version}, ${p.title}`),
    ...o.concepts
      .filter((x) => c.conceptIds.includes(x.id))
      .map((x) => `Tatva AI concept, ${x.title}`),
  ];
}

/** The chosen project's one-line summary (085: "Brief, 1 board, plan version 7"). */
export function choiceSummary(o: ShareOptions, c: ShareChoice): string {
  const body = shareBody(o, c);
  const parts: string[] = [];
  if (body.brief) parts.push('Brief');
  if (c.needs) parts.push('What you need');
  if (body.board_ids.length)
    parts.push(`${body.board_ids.length} ${body.board_ids.length === 1 ? 'board' : 'boards'}`);
  for (const p of o.plans.filter((x) => body.plan_ids.includes(x.id)))
    parts.push(`plan version ${p.version}`);
  const concepts = conceptBody(o, c).length;
  if (concepts) parts.push(`${concepts} Tatva AI ${concepts === 1 ? 'concept' : 'concepts'}`);
  return parts.join(', ');
}

export const enquiryShareApi = {
  projects: () => spineApi.projects(),
  /** 087: what was shared with this conversation; 404 for anyone else or with the switch off. */
  read: (conversationId: string, shareId: string) =>
    api.request(`/conversations/${enc(conversationId)}/project-shares/${enc(shareId)}`, {
      schema: EnquiryProjectShare,
      screenId: 'M-02',
    }),
  /** DS-061: the current version of a plan sent into this conversation, to look at only. */
  plan: (conversationId: string, planId: string) =>
    api.request(`/plans/by-conversation/${enc(conversationId)}/${enc(planId)}`, {
      schema: ConversationPlan,
      screenId: 'M-02',
    }),
};
