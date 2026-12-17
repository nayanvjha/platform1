import type { PlanDetail } from '@tatva/contracts';
import {
  type ComponentType,
  type RefObject,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { AppState, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { WebView as WebViewType, WebViewProps } from 'react-native-webview';
import { Button } from '@/components/Button';
import { FilterChip } from '@/components/Display';
import { Banner } from '@/components/States';
import { Text } from '@/components/Text';
import { track } from '@/lib/analytics';
import { useIsOffline } from '@/lib/connection';
import {
  choose3dStart,
  type FallbackReason,
  readDeviceProfile,
  recall3dFallback,
  remember3dFallback,
  type Start3D,
} from '@/lib/plan-3d-tier';
import {
  allowedNavigation,
  frameMessage,
  PLAN_3D_LOAD_TIMEOUT_MS,
  PLAN_3D_SLOW_MS,
  plan3dAddress,
  plan3dKey,
  plan3dOrigin,
  plan3dReducer,
  type Plan3DState,
  plan3dStart,
  showMessage,
  pageSays,
  pictureMessage,
  takenView,
  viewMessage,
} from '@/lib/plan-3d-web';
import { color, space } from '@/theme';
import { PlanIso } from './PlanIso';
import { PlanPictures, useTakenView } from './PlanPictures';
import { TurnModal } from '@/components/TurnModal';

/** Every word of the phone 3D viewer (AHS-P08.2; doc 24 section 6). No em dashes. */
export const PLAN_3D_COPY = {
  getting: 'Getting the model',
  drawing: 'Drawing',
  slow: '3D is slow on this phone. The Isometric view is lighter.',
  useIso: 'Use Isometric',
  failed: '3D did not open. Showing the plan.',
  tryAgain: 'Try 3D again',
  offline: (v: number) => `Offline, showing saved copy from v${v}`,
  iso: 'Isometric',
  show3d: 'Show in 3D',
  reset: 'Reset view',
  /** 065: how to move it, in sight and not only spoken. */
  hint: 'Drag to turn the view. Pinch to zoom.',
  fullScreen: 'Full screen',
  close: 'Close',
  savedViews: 'Saved views',
  label: 'Your plan in 3D. Drag with one finger to turn, pinch to zoom, or use the buttons.',
} as const;

type WebViewComponent = ComponentType<WebViewProps & { ref?: RefObject<WebViewType | null> }>;

/**
 * The WebView module, or null when this build of the app does not carry it. The import is guarded
 * so a JavaScript update that reaches an older build falls back to the Isometric view instead of
 * crashing (app 0.4.0 carries the module; runtimeVersion follows the app version).
 */
export function loadWebView(
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  load: () => unknown = () => require('react-native-webview'),
): WebViewComponent | null {
  try {
    const m = load() as { WebView?: WebViewComponent } | null;
    return m?.WebView ?? null;
  } catch {
    return null;
  }
}

/** The start choice for this phone (D-AHS-16); a phone that cannot be read opens the web 3D view. */
function startForThisPhone(): Start3D {
  try {
    return choose3dStart(readDeviceProfile());
  } catch {
    return 'web';
  }
}

/** Reasons that keep the drawn view for the rest of the visit: retrying could end the same way. */
const KEPT_FOR_VISIT: ReadonlySet<FallbackReason> = new Set([
  'context_lost',
  'process_gone',
  'memory_warning',
]);

/**
 * AHS-P08.2: the plan viewer's 3D tab while `phone_3d` is on. Plan Studio's own 3D view in a
 * WebView, fed the plan this screen already holds (D-AHS-08, provisional). Falls back to the SVG
 * Isometric view when the WebView module or the website address is missing, when offline or showing
 * a saved copy, when the page fails or never answers, or when the person picks Isometric.
 */
export function Plan3DViewer({
  detail,
  levelId,
  stale,
  pictures = false,
}: {
  detail: PlanDetail;
  levelId: string;
  /** "Picture from this view": `plan_picture_from_view` is on and the person may change the plan. */
  pictures?: boolean;
  /** The screen is showing the copy kept from the last time the plan opened (offline). */
  stale: boolean;
}) {
  const offline = useIsOffline();
  const WebView = useMemo(() => loadWebView(), []);
  const address = plan3dAddress();
  const start = useMemo(() => startForThisPhone(), []);
  const [iso, setIso] = useState(start === 'orbit');
  const [full, setFull] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const key = `${plan3dKey(detail.id, detail.current_version, detail.scene)}#${attempt}`;
  const [state, dispatch] = useReducer(plan3dReducer, key, plan3dStart);
  useEffect(() => dispatch({ type: 'open', key }), [key]);
  // A WebView that ended for this plan in this visit stays closed; the re-render reads it back.
  const [, setEnded] = useState(0);
  const failedNow: Plan3DState['reason'] =
    state.key === key && state.stage === 'failed' ? state.reason : null;
  const kept =
    recall3dFallback(detail.id) ?? (failedNow && KEPT_FOR_VISIT.has(failedNow) ? failedNow : null);
  const could3d = !!WebView && !!address;

  // Analytics (doc 08 section 4.2 item 4): why the drawn view shows, and the page's first frame.
  const away = stale || offline;
  useEffect(() => {
    if (away && could3d) track('plan_3d_fallback', { reason: 'offline' });
  }, [away, could3d]);
  useEffect(() => {
    if (start === 'orbit' && could3d) track('plan_3d_fallback', { reason: 'device_class' });
  }, [start, could3d]);
  useEffect(() => {
    if (!failedNow) return;
    if (KEPT_FOR_VISIT.has(failedNow)) remember3dFallback(detail.id, failedNow);
    track('plan_3d_fallback', { reason: failedNow });
  }, [failedNow, key, detail.id]);
  const drawnMs = state.key === key ? state.ms : null;
  useEffect(() => {
    if (drawnMs !== null) track('plan_3d_drawn', { ms: Math.round(drawnMs) });
  }, [drawnMs, key]);

  const plan = detail.scene;
  if (away)
    return (
      <View style={styles.block}>
        <Banner tone="info" title={PLAN_3D_COPY.offline(detail.current_version)} />
        <PlanIso plan={plan} levelId={levelId} />
      </View>
    );
  if (!WebView || !address) return <PlanIso plan={plan} levelId={levelId} />;
  if (kept)
    return (
      <View style={styles.block}>
        <Banner tone="warning" title={PLAN_3D_COPY.failed} />
        <PlanIso plan={plan} levelId={levelId} />
      </View>
    );
  if (failedNow)
    return (
      <View style={styles.block}>
        <Banner tone="warning" title={PLAN_3D_COPY.failed} />
        <Button
          label={PLAN_3D_COPY.tryAgain}
          variant="secondary"
          onPress={() => setAttempt((n) => n + 1)}
          testID="plan-3d-retry"
        />
        <PlanIso plan={plan} levelId={levelId} />
      </View>
    );
  if (iso)
    return (
      <View style={styles.block}>
        <Button
          label={PLAN_3D_COPY.show3d}
          variant="secondary"
          onPress={() => setIso(false)}
          testID="plan-3d-show"
        />
        <PlanIso plan={plan} levelId={levelId} />
      </View>
    );
  const body = (
    <Viewer3DBody
      WebView={WebView}
      address={address}
      viewKey={key}
      detail={detail}
      levelId={levelId}
      stage={state.key === key ? state.stage : 'getting'}
      dispatch={dispatch}
      full={full}
      pictures={pictures}
      onIso={(slow) => {
        if (slow) track('plan_3d_fallback', { reason: 'slow_choice' });
        setFull(false);
        setIso(true);
      }}
      onFull={setFull}
      onEnd={(reason) => {
        setFull(false);
        if (reason === 'process_gone') return dispatch({ type: 'gone', key });
        remember3dFallback(detail.id, reason);
        track('plan_3d_fallback', { reason });
        setEnded((n) => n + 1);
      }}
    />
  );
  return full ? (
    <TurnModal visible animationType="none" onRequestClose={() => setFull(false)}>
      <View style={[styles.full, { backgroundColor: color.bgPage }]}>{body}</View>
    </TurnModal>
  ) : (
    body
  );
}

function Viewer3DBody({
  WebView,
  address,
  viewKey,
  detail,
  levelId,
  stage,
  dispatch,
  full,
  pictures,
  onIso,
  onFull,
  onEnd,
}: {
  WebView: WebViewComponent;
  address: string;
  viewKey: string;
  detail: PlanDetail;
  levelId: string;
  stage: ReturnType<typeof plan3dStart>['stage'];
  dispatch: (e: Parameters<typeof plan3dReducer>[1]) => void;
  full: boolean;
  pictures: boolean;
  /** `slow`: chosen from the slow note (the banner or the page's own), not the plain button. */
  onIso: (slow: boolean) => void;
  onFull: (on: boolean) => void;
  /** The WebView process ended or the phone warned of low memory: the drawn view for the visit. */
  onEnd: (reason: 'process_gone' | 'memory_warning') => void;
}) {
  // Full screen is its own window, drawn under the status bar and the gesture bar.
  const insets = useSafeAreaInsets();
  const web = useRef<WebViewType | null>(null);
  const { height } = useWindowDimensions();
  const listening = useRef(false);
  const shownLevel = useRef<string | null>(null);
  const cameras = detail.scene.cameras ?? [];

  // The page answers or 3D did not open; a slow first frame offers the Isometric view.
  useEffect(() => {
    listening.current = false;
    shownLevel.current = null;
    const slow = setTimeout(() => dispatch({ type: 'slow_timer', key: viewKey }), PLAN_3D_SLOW_MS);
    const load = setTimeout(
      () => dispatch({ type: 'load_timer', key: viewKey }),
      PLAN_3D_LOAD_TIMEOUT_MS,
    );
    return () => {
      clearTimeout(slow);
      clearTimeout(load);
    };
  }, [viewKey, dispatch]);

  // A memory warning while the WebView shows: release it and keep the drawn view (D-AHS-16).
  const onEndRef = useRef(onEnd);
  useEffect(() => {
    onEndRef.current = onEnd;
  });
  useEffect(() => {
    const sub = AppState.addEventListener('memoryWarning', () =>
      onEndRef.current('memory_warning'),
    );
    return () => sub.remove();
  }, []);

  // Another floor: the same page draws it (no reload).
  useEffect(() => {
    if (!listening.current || shownLevel.current === levelId) return;
    shownLevel.current = levelId;
    web.current?.postMessage(showMessage(detail.scene, levelId));
    dispatch({ type: 'reshow', key: viewKey });
  }, [levelId, detail.scene, viewKey, dispatch]);

  const send = (data: string) => web.current?.postMessage(data);
  const origin = plan3dOrigin(address);
  const view = useTakenView(() => send(pictureMessage()));
  return (
    <View
      style={
        full
          ? [
              styles.fullBody,
              { paddingTop: insets.top + space[8], paddingBottom: insets.bottom + space[12] },
            ]
          : styles.block
      }
    >
      <View
        style={[styles.frame, full ? styles.fill : { height: Math.round(height * 0.6) }]}
        accessibilityLabel={PLAN_3D_COPY.label}
      >
        <WebView
          key={viewKey}
          ref={web}
          testID="plan-3d-webview"
          source={{ uri: address }}
          originWhitelist={origin ? [origin] : []}
          onShouldStartLoadWithRequest={(r) => allowedNavigation(r.url, address)}
          setSupportMultipleWindows={false}
          allowsLinkPreview={false}
          thirdPartyCookiesEnabled={false}
          sharedCookiesEnabled={false}
          javaScriptEnabled
          style={styles.fill}
          onError={() => dispatch({ type: 'load_error', key: viewKey })}
          onHttpError={() => dispatch({ type: 'load_error', key: viewKey })}
          onRenderProcessGone={() => onEnd('process_gone')}
          onContentProcessDidTerminate={() => onEnd('process_gone')}
          onMessage={(e) => {
            const raw = e.nativeEvent.data;
            const says = pageSays(raw);
            if (says === 'use_iso') return onIso(true);
            const taken = takenView(raw);
            if (taken !== undefined) return view.answer(taken);
            dispatch({ type: 'page', key: viewKey, raw });
            if (!listening.current && says === 'listening') {
              listening.current = true;
              shownLevel.current = levelId;
              send(showMessage(detail.scene, levelId));
            }
          }}
        />
        {stage === 'getting' || stage === 'drawing' ? (
          <View style={styles.stage} pointerEvents="none">
            <Text variant="bodyLg" tone="secondary" accessibilityLiveRegion="polite">
              {stage === 'getting' ? PLAN_3D_COPY.getting : PLAN_3D_COPY.drawing}
            </Text>
          </View>
        ) : null}
      </View>
      <Text variant="small" tone="secondary">
        {PLAN_3D_COPY.hint}
      </Text>
      {stage === 'slow' ? (
        <Banner
          tone="info"
          title={PLAN_3D_COPY.slow}
          action={
            <Button
              label={PLAN_3D_COPY.useIso}
              variant="secondary"
              size="md"
              onPress={() => onIso(true)}
              testID="plan-3d-use-iso"
            />
          }
        />
      ) : null}
      <View style={styles.row}>
        <Button
          label={PLAN_3D_COPY.iso}
          variant="secondary"
          size="md"
          onPress={() => onIso(false)}
          testID="plan-3d-iso"
        />
        <Button
          label={PLAN_3D_COPY.reset}
          variant="secondary"
          size="md"
          onPress={() => send(frameMessage())}
          testID="plan-3d-reset"
        />
        <Button
          label={full ? PLAN_3D_COPY.close : PLAN_3D_COPY.fullScreen}
          variant="secondary"
          size="md"
          onPress={() => onFull(!full)}
          testID="plan-3d-full"
        />
      </View>
      {cameras.length ? (
        <View style={styles.row} accessibilityLabel={PLAN_3D_COPY.savedViews}>
          {cameras.map((c) => (
            <FilterChip
              key={c.name}
              label={c.name}
              selected={false}
              onPress={() => send(viewMessage(c.name))}
            />
          ))}
        </View>
      ) : null}
      {pictures && !full ? (
        <PlanPictures
          planId={detail.id}
          version={detail.current_version}
          ready={stage === 'ready' || stage === 'slow'}
          take={view.take}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: space[8] },
  full: { flex: 1 },
  fullBody: { flex: 1, gap: space[8], padding: space[12] },
  fill: { flex: 1 },
  frame: { overflow: 'hidden', backgroundColor: color.bgSunken },
  stage: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});
