'use client';

import {
  PHONE_WALK_VERSION,
  PhoneWalkToPage,
  readPhone3D,
  type PhoneWalkToApp,
} from '@tatva/contracts';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { nativeBridge } from '../plan-studio/phone3d/bridge';
import type { RoomDrawing } from '../room-view/types';
import styles from './room.module.css';

const Walk = dynamic(() => import('../room-view/walk/Walk'), { ssr: false });
const noChange = () => () => undefined;
const tell = (type: PhoneWalkToApp['type']) =>
  nativeBridge(window)?.postMessage(
    JSON.stringify({ v: PHONE_WALK_VERSION, type } satisfies PhoneWalkToApp),
  );

/** The walk through a planned room inside the phone app, fed by the app and closed by it. */
export function PhoneWalk() {
  const [drawing, setDrawing] = useState<RoomDrawing | null>(null);
  // Inside the app there is a bridge; the server assumes so, the browser checks.
  const outside = !useSyncExternalStore(
    noChange,
    () => nativeBridge(window) !== null,
    () => true,
  );
  useEffect(() => {
    const hear = (e: Event) => {
      const m = readPhone3D(PhoneWalkToPage, (e as MessageEvent<unknown>).data);
      if (m) setDrawing(m.drawing as unknown as RoomDrawing);
    };
    // The app's messages arrive on `window` on iOS and on `document` on Android.
    window.addEventListener('message', hear);
    document.addEventListener('message', hear);
    tell('listening');
    return () => {
      window.removeEventListener('message', hear);
      document.removeEventListener('message', hear);
    };
  }, []);
  const close = useCallback(() => tell('closed'), []);
  const fail = useCallback(() => tell('failed'), []);

  if (drawing)
    return <Walk drawing={drawing} label="Your planned room" onClose={close} onFail={fail} />;
  return (
    <p className={styles.opening} role="status">
      {outside ? 'This page opens inside the Tatva app.' : 'Opening your room'}
    </p>
  );
}
