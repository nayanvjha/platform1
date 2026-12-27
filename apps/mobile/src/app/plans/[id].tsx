import { useLocalSearchParams } from 'expo-router';
import type { EstimateGroup } from '@/components/plans/PlanEstimate';
import { PlanViewerScreen, type PlanStart } from '@/components/plans/PlanScreens';

const LISTS: readonly EstimateGroup[] = ['trade', 'room', 'material'];

/**
 * DS-041 item 12 and BF-151 item 10: `tatva://plans/<id>` opens the viewer, and
 * `tatva://plans/<id>?ask=1` opens it with "Ask about this plan" open. 007: `?tab=estimate` opens
 * it on the estimate, and `&by=material` (or `room`) on that list. PS-05: `?tab=checks` opens the
 * checks, and `?show=<element ids>` the plan with those parts marked. Anything else opens the plan.
 */
export default function PlanViewerRoute() {
  const { id, ask, from, tab, by, show } = useLocalSearchParams<{
    id: string;
    ask?: string;
    from?: string;
    tab?: string;
    by?: string;
    show?: string;
  }>();
  const start: PlanStart | undefined =
    tab === 'estimate'
      ? { tab: 'estimate', by: LISTS.find((l) => l === by) ?? 'trade' }
      : tab === 'checks'
        ? { tab: 'checks' }
        : show
          ? { tab: 'plan', show: show.split(',') }
          : undefined;
  return (
    <PlanViewerScreen
      id={id}
      ask={ask === '1'}
      from={from === 'list' ? 'list' : 'link'}
      start={start}
    />
  );
}
