import { z } from './zod';
import { PlanCamera, PlanScene } from './plan';

/**
 * AHS-P08.2 (D-AHS-08, provisional): the message bridge between the phone app and the web 3D view
 * it shows in a WebView (`/studio/plan/phone-3d`). One renderer for web and phone: the page mounts
 * Plan Studio's own 3D view, and the app hands it the plan it already holds. Nothing secret
 * crosses: no sign-in token, no cookie, no plan id in the address. Every message is versioned so
 * AHS-P08.3 (selection and nudges) only adds message types; an unknown version is ignored.
 *
 * Messages travel as JSON strings (`postMessage` on both sides).
 */
export const PHONE_3D_BRIDGE_VERSION = 1 as const;

/**
 * App to page: show this plan, one floor, in the orbit view. Sent again for a floor change. Reduced
 * motion is the WebView's own `prefers-reduced-motion`, which follows the phone's setting.
 */
export const Phone3DShow = z
  .object({
    v: z.literal(PHONE_3D_BRIDGE_VERSION),
    type: z.literal('show'),
    scene: PlanScene,
    level_id: z.string().min(1).max(60),
  })
  .strict();
export type Phone3DShow = z.infer<typeof Phone3DShow>;

/** App to page: put the camera back to frame the floor (the button for double tap). */
export const Phone3DFrame = z
  .object({ v: z.literal(PHONE_3D_BRIDGE_VERSION), type: z.literal('frame') })
  .strict();
export type Phone3DFrame = z.infer<typeof Phone3DFrame>;

/** App to page: go to one of the plan's saved views, by its name. */
export const Phone3DView = z
  .object({
    v: z.literal(PHONE_3D_BRIDGE_VERSION),
    type: z.literal('view'),
    name: z.string().min(1).max(40),
  })
  .strict();
export type Phone3DView = z.infer<typeof Phone3DView>;

/**
 * App to page: take the view as it stands now, for "Picture from this view" (AHS-P07.1 on the
 * phone). Sent only while `plan_picture_from_view` is on, so a page from before this message never
 * receives it.
 */
export const Phone3DPicture = z
  .object({ v: z.literal(PHONE_3D_BRIDGE_VERSION), type: z.literal('picture') })
  .strict();
export type Phone3DPicture = z.infer<typeof Phone3DPicture>;

export const Phone3DToPage = z.discriminatedUnion('type', [
  Phone3DShow,
  Phone3DFrame,
  Phone3DView,
  Phone3DPicture,
]);
export type Phone3DToPage = z.infer<typeof Phone3DToPage>;

/**
 * Page to app. `listening`: the page is loaded and waits for `show`. `drawn`: the first frame,
 * with how long the 3D view took to build it (ms); the app judges slowness itself, from its own
 * clock, so a frame that never comes is slow too. `failed`: no WebGL, a message meant for the
 * page that it could not read, or the WebGL context lost while drawing (`context_lost`, AHS-P08.2
 * step 3; added before any installed app read v1, so the version stays 1). `use_iso`: the person chose the lighter view from the 3D view's own
 * slow note. `picture`: the answer to `picture`, the view cut to the one picture size
 * (`PLAN_PICTURE_SIZE`) as base64 JPEG bytes with the camera it was taken at; `picture_failed`: the
 * view could not be read.
 */
export const Phone3DToApp = z.discriminatedUnion('type', [
  z.object({ v: z.literal(PHONE_3D_BRIDGE_VERSION), type: z.literal('listening') }).strict(),
  z
    .object({
      v: z.literal(PHONE_3D_BRIDGE_VERSION),
      type: z.literal('drawn'),
      ms: z.number().nonnegative(),
    })
    .strict(),
  z
    .object({
      v: z.literal(PHONE_3D_BRIDGE_VERSION),
      type: z.literal('failed'),
      reason: z.enum(['webgl', 'message', 'context_lost']),
    })
    .strict(),
  z.object({ v: z.literal(PHONE_3D_BRIDGE_VERSION), type: z.literal('use_iso') }).strict(),
  z
    .object({
      v: z.literal(PHONE_3D_BRIDGE_VERSION),
      type: z.literal('picture'),
      jpeg_base64: z.string().min(1).max(12_000_000),
      camera: PlanCamera,
      fov_deg: z.number().min(10).max(120),
    })
    .strict(),
  z.object({ v: z.literal(PHONE_3D_BRIDGE_VERSION), type: z.literal('picture_failed') }).strict(),
]);
export type Phone3DToApp = z.infer<typeof Phone3DToApp>;

/** Reads one bridge message (a JSON string); null for anything malformed or of another version. */
export function readPhone3D<T extends z.ZodType>(schema: T, raw: unknown): z.infer<T> | null {
  if (typeof raw !== 'string') return null;
  try {
    const r = schema.safeParse(JSON.parse(raw));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

/** The web page the app opens, under the site address (never indexed: under /studio/plan). */
export const PHONE_3D_PATH = '/studio/plan/phone-3d' as const;
