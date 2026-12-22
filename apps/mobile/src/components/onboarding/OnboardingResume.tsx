import { router } from 'expo-router';
import { useEffect } from 'react';
import { useAuth } from '@/lib/auth';
import { useFeatures } from '@/lib/features';
import { dropAnswers, heldAnswers, onboardingApi, onboardingOn } from '@/lib/onboarding-intent';

/**
 * UX-05: the app was closed on the intent step. Only a phone still holding that member's entry asks
 * the server, and only the server's "needed" sends them back.
 */
export function OnboardingResume() {
  const { state } = useAuth();
  const userId = state.kind === 'signed_in' ? state.me.id : null;
  const on = onboardingOn(useFeatures());
  useEffect(() => {
    if (!on || !userId) return;
    let live = true;
    void heldAnswers(userId).then(async (held) => {
      if (!held || !live) return;
      const server = await onboardingApi.state().catch(() => null);
      if (!live || !server) return;
      if (server.needed) router.replace('/onboarding/homeowner/intent');
      else await dropAnswers(userId);
    });
    return () => {
      live = false;
    };
  }, [on, userId]);
  return null;
}
