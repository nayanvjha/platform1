import { useCallback, useEffect, useRef, useState } from 'react';
import type { ZodType } from 'zod';
import { readCache, writeCache } from './offline-cache';

/**
 * QA-06: the numbers a Home row said last time, so on a slow connection it opens with them and the
 * answer changes nothing when nothing has changed. Numbers only: no name, message, banner or badge
 * is kept (P-10, D-P9-71). `undefined` until the phone has looked, `null` when nothing is kept.
 * The copy is per account, wiped at sign-out and gone after 24 hours, as every other one.
 */
export function useKeptCounts<T>(key: string, schema: ZodType<T>) {
  const [kept, setKept] = useState<T | null | undefined>(undefined);
  const answered = useRef(false);
  useEffect(() => {
    let live = true;
    void readCache(key, schema).then(
      (c) => live && !answered.current && setKept(c?.value ?? null),
      () => live && !answered.current && setKept(null),
    );
    return () => {
      live = false;
    };
  }, [key, schema]);
  const keep = useCallback(
    (value: T) => {
      answered.current = true;
      writeCache(key, value);
    },
    [key],
  );
  return { kept, keep };
}
