'use client';

import { PHONE_3D_BRIDGE_VERSION } from '@tatva/contracts';
import {
  EMPTY_SELECTION,
  focusLevel,
  pruneSelection,
  selectOne,
  type SelectionSet,
} from '@tatva/design';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { fromPlanCamera } from '../3d/View3DTools';
import { selectionWords } from '../editor3d/scene-tree';
import { FurnitureFlag } from '../furniture-flag';
import { Plan3dTestHook } from '../plan3d-test-hook';
import { viewJpeg, type ViewCapture } from '../picture/picture-capture';
import type { View3DExtras, View3DPick } from '../View3D';
import { View3D } from '../View3DLazy';
import { EMPTY_PAGE, nativeBridge, onAppMessage, toApp, type NativeBridge } from './bridge';
import styles from './phone3d.module.css';

const noChange = () => () => undefined;
const NONE_HIDDEN: ReadonlySet<string> = new Set();
/** Long enough for the view to draw itself once without the selection's outline. */
const CLEAR_MS = 80;

export const PHONE3D_PAGE_COPY = {
  waiting: 'Getting the model',
  drawing: 'Drawing',
  outside: 'This page opens inside the Tatva app.',
  aria: (floor: string) => `3D view of the ${floor}`,
} as const;

/**
 * AHS-P08.2: the phone 3D viewer's page. Plan Studio's own 3D view, full screen, fed by the app
 * over the WebView bridge. It reads no plan from the network and keeps nothing; the furniture is
 * drawn as the web draws it (true-size boxes; real models need a web session, which the WebView
 * does not have, so they stay boxes).
 */
export function Phone3DPage({ testHook }: { testHook: boolean }) {
  const [page, setPage] = useState(EMPTY_PAGE);
  // Inside the app's WebView there is a bridge; the server assumes so, the browser checks.
  const outside = !useSyncExternalStore(
    noChange,
    () => nativeBridge(window) !== null,
    () => true,
  );
  const native = useRef<NativeBridge | null>(null);
  const reported = useRef(false);
  // 065: a tap on a piece or a room, or on a piece's name, marks it and says its size.
  const [picked, setPicked] = useState<SelectionSet>(EMPTY_SELECTION);
  const marked = useRef(false);
  // "Picture from this view": the 3D view hands over how to take itself as it stands.
  const take = useRef<(() => ViewCapture | null) | null>(null);
  const extras = useMemo<View3DExtras>(
    () => ({
      ceilings: false,
      cameras: false,
      onCaptureReady: (t) => {
        take.current = t;
      },
    }),
    [],
  );
  useEffect(() => {
    if (page.picture === 0) return;
    const hand = () => {
      let made: ReturnType<typeof viewJpeg> = null;
      const view = take.current?.() ?? null;
      try {
        made = view ? viewJpeg(view) : null;
      } catch {
        made = null;
      }
      native.current?.postMessage(
        toApp(
          view && made
            ? { v: PHONE_3D_BRIDGE_VERSION, type: 'picture', camera: view.camera, ...made }
            : { v: PHONE_3D_BRIDGE_VERSION, type: 'picture_failed' },
        ),
      );
    };
    // The outline is ours, not part of the room: it never goes into the picture.
    if (!marked.current) return hand();
    setPicked(EMPTY_SELECTION);
    const t = setTimeout(hand, CLEAR_MS);
    return () => clearTimeout(t);
  }, [page.picture]);

  useEffect(() => {
    const rn = nativeBridge(window);
    if (!rn) return;
    native.current = rn;
    const onMessage = (e: Event) => {
      const data: unknown = (e as MessageEvent<unknown>).data;
      setPage((s) => {
        const r = onAppMessage(s, data);
        if (r.reply) rn.postMessage(toApp(r.reply));
        if (r.state.scene !== s.scene || r.state.levelId !== s.levelId) reported.current = false;
        return r.state;
      });
    };
    window.addEventListener('message', onMessage);
    document.addEventListener('message', onMessage);
    rn.postMessage(toApp({ v: PHONE_3D_BRIDGE_VERSION, type: 'listening' }));
    return () => {
      window.removeEventListener('message', onMessage);
      document.removeEventListener('message', onMessage);
    };
  }, []);

  const floor = useMemo(
    () => (page.scene && page.levelId ? focusLevel(page.scene, page.levelId) : null),
    [page.scene, page.levelId],
  );
  const preset = useMemo(
    () => (page.view ? { camera: fromPlanCamera(page.view.camera), key: page.view.key } : null),
    [page.view],
  );
  const pick = useMemo<View3DPick | null>(() => {
    if (!floor) return null;
    const selection = pruneSelection(floor, picked);
    return {
      selection,
      onSelect: (items) => setPicked(selectOne(items[0] ?? null)),
      hidden: NONE_HIDDEN,
      boxSelect: false,
      words: selectionWords(floor, selection),
      viewer: true,
    };
  }, [floor, picked]);
  useEffect(() => {
    marked.current = (pick?.selection.items.length ?? 0) > 0;
  }, [pick]);
  const post = (m: Parameters<typeof toApp>[0]) => native.current?.postMessage(toApp(m));

  if (outside)
    return (
      <main className={styles.page}>
        <p className={styles.note}>{PHONE3D_PAGE_COPY.outside}</p>
      </main>
    );
  if (!page.scene || !floor)
    return (
      <main className={styles.page}>
        <p className={styles.note} role="status">
          {PHONE3D_PAGE_COPY.waiting}
        </p>
      </main>
    );
  const levelName = floor.levels[0]!.name;
  return (
    <FurnitureFlag.Provider value={true}>
      <Plan3dTestHook.Provider value={testHook}>
        <main className={styles.page} data-testid="phone-3d">
          <View3D
            key={page.frame}
            plan={floor}
            doc={page.scene}
            levelId={page.levelId!}
            mode="orbit"
            preset={preset}
            ariaLabel={PHONE3D_PAGE_COPY.aria(levelName)}
            testName="phone"
            compact
            pick={pick}
            extras={extras}
            loadingText={PHONE3D_PAGE_COPY.drawing}
            onFail={() => post({ v: PHONE_3D_BRIDGE_VERSION, type: 'failed', reason: 'webgl' })}
            onUseIso={() => post({ v: PHONE_3D_BRIDGE_VERSION, type: 'use_iso' })}
            onContextLost={() =>
              post({ v: PHONE_3D_BRIDGE_VERSION, type: 'failed', reason: 'context_lost' })
            }
            onFirstFrame={(ms) => {
              // One report per plan and floor shown; "frame" rebuilds are not timed again.
              if (reported.current) return;
              reported.current = true;
              post({ v: PHONE_3D_BRIDGE_VERSION, type: 'drawn', ms: Math.round(ms) });
            }}
          />
        </main>
      </Plan3dTestHook.Provider>
    </FurnitureFlag.Provider>
  );
}
