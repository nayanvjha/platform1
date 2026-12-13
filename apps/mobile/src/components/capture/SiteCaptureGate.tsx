import { Redirect } from 'expo-router';
import type { ReactNode } from 'react';
import { featureOn, useFeatures, useFeaturesLoaded } from '@/lib/features';

/** Whether site capture is on: the registry flag `plan_site_visit` (`features.plan_site_visit`). */
export function useSiteCaptureOn(): boolean {
  return featureOn(useFeatures(), 'plan_site_visit');
}

/**
 * Design parity P2.10: the site capture routes show nothing until `GET /app/features` answers, and
 * go home while `plan_site_visit` is off (a legal gate, off until counsel reads the wording), so a
 * deep link never reaches a screen whose reads would answer 404.
 */
export function SiteCaptureGate({ children }: { children: ReactNode }) {
  const loaded = useFeaturesLoaded();
  const on = useSiteCaptureOn();
  if (!loaded) return null;
  if (!on) return <Redirect href="/" />;
  return <>{children}</>;
}
