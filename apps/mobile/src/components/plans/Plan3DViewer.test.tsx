import { act, fireEvent, screen } from '@testing-library/react-native';
import type { PlanScene } from '@tatva/contracts';
import type * as ReactNS from 'react';
import type * as RNNS from 'react-native';
import { AppState } from 'react-native';
import { track } from '@/lib/analytics';
import { forget3dFallbacks, LOW_MEMORY_BYTES } from '@/lib/plan-3d-tier';
import {
  allowedNavigation,
  pageSays,
  PLAN_3D_LOAD_TIMEOUT_MS,
  PLAN_3D_SLOW_MS,
  plan3dKey,
  plan3dOrigin,
  plan3dReducer,
  plan3dStart,
} from '@/lib/plan-3d-web';
import { homeDetail, homePlan } from '@/lib/plan-test-fixtures';
import { emitConnection, show } from '@/lib/testing/fixtures';
import { loadWebView, PLAN_3D_COPY, Plan3DViewer } from './Plan3DViewer';

type ViewerProps = Parameters<typeof Plan3DViewer>[0];
const viewer: { set: (p: ViewerProps) => void } = { set: () => undefined };
const setViewer = (p: ViewerProps) => viewer.set(p);
/** Keeps one mounted viewer across prop changes, as the plan screen does. */
function Harness({ initial }: { initial: ViewerProps }) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const R = require('react') as typeof ReactNS;
  const [props, set] = R.useState(initial);
  R.useEffect(() => {
    viewer.set = set;
  }, []);
  return <Plan3DViewer {...props} />;
}

/**
 * AHS-P08.2: the phone 3D viewer. A WebView stand-in records its props and what the app posts; the
 * page's answers are fed through `onMessage`. No simulator: the real page is checked by Playwright
 * (apps/web e2e/plan-phone-3d.spec.ts) and the real WebView on the founder's phones.
 */

const ADDRESS = 'https://www.tatva.test/studio/plan/phone-3d';
jest.mock('@/lib/links', () => ({
  websiteUrl: (p: string) => `https://www.tatva.test${p}`,
}));

const mockMake = jest.fn<Promise<string | null>, unknown[]>();
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/lib/plan-pictures', () => ({
  planPicturesApi: { list: () => Promise.resolve({ current_version: 1, items: [] }) },
  makePlanPicture: (...a: unknown[]) => mockMake(...a),
}));
jest.mock('@/components/ai-workspace/WorkspaceScreens', () => ({
  useWorkspaceAi: () => ({ withConsent: (run: () => void) => run(), sheet: { visible: false } }),
}));
jest.mock('@/components/ai/AIConsentSheet', () => ({ AIConsentSheet: () => null }));
jest.mock('@/components/ai/PrivateImage', () => ({ PrivateImage: () => null }));

jest.mock('@/lib/analytics', () => ({ track: jest.fn(), useScreenView: () => undefined }));
const tracked = () => (track as jest.Mock).mock.calls as [string, Record<string, unknown>][];

/** What the phone reports (expo-device), read through getters so each test sets its own. */
const mockDevice: { mem: number | null; year: number | null } = { mem: null, year: null };
jest.mock('expo-device', () => ({
  get totalMemory() {
    return mockDevice.mem;
  },
  get deviceYearClass() {
    return mockDevice.year;
  },
}));

const mockPosted: string[] = [];
const mockProps: { current: Record<string, unknown> | null; mounts: number } = {
  current: null,
  mounts: 0,
};
jest.mock('react-native-webview', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react') as typeof ReactNS;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const RN = require('react-native') as typeof RNNS;
  const WebView = React.forwardRef(function MockWebView(props: Record<string, unknown>, ref) {
    React.useImperativeHandle(ref, () => ({ postMessage: (s: string) => mockPosted.push(s) }));
    React.useEffect(() => {
      mockProps.mounts += 1;
    }, []);
    React.useEffect(() => {
      mockProps.current = props;
    });
    return React.createElement(RN.View, { testID: props.testID as string });
  });
  return { WebView };
});

const page = (m: object) =>
  act(() => {
    (mockProps.current!.onMessage as (e: object) => void)({
      nativeEvent: { data: JSON.stringify(m) },
    });
  });
const posted = () =>
  mockPosted.map(
    (s) => JSON.parse(s) as { type: string; level_id?: string; scene?: PlanScene; name?: string },
  );

const detail = homeDetail();
const level = detail.scene.levels[0]!.id;

beforeEach(() => {
  mockPosted.length = 0;
  mockProps.current = null;
  mockProps.mounts = 0;
  mockDevice.mem = null;
  mockDevice.year = null;
  forget3dFallbacks();
  (track as jest.Mock).mockClear();
  emitConnection(true, true);
});

