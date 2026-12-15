import { useFocusEffect, useNavigation } from 'expo-router';
import { useCallback } from 'react';

interface TabState {
  index: number;
  routes: { key: string; name: string; params?: object }[];
  history: { type: string; key: string }[];
}
interface TabNavigation {
  dispatch: (thunk: (state: TabState) => { type: 'RESET'; payload: object }) => void;
}

/**
 * SMC-16 (3a.7, 3a.10): moves from the old Discover root ("/") to the tab that replaced it. A plain
 * Redirect would leave "/" in the back history, and Android back would bounce between the two
 * instead of leaving the app, so this takes the old root out of the history as it moves.
 */
export function ShellRedirect({
  to,
  segment,
  category,
  area,
}: {
  to: 'home' | 'community';
  segment?: string;
  category?: string;
  area?: string;
}) {
  const navigation = useNavigation() as unknown as TabNavigation;
  useFocusEffect(
    useCallback(() => {
      navigation.dispatch((state) => {
        const from = state.routes[state.index]!.key;
        const index = state.routes.findIndex((r) => r.name === to);
        const target = state.routes[index]!;
        const params = Object.fromEntries(
          Object.entries({ segment, category, area }).filter(([, v]) => v !== undefined),
        );
        return {
          type: 'RESET',
          payload: {
            ...state,
            index,
            routes: state.routes.map((r) => (r.name === to ? { ...r, params } : r)),
            history: [
              ...state.history.filter((h) => h.key !== from && h.key !== target.key),
              { type: 'route', key: target.key },
            ],
          },
        };
      });
    }, [navigation, to, segment, category, area]),
  );
  return null;
}
