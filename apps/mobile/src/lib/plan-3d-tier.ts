import * as Device from 'expo-device';
import { Platform } from 'react-native';

/**
 * The phone's 3D device tier: the one home for every phone 3D threshold (MOBILE-PARITY doc 08
 * section 3). Design parity P4.2 (065) wrote the detail choice and the frame clock for the drawn
 * orbit; AHS-P08.2 step 3 moved them here unchanged and added the start choice between the web 3D
 * view (WebView) and the drawn orbit (D-AHS-16). AHS-P12.10 extends this file.
 *
 * - Detail: a phone that looks low-end opens the reduced view (solid walls only, no shading,
 *   outlines). The check reads the installed `expo-device` (total memory and the year class) and
 *   the plan's size; a phone it cannot read opens the full view, and slow frames during a drag
 *   switch it to the reduced view for the rest of the visit.
 *
 * Every threshold below is an estimate, to be adjusted only from the founder's phone walk.
 */

/** Under this much memory a phone is treated as low-end (estimate: 3 GiB). */
export const LOW_MEMORY_BYTES = 3 * 1024 ** 3;
/** A phone whose year class is older than this is treated as low-end (estimate). */
export const OLD_YEAR_CLASS = 2018;
/** Over this many faces the reduced view is used on every phone (estimate). */
export const REDUCED_FACE_COUNT = 1_500;
/** A drag whose middle frame gap is longer than this is too slow (estimate: about 20 frames a second). */
export const SLOW_FRAME_MS = 50;
/** Frame gaps measured before deciding. */
export const FRAME_SAMPLES = 12;

export interface DeviceProfile {
  os: string;
  /** Bytes, or null when the phone does not say. */
  totalMemory: number | null;
  yearClass: number | null;
}

/** What the installed `expo-device` reports about this phone. */
export function readDeviceProfile(): DeviceProfile {
  const mem = (Device as { totalMemory?: number | null }).totalMemory;
  const year = (Device as { deviceYearClass?: number | null }).deviceYearClass;
  return {
    os: Platform.OS,
    totalMemory: typeof mem === 'number' && mem > 0 ? mem : null,
    yearClass: typeof year === 'number' && year > 0 ? year : null,
  };
}

export type Detail = 'full' | 'reduced';

/** The detail a fresh 3D view opens with: reduced on a low-end phone or for a very large plan. */
export function chooseDetail(profile: DeviceProfile, faceCount: number): Detail {
  if (faceCount > REDUCED_FACE_COUNT) return 'reduced';
  if (profile.totalMemory !== null && profile.totalMemory < LOW_MEMORY_BYTES) return 'reduced';
  if (profile.yearClass !== null && profile.yearClass < OLD_YEAR_CLASS) return 'reduced';
  return 'full';
}

/** Gaps between drag frames, measured as a drag goes (touch time, never render time). */
export interface FrameClock {
  last: number;
  gaps: number[];
}

/** A fresh clock at the start of a drag. */
export const startFrames = (): FrameClock => ({ last: Date.now(), gaps: [] });

/** Records one drag frame and says whether the frames so far are too slow. */
export function recordFrame(clock: FrameClock): boolean {
  const t = Date.now();
  clock.gaps.push(t - clock.last);
  clock.last = t;
  return framesTooSlow(clock.gaps);
}

/** Whether the measured gaps between drag frames say the full view is too slow here. */
export function framesTooSlow(gaps: readonly number[]): boolean {
  if (gaps.length < FRAME_SAMPLES) return false;
  const sorted = [...gaps].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]! > SLOW_FRAME_MS;
}

/** Which 3D the plan viewer opens with (AHS-P08.2 step 3, D-AHS-16). */
export type Start3D = 'web' | 'orbit';

/**
 * The start choice: the drawn orbit on a phone that looks low-end by memory or year class, else the
 * web 3D view in a WebView. The plan's size is left out on purpose: a large plan on a strong phone
 * still opens the WebView, which has its own low-end model cap (doc 08 section 4.1). The thresholds
 * are `chooseDetail`'s, read with no faces, so there is one copy of each.
 */
export function choose3dStart(profile: DeviceProfile | null): Start3D {
  if (!profile) return 'web';
  return chooseDetail(profile, 0) === 'reduced' ? 'orbit' : 'web';
}

/** Why the viewer shows the drawn orbit instead of the web 3D view (the `plan_3d_fallback` reason). */
export type FallbackReason =
  | 'device_class'
  | 'webgl'
  | 'context_lost'
  | 'process_gone'
  | 'memory_warning'
  | 'timeout'
  | 'slow_choice'
  | 'offline';

/**
 * Plans whose web 3D view ended for this visit (lost context, an ended WebView process or a memory
 * warning). In memory only, so a restart of the app forgets them; a per-phone setting is
 * AHS-P12.10's.
 */
const fellBack = new Map<string, FallbackReason>();

/** Keeps the drawn orbit for `planId` for the rest of this visit. */
export function remember3dFallback(planId: string, reason: FallbackReason): void {
  fellBack.set(planId, reason);
}

/** The reason the web 3D view ended for `planId` in this visit, or null. */
export function recall3dFallback(planId: string): FallbackReason | null {
  return fellBack.get(planId) ?? null;
}

/** Tests only: forget every remembered fallback. */
export function forget3dFallbacks(): void {
  fellBack.clear();
}
