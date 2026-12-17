import type { ReactNode } from 'react';
import { featureState, useFeatures, useFeaturesLoaded } from '@/lib/features';
import { NotAvailableScreen } from '../NotAvailable';

/**
 * Design parity P2.18 (076, 077): the phone review route (`/plans/review/[id]`) opens only while
 * `plan_app_review` is on (seed 146, off), so an old deep link cannot reach it after staff turn it
 * off. Nothing until the features answer, then the screen or "Not available". Fails closed: an
 * unreadable answer or an API that does not know the switch reads off.
 */
export function PlanReviewGate({ children }: { children: ReactNode }) {
  const features = useFeatures();
  const loaded = useFeaturesLoaded();
  if (!loaded) return null;
  if (featureState(features, 'plan_app_review') !== 'on') return <NotAvailableScreen />;
  return <>{children}</>;
}
