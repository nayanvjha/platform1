import type { PublishedConcept, RoomType, TatvaAiConceptList } from '@tatva/contracts';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IdeaTile } from '@/components/canvas/IdeaTile';
import type { MasonryItem, MasonryStatus } from '@/components/canvas/MasonryGrid';
import { PUBLISH_CONCEPT } from '@/components/publications/publish-copy';
import { libraryItem } from '@/components/studio/DesignTile';
import { track } from '@/lib/analytics';
import { NetworkError } from '@/lib/api';
import { useOnReconnect } from '@/lib/connection';
import { publicationsApi } from '@/lib/publications';
import { onSafetyChange } from '@/lib/safety';
import { studioApi } from '@/lib/studio';

type Entry =
  | { kind: 'library'; id: string; design: TatvaAiConceptList['data'][number] }
  /** PT-08 FR-5: one a member published. */
  | { kind: 'member'; id: string; concept: PublishedConcept };
const libraryEntries = (r: TatvaAiConceptList): Entry[] =>
  r.data.map((design) => ({ kind: 'library', id: design.id, design }));
const memberEntries = (data: readonly PublishedConcept[]): Entry[] =>
  data.map((concept) => ({ kind: 'member', id: concept.id, concept }));

/** The same tile as a library concept, with the name the member chose. */
function memberItem(c: PublishedConcept, onPress: () => void): MasonryItem {
  const { url, width: w, height: h } = c.image;
  return {
    id: c.id,
    aspect: w && h ? w / h : 1,
    render: ({ width }) => (
      <IdeaTile
        image={{ uri: url, width: w ?? 4, height: h ?? 3 }}
        room={c.title}
        professional={c.display_name}
        source={c.label}
        name={`${c.title}, ${c.label}. ${PUBLISH_CONCEPT.by(c.display_name)}`}
        width={width}
        onPress={onPress}
      />
    ),
  };
}

interface Page {
  /** What was asked for; an answer for anything else is dropped. */
  key: string;
  data: Entry[];
  cursor: string | null;
  /** Where members' own go on, once the library's pages are done. */
  members: string | null;
  status: MasonryStatus;
  offline: boolean;
}

/**
 * PT-02 FR-6 (D-SMC-16): the pictures behind the Ideas chip "Made with Tatva AI". Read only while the
 * chip is on (`on`), from their own route, and kept apart from the feed's own list, so a concept can
 * never be mixed into it. Each tile carries the label; it opens the design's own page. While members
 * may publish (`membersOn`), the newest of theirs come first and the rest after the library's.
 */
export function useTatvaAiConcepts(on: boolean, room: RoomType | null, membersOn = false) {
  const [tick, setTick] = useState(0);
  const key = `${room ?? ''}:${membersOn ? 'm' : ''}:${tick}`;
  const [page, setPage] = useState<Page | null>(null);
  const shown = on && page?.key === key ? page : null;
  const busy = useRef(false);
  const retry = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!on) return;
    let live = true;
    busy.current = false;
    Promise.all([
      studioApi.tatvaAi(room),
      // Theirs failing never hides the library's.
      membersOn ? publicationsApi.concepts(room).catch(() => null) : null,
    ]).then(
      ([r, own]) => {
        if (!live) return;
        setPage({
          key,
          data: [...memberEntries(own?.data ?? []), ...libraryEntries(r)],
          cursor: r.next_cursor,
          members: own?.next_cursor ?? null,
          status:
            r.data.length + (own?.data.length ?? 0) === 0
              ? 'empty'
              : r.next_cursor || own?.next_cursor
                ? 'loaded'
                : 'end',
          offline: false,
        });
      },
      (err: unknown) => {
        if (!live) return;
        const offline = err instanceof NetworkError;
        setPage({ key, data: [], cursor: null, members: null, status: 'error', offline });
      },
    );
    return () => {
      live = false;
    };
  }, [on, room, key, membersOn]);
  useOnReconnect(on && shown?.offline === true, retry);
  // PT-10 FR-3: a reported concept leaves this list too.
  useEffect(() => onSafetyChange(retry), [retry]);

  const more = useCallback(() => {
    const cursor = shown?.cursor ?? null;
    const members = shown?.members ?? null;
    if ((!cursor && !members) || busy.current) return;
    busy.current = true;
    const patch = (change: (p: Page) => Page) => {
      busy.current = false;
      setPage((p) => (p?.key === key ? change(p) : p));
    };
    const next = cursor
      ? studioApi
          .tatvaAi(room, cursor)
          .then((r) => ({ data: libraryEntries(r), cursor: r.next_cursor, members }))
      : publicationsApi
          .concepts(room, members)
          .then((r) => ({ data: memberEntries(r.data), cursor: null, members: r.next_cursor }));
    next.then(
      (r) =>
        patch((p) => {
          const seen = new Set(p.data.map((d) => d.id));
          return {
            ...p,
            data: [...p.data, ...r.data.filter((d) => !seen.has(d.id))],
            cursor: r.cursor,
            members: r.members,
            status: r.cursor || r.members ? 'loaded' : 'end',
            offline: false,
          };
        }),
      (err: unknown) => {
        const offline = err instanceof NetworkError;
        patch((p) => ({ ...p, status: offline ? 'loaded' : 'error', offline }));
      },
    );
  }, [shown?.cursor, shown?.members, room, key]);

  const data = shown?.data;
  const items: MasonryItem[] = useMemo(
    () =>
      (data ?? []).map((d) =>
        d.kind === 'member'
          ? memberItem(d.concept, () => router.push(`/ideas/member/${d.id}`))
          : libraryItem(d.design, {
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
