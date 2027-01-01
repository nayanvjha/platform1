import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { formatTime } from '@/lib/dates';
import { useFeatures } from '@/lib/features';
import { nextStepHref, useHomeNextStep } from '@/lib/home-next-step';
import { useLatestProjectLoad } from '@/lib/latest-project';
import { onboardingOn } from '@/lib/onboarding-intent';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { color, motion, space } from '@/theme';
import { Button } from '../Button';
import { Card } from '../Display';
import { ErrorState, Skeleton, useOffline } from '../States';
import { SHELL } from '../nav/shell-copy';
import { useNewProject } from '../projects/NewProjectSheet';
import { Text } from '../Text';
import { stepWords } from '@/lib/journey-words';
import { useLocale } from '@/lib/i18n';

/**
 * UX-04 FR-1 to FR-3, FR-7: the one "Next step" card on the homeowner Home, above the intents. It
 * reads the project's records on the server (no model), says so ("Suggested by your project"),
 * and offers one primary action and "Not now", which hides that step for 24 hours. With no
 * project it offers "Start your first project", which starts one here: UX-05's first-project step
 * while that is on, else the new project sheet (FR-3). The card shows only while `mvx_home_next_step` is
 * on and draws nothing when the server answers 404. Offline it shows the last step saved on this
 * phone with when it was saved, and "Not now" waits for a connection.
 * TODO(UX-03): swap the local loading and error pieces for the shared states kit once it is merged.
 */
export function NextStepCard({
  enabled,
  quiet = false,
}: {
  enabled: boolean;
  /** UX w2-home: Home's photo lead holds the one filled button, so this one is outlined. */
  quiet?: boolean;
}) {
  useLocale();
  const { latest, loaded, failed, retry: retryLatest } = useLatestProjectLoad(enabled, true);
  const firstStep = onboardingOn(useFeatures());
  const newProject = useNewProject();
  const { load, retry, dismiss } = useHomeNextStep(
    latest?.id ?? null,
    enabled && !!latest,
    '',
    true,
  );
  const offline = useOffline();
  if (!enabled) return null;
  if (!loaded) return <Skeleton preset="card" />;
  if (!latest && failed)
    return (
      <ErrorState
        variant="region"
        title={SHELL.home.failed}
        message={SHELL.home.workSafe}
        onRetry={retryLatest}
      />
    );
  if (!latest)
    return (
      <>
        <StepBody
          quiet={quiet}
          reason={SHELL.home.reason}
          title={SHELL.home.firstTitle}
          line={SHELL.choices.startProject.body}
          label={SHELL.choices.startProject.title}
          onAct={() =>
            firstStep ? router.push('/onboarding/homeowner/intent?from=home') : newProject.open()
          }
        />
        {newProject.sheet}
      </>
    );
  if (load.kind === 'off') return null;
  if (load.kind === 'loading') return <Skeleton preset="card" />;
  if (load.kind === 'failed')
    return (
      <ErrorState
        variant="region"
        title={SHELL.home.failed}
        message={SHELL.home.workSafe}
        onRetry={retry}
      />
    );
  if (!load.step) return null;
  const step = load.step;
  const words = stepWords(step);
  return (
    <StepBody
      quiet={quiet}
      reason={SHELL.home.reason}
      project={latest.name}
      title={words.title}
      line={words.line}
      label={words.go}
      onAct={() => router.push(nextStepHref(step))}
      stale={load.offline && load.savedAt ? formatTime(load.savedAt) : null}
      onNotNow={offline ? undefined : () => void dismiss(step)}
    />
  );
}

function StepBody({
  quiet,
  reason,
  project,
  title,
  line,
  label,
  onAct,
  stale,
  onNotNow,
}: {
  quiet: boolean;
  reason: string;
  /** Whose step it is: a member with several projects cannot tell from the step alone. */
  project?: string;
  title: string;
  line: string;
  label: string;
  onAct: () => void;
  stale?: string | null;
  onNotNow?: () => void;
}) {
  const reduced = useReducedMotion();
  const [fade] = useState(() => new Animated.Value(reduced ? 1 : 0));
  useEffect(() => {
    if (reduced) {
      fade.setValue(1);
      return;
    }
    Animated.timing(fade, { toValue: 1, duration: motion.page, useNativeDriver: true }).start();
  }, [fade, reduced, title]);
  return (
    <Animated.View style={{ opacity: fade }} testID="next-step-card">
      <Card style={styles.card}>
        <Text variant="caption" tone="tertiary">
          {reason}
        </Text>
        {project ? (
          <Text variant="caption" tone="secondary" numberOfLines={1}>
            {project}
          </Text>
        ) : null}
        <Text variant="title3" accessibilityRole="header">
          {title}
        </Text>
        <Text variant="body" tone="secondary">
          {line}
        </Text>
        {stale ? (
          <Text variant="caption" tone="tertiary">
            {SHELL.home.lastUpdated(stale)}
          </Text>
        ) : null}
        <View style={styles.actions}>
          <Button label={label} variant={quiet ? 'secondary' : 'primary'} onPress={onAct} />
          {onNotNow ? (
            <Button
              label={SHELL.home.notNow}
              accessibilityLabel={SHELL.home.notNowName}
              variant="tertiary"
              size="sm"
              onPress={onNotNow}
            />
          ) : null}
        </View>
      </Card>
    </Animated.View>
  );
}

/** Atelier Refined: a card in the page's flow has no shadow. */
const FLAT = { elevation: 0, shadowOpacity: 0, boxShadow: undefined } as const;

const styles = StyleSheet.create({
  card: { gap: space[8], backgroundColor: color.surfaceSelected, borderWidth: 0, ...FLAT },
  actions: { gap: space[4], marginTop: space[8] },
});
