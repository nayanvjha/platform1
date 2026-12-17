import { useEffect, useState } from 'react';
import { countUnsavedCanvases } from '@/lib/kept-canvases';
import { Banner } from './States';

export const unsavedOnPhone = (n: number) => ({
  title:
    n === 1
      ? '1 canvas or board has changes Tatva has not received'
      : `${n} canvases or boards have changes Tatva has not received`,
  message: 'Logging out removes them from this phone. To keep them, open each one online first.',
});

/** Said in a log out question, because logging out removes the phone's copies. Quiet when none. */
export function UnsavedOnPhone() {
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    void countUnsavedCanvases().then((found) => {
      if (live) setN(found);
    });
    return () => {
      live = false;
    };
  }, []);
  return n ? <Banner tone="warning" {...unsavedOnPhone(n)} /> : null;
}
