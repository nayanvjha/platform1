'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { syncAccessibility } from './client';

/**
 * SMC-29: reads the member's choices once when a member page opens, so this browser follows a
 * change made elsewhere. The settings page reads them itself.
 */
export function AccessibilitySync() {
  const own = usePathname() === '/account/accessibility';
  const asked = useRef(false);
  useEffect(() => {
    if (own || asked.current) return;
    asked.current = true;
    void syncAccessibility();
  }, [own]);
  return null;
}
