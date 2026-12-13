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
import { Modal, StyleSheet, useWindowDimensions, View } from 'react-native';
import type { WebView as WebViewType, WebViewProps } from 'react-native-webview';
import { Button } from '@/components/Button';
import { FilterChip } from '@/components/Display';
import { Banner } from '@/components/States';
import { Text } from '@/components/Text';
import { useIsOffline } from '@/lib/connection';
import {
  allowedNavigation,
  frameMessage,
  PLAN_3D_LOAD_TIMEOUT_MS,
  PLAN_3D_SLOW_MS,
  plan3dAddress,
  plan3dKey,
  plan3dOrigin,
  plan3dReducer,
  plan3dStart,
  showMessage,
  pageSays,
  viewMessage,
} from '@/lib/plan-3d-web';
import { color, space } from '@/theme';
import { PlanIso } from './PlanIso';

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
}: {
  detail: PlanDetail;
  levelId: string;
  /** The screen is showing the copy kept from the last time the plan opened (offline). */
  stale: boolean;
}) {
  const offline = useIsOffline();
  const WebView = useMemo(() => loadWebView(), []);
  const address = plan3dAddress();
  const [iso, setIso] = useState(false);
  const [full, setFull] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const key = `${plan3dKey(detail.id, detail.current_version, detail.scene)}#${attempt}`;
  const [state, dispatch] = useReducer(plan3dReducer, key, plan3dStart);
  useEffect(() => dispatch({ type: 'open', key }), [key]);

  const plan = detail.scene;
  if (stale || offline)
    return (
      <View style={styles.block}>
        <Banner tone="info" title={PLAN_3D_COPY.offline(detail.current_version)} />
        <PlanIso plan={plan} levelId={levelId} />
      </View>
    );
  if (!WebView || !address) return <PlanIso plan={plan} levelId={levelId} />;
  if (state.key === key && state.stage === 'failed')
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
      onIso={() => {
        setFull(false);
        setIso(true);
      }}
      onFull={setFull}
    />
  );
  return full ? (
    <Modal visible animationType="none" onRequestClose={() => setFull(false)}>
      <View style={[styles.full, { backgroundColor: color.bgPage }]}>{body}</View>
    </Modal>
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
  onIso,
  onFull,
}: {
  WebView: WebViewComponent;
  address: string;
  viewKey: string;
  detail: PlanDetail;
  levelId: string;
  stage: ReturnType<typeof plan3dStart>['stage'];
  dispatch: (e: Parameters<typeof plan3dReducer>[1]) => void;
  full: boolean;
  onIso: () => void;
  onFull: (on: boolean) => void;
}) {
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

  // Another floor: the same page draws it (no reload).
  useEffect(() => {
    if (!listening.current || shownLevel.current === levelId) return;
    shownLevel.current = levelId;
    web.current?.postMessage(showMessage(detail.scene, levelId));
    dispatch({ type: 'reshow', key: viewKey });
  }, [levelId, detail.scene, viewKey, dispatch]);

  const send = (data: string) => web.current?.postMessage(data);
  const origin = plan3dOrigin(address);
  return (
    <View style={full ? styles.fullBody : styles.block}>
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
          onMessage={(e) => {
            const raw = e.nativeEvent.data;
            const says = pageSays(raw);
            if (says === 'use_iso') return onIso();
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
      {stage === 'slow' ? (
        <Banner
          tone="info"
          title={PLAN_3D_COPY.slow}
          action={
            <Button
              label={PLAN_3D_COPY.useIso}
              variant="secondary"
              size="md"
              onPress={onIso}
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
          onPress={onIso}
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
