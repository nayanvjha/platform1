import {
  CreateRoomLinkResult,
  PlanDetail,
  PlanLockList,
  PlanShareCreated,
  PlanShareList,
  type HomeProjectPlan,
  type Lock,
  type PlanScene,
  type PlanShareExpiry,
  type RoomType,
  type SavePlan,
} from '@tatva/contracts';
import {
  applyPlanCommand,
  applyPlanCommands,
  PlanCommandError,
  roomOpCommands,
  type SimpleUnits,
} from '@tatva/design';
import { api, ApiError } from './api';
import { NoContent } from './auth';
import { publicUrl } from './share';

/**
 * Design parity P2.9 (screens 004, 005, 008 to 010, 014): the home project hub's Rooms views.
 *
 * Tracker decision 6: these are views onto the existing plan engine, not a second rooms model.
 * The rooms are the current plan's `PlanScene.rooms`; adding one runs the engine's own guided
 * "add a room" flow (`roomOpCommands` with the `add_room` tool, BF-071: placement, checks and
 * locks) and saves the result as a new plan version through the existing `PUT /plans/:id`.
 *
 * Tracker decision 3 (founder, 12 Dec 2026) brings plan editing onto the phone. It supersedes the
 * phone viewer's read-only rule (BF-151 / DS-041, D-BF-1512 and D-BF-1517), so the viewer's own
 * files (`lib/plans.ts` and the plan screens) stay read-only and every write lives here instead.
 */

const enc = encodeURIComponent;
const SCREEN = 'EC-J-06';

export const planRoomsApi = {
  /** The plan's kept locks (Scenario 2 W1.07), so placement never picks a spot that breaks one. */
  locks: (planId: string) =>
    api.request(`/plans/${enc(planId)}/locks`, { schema: PlanLockList, screenId: SCREEN }),
  /** A new plan version; 409 `DESIGN_VERSION_CONFLICT` when someone saved in between. */
  save: (planId: string, body: SavePlan) =>
    api.request(`/plans/${enc(planId)}`, {
      method: 'PUT',
      body,
      schema: PlanDetail,
      screenId: SCREEN,
    }),
  /**
   * DS-037: the plan's room as a design of its own, made from the plan's sizes. The design's id; a
   * room that already has one gives that one back.
   */
  designRoom: async (planId: string, roomId: string): Promise<string> => {
    try {
      const made = await api.request(`/plans/${enc(planId)}/rooms/${enc(roomId)}/design-project`, {
        method: 'POST',
        schema: CreateRoomLinkResult,
        screenId: SCREEN,
      });
      return made.design_project_id;
    } catch (e) {
      const linked = e instanceof ApiError && e.code === 'ROOM_ALREADY_LINKED';
      if (linked && typeof e.details.design_project_id === 'string')
        return e.details.design_project_id;
      throw e;
    }
  },
  /** BF-140 / DS-059: the owner's live view-only links (never a token). */
  shares: (planId: string) =>
    api.request(`/plans/${enc(planId)}/shares`, { schema: PlanShareList, screenId: SCREEN }),
  /** 201 with the token, once. */
  createShare: (planId: string, expiry: PlanShareExpiry) =>
    api.request(`/plans/${enc(planId)}/shares`, {
      method: 'POST',
      body: { expiry },
      schema: PlanShareCreated,
      screenId: SCREEN,
    }),
  stopShare: (planId: string, shareId: string) =>
    api.request(`/plans/${enc(planId)}/shares/${enc(shareId)}`, {
      method: 'DELETE',
      schema: NoContent,
      screenId: SCREEN,
    }),
};

/**
 * The plan the Rooms views read: the project's most recently updated plan, ties broken by id, the
 * same rule the Project Brain and the requirement list use (`requirements.service.ts`), so the
 * Brain's rooms and the Rooms list always name the same plan.
 */
export function currentPlanId(plans: readonly HomeProjectPlan[]): string | null {
  const sorted = [...plans].sort(
    (a, b) => b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id),
  );
  return sorted[0]?.id ?? null;
}

/** The public web page a view-only plan link opens (the web's `shareUrl`), or null with no origin. */
export function planShareUrl(token: string): string | null {
  return publicUrl(`/studio/plan/shared/${enc(token)}`);
}

export interface AddRoomInput {
  /** The person's name for the room; empty keeps the engine's name ("Bedroom 3"). */
  name: string;
  type: RoomType;
  /** The room the new one goes next to (the engine places it, never a coordinate). */
  nearRoomId: string;
  /** Both or neither, in `units` (millimetres for a metric plan, feet otherwise). */
  width: number | null;
  depth: number | null;
  units: SimpleUnits;
}

export type AddRoomResult =
  { ok: true; scene: PlanScene; roomId: string; summary: string } | { ok: false; detail: string };

/**
 * The scene with the room added, or the engine's plain reason it cannot be. Sizes the person typed
 * are passed as stated lengths quoted from the words built here, so the engine marks them as the
 * person's ("You said"); left empty, the engine uses its room table and marks them as Tatva's
 * guess. Pure.
 */
export function addRoomToScene(
  plan: PlanScene,
  input: AddRoomInput,
  locks: readonly Lock[] = [],
): AddRoomResult {
  const unit = input.units === 'metric' ? 'mm' : 'ft';
  const quote = (n: number) => `${n} ${unit}`;
  const sized = input.width !== null && input.depth !== null;
  const said = sized ? `${quote(input.width!)} by ${quote(input.depth!)}` : 'Add a room';
  const result = roomOpCommands(
    {
      name: 'add_room',
      args: {
        type: input.type,
        near: { id: input.nearRoomId },
        ...(sized
          ? {
              size: {
                width: { value: input.width!, unit, quote: quote(input.width!) },
                depth: { value: input.depth!, unit, quote: quote(input.depth!) },
              },
            }
          : {}),
      },
    },
    plan,
    said,
    { locks },
  );
  if (!result.ok) return { ok: false, detail: result.question?.text ?? result.detail };
  try {
    let next = applyPlanCommands(plan, result.commands);
    const added = next.rooms.find((r) => !plan.rooms.some((x) => x.id === r.id));
    if (!added) return { ok: false, detail: result.summary };
    const name = input.name.trim().slice(0, 40);
    if (name && name !== added.name)
      next = applyPlanCommand(next, { type: 'update_room', id: added.id, name });
    return { ok: true, scene: next, roomId: added.id, summary: result.summary };
  } catch (e) {
    if (e instanceof PlanCommandError) return { ok: false, detail: e.message };
    throw e;
  }
}
