import { useCallback, useRef, useState } from 'react';

interface Page<T> {
  data: T[];
  next_cursor: string | null;
}

/**
 * "Show more" over a first page that is read elsewhere: the later pages are kept beside it and
 * dropped when the first page is read again. A late answer for an older first page is ignored.
 */
export function useMorePages<T>(
  first: Page<T> | null,
  load: (cursor: string) => Promise<Page<T>>,
  idOf: (item: T) => string,
) {
  const [state, setState] = useState<{
    first: Page<T>;
    extra: T[];
    cursor: string | null;
    status: 'idle' | 'loading' | 'failed';
  } | null>(null);
  const mine = first && state?.first === first ? state : null;
  const cursor = mine ? mine.cursor : (first?.next_cursor ?? null);
  const status = mine?.status ?? 'idle';
  const extra = mine?.extra;
  const busy = useRef<Page<T> | null>(null);

  const more = useCallback(async () => {
    if (!first || !cursor || busy.current === first) return;
    busy.current = first;
    const before = extra ?? [];
    setState({ first, extra: before, cursor, status: 'loading' });
    const settle = (next: { extra: T[]; cursor: string | null; status: 'idle' | 'failed' }) => {
      if (busy.current === first) busy.current = null;
      setState((s) => (s?.first === first ? { first, ...next } : s));
    };
    try {
      const page = await load(cursor);
      settle({ extra: [...before, ...page.data], cursor: page.next_cursor, status: 'idle' });
    } catch {
      settle({ extra: before, cursor, status: 'failed' });
    }
  }, [first, cursor, extra, load]);

  // A home published while paging moves the pages by one: never the same row twice.
  const seen = new Set<string>();
  const items = [...(first?.data ?? []), ...(extra ?? [])].filter((i) => {
    const id = idOf(i);
    return seen.has(id) ? false : (seen.add(id), true);
  });
  return { items, hasMore: cursor !== null, status, more };
}
