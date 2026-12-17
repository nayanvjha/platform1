import type { ReactNode } from 'react';
import { useFeaturesLoaded } from '@/lib/features';
import { usePhonePlanEdit } from '@/lib/plans';
import { NotAvailableScreen } from '../NotAvailable';

/**
 * AHS-P08.2 (D-AHS-17): the phone plan editing routes (`/plans/edit/[id]`, `/plans/drawings/[id]`)
 * open only while `phone_plan_edit` is on, so an old deep link cannot reach them after staff turn
 * editing off. Nothing until the features answer, then the screen or "Not available". Fails closed:
 * an unreadable answer or an API that does not know the switch reads off.
 */
export function PhonePlanEditGate({ children }: { children: ReactNode }) {
  const loaded = useFeaturesLoaded();
  const on = usePhonePlanEdit();
  if (!loaded) return null;
  if (!on) return <NotAvailableScreen />;
  return <>{children}</>;
}
