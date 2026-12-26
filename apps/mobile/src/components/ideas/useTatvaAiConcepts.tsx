import type { RoomType, TatvaAiConceptList } from '@tatva/contracts';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MasonryItem, MasonryStatus } from '@/components/canvas/MasonryGrid';
import { libraryItem } from '@/components/studio/DesignTile';
import { track } from '@/lib/analytics';
import { NetworkError } from '@/lib/api';
import { useOnReconnect } from '@/lib/connection';
import { onSafetyChange } from '@/lib/safety';
import { studioApi } from '@/lib/studio';

type Concept = TatvaAiConceptList['data'][number];
interface Page {
  /** What was asked for; an answer for anything else is dropped. */
  key: string;
  data: Concept[];
  cursor: string | null;
  status: MasonryStatus;
  offline: boolean;
}

/**
 * PT-02 FR-6 (D-SMC-16): the pictures behind the Ideas chip "Made with Tatva AI". Read only while the
 * chip is on (`on`), from their own route, and kept apart from the feed's own list, so a concept can
 * never be mixed into it. Each tile carries the label; it opens the design's own page.
 */
export function useTatvaAiConcepts(on: boolean, room: RoomType | null) {
  const [tick, setTick] = useState(0);
  const key = `${room ?? ''}:${tick}`;
  const [page, setPage] = useState<Page | null>(null);
  const shown = on && page?.key === key ? page : null;
  const busy = useRef(false);
  const retry = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!on) return;
    let live = true;
    busy.current = false;
    studioApi.tatvaAi(room).then(
      (r) => {
        if (!live) return;
        setPage({
          key,
          data: r.data,
          cursor: r.next_cursor,
          status: r.data.length === 0 ? 'empty' : r.next_cursor ? 'loaded' : 'end',
          offline: false,
        });
      },
      (err: unknown) => {
        if (!live) return;
        const offline = err instanceof NetworkError;
        setPage({ key, data: [], cursor: null, status: 'error', offline });
      },
    );
    return () => {
      live = false;
    };
  }, [on, room, key]);
  useOnReconnect(on && shown?.offline === true, retry);
  // PT-10 FR-3: a reported concept leaves this list too.
  useEffect(() => onSafetyChange(retry), [retry]);

  const more = useCallback(() => {
    const cursor = shown?.cursor;
    if (!cursor || busy.current) return;
    busy.current = true;
    const patch = (next: (p: Page) => Page) => {
      busy.current = false;
      setPage((p) => (p?.key === key ? next(p) : p));
    };
    studioApi.tatvaAi(room, cursor).then(
      (r) =>
        patch((p) => {
          const seen = new Set(p.data.map((d) => d.id));
          return {
            ...p,
            data: [...p.data, ...r.data.filter((d) => !seen.has(d.id))],
            cursor: r.next_cursor,
            status: r.next_cursor ? 'loaded' : 'end',
            offline: false,
          };
        }),
      (err: unknown) => {
        const offline = err instanceof NetworkError;
        patch((p) => ({ ...p, status: offline ? 'loaded' : 'error', offline }));
      },
    );
  }, [shown?.cursor, room, key]);

  const data = shown?.data;
  const items: MasonryItem[] = useMemo(
    () =>
      (data ?? []).map((d) =>
        libraryItem(d, {
          onPress: () => {
            track('studio_design_opened', { design_id: d.id, from: 'canvas' }, 'C-01');
            router.push(`/studio/library/${d.id}`);
          },
        }),
      ),
    [data],
  );
  return {
    items,
    status: shown?.status ?? 'loading',
    offline: shown?.offline ?? false,
    more,
    retry,
  };
}
