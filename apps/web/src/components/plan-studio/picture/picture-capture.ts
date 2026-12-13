import { PLAN_PICTURE_LABEL, PLAN_PICTURE_SIZE, type AiRunStatus } from '@tatva/contracts';

/**
 * AHS-P07.1: the pure parts of "Picture from this view". The 3D view's canvas is cut to the one
 * picture size (3:2) about its centre and scaled; the three.js camera keeps a vertical field of
 * view, so a view wider than 3:2 keeps it, and a taller view is cut top and bottom, which narrows it.
 * The server draws its line reference with the field of view worked out here.
 */

export interface CropFrame {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** The vertical field of view of the cut picture, degrees (two decimals). */
  fov_deg: number;
}

const ASPECT = PLAN_PICTURE_SIZE.width_px / PLAN_PICTURE_SIZE.height_px;
const rad = (d: number) => (d * Math.PI) / 180;

export function cropFrame(srcW: number, srcH: number, fovDeg: number): CropFrame {
  if (srcW / srcH >= ASPECT) {
    const sw = srcH * ASPECT;
    return { sx: (srcW - sw) / 2, sy: 0, sw, sh: srcH, fov_deg: Math.round(fovDeg * 100) / 100 };
  }
  const sh = srcW / ASPECT;
  const fov = (2 * Math.atan(Math.tan(rad(fovDeg) / 2) * (sh / srcH)) * 180) / Math.PI;
  return { sx: 0, sy: (srcH - sh) / 2, sw: srcW, sh, fov_deg: Math.round(fov * 100) / 100 };
}

/** The viewer's own vertical field of view (View3D: 70 walking, 45 otherwise). */
export const viewFov = (kind: 'walk' | 'orbit'): number => (kind === 'walk' ? 70 : 45);

export type PictureState =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'capturing' }
  | { kind: 'uploading' }
  | { kind: 'waiting'; runId: string }
  | { kind: 'done'; runId: string; fileId: string }
  | { kind: 'error'; message: string };

export const PICTURE_COPY = {
  button: 'Picture from this view',
  label: PLAN_PICTURE_LABEL,
  saving: 'Saving the plan first.',
  capturing: 'Taking the view.',
  uploading: 'Sending the view.',
  waiting: 'Tatva AI is making a visual idea from this view.',
  done: 'Your Tatva AI visual idea is ready. It is an idea, not the plan: sizes and positions come from the plan.',
  alt: 'Tatva AI visual idea made from this 3D view',
  again: 'Try again',
  /** AHS-P07.3: added to the label when the picture follows the plan's lines no better than chance. */
  loose: 'loose interpretation',
  /** AHS-P07.3: the plan changed in this view since the picture was made. */
  stale: 'Made from an older design',
  remake: 'Make again from this view',
  close: 'Close',
  errors: {
    capture: 'The 3D view could not be captured in this browser.',
    upload: 'The view could not be sent. Check the connection and try again.',
    old_version: 'The plan changed. Save it, then try again.',
    limit: 'You have used your Tatva AI pictures for now. Try again later.',
    disabled: 'Tatva AI pictures are not available right now.',
    consent: 'Turn on Tatva AI processing in your settings first.',
    failed: 'Tatva AI could not make a picture this time. Try again.',
    generic: 'Something went wrong. Try again.',
  },
} as const;

/** The words for an API error code from `POST /plans/{id}/pictures` or the run. */
export function pictureError(code: string, reason?: unknown): string {
  const e = PICTURE_COPY.errors;
  if (code === 'INVALID_STATE' && reason === 'not_current_version') return e.old_version;
  if (code === 'AI_LIMIT_REACHED') return e.limit;
  if (code === 'AI_DISABLED' || code === 'NOT_FOUND') return e.disabled;
  if (code === 'AI_CONSENT_REQUIRED') return e.consent;
  if (code === 'UPLOAD_FAILED' || code === 'CANCELLED') return e.upload;
  return e.generic;
}

const TERMINAL: readonly AiRunStatus[] = [
  'done',
  'failed',
  'cancelled',
  'blocked_policy',
  'unclear_photo',
];
export const runFinished = (s: AiRunStatus): boolean => TERMINAL.includes(s);
