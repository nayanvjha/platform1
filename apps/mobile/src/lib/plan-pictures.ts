import {
  PLAN_PICTURE_SIZE,
  PlanPictureList,
  PlanPictureResult,
  type PlanCamera,
} from '@tatva/contracts';
import { uuidV4 } from '@tatva/core';
import { File, Paths } from 'expo-file-system';
import { aiApi } from './ai';
import { api, ApiError } from './api';
import { uploadFile } from './upload';

/**
 * AHS-P07.1 on the phone: one Tatva AI visual idea made from the 3D view as it stands. The 3D page
 * hands over the view and its camera; the phone sends it as a private `ai_input` file and asks
 * `POST /plans/{id}/pictures`, as the website does. The plan never changes.
 */
export interface TakenView {
  jpeg_base64: string;
  camera: PlanCamera;
  fov_deg: number;
}

export type PictureStep = 'sending' | 'making';

const path = (planId: string) => `/plans/${encodeURIComponent(planId)}/pictures`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The uploaded view is scanned before it may be used: asked again this many times. */
const READY_TRIES = 20;
const READY_MS = 1_500;
const RUN_MS = 3_000;
const RUN_TRIES = 120;
const ENDED = ['done', 'failed', 'cancelled', 'blocked_policy', 'unclear_photo'];

export const planPicturesApi = {
  list: (planId: string) => api.request(path(planId), { schema: PlanPictureList }),
};

export class PictureFailed extends Error {}

/** Sends the view, waits for the picture and returns its run id. */
export async function makePlanPicture(
  planId: string,
  version: number,
  view: TakenView,
  onStep: (step: PictureStep) => void,
  alive: () => boolean = () => true,
): Promise<string | null> {
  onStep('sending');
  const file = new File(Paths.cache, `plan-view-${uuidV4()}.jpg`);
  let fileId: string;
  try {
    file.write(view.jpeg_base64, { encoding: 'base64' });
    const up = await uploadFile(
      { uri: file.uri, width: PLAN_PICTURE_SIZE.width_px, height: PLAN_PICTURE_SIZE.height_px },
      'ai_input',
    );
    fileId = up.fileId;
  } finally {
    if (file.exists) file.delete();
  }
  const body = { version, camera: view.camera, fov_deg: view.fov_deg, render_file_id: fileId };
  const key = uuidV4();
  let run: PlanPictureResult | null = null;
  for (let i = 0; i < READY_TRIES && !run; i += 1) {
    try {
      run = await api.request(path(planId), {
        method: 'POST',
        body,
        idempotencyKey: key,
        schema: PlanPictureResult,
      });
    } catch (err) {
      const notYet =
        err instanceof ApiError &&
        err.code === 'INVALID_STATE' &&
        err.details.reason === 'render_not_ready';
      if (!notYet) throw err;
      await wait(READY_MS);
    }
  }
  if (!run) throw new PictureFailed();
  onStep('making');
  for (let i = 0; i < RUN_TRIES; i += 1) {
    if (!alive()) return null;
    const now = await aiApi.run(run.run_id);
    if (ENDED.includes(now.status)) {
      if (now.status === 'done') return run.run_id;
      throw new PictureFailed();
    }
    await wait(RUN_MS);
  }
  throw new PictureFailed();
}
