import {
  PHONE_3D_BRIDGE_VERSION,
  Phone3DToPage,
  readPhone3D,
  type PlanCamera,
  type PlanScene,
  type Phone3DToApp,
} from '@tatva/contracts';

/**
 * AHS-P08.2: the page side of the phone 3D bridge, kept pure so it is tested without a browser.
 * `react-native-webview` gives the page `window.ReactNativeWebView.postMessage`; the app's messages
 * arrive as `message` events (on `window` on iOS, on `document` on Android).
 */
export interface NativeBridge {
  postMessage(data: string): void;
}

export function nativeBridge(w: unknown): NativeBridge | null {
  const rn = (w as { ReactNativeWebView?: unknown } | null)?.ReactNativeWebView;
  return rn && typeof (rn as NativeBridge).postMessage === 'function' ? (rn as NativeBridge) : null;
}

export const toApp = (m: Phone3DToApp): string => JSON.stringify(m);

/** What the page shows: nothing yet, or one floor of a plan. */
export interface PageState {
  scene: PlanScene | null;
  levelId: string | null;
  /** Bumped by `frame`: the view is rebuilt from its own framing. */
  frame: number;
  /** The saved view asked for, with a counter so asking again moves back to it. */
  view: { camera: PlanCamera; key: number } | null;
  /** Bumped by `picture`: the view as it stands is taken and sent back. */
  picture: number;
}

export const EMPTY_PAGE: PageState = {
  scene: null,
  levelId: null,
  frame: 0,
  view: null,
  picture: 0,
};

/**
 * One raw message from the app. Returns the next state and, when the message was meant for this
 * page (versioned) but unreadable, the `failed` reply. Anything else posted to the window (another
 * script's message) is ignored.
 */
export function onAppMessage(
  state: PageState,
  raw: unknown,
): { state: PageState; reply: Phone3DToApp | null } {
  const msg = readPhone3D(Phone3DToPage, raw);
  if (!msg) return { state, reply: ours(raw) ? failed : null };
  if (msg.type === 'show') {
    if (!msg.scene.levels.some((l) => l.id === msg.level_id)) return { state, reply: failed };
    return {
      state: { ...state, scene: msg.scene, levelId: msg.level_id, view: null },
      reply: null,
    };
  }
  if (msg.type === 'frame')
    return { state: { ...state, frame: state.frame + 1, view: null }, reply: null };
  if (msg.type === 'picture')
    return state.scene
      ? { state: { ...state, picture: state.picture + 1 }, reply: null }
      : { state, reply: { v: PHONE_3D_BRIDGE_VERSION, type: 'picture_failed' } };
  const camera = state.scene?.cameras?.find((c) => c.name === msg.name);
  if (!camera) return { state, reply: null };
  return { state: { ...state, view: { camera, key: (state.view?.key ?? 0) + 1 } }, reply: null };
}

const failed: Phone3DToApp = { v: PHONE_3D_BRIDGE_VERSION, type: 'failed', reason: 'message' };

function ours(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  try {
    const j = JSON.parse(raw) as unknown;
    return typeof j === 'object' && j !== null && 'v' in j && 'type' in j;
  } catch {
    return false;
  }
}
