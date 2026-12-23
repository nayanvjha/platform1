'use client';

import type { SetLastOpened } from '@tatva/contracts';
import { useEffect } from 'react';
import { memberFetch } from '@/lib/member-api';

/**
 * INT-08 FR-3: remembers the Project or Job on this page as where the member left off. The server
 * refuses one that is not theirs; a failed write is dropped and Home offers the one before it.
 */
export function RememberOpened({ kind, id }: SetLastOpened) {
  useEffect(() => {
    void memberFetch('/me/last-project', null, { method: 'PUT', body: { kind, id } });
  }, [kind, id]);
  return null;
}
