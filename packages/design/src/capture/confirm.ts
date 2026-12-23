/**
 * SI-003: the confirm-geometry gate. An unconfirmed uploaded plan has no reliable measurement, so
 * nothing is scored until the user confirms it (D-SI-05). This reads a scene and the capture
 * session's confirmation flags and says what still blocks scoring, and whether the scene is
 * confirmed enough for the SI-002 index to run. Pure and deterministic.
 *
 * A plan built in Plan Studio is user-authored, so it is already confirmed (`confirmedStudioPlan`).
 * An uploaded plan starts from the deterministic wall finder (provenance `extracted`) and is
 * confirmed step by step: set the scale, confirm the room boundaries, set north and the entrance,
 * confirm the room types, and (optionally) place doors and windows.
 */

import { isUnscaled } from '../plan/model';
import type { PlanScene } from '@tatva/contracts';

/** The user-confirmation flags the capture UI records as the person completes each step. */
export interface CaptureState {
  /** D-SI-05: a real reference dimension has been set (scale is known). */
  scaleSet: boolean;
  /** The user has confirmed the proposed room boundaries (geometry is no longer raw `extracted`). */
  boundariesConfirmed: boolean;
  /** The user has confirmed each room's type. */
  roomTypesConfirmed: boolean;
  /** The user has set or confirmed the entrance. */
  entranceConfirmed: boolean;
}

export const STUDIO_CONFIRMED: CaptureState = {
  scaleSet: true,
  boundariesConfirmed: true,
  roomTypesConfirmed: true,
  entranceConfirmed: true,
};

export type CaptureRequirementKey =
  | 'has_rooms'
  | 'scale_set'
  | 'north_set'
  | 'boundaries_confirmed'
  | 'room_types_confirmed'
  | 'entrance_confirmed';

export interface CaptureRequirement {
  key: CaptureRequirementKey;
  met: boolean;
  /** One plain sentence for the confirm screen. */
  label: string;
}

const hasNorth = (scene: PlanScene): boolean => Boolean(scene.north ?? scene.facing);

/**
 * PS-02 (FR-2): the plan's scale is known only when no level carries an image underlay that was
 * never calibrated from a typed length. A plan with no image (drawn or typed) is in real units.
 */
export function scaleKnown(
  scene: Pick<PlanScene, 'levels'> & Partial<Pick<PlanScene, 'walls' | 'nodes'>>,
): boolean {
  return scene.levels.every((l) => !isUnscaled(scene, l.id));
}

/**
 * What the capture needs before the plan can be scored, each met or not. With `scaleGate`
 * (switch `mvx_plan_scale_gate`), `scale_set` comes from the scene and a ticked box counts for
 * nothing; without it, the stored answer is used as before.
 */
export function captureRequirements(
  scene: PlanScene,
  state: CaptureState,
  options: { scaleGate?: boolean } = {},
): CaptureRequirement[] {
  return [
    { key: 'has_rooms', met: scene.rooms.length > 0, label: 'The plan has at least one room.' },
    {
      key: 'scale_set',
      met: options.scaleGate ? scaleKnown(scene) : state.scaleSet,
      label: 'Set one reference dimension so measurements are real, not pixels.',
    },
    { key: 'north_set', met: hasNorth(scene), label: 'Set which way is north (or the facing).' },
    {
      key: 'boundaries_confirmed',
      met: state.boundariesConfirmed,
      label: 'Confirm the room boundaries the plan reader proposed.',
    },
    {
      key: 'room_types_confirmed',
      met: state.roomTypesConfirmed,
      label: 'Confirm what each room is (bedroom, kitchen, and so on).',
    },
    {
      key: 'entrance_confirmed',
      met: state.entranceConfirmed,
      label: 'Set the main entrance.',
    },
  ];
}

/** The requirements still blocking scoring (empty when confirmed). */
export function captureBlockers(
  scene: PlanScene,
  state: CaptureState,
  options: { scaleGate?: boolean } = {},
): CaptureRequirement[] {
  return captureRequirements(scene, state, options).filter((r) => !r.met);
}

/** True when the scene is confirmed enough for the SI-002 index to run (D-SI-05). */
export function isConfirmedForScoring(
  scene: PlanScene,
  state: CaptureState,
  options: { scaleGate?: boolean } = {},
): boolean {
  return captureBlockers(scene, state, options).length === 0;
}
