import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { boardsApi } from './boards';
import { useReloadOnReturn } from './reload-on-return';

/**
 * Which ideas already sit on the member's own boards, so a feed shows the filled bookmark after a
 * restart too. Read once, and again on coming back (a photo may have been taken off its board).
 * What the member does here wins over an answer that was already on its way. While `on` is false,
 * or when the read fails, only this visit's saves show, as before.
 */
export function useSavedIdeas(on: boolean): {
  saved: ReadonlySet<string>;
  mark: (id: string, saved: boolean) => void;
} {
  const [read, setRead] = useState<readonly string[]>([]);
  const [here, setHere] = useState<ReadonlyMap<string, boolean>>(new Map());
  const hereRef = useRef(here);
  const write = useCallback((next: ReadonlyMap<string, boolean>) => {
    hereRef.current = next;
    setHere(next);
  }, []);
  const latest = useRef(0);
  const load = useCallback(() => {
    if (!on) return;
    const mine = ++latest.current;
    const before = hereRef.current;
    boardsApi.savedIdeas().then(
      (r) => {
        if (mine !== latest.current) return;
        setRead(r.portfolio_image_ids);
        // Marks made before this read are in its answer; later ones stay on top of it.
        write(hereRef.current === before ? new Map() : changedSince(before, hereRef.current));
      },
      () => undefined,
    );
  }, [on, write]);
  useEffect(() => {
    load();
    return () => {
      latest.current += 1;
    };
  }, [load]);
  useReloadOnReturn(load);
  const mark = useCallback(
    (id: string, saved: boolean) => write(new Map(hereRef.current).set(id, saved)),
    [write],
  );
  const saved = useMemo(() => {
    const all = new Set(on ? read : []);
    for (const [id, is] of here) {
      if (is) all.add(id);
      else all.delete(id);
    }
    return all;
  }, [on, read, here]);
  return { saved, mark };
}

/** The marks in `now` that `before` did not hold with the same answer. */
function changedSince(before: ReadonlyMap<string, boolean>, now: ReadonlyMap<string, boolean>) {
  return new Map([...now].filter(([id, is]) => before.get(id) !== is));
}