describe('plan 3D logic (AHS-P08.2)', () => {
  it('keys a view by plan, version and the hash of the plan as sent', () => {
    const k = plan3dKey('p', 3, homePlan());
    expect(k).toMatch(/^p:v3:[0-9a-f]{8}$/);
    expect(plan3dKey('p', 3, homePlan())).toBe(k);
    expect(plan3dKey('p', 4, homePlan())).not.toBe(k);
    expect(plan3dKey('p', 3, homePlan('user'))).not.toBe(k);
  });

  it('never lets an older view change the stage of the current one', () => {
    const s = plan3dStart('p:v4:new');
    const drawnOld = {
      type: 'page' as const,
      key: 'p:v3:old',
      raw: JSON.stringify({ v: 1, type: 'drawn', ms: 9 }),
    };
    expect(plan3dReducer(s, drawnOld)).toBe(s);
    expect(plan3dReducer(s, { type: 'load_timer', key: 'p:v3:old' })).toBe(s);
    const listening = plan3dReducer(s, {
      type: 'page',
      key: s.key,
      raw: JSON.stringify({ v: 1, type: 'listening' }),
    });
    expect(listening.stage).toBe('drawing');
    const ready = plan3dReducer(listening, {
      type: 'page',
      key: s.key,
      raw: JSON.stringify({ v: 1, type: 'drawn', ms: 420 }),
    });
    expect(ready).toMatchObject({ stage: 'ready', ms: 420 });
    // A new version opens a fresh view.
    expect(plan3dReducer(ready, { type: 'open', key: 'p:v5:x' })).toEqual(plan3dStart('p:v5:x'));
  });

  it('times out to slow, then to failed only while nothing answered; failed stays failed', () => {
    const s = plan3dStart('k');
    expect(plan3dReducer(s, { type: 'slow_timer', key: 'k' }).stage).toBe('slow');
    expect(plan3dReducer(s, { type: 'load_timer', key: 'k' }).stage).toBe('failed');
    // Slow and still unheard after the load time: failed. Heard (the page runs): left alone.
    const slowUnheard = plan3dReducer(s, { type: 'slow_timer', key: 'k' });
    expect(plan3dReducer(slowUnheard, { type: 'load_timer', key: 'k' }).stage).toBe('failed');
    const heard = plan3dReducer(s, {
      type: 'page',
      key: 'k',
      raw: JSON.stringify({ v: 1, type: 'listening' }),
    });
    expect(plan3dReducer(heard, { type: 'load_timer', key: 'k' })).toBe(heard);
    const failed = plan3dReducer(s, { type: 'load_error', key: 'k' });
    expect(
      plan3dReducer(failed, {
        type: 'page',
        key: 'k',
        raw: JSON.stringify({ v: 1, type: 'drawn', ms: 1 }),
      }),
    ).toBe(failed);
    expect(pageSays('not json')).toBeNull();
    expect(pageSays(JSON.stringify({ v: 1, type: 'use_iso' }))).toBe('use_iso');
  });

  it('lets only the viewer page load in the WebView', () => {
    expect(allowedNavigation(ADDRESS, ADDRESS)).toBe(true);
    expect(allowedNavigation(`${ADDRESS}?x=1`, ADDRESS)).toBe(true);
    expect(allowedNavigation('https://www.tatva.test/studio/plan', ADDRESS)).toBe(false);
    expect(allowedNavigation('https://evil.test/studio/plan/phone-3d', ADDRESS)).toBe(false);
    expect(allowedNavigation('javascript:alert(1)', ADDRESS)).toBe(false);
    expect(allowedNavigation('file:///etc/hosts', ADDRESS)).toBe(false);
    expect(plan3dOrigin(ADDRESS)).toBe('https://www.tatva.test');
  });
});

