import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ApiError } from '@/lib/api';
import { useMorePages } from './use-more-pages';

interface Page<T> {
  data: T[];
  next_cursor: string | null;
}
const idOf = (i: { id: string }) => i.id;

/**
 * A list of people's own words (PT-09 questions): read each time the screen comes to the front and
 * kept in memory only, never on the phone's storage. `load` must be stable. A failed read keeps
 * what is on screen; `gone` is the server saying the part is switched off or not this person's.
 */
export function usePrivateList<T extends { id: string }>(
  load: (cursor?: string) => Promise<Page<T>>,
) {
  const [state, setState] = useState<{
    load: typeof load;
    first: Page<T> | null;
    failed: boolean;
    gone: boolean;
  } | null>(null);
  const turn = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const first = await load();
      if (mine === turn.current) setState({ load, first, failed: false, gone: false });
    } catch (e) {
      if (mine !== turn.current) return;
      const gone = e instanceof ApiError && (e.status === 404 || e.status === 403);
      setState((s) => ({
        load,
        first: !gone && s?.load === load ? s.first : null,
        failed: true,
        gone,
      }));
    }
  }, [load]);
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  const current = state?.load === load ? state : null;
  const pages = useMorePages(current?.first ?? null, load, idOf);
  return {
    pages,
    loaded: Boolean(current?.first),
    failed: current?.failed ?? false,
    gone: current?.gone ?? false,
    reload,
  };
}
