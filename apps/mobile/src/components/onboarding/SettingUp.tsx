import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/Button';
import { ProgressSteps } from '@/components/ProgressSteps';
import { ScreenOfflineBanner } from '@/components/SignInParts';
import { ErrorState, Skeleton } from '@/components/States';
import { TaskScreen } from '@/components/TaskScreen';
import { useAuth } from '@/lib/auth';
import { useFeatures } from '@/lib/features';
import {
  dropAnswers,
  heldAnswers,
  landingRoute,
  onboardingApi,
  requestBody,
} from '@/lib/onboarding-intent';
import { useScreenOffline } from '@/lib/screen-offline';
import { INTENT_COPY } from '../onboarding-intent-copy';

/**
 * UX-05: sends the kept answers once, then opens the screen for the intent with Home under it, so
 * Back never returns to onboarding. Sending again is safe: the server keeps one project. `fromHome`:
 * started from Home's next step, so the same Home is returned to, with no first-arrival welcome.
 */
export function SettingUp({ fromHome = false }: { fromHome?: boolean }) {
  const { state } = useAuth();
  const userId = state.kind === 'signed_in' ? state.me.id : null;
  const features = useFeatures();
  const offline = useScreenOffline();
  const [failed, setFailed] = useState(false);
  const sending = useRef(false);

  // From Home, the step with the answers is still under this one.
  const back = useCallback(
    () => (fromHome ? router.back() : router.replace('/onboarding/homeowner/intent')),
    [fromHome],
  );

  const send = useCallback(async () => {
    if (!userId || sending.current) return;
    sending.current = true;
    setFailed(false);
    try {
      const held = await heldAnswers(userId);
      const body = held && requestBody(held, false);
      if (!body) return back();
      const done = await onboardingApi.finish(body);
      await dropAnswers();
      // FR-5: the first arrival still gets Home's welcome, under the screen for the intent.
      if (fromHome) router.dismissTo('/home');
      else router.replace('/home?welcome=1');
      const to = landingRoute(done.landing, done.project_id, features);
      if (to) router.push(to);
    } catch {
      setFailed(true);
    } finally {
      sending.current = false;
    }
  }, [userId, features, fromHome, back]);

  // Once when the connection allows; after a failure only Retry sends again.
  const tried = useRef(false);
  useEffect(() => {
    if (offline || tried.current) return;
    tried.current = true;
    void send();
  }, [offline, send]);

  return (
    <TaskScreen
      title={INTENT_COPY.setting}
      lead={fromHome ? undefined : <ProgressSteps step={5} total={5} />}
      onBack={back}
      banner={offline ? <ScreenOfflineBanner message={INTENT_COPY.kept} /> : null}
      footer={
        offline ? (
          <Button
            label={INTENT_COPY.continue}
            onPress={() => undefined}
            disabled
            reason={INTENT_COPY.offline}
          />
        ) : undefined
      }
    >
      {failed ? (
        <ErrorState
          title={INTENT_COPY.failed}
          message=""
          autoRetry={false}
          onRetry={() => void send()}
        />
      ) : !offline ? (
        <Skeleton preset="row" />
      ) : null}
    </TaskScreen>
  );
}
