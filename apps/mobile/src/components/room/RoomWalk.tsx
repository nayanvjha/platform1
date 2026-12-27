import {
  PHONE_WALK_PATH,
  PHONE_WALK_VERSION,
  PhoneWalkToApp,
  readPhone3D,
  type PhoneWalkToPage,
} from '@tatva/contracts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { WebView as WebViewType } from 'react-native-webview';
import { Button } from '@/components/Button';
import { loadWebView } from '@/components/plans/Plan3DViewer';
import { Text } from '@/components/Text';
import { TurnModal } from '@/components/TurnModal';
import { websiteUrl } from '@/lib/links';
import { allowedNavigation, PLAN_3D_LOAD_TIMEOUT_MS, plan3dOrigin } from '@/lib/plan-3d-web';
import { color, space } from '@/theme';
import { THREE_D, WALK } from './copy';

type Drawing = PhoneWalkToPage['drawing'];

/**
 * "Stand inside": the website's own walk through the planned room, full screen in a WebView. The
 * app hands it the drawing it holds; no sign-in, cookie or room id goes with it. When this phone or
 * this build cannot show it, the room can still be turned as before.
 */
export function RoomWalk({ drawing }: { drawing: Drawing }) {
  const WebView = useMemo(() => loadWebView(), []);
  const address = websiteUrl(PHONE_WALK_PATH);
  const [open, setOpen] = useState(false);
  const [trouble, setTrouble] = useState<'failed' | 'unreachable' | null>(null);
  const end = (why: typeof trouble) => {
    setOpen(false);
    setTrouble(why);
  };
  if (!WebView || !address) return null;
  if (trouble === 'failed')
    return (
      <Text variant="small" tone="secondary">
        {WALK.failed}
      </Text>
    );
  return (
    <>
      <Button
        label={THREE_D.stand}
        variant="secondary"
        onPress={() => {
          setTrouble(null);
          setOpen(true);
        }}
        testID="room-walk-open"
      />
      {trouble ? (
        <Text variant="small" tone="secondary" accessibilityLiveRegion="polite">
          {WALK.unreachable}
        </Text>
      ) : null}
      {open ? (
        <TurnModal visible animationType="fade" onRequestClose={() => end(null)}>
          <Inside WebView={WebView} address={address} drawing={drawing} onEnd={end} />
        </TurnModal>
      ) : null}
    </>
  );
}

function Inside({
  WebView,
  address,
  drawing,
  onEnd,
}: {
  WebView: NonNullable<ReturnType<typeof loadWebView>>;
  address: string;
  drawing: Drawing;
  onEnd: (why: 'failed' | 'unreachable' | null) => void;
}) {
  // The window is drawn under the status bar and the gesture bar.
  const insets = useSafeAreaInsets();
  const web = useRef<WebViewType | null>(null);
  const [heard, setHeard] = useState(false);
  const ended = useRef(onEnd);
  useEffect(() => {
    ended.current = onEnd;
  });
  useEffect(() => {
    if (heard) return;
    const t = setTimeout(() => ended.current('unreachable'), PLAN_3D_LOAD_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [heard]);
  // The walk is the largest thing the app holds, so it goes first when memory runs short.
  useEffect(() => {
    const sub = AppState.addEventListener('memoryWarning', () => ended.current('failed'));
    return () => sub.remove();
  }, []);
  const origin = plan3dOrigin(address);
  return (
    <View style={[styles.full, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <WebView
        ref={web}
        testID="room-walk"
        accessibilityLabel={WALK.label}
        source={{ uri: address }}
        originWhitelist={origin ? [origin] : []}
        onShouldStartLoadWithRequest={(r) => allowedNavigation(r.url, address)}
        setSupportMultipleWindows={false}
        allowsLinkPreview={false}
        thirdPartyCookiesEnabled={false}
        sharedCookiesEnabled={false}
        javaScriptEnabled
        // A drag looks round the room; the page itself never moves.
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        style={styles.web}
        onError={() => onEnd('unreachable')}
        onHttpError={() => onEnd('unreachable')}
        onRenderProcessGone={() => onEnd('failed')}
        onContentProcessDidTerminate={() => onEnd('failed')}
        onMessage={(e) => {
          const says = readPhone3D(PhoneWalkToApp, e.nativeEvent.data)?.type;
          if (says === 'closed') return onEnd(null);
          if (says === 'failed') return onEnd('failed');
          if (says !== 'listening') return;
          setHeard(true);
          const m: PhoneWalkToPage = { v: PHONE_WALK_VERSION, type: 'walk', drawing };
          web.current?.postMessage(JSON.stringify(m));
        }}
      />
      {heard ? null : (
        <View style={styles.wait}>
          <Text variant="bodyLg" tone="secondary" accessibilityLiveRegion="polite">
            {WALK.opening}
          </Text>
          <Button
            label={WALK.back}
            variant="secondary"
            size="md"
            fullWidth={false}
            onPress={() => onEnd(null)}
            testID="room-walk-back"
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: color.bgPage },
  web: { flex: 1, backgroundColor: color.bgPage },
  wait: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[16],
    backgroundColor: color.bgPage,
  },
});
