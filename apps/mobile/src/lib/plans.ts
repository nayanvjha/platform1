import {
  HomeProjectList,
  PlanDetail,
  PlanExport,
  PlanExportList,
  PlanList,
  PlanRoomLinkList,
  SpatialIndex,
  type PlanFinding,
  type PlanScene,
} from '@tatva/contracts';
import { useCallback, useRef, useState } from 'react';
import { z } from 'zod';
import { track } from './analytics';
import { api } from './api';
import { featureOn, featureState, useFeatures, useFeaturesLoaded, type Features } from './features';
import {
  answerPlanQuestion,
  type PhoneAnswer,
  type PhoneQuestionContext,
} from './plan-conversation';
import type { TatvaReply } from './plan-assistant';
import { planUnits } from './plan-view-model';

/**
 * BF-151 / DS-041 (D-BF-1512, D-BF-1517, REVIEW): the phone app's home plan reads. Every
 * call here is a GET (the test fails on any other method); the writes live in `plan-rooms.ts` and
 * the assistant's turn in `plan-assistant.ts`, for an owner or editor only. The plan is held in memory
 * for this session only, so the last opened plan can be shown offline; nothing is written to the
 * device (DS-041 item 13).
 */

const enc = encodeURIComponent;

/** `GET /plans/:id` accepts any detail the server sends; a scene this build cannot read is told
 * apart from a broken answer, so the screen can say "Update the app" (DS-041 section 3). */
const DetailLoose = z.object({ ...PlanDetail.shape, scene: z.unknown() }).passthrough();

export class PlanTooNewError extends Error {
  constructor() {
    super('plan scene is newer than this build');
  }
}

export const plansApi = {
  projects: () =>
    api.request('/home-projects?archived=false&limit=50', { schema: HomeProjectList }),
  list: () => api.request('/plans', { schema: PlanList }),
  get: async (id: string): Promise<PlanDetail> => {
    const raw = await api.request(`/plans/${enc(id)}`, { schema: DetailLoose });
    const parsed = PlanDetail.safeParse(raw);
    if (!parsed.success) throw new PlanTooNewError();
    return parsed.data;
  },
  roomLinks: (id: string) =>
    api.request(`/plans/${enc(id)}/room-links`, { schema: PlanRoomLinkList }),
  // PS-04 (AC-9): the drawing files made from the plan that are still kept, and one with its link.
  files: (id: string) => api.request(`/plans/${enc(id)}/exports`, { schema: PlanExportList }),
  file: (id: string, fileId: string) =>
    api.request(`/plans/${enc(id)}/exports/${enc(fileId)}`, { schema: PlanExport }),
  // SI-002: the server-computed Spatial Intelligence index (with the project's city). 404 when the
  // feature is off; the caller gates on `spatial_index` before fetching.
  spatialIndex: (id: string) =>
    api.request(`/plans/${enc(id)}/spatial-index`, { schema: SpatialIndex }),
};

/** The phone viewer's switch (`plan_app_viewer`, which requires `plan_generation`). Null until the
 * features answer; a failure keeps it off. */
export function usePlanViewerEnabled(): boolean | null {
  const features = useFeatures();
  const loaded = useFeaturesLoaded();
  return loaded ? featureOn(features, 'plan_app_viewer') : null;
}

/**
 * AHS-P08.2 (D-AHS-17): whether this phone may edit a plan, from the `phone_plan_edit` switch
 * (which requires `plan_app_viewer`). Only a plain `on` counts: an API that does not know the switch
 * yet, or any other state, reads off.
 */
export function phonePlanEditOn(features: Features): boolean {
  return featureState(features, 'phone_plan_edit') === 'on';
}

/**
 * AHS-P08.2 (D-AHS-17): plan editing on the phone, failing closed. False before the first answer
 * from `GET /app/features` and when that answer cannot be read; read again on every return to the
 * foreground, so staff can turn editing off with no store release. A later failed read keeps the
 * last answer (`features.ts`). A route gate that must wait instead of redirecting before the first
 * answer also reads `useFeaturesLoaded()`.
 */
export function usePhonePlanEdit(): boolean {
  const features = useFeatures();
  const loaded = useFeaturesLoaded();
  return loaded && phonePlanEditOn(features);
}

// In memory only, for this session (DS-041 item 13): never written to device storage.
const memory = new Map<string, PlanDetail>();

export function rememberPlan(plan: PlanDetail): void {
  memory.set(plan.id, plan);
}

export function rememberedPlan(id: string): PlanDetail | null {
  return memory.get(id) ?? null;
}

/** Test hook. */
export function forgetPlans(): void {
  memory.clear();
}

export interface ConversationMessage {
  id: number;
  from: 'you' | 'tatva';
  text: string;
  answer?: PhoneAnswer;
  /** An answer from the plan assistant (owner or editor), or the wait for one. */
  reply?: TatvaReply;
  waiting?: boolean;
  /** What became of `reply.change`: the version it was saved as, or that it was left or undone. */
  outcome?: { kind: 'made' | 'undone' | 'dropped'; version: number };
  /** Why making or undoing the change did not work. */
  problem?: string;
}

/** What the in-app reader cannot answer, and the plan assistant can. */
const FOR_ASSISTANT: readonly PhoneAnswer['kind'][] = ['change_on_laptop', 'not_understood'];

/**
 * BF-151 section 9: the sheet's conversation. Tatva's rule-based reader answers in the app from the
 * plan in memory. With `assistant` (an owner or editor), a change, or words the reader does not
 * understand, goes to it. Sends one analytics event per question with the answer kind only, never
 * the words.
 */
export function usePlanConversation(
  planId: string,
  plan: PlanScene,
  findings: readonly PlanFinding[],
  selectedRoomId: string | null = null,
  assistant?: (words: string, roomId: string | null, asked?: string) => Promise<TatvaReply>,
) {
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const scaleGate = featureOn(useFeatures(), 'mvx_plan_scale_gate');
  const next = useRef(1);
  const update = useCallback(
    (id: number, patch: Partial<ConversationMessage>) =>
      setMessages((m) => m.map((x) => (x.id === id ? { ...x, ...patch } : x))),
    [],
  );
  const ask = useCallback(
    (text: string) => {
      const ctx: PhoneQuestionContext = {
        plan,
        findings,
        units: planUnits(plan),
        selectedRoomId,
        scaleGate,
      };
      const a = answerPlanQuestion(text, ctx);
      // An answer to the assistant's own question ("the west side") belongs to it, whatever it says.
      const asked = messages[messages.length - 1]?.reply?.asked;
      const handOver = assistant && (asked !== undefined || FOR_ASSISTANT.includes(a.kind));
      const you = next.current++;
      const tatva = next.current++;
      setMessages((m) => [
        ...m,
        { id: you, from: 'you', text: text.trim() },
        handOver
          ? { id: tatva, from: 'tatva', text: '', waiting: true }
          : { id: tatva, from: 'tatva', text: a.text, answer: a },
      ]);
      track('plan_app_question_asked', { plan_id: planId, answer: a.kind });
      if (handOver)
        void assistant(text, selectedRoomId, asked).then((reply) =>
          update(tatva, { text: reply.text, reply, waiting: false }),
        );
      return a;
    },
    [planId, plan, findings, selectedRoomId, scaleGate, assistant, update, messages],
  );
  return { messages, ask, update };
}
