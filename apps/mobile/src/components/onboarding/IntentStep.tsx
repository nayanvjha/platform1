import {
  ONBOARDING_CITY_MAX,
  ONBOARDING_PINCODE,
  OnboardingIntent,
  OnboardingRoom,
  ProBudgetBand,
} from '@tatva/contracts';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Radio } from '@/components/Choice';
import { TASTE_BUDGET } from '@/components/community/taste-copy';
import { Divider } from '@/components/Display';
import { FieldMessage } from '@/components/FieldMessage';
import { LanguageRow } from '@/components/LanguageRow';
import { ProgressSteps } from '@/components/ProgressSteps';
import { Select } from '@/components/Select';
import { ScreenOfflineBanner } from '@/components/SignInParts';
import { ErrorState } from '@/components/States';
import { TaskScreen } from '@/components/TaskScreen';
import { TextField } from '@/components/TextField';
import { useAuth } from '@/lib/auth';
import { featureOn, useFeatures } from '@/lib/features';
import { useLocale } from '@/lib/i18n';
import {
  dropAnswers,
  EMPTY_ANSWERS,
  heldAnswers,
  holdAnswers,
  onboardingApi,
  requestBody,
  type HeldAnswers,
} from '@/lib/onboarding-intent';
import { useScreenOffline } from '@/lib/screen-offline';
import { space } from '@/theme';
import { BUDGET_UNSET, INTENT_COPY, intentTitle } from '../onboarding-intent-copy';

/**
 * UX-05 SCR-04: one choice, with room, city, pincode and budget folded away. A new member goes on
 * to the taste step and then "Setting up your project". `changing` is Account's "Change my interests
 * and goals": prefilled from the server, saved to the same project. `fromHome` is a member with no
 * project who chose "Start a project" on Home (UX-04 FR-3): Back is Home, and the answers are let go,
 * so the next opening of the app does not bring them back here.
 */
export function IntentStep({
  changing,
  fromHome = false,
}: {
  changing: boolean;
  fromHome?: boolean;
}) {
  const { state } = useAuth();
  const userId = state.kind === 'signed_in' ? state.me.id : null;
  const features = useFeatures();
  useLocale();
  const offline = useScreenOffline();
  const [answers, setAnswers] = useState<HeldAnswers | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let live = true;
    const load = changing
      ? onboardingApi.state().then((s) => ({
          intent: s.intent,
          city: s.answers.city ?? '',
          pincode: s.answers.pincode ?? '',
          room: s.answers.room,
          budget_band: s.answers.budget_band,
        }))
      : heldAnswers(userId).then(
          // "Start a project" was already the choice on Home, so it is not asked a second time.
          (a) =>
            a ??
            (fromHome ? { ...EMPTY_ANSWERS, intent: 'start_project' as const } : EMPTY_ANSWERS),
        );
    void load.then(
      (a) => {
        if (!live) return;
        setAnswers(a);
        if (a.city || a.pincode || a.room || a.budget_band) setOpen(true);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [userId, changing, fromHome, attempt]);

  const back = useCallback(() => {
    if (fromHome) {
      void dropAnswers();
      if (router.canGoBack()) router.back();
      else router.replace('/home');
    } else if (changing && router.canGoBack()) router.back();
    else router.replace('/onboarding/role');
  }, [changing, fromHome]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => sub.remove();
  }, [back]);

  /** Kept as they are chosen, so closing the app resumes here with them. */
  const change = (patch: Partial<HeldAnswers>) => {
    const next = { ...(answers ?? EMPTY_ANSWERS), ...patch };
    setAnswers(next);
    setError(null);
    if (userId && !changing) void holdAnswers(userId, next);
  };

  const taste = featureOn(features, 'mvx_taste_onboarding');

  async function next() {
    if (!answers || saving || offline || !userId) return;
    if (!answers.intent) return setError(INTENT_COPY.choose);
    const pin = answers.pincode.trim();
    if (pin && !ONBOARDING_PINCODE.test(pin)) {
      setOpen(true);
      return setError(INTENT_COPY.pincodeBad);
    }
    if (!changing) {
      await holdAnswers(userId, answers);
      const next = taste ? '/onboarding/homeowner/interests' : '/onboarding/homeowner/setting-up';
      router.push(fromHome ? `${next}?from=home` : next);
      return;
    }
    setSaving(true);
    try {
      await onboardingApi.finish(requestBody(answers, true)!);
      if (taste) router.replace('/account/taste-step?mode=edit');
      else back();
    } catch {
      setError(INTENT_COPY.failed);
    } finally {
      setSaving(false);
    }
  }

  return (
    <TaskScreen
      title={INTENT_COPY.title}
      lead={changing || fromHome ? undefined : <ProgressSteps step={4} total={5} />}
      onBack={back}
      banner={offline ? <ScreenOfflineBanner message={INTENT_COPY.kept} /> : null}
      footerEdge
      footer={
        <>
          {error ? <FieldMessage message={error} /> : null}
          <Button
            label={changing ? INTENT_COPY.save : INTENT_COPY.continue}
            onPress={() => void next()}
            loading={saving}
            loadingLabel={INTENT_COPY.saving}
            disabled={!answers?.intent || offline}
            reason={
              offline ? INTENT_COPY.offline : !answers?.intent ? INTENT_COPY.choose : undefined
            }
          />
        </>
      }
    >
      {failed ? (
        <ErrorState
          title={INTENT_COPY.loadFailed}
          message=""
          onRetry={() => {
            setFailed(false);
            setAttempt((n) => n + 1);
          }}
        />
      ) : !answers ? null : (
        <View style={styles.body}>
          <LanguageRow />
          <View accessibilityRole="radiogroup" accessibilityLabel={INTENT_COPY.title}>
            <Divider />
            {OnboardingIntent.options.map((i) => (
              <View key={i}>
                <Radio
                  label={intentTitle(i)}
                  selected={answers.intent === i}
                  onSelect={() => change({ intent: i })}
                />
                <Divider />
              </View>
            ))}
          </View>
          <Button
            label={open ? INTENT_COPY.hideDetails : INTENT_COPY.details}
            variant="tertiary"
            onPress={() => setOpen(!open)}
          />
          {open ? (
            <View style={styles.body}>
              <Select
                label={INTENT_COPY.room}
                optional
                value={answers.room}
                options={OnboardingRoom.options.map((r) => ({
                  value: r,
                  label: INTENT_COPY.rooms[r],
                }))}
                onChange={(v) => change({ room: OnboardingRoom.parse(v) })}
              />
              <TextField
                label={INTENT_COPY.city}
                optional
                value={answers.city}
                maxLength={ONBOARDING_CITY_MAX}
                onChangeText={(city) => change({ city })}
              />
              <TextField
                label={INTENT_COPY.pincode}
                optional
                value={answers.pincode}
                maxLength={6}
                keyboardType="number-pad"
                onChangeText={(pincode) => change({ pincode })}
              />
              <Select
                label={INTENT_COPY.budget}
                optional
                value={answers.budget_band}
                options={[
                  ...ProBudgetBand.options.map((b) => ({ value: b, label: TASTE_BUDGET[b] })),
                  { value: BUDGET_UNSET, label: INTENT_COPY.notSure },
                ]}
                onChange={(v) =>
                  change({ budget_band: v === BUDGET_UNSET ? null : ProBudgetBand.parse(v) })
                }
              />
            </View>
          ) : null}
        </View>
      )}
    </TaskScreen>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[16] },
});
