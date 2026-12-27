import { RoomDrawingDone, RoomStepDone, type PlanScene } from '@tatva/contracts';
import type { Project, RoomDone, RoomDrawing, RoomJob } from '../room-view/types';
import { memberFetch } from '@/lib/member-api';

export type Job = RoomJob;
export type Done = RoomDone;
export interface Engine {
  run(p: Project | null, job: Job): Promise<Done>;
}
/** The room's 3D shapes, or null when this room has no 3D view. */
export type Draw = (scene: PlanScene, finish: string) => Promise<RoomDrawing | null>;

/** A step that did not happen, by what the person can do about it. */
export class StepFailed extends Error {
  constructor(readonly why: 'offline' | 'busy' | 'away') {
    super(why);
  }
}

const WHY = {
  offline: 'You seem to be offline.',
  busy: 'That was a lot of changes in one minute. Wait a moment.',
  away: 'Tatva could not work this out just now.',
};
export const whyOf = (e: unknown) => WHY[e instanceof StepFailed ? e.why : 'away'];
/** A step that did not work, to try again. */
export interface Failed {
  job: Job;
  why: string;
}

/**
 * One step on the room, worked out by Tatva's room service behind the API. The page holds
 * the room and the types; how a room is worked out never reaches the browser.
 */
export const serverEngine = (fetcher?: typeof fetch): Engine => ({
  async run(project, job) {
    const r = await memberFetch(
      '/room/step',
      RoomStepDone,
      { method: 'POST', body: { project, job } },
      fetcher,
    );
    if (r.ok) return r.data as unknown as Done;
    throw new StepFailed(r.status === 0 ? 'offline' : r.status === 429 ? 'busy' : 'away');
  },
});

export const serverDraw =
  (fetcher?: typeof fetch): Draw =>
  async (scene, finish) => {
    const r = await memberFetch(
      '/room/drawing',
      RoomDrawingDone,
      { method: 'POST', body: { scene, finish } },
      fetcher,
    );
    if (!r.ok) throw new StepFailed(r.status === 0 ? 'offline' : 'away');
    return r.data.drawing as unknown as RoomDrawing | null;
  };