describe('Plan3DViewer (AHS-P08.2)', () => {
  it('opens the page with nothing in its address, then hands it the plan once it listens', () => {
    show(<Plan3DViewer detail={detail} levelId={level} stale={false} />);
    const p = mockProps.current!;
    expect(p.source).toEqual({ uri: ADDRESS });
    expect(p.originWhitelist).toEqual(['https://www.tatva.test']);
    expect(
      (p.onShouldStartLoadWithRequest as (r: { url: string }) => boolean)({
        url: 'https://evil.test/',
      }),
    ).toBe(false);
    expect(screen.getByText(PLAN_3D_COPY.getting)).toBeTruthy();
    // 065: how to move it is in sight.
    expect(screen.getByText('Drag to turn the view. Pinch to zoom.')).toBeTruthy();
    expect(mockPosted).toEqual([]);
    page({ v: 1, type: 'listening' });
    expect(posted()).toHaveLength(1);
    expect(posted()[0]).toMatchObject({ type: 'show', level_id: level });
    expect(posted()[0]!.scene).toEqual(detail.scene);
    expect(screen.getByText(PLAN_3D_COPY.drawing)).toBeTruthy();
    page({ v: 1, type: 'drawn', ms: 640 });
    expect(screen.queryByText(PLAN_3D_COPY.drawing)).toBeNull();
    // Reset view (the button for double tap) goes to the page.
    fireEvent.press(screen.getByTestId('plan-3d-reset'));
    expect(posted().at(-1)).toEqual({ v: 1, type: 'frame' });
  });

  it('sends another floor to the same page without reloading it', () => {
    const two = homeDetail({
      ...detail.scene,
      levels: [
        detail.scene.levels[0]!,
        {
          ...detail.scene.levels[0]!,
          id: 'up',
          name: 'First floor',
          order: 1,
          elevation: { ...detail.scene.levels[0]!.elevation, value_mm: 3_150 },
        },
      ],
    });
    show(<Harness initial={{ detail: two, levelId: level, stale: false }} />);
    page({ v: 1, type: 'listening' });
    act(() => setViewer({ detail: two, levelId: 'up', stale: false }));
    expect(posted().map((m) => m.level_id)).toEqual([level, 'up']);
    expect(mockProps.mounts).toBe(1);
  });

  it('a newer version opens a fresh page, so the older model is never shown as current', () => {
    show(<Harness initial={{ detail, levelId: level, stale: false }} />);
    page({ v: 1, type: 'listening' });
    page({ v: 1, type: 'drawn', ms: 300 });
    act(() =>
      setViewer({ detail: { ...detail, current_version: 4 }, levelId: level, stale: false }),
    );
    expect(mockProps.mounts).toBe(2);
    expect(screen.getByText(PLAN_3D_COPY.getting)).toBeTruthy();
  });

  it('offers the Isometric view when the first frame is slow, and shows it when chosen', () => {
    jest.useFakeTimers();
    try {
      show(<Plan3DViewer detail={detail} levelId={level} stale={false} />);
      page({ v: 1, type: 'listening' });
      act(() => jest.advanceTimersByTime(PLAN_3D_SLOW_MS + 1));
      expect(screen.getByText(PLAN_3D_COPY.slow)).toBeTruthy();
      fireEvent.press(screen.getByTestId('plan-3d-use-iso'));
      expect(screen.getByTestId('plan-iso')).toBeTruthy();
      expect(screen.queryByTestId('plan-3d-webview')).toBeNull();
      fireEvent.press(screen.getByTestId('plan-3d-show'));
      expect(screen.getByTestId('plan-3d-webview')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('falls back to the plan with the words when the page fails or never answers', () => {
    jest.useFakeTimers();
    try {
      show(<Plan3DViewer detail={detail} levelId={level} stale={false} />);
      act(() => jest.advanceTimersByTime(PLAN_3D_LOAD_TIMEOUT_MS + 1));
      expect(screen.getByText(PLAN_3D_COPY.failed)).toBeTruthy();
      expect(screen.getByTestId('plan-iso')).toBeTruthy();
      fireEvent.press(screen.getByTestId('plan-3d-retry'));
      expect(screen.getByTestId('plan-3d-webview')).toBeTruthy();
      page({ v: 1, type: 'failed', reason: 'webgl' });
      expect(screen.getByText(PLAN_3D_COPY.failed)).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('the page asking for the lighter view shows the Isometric view', () => {
    show(<Plan3DViewer detail={detail} levelId={level} stale={false} />);
    page({ v: 1, type: 'use_iso' });
    expect(screen.getByTestId('plan-iso')).toBeTruthy();
  });

  it('offline, or a saved copy, shows the Isometric view with its version and no WebView', () => {
    show(<Plan3DViewer detail={detail} levelId={level} stale />);
    expect(screen.getByText('Offline, showing saved copy from v3')).toBeTruthy();
    expect(screen.getByTestId('plan-iso')).toBeTruthy();
    expect(mockProps.current).toBeNull();
  });

  it('with no connection it does not try the page either', () => {
    show(<Plan3DViewer detail={detail} levelId={level} stale={false} />);
    act(() => emitConnection(false, false));
    expect(screen.getByText('Offline, showing saved copy from v3')).toBeTruthy();
    expect(screen.queryByTestId('plan-3d-webview')).toBeNull();
  });

  it('an app build without the WebView module falls back instead of crashing', () => {
    expect(
      loadWebView(() => {
        throw new Error('native module missing');
      }),
    ).toBeNull();
    expect(loadWebView(() => ({}))).toBeNull();
    expect(loadWebView()).not.toBeNull();
  });

  it('a saved view of the plan is a button that goes to it', () => {
    const withView = homeDetail({
      ...detail.scene,
      cameras: [
        {
          name: 'From the door',
          level_id: null,
          kind: 'orbit',
          target: { x_mm: 1_000, y_mm: 1_000, z_mm: 0 },
          yaw_deg: 10,
          pitch_deg: 30,
          distance_mm: 5_000,
          eye: null,
        },
      ],
    });
    show(<Plan3DViewer detail={withView} levelId={level} stale={false} />);
    fireEvent.press(screen.getByText('From the door'));
    expect(posted().at(-1)).toEqual({ v: 1, type: 'view', name: 'From the door' });
  });
});

describe('Plan3DViewer primary and fallback (AHS-P08.2 step 3, D-AHS-16)', () => {
  it('a low-end phone opens the drawn view with "Show in 3D", which opens the web 3D view', () => {
    mockDevice.mem = LOW_MEMORY_BYTES - 1;
    show(<Plan3DViewer detail={detail} levelId={level} stale={false} />);
    expect(screen.getByTestId('plan-iso')).toBeTruthy();
    expect(mockProps.current).toBeNull();
    expect(tracked()).toContainEqual(['plan_3d_fallback', { reason: 'device_class' }]);
    fireEvent.press(screen.getByTestId('plan-3d-show'));
    expect(screen.getByTestId('plan-3d-webview')).toBeTruthy();
  });

  it('a strong phone, or one that says nothing, opens the web 3D view', () => {
    mockDevice.mem = 8 * 1024 ** 3;
    mockDevice.year = 2024;
    show(<Plan3DViewer detail={detail} levelId={level} stale={false} />);
    expect(screen.getByTestId('plan-3d-webview')).toBeTruthy();
    expect(tracked()).toEqual([]);
  });

  it('an ended WebView process shows the drawn view and keeps it for the visit', () => {
    show(<Plan3DViewer detail={detail} levelId={level} stale={false} />);
    act(() => (mockProps.current!.onRenderProcessGone as () => void)());
    expect(screen.getByText(PLAN_3D_COPY.failed)).toBeTruthy();
    expect(screen.getByTestId('plan-iso')).toBeTruthy();
    expect(screen.queryByTestId('plan-3d-webview')).toBeNull();
    // No "Try 3D again": the same WebView could end the same way.
    expect(screen.queryByTestId('plan-3d-retry')).toBeNull();
    expect(tracked()).toContainEqual(['plan_3d_fallback', { reason: 'process_gone' }]);
    // Opening the plan again in this visit keeps the drawn view.
    mockProps.current = null;
    show(<Plan3DViewer detail={detail} levelId={level} stale={false} />);
    expect(screen.getByTestId('plan-iso')).toBeTruthy();
    expect(mockProps.current).toBeNull();
  });

  it("iOS's ended content process is handled the same way", () => {
    show(<Plan3DViewer detail={detail} levelId={level} stale={false} />);
    act(() => (mockProps.current!.onContentProcessDidTerminate as () => void)());
    expect(screen.queryByTestId('plan-3d-webview')).toBeNull();
    expect(screen.getByTestId('plan-iso')).toBeTruthy();
  });

  it('a lost WebGL context on the page shows the drawn view and keeps it for the visit', () => {
    show(<Plan3DViewer detail={detail} levelId={level} stale={false} />);
    page({ v: 1, type: 'listening' });
    page({ v: 1, type: 'failed', reason: 'context_lost' });
    expect(screen.getByText(PLAN_3D_COPY.failed)).toBeTruthy();
    expect(screen.queryByTestId('plan-3d-retry')).toBeNull();
    expect(tracked()).toContainEqual(['plan_3d_fallback', { reason: 'context_lost' }]);
    mockProps.current = null;
    show(<Plan3DViewer detail={detail} levelId={level} stale={false} />);
    expect(mockProps.current).toBeNull();
  });

  it('a memory warning while the WebView shows releases it for the visit', () => {
    const handlers: (() => void)[] = [];
    // Replaced and put back by hand: the React Native jest setup's own mock would lose its answer
    // to a spy's restore.
    // eslint-disable-next-line @typescript-eslint/unbound-method -- kept only to put it back
    const original = AppState.addEventListener;
    AppState.addEventListener = ((type: string, fn: () => void) => {
      if (type === 'memoryWarning') handlers.push(fn);
      return { remove: () => undefined };
    }) as unknown as typeof AppState.addEventListener;
    try {
      show(<Plan3DViewer detail={detail} levelId={level} stale={false} />);
      expect(handlers.length).toBeGreaterThan(0);
      act(() => handlers.at(-1)!());
      expect(screen.queryByTestId('plan-3d-webview')).toBeNull();
      expect(screen.getByTestId('plan-iso')).toBeTruthy();
      expect(tracked()).toContainEqual(['plan_3d_fallback', { reason: 'memory_warning' }]);
    } finally {
      AppState.addEventListener = original;
    }
  });

  it('reports a WebGL failure, a timeout, a slow choice and the first frame, never plan content', () => {
    jest.useFakeTimers();
    try {
      show(<Plan3DViewer detail={detail} levelId={level} stale={false} />);
      act(() => jest.advanceTimersByTime(PLAN_3D_LOAD_TIMEOUT_MS + 1));
      expect(tracked()).toContainEqual(['plan_3d_fallback', { reason: 'timeout' }]);
      fireEvent.press(screen.getByTestId('plan-3d-retry'));
      page({ v: 1, type: 'failed', reason: 'webgl' });
      expect(tracked()).toContainEqual(['plan_3d_fallback', { reason: 'webgl' }]);
      // A webgl failure can be tried again (it is not kept for the visit).
      fireEvent.press(screen.getByTestId('plan-3d-retry'));
      page({ v: 1, type: 'listening' });
      page({ v: 1, type: 'drawn', ms: 812.4 });
      expect(tracked()).toContainEqual(['plan_3d_drawn', { ms: 812 }]);
      page({ v: 1, type: 'use_iso' });
      expect(tracked()).toContainEqual(['plan_3d_fallback', { reason: 'slow_choice' }]);
      for (const [, props] of tracked()) expect(Object.keys(props).sort()).not.toContain('plan_id');
    } finally {
      jest.useRealTimers();
    }
  });

  it('offline counts as an offline fallback', () => {
    show(<Plan3DViewer detail={detail} levelId={level} stale />);
    expect(tracked()).toContainEqual(['plan_3d_fallback', { reason: 'offline' }]);
  });
});

describe('"Picture from this view" on the phone (AHS-P07.1)', () => {
  const view = {
    v: 1,
    type: 'picture',
    jpeg_base64: 'AAAA',
    fov_deg: 31.5,
    camera: {
      name: 'Picture',
      level_id: level,
      kind: 'orbit',
      target: { x_mm: 0, y_mm: 0, z_mm: 0 },
      yaw_deg: 10,
      pitch_deg: 30,
      distance_mm: 5_000,
      eye: null,
    },
  };

  it('is not there unless the screen offers it', () => {
    show(<Plan3DViewer detail={detail} levelId={level} stale={false} />);
    expect(screen.queryByTestId('plan-picture-take')).toBeNull();
  });

  it('waits for the 3D view, asks the page for it and sends on what the page hands over', async () => {
    show(<Plan3DViewer detail={detail} levelId={level} stale={false} pictures />);
    const button = () =>
      screen.getByTestId('plan-picture-take').props as {
        accessibilityState: { disabled?: boolean };
      };
    expect(button().accessibilityState.disabled).toBe(true);
    page({ v: 1, type: 'listening' });
    page({ v: 1, type: 'drawn', ms: 40 });
    expect(button().accessibilityState.disabled).toBe(false);
    fireEvent.press(screen.getByTestId('plan-picture-take'));
    expect(posted().at(-1)?.type).toBe('picture');
    mockMake.mockResolvedValueOnce('run-1');
    page(view);
    await act(async () => Promise.resolve());
    expect(mockMake.mock.calls[0]!.slice(0, 3)).toEqual([
      detail.id,
      detail.current_version,
      { jpeg_base64: 'AAAA', camera: view.camera, fov_deg: 31.5 },
    ]);
  });

  it('says so when the page could not read its view, and sends nothing', async () => {
    mockMake.mockClear();
    show(<Plan3DViewer detail={detail} levelId={level} stale={false} pictures />);
    page({ v: 1, type: 'listening' });
    page({ v: 1, type: 'drawn', ms: 40 });
    fireEvent.press(screen.getByTestId('plan-picture-take'));
    page({ v: 1, type: 'picture_failed' });
    await act(async () => Promise.resolve());
    expect(screen.getByTestId('plan-picture-line').props.children).toBe(
      'The 3D view could not be taken. Try again.',
    );
    expect(mockMake).not.toHaveBeenCalled();
  });
});
