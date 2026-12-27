import type { JourneyStageKey, ProjectJourney } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { useLoad } from '@/lib/design';
import { useFeaturesLoaded } from '@/lib/features';
import { journeyApi } from '@/lib/quotes';

/** How long the hub waits for the switches before it draws the shorter row. */
const SWITCHES_WAIT_MS = 4000;
/** The steps to come, for the rows that hold their place. */
export const JOURNEY_STEPS = 7;

/**
 * INT-07: the project's steps. Null while the switch is off, while loading, or when the read fails:
 * the hub then keeps the shorter stage row it always had.
 */
export function useProjectJourney(id: string, on: boolean) {
  const { data, error, reload, setData, reading } = useLoad<ProjectJourney | null>(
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
  // Just after the app opens the switches are on their way too. They may never arrive (no
  // connection and nothing kept), so that wait is short.
  const pending = useSwitchesPending();
  const loading = on ? !data && !error : pending;
  return { data: on ? data : null, loading, reading, reload, busy, failed, mark };
}

/** True while the switches are not known yet, for a short while: nothing is called missing in it. */
export function useSwitchesPending(): boolean {
  const known = useFeaturesLoaded();
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), SWITCHES_WAIT_MS);
    return () => clearTimeout(t);
  }, []);
  return !known && !waited;
}
