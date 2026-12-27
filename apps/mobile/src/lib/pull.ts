import { useState } from 'react';
import { useIsOffline } from './connection';

/** What a page needs to be pulled down and read again. */
export interface Pull {
  refreshing: boolean;
  onRefresh: () => void;
  /** Offline there is nothing newer to read, so the pull does nothing. */
  disabled: boolean;
}

/**
 * Pull to refresh over `useLoad` parts: `reload` reads them again and `reading` says whether they are
 * still on their way. The spinner is for a pull only; a page that reads itself again on return does
 * so quietly.
 */
export function usePull(reading: boolean, reload: () => void): Pull {
  const offline = useIsOffline();
  const [pulled, setPulled] = useState(false);
  // The parts have answered: the next quiet read shows no spinner.
  if (pulled && !reading) setPulled(false);
  return {
    refreshing: pulled && !offline,
    onRefresh: () => {
      setPulled(true);
      reload();
    },
    disabled: offline,
  };
}
