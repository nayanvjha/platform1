'use client';

import type { BoardCard } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { listBoards } from '../canvas-client';

/** The member's own boards, most recently edited first; null while they load. */
export function useBoards(): BoardCard[] | null {
  const [boards, setBoards] = useState<BoardCard[] | null>(null);
  useEffect(() => {
    let live = true;
    void listBoards().then((r) => {
      if (live) setBoards(r.ok ? r.data.data : []);
    });
    return () => {
      live = false;
    };
  }, []);
  return boards;
}
