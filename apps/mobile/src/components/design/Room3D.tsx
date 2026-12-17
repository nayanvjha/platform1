import type { DesignSceneV2, RoomCameraView } from '@tatva/contracts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { WebView as WebViewType } from 'react-native-webview';
import { loadWebView } from '@/components/plans/Plan3DViewer';
import { freeView, readRoomPage, roomMesh, roomPage } from '@/lib/room-visual';
import { color } from '@/theme';
import { IsoView } from './IsoView';

const WebView = loadWebView();

/**
 * The room in 3D from its stored sizes, on the phone itself (no network). The same solids, camera
 * and light as the drawing a picture is made from. Without a web view or a graphics context it
 * falls back to the plain isometric view.
 */
export function Room3D({
  scene,
  camera,
  label,
  onTurned,
}: {
  scene: DesignSceneV2;
  camera: RoomCameraView;
  label: string;
  /** The person turned the view: a view of their own. */
  onTurned: (c: RoomCameraView) => void;
}) {
  const web = useRef<WebViewType | null>(null);
  const [state, setState] = useState<'starting' | 'ready' | 'failed'>('starting');
  const page = useMemo(() => roomPage(color.bgSunken), []);
  const mesh = useMemo(() => JSON.stringify(roomMesh(scene)), [scene]);
  // The view the page itself turned to is already on screen.
  const own = useRef<string | null>(null);

  useEffect(() => {
    if (state === 'ready') web.current?.injectJavaScript(`window.showRoom(${mesh});true;`);
  }, [state, mesh]);
  useEffect(() => {
    const view = JSON.stringify(camera);
    if (state !== 'ready' || own.current === view) return;
    web.current?.injectJavaScript(`window.showView(${view});true;`);
  }, [state, camera]);

  if (!WebView || state === 'failed') return <IsoView scene={scene} />;
  return (
    <View style={s.fill} accessible accessibilityLabel={label} testID="room-3d">
      <WebView
        ref={web}
        source={{ html: page }}
        originWhitelist={['about:*']}
        javaScriptEnabled
        nestedScrollEnabled
        scrollEnabled={false}
        overScrollMode="never"
        setSupportMultipleWindows={false}
        style={s.web}
        onError={() => setState('failed')}
        onRenderProcessGone={() => setState('failed')}
        onMessage={(e) => {
          const says = readRoomPage(e.nativeEvent.data);
          if (says?.type === 'ready') setState('ready');
          if (says?.type === 'failed') setState('failed');
          if (says?.type === 'turned') {
            const view = freeView(says);
            own.current = JSON.stringify(view);
            onTurned(view);
          }
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  web: { flex: 1, backgroundColor: color.bgSunken },
});
