import {
  PlanAssistantTurnResult,
  SpatialExplainResult,
  type PlanAssistantProposal,
  type PlanDetail,
  type PlanScene,
} from '@tatva/contracts';
import { buildProposal, type PlanCommand } from '@tatva/design';
import { HONESTY_LABELS, PLAN_ASSIST } from '@/components/plans/copy';
import { api, ApiError, NetworkError } from './api';
import { planRoomsApi } from './plan-rooms';

/**
 * "Ask about this plan" asks Tatva AI on the phone too (16 Dec 2026), for an owner or editor. The
 * in-app reader still answers what it can from the plan in memory (a size, a check, Vastu); a
 * change, or a question it cannot read, goes to the web assistant's own route,
 * `POST /plans/:id/assistant/turn`. The route saves nothing. A change comes back as commands, is
 * checked again here on the plan as it is now (`buildProposal`), and is saved as a new version only
 * when the person chooses it; the server checks it once more on that save.
 */
export interface PlanChange {
  proposal: PlanAssistantProposal;
  /** The plan before and after, so it can be made and then taken back. */
  before: PlanScene;
  after: PlanScene;
  version: number;
}

export interface TatvaReply {
  text: string;
  label: string | null;
  examples: string[];
  change?: PlanChange;
  /** What was asked so far, when Tatva asked something back: sent again with the answer. */
  asked?: string;
  /** Tatva AI is waiting for the person's permission. */
  consent?: boolean;
}

const MAX_WORDS = 600;

export async function askTatva(
  detail: PlanDetail,
  words: string,
  roomId: string | null,
  /** The request Tatva's last question was about: the route keeps no conversation. */
  asked = '',
): Promise<TatvaReply> {
  const text = [asked, words.trim()].filter(Boolean).join('. ').slice(-MAX_WORDS);
  let res: PlanAssistantTurnResult;
  try {
    res = await api.request(`/plans/${encodeURIComponent(detail.id)}/assistant/turn`, {
      method: 'POST',
      body: {
        text,
        selection: roomId ? [roomId] : [],
        version: detail.current_version,
      },
      schema: PlanAssistantTurnResult,
    });
  } catch (e) {
    const why =
      e instanceof NetworkError
        ? PLAN_ASSIST.offline
        : e instanceof ApiError && e.code === 'DESIGN_VERSION_CONFLICT'
          ? PLAN_ASSIST.moved
          : PLAN_ASSIST.failed;
    return { text: why, label: null, examples: [] };
  }
  const label = res.reader === 'model' ? HONESTY_LABELS.model : HONESTY_LABELS.ruleReader;
  const base: TatvaReply = {
    text: [res.reply, res.ask?.text].filter(Boolean).join(' '),
    label,
    // Answers to tap when it asks something back; otherwise phrases the fixed reader reads.
    examples: (res.ask?.options ?? res.examples ?? []).slice(0, 4),
    consent: res.fallback_reason === 'consent_required',
  };
  if (!res.proposal) return res.ask || /\?\s*$/.test(res.reply) ? { ...base, asked: text } : base;
  const built = buildProposal(
    detail.scene,
    res.proposal.commands as unknown as PlanCommand[],
    res.proposal.summary,
  );
  if (!built.ok) return { ...base, text: PLAN_ASSIST.cannot(built.error) };
  return {
    ...base,
    change: {
      proposal: {
        ...built.proposal,
        // The server also knows the kept locks; its reason to stop stands.
        ...(res.proposal.apply_blocked ? { apply_blocked: res.proposal.apply_blocked } : {}),
      },
      before: detail.scene,
      after: built.after,
      version: detail.current_version,
    },
  };
}

/** Makes the change, or takes it back: either way a new version, never an edit of an old one. */
export async function savePlanChange(
  planId: string,
  version: number,
  scene: PlanScene,
): Promise<{ ok: true; detail: PlanDetail } | { ok: false; text: string }> {
  try {
    const detail = await planRoomsApi.save(planId, { base_version: version, scene, kind: 'save' });
    return { ok: true, detail };
  } catch (e) {
    if (e instanceof NetworkError) return { ok: false, text: PLAN_ASSIST.offline };
    if (e instanceof ApiError && e.code === 'DESIGN_VERSION_CONFLICT')
      return { ok: false, text: PLAN_ASSIST.moved };
    return { ok: false, text: PLAN_ASSIST.notSaved };
  }
}

/**
 * SI-008 on the phone: one Spatial finding in plain words. The server finds it again on the stored
 * plan; every number stays the engine's. Null when there was no answer (the reason on screen still
 * holds).
 */
export const explainFinding = (
  planId: string,
  findingId: string,
): Promise<SpatialExplainResult | null> =>
  api
    .request(`/plans/${encodeURIComponent(planId)}/spatial-explain`, {
      method: 'POST',
      body: { findingId },
      schema: SpatialExplainResult,
    })
    .catch(() => null);
