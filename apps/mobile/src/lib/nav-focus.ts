import { useCallback, useContext, useSyncExternalStore } from 'react';
import { NavigationContext } from 'expo-router/react-navigation';

/**
 * Whether the page this is drawn on is the one in front. True outside any page (the app's own
 * overlays), where `useIsFocused` would answer for the whole app or throw.
 */
export function useOnFrontScreen(): boolean {
  const nav = useContext(NavigationContext);
  const subscribe = useCallback(
    (changed: () => void) => {
      const offs = [nav?.addListener('focus', changed), nav?.addListener('blur', changed)];
      return () => offs.forEach((off) => off?.());
    },
    [nav],
  );
  return useSyncExternalStore(subscribe, () => nav?.isFocused() ?? true);
}
