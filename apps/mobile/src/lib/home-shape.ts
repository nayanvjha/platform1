import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { readCache, writeCache } from './offline-cache';

/**
 * How tall each part above the professional Home's blocks was the last time it was drawn (QA-06).
 * On a slow connection the saved blocks open at once with grey space of these heights above them,
 * so the answers land without pushing the page down. Heights only: what a banner or an enquiry said
 * is never kept (P-10, D-P9-71).
 */
const Shape = z.record(z.string(), z.number().positive().max(2000));
export type HomeShape = Record<string, number>;
const KEY = 'pro-home-shape';
/** Parts inside the blocks that answer on their own; kept whenever they are drawn. */
const INNER = ['today', 'badges'];

export function useHomeShape(owner: string | null) {
  const [kept, setKept] = useState<HomeShape | null>(null);
  const heights = useRef<HomeShape>({});
  const drawn = useRef<readonly string[] | null>(null);
  const written = useRef('');

  useEffect(() => {
    if (!owner) return;
    let live = true;
    void readCache(KEY, Shape).then((c) => {
      if (live && c) setKept(c.value);
    });
    return () => {
      live = false;
    };
  }, [owner]);

  const save = useCallback(() => {
    const keys = drawn.current;
    if (!keys || keys.some((k) => !heights.current[k])) return;
    const shape = Object.fromEntries(
      [...keys, ...INNER].flatMap((k) => (heights.current[k] ? [[k, heights.current[k]]] : [])),
    );
    const text = JSON.stringify(shape);
    if (text === written.current) return;
    written.current = text;
    writeCache(KEY, shape);
  }, []);
  /** The parts on screen above the blocks, once everything has answered; null until then. */
  const keep = useCallback(
    (keys: readonly string[] | null) => {
      drawn.current = keys;
      save();
    },
    [save],
  );
  const measure = useCallback(
    (key: string, height: number) => {
      heights.current[key] = Math.round(height);
      save();
    },
    [save],
  );
  return { kept, keep, measure };
}
