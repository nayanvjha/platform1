'use client';

import { offlineLine } from '@tatva/contracts';
import { Banner } from '../ui/Status';
import { useOnline } from '../ui/useOnline';

/**
 * UX-03 FR-3: the shared offline strip. One global line under the top bar while the browser
 * reports no connection; content stays on screen and screens disable their network actions with a
 * reason beside them. The words come from the shared catalogue (`offlineLine`). `lastSync` adds the
 * clock time of the last save. Console and member shells both mount this one component.
 */
export function OfflineBanner({ lastSync }: { lastSync?: Date | null }) {
  const online = useOnline();
  if (online) return null;
  return <OfflineBannerView lastSync={lastSync} />;
}

export function OfflineBannerView({ lastSync }: { lastSync?: Date | null }) {
  return <Banner tone="warning" icon="offline" global title={offlineLine(lastSync, 'web')} />;
}
