/*
 * AHS-P08.5: the AHS-P06 photo tools on the phone. Everything a person can reach stays behind the
 * `ahs_photo_tools` switch, read strictly as the web reads it (`on` only; `not_set_up`, `off` and
 * "no answer yet" are all off), so the screens fail closed before the first answer. The rules here
 * are display rules only; the server routes, settings and checks are the web's (AHS-P06.1, P06.4,
 * P06.7), never a second copy on the phone.
 */

import type { RedesignVersion } from '@tatva/contracts';
import { featureState, type Features } from '@/lib/features';

/** The photo tools switch, `on` only (the web's `featureState(...) === 'on'`). */
export function photoToolsOn(f: Features): boolean {
  return featureState(f, 'ahs_photo_tools') === 'on';
}

/**
 * The long edge a room photo is resized to before it is sent while the photo tools are on: the
 * provider's 2,048 px cap (`GEMINI_FEATURES`), so nothing is sent that would be shrunk again.
 * Every other upload keeps `lib/upload.ts`'s 3,000 px.
 */
export const PHOTO_TOOLS_MAX_EDGE = 2048;

/** The saved plan version a stale picture was made from, else null (AHS-P06.4 `source`, `stale`). */
export function staleFrom(v: Pick<RedesignVersion, 'stale' | 'source'>): number | null {
  return v.stale === true && v.source ? v.source.plan_version : null;
}

/**
 * The idea a swipe moves to: `dir` 1 is the next idea (a swipe to the left), -1 the one before.
 * Null at either end, or when the shown idea is not in the list.
 */
export function ideaStep<T>(ids: readonly T[], current: T | null, dir: 1 | -1): T | null {
  const at = current === null ? -1 : ids.indexOf(current);
  if (at < 0) return null;
  return ids[at + dir] ?? null;
}
