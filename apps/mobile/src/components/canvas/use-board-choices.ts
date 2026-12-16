import { useEffect, useState } from 'react';
import { boardsApi } from '@/lib/boards';

/** The member's boards for a picker; null while reading, empty when there are none or it failed. */
export function useBoardChoices(): { value: string; label: string }[] | null {
  const [list, setList] = useState<{ value: string; label: string }[] | null>(null);
  useEffect(() => {
    let live = true;
    void boardsApi
      .list()
      .then((r) => live && setList(r.data.map((b) => ({ value: b.id, label: b.name }))))
      .catch(() => live && setList([]));
    return () => {
      live = false;
    };
  }, []);
  return list;
}
