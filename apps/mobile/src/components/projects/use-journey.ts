import type { JourneyStageKey, ProjectJourney } from '@tatva/contracts';
import { useState } from 'react';
import { useLoad } from '@/lib/design';
import { journeyApi } from '@/lib/quotes';

/**
 * INT-07: the project's steps. Null while the switch is off, while loading, or when the read fails:
 * the hub then keeps the shorter stage row it always had.
 */
export function useProjectJourney(id: string, on: boolean) {
  const { data, error, reload, setData } = useLoad<ProjectJourney | null>(
    () => (on ? journeyApi.read(id) : Promise.resolve(null)),
    `hp-journey:${id}:${on}`,
  );
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const mark = async (key: JourneyStageKey, needed: boolean) => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      setData(await journeyApi.mark(id, key, needed));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  // Known to be on its way: the hub waits for it rather than drawing the shorter row first.
  const loading = on && !data && !error;
  return { data: on ? data : null, loading, reload, busy, failed, mark };
}
