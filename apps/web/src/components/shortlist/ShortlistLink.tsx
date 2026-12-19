'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { shortlistApi } from './shortlist-client';

/**
 * HZ-08: "Shortlist" link on a project, drawn only while the shortlist route answers (the switch
 * `mvx_shortlist` is on and the caller is on the project); nothing otherwise.
 */
export function ShortlistLink({ projectId }: { projectId: string }) {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    void shortlistApi.list(projectId).then((r) => {
      if (live) setCount(r.ok ? r.data.entries.length : null);
    });
    return () => {
      live = false;
    };
  }, [projectId]);
  if (count === null) return null;
  return (
    <p data-testid="shortlist-link">
      <Link href={`/projects/${projectId}/shortlist`}>
        {count > 0 ? `Shortlist (${count})` : 'Shortlist'}
      </Link>
    </p>
  );
}
