import {
  PHONE_3D_BRIDGE_VERSION,
  PHONE_3D_PATH,
  Phone3DToApp,
  readPhone3D,
  type PlanCamera,
  type PlanScene,
  type Phone3DToPage,
} from '@tatva/contracts';
import type { FallbackReason } from './plan-3d-tier';
import { websiteUrl } from './links';

/**
 * AHS-P08.2 (D-AHS-08, provisional): the phone 3D viewer's logic, kept pure for jest. The viewer is
 * Plan Studio's own web 3D view in a WebView (`PHONE_3D_PATH`); the app hands it the plan it already
 * holds over the message bridge, so no sign-in token, cookie or plan id ever goes in the address or
 * a log. If the founder's AHS-P08.1 phone walk overturns D-AHS-08, only `Plan3DViewer` and this file
 * change: the plan screen sees a component that shows 3D or falls back to the Isometric view.
 */

/** A first frame slower than this offers the Isometric view (ESTIMATE, doc 24 / EC-013, phone walk). */
export const PLAN_3D_SLOW_MS = 1_500;
/** The page never said it was listening: 3D did not open (ESTIMATE, to tune on the phone walk). */
export const PLAN_3D_LOAD_TIMEOUT_MS = 15_000;

/** The web page the viewer opens, or null while the app has no website address set. */
export function plan3dAddress(): string | null {
  return websiteUrl(PHONE_3D_PATH);
}

/** Origin (lower case) and path of an http(s) address; null for anything else. */
function originAndPath(url: string): { origin: string; path: string } | null {
  // Parsed by hand: React Native's URL has not always implemented `origin` and `pathname`.
  const m = /^(https?:\/\/[^/?#]+)(\/[^?#]*)?/i.exec(url);
  return m ? { origin: m[1]!.toLowerCase(), path: m[2] ?? '/' } : null;
}

/**
 * Only the viewer page itself may load in the WebView: same origin and path, nothing else. The
 * query is ignored here: the page never reads one, and the app never writes one.
 */
export function allowedNavigation(url: string, address: string): boolean {
  const u = originAndPath(url);
  const a = originAndPath(address);
  return !!u && !!a && u.origin === a.origin && u.path === a.path;
}

/** The origin the WebView may show, for `originWhitelist`. */
export function plan3dOrigin(address: string): string | null {
  return originAndPath(address)?.origin ?? null;
}

/** A short stable hash of the plan as sent (FNV-1a over its JSON): the spec hash of the view. */
export function sceneHash(scene: PlanScene): string {
  const s = JSON.stringify(scene);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * What one 3D view shows: the plan, its version and the hash of the plan as sent. A new key opens a
 * new WebView (the old one and anything it still sends are gone), so an older version is never
 * shown as current.
 */
export function plan3dKey(planId: string, version: number, scene: PlanScene): string {
  return `${planId}:v${version}:${sceneHash(scene)}`;
}

export type Plan3DStage = 'getting' | 'drawing' | 'ready' | 'slow' | 'failed';

export interface Plan3DState {
  key: string;
  stage: Plan3DStage;
  /** The page said it is listening (it loaded and runs). */
  heard: boolean;
  /** The page's own first-frame time (ms), once drawn. */
  ms: number | null;
  /** Why 3D did not open (`plan_3d_fallback`), once failed; null otherwise. */
  reason: FallbackReason | null;
}

export type Plan3DEvent =
  | { type: 'open'; key: string }
  | { type: 'page'; key: string; raw: unknown }
  | { type: 'reshow'; key: string }
  | { type: 'slow_timer'; key: string }
  | { type: 'load_timer'; key: string }
  | { type: 'load_error'; key: string }
  /** The WebView's own process ended (Android render process gone, iOS content process ended). */
  | { type: 'gone'; key: string };

export const plan3dStart = (key: string): Plan3DState => ({
  key,
  stage: 'getting',
  heard: false,
  ms: null,
  reason: null,
});

/** The viewer's stage. Every event names its view; one for an older view changes nothing. */
export function plan3dReducer(s: Plan3DState, e: Plan3DEvent): Plan3DState {
  if (e.type === 'open') return e.key === s.key ? s : plan3dStart(e.key);
  if (e.key !== s.key || s.stage === 'failed') return s;
  switch (e.type) {
    case 'page': {
      const msg = readPhone3D(Phone3DToApp, e.raw);
      if (!msg) return s;
      if (msg.type === 'listening')
        return { ...s, heard: true, stage: s.stage === 'getting' ? 'drawing' : s.stage };
      if (msg.type === 'drawn') return { ...s, stage: 'ready', ms: msg.ms };
      // A message the page could not read counts as `webgl` (3D did not draw); see REPORT decision.
      if (msg.type === 'failed')
        return {
          ...s,
          stage: 'failed',
          reason: msg.reason === 'context_lost' ? 'context_lost' : 'webgl',
        };
      return s;
    }
    case 'reshow':
      return s.stage === 'ready' ? { ...s, stage: 'drawing' } : s;
    case 'slow_timer':
      return s.stage === 'getting' || s.stage === 'drawing' ? { ...s, stage: 'slow' } : s;
    case 'load_timer':
      // The page never loaded (slow or not): 3D did not open.
      return s.heard || s.stage === 'ready' ? s : { ...s, stage: 'failed', reason: 'timeout' };
    case 'load_error':
      // The page itself did not load (network or HTTP error): counted with the timeout.
      return { ...s, stage: 'failed', reason: 'timeout' };
    case 'gone':
      return { ...s, stage: 'failed', reason: 'process_gone' };
  }
}

/** What a page message says (`listening`, `drawn`, `failed`, `use_iso`), or null if unreadable. */
export function pageSays(raw: unknown): Phone3DToApp['type'] | null {
  return readPhone3D(Phone3DToApp, raw)?.type ?? null;
}

const out = (m: Phone3DToPage): string => JSON.stringify(m);

export const showMessage = (scene: PlanScene, levelId: string): string =>
  out({ v: PHONE_3D_BRIDGE_VERSION, type: 'show', scene, level_id: levelId });
export const frameMessage = (): string => out({ v: PHONE_3D_BRIDGE_VERSION, type: 'frame' });
/** "Picture from this view": the page answers with `picture` or `picture_failed`. */
export const pictureMessage = (): string => out({ v: PHONE_3D_BRIDGE_VERSION, type: 'picture' });
/** The view the page handed over; null when it could not be read, undefined for any other message. */
export function takenView(
  raw: unknown,
): { jpeg_base64: string; camera: PlanCamera; fov_deg: number } | null | undefined {
  const m = readPhone3D(Phone3DToApp, raw);
  if (m?.type === 'picture_failed') return null;
  if (m?.type !== 'picture') return undefined;
  return { jpeg_base64: m.jpeg_base64, camera: m.camera, fov_deg: m.fov_deg };
}
export const viewMessage = (name: string): string =>
  out({ v: PHONE_3D_BRIDGE_VERSION, type: 'view', name });
