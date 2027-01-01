import type { HomeNextStep } from '@tatva/contracts';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { formatTime } from '@/lib/dates';
import { nextStepHref, type NextStepLoad } from '@/lib/home-next-step';
import { useLocale } from '@/lib/i18n';
import { stepWords } from '@/lib/journey-words';
import { catalogued } from '@/lib/t';
import { size, color, space } from '@/theme';
import { Button } from '../Button';
import { SHELL } from '../nav/shell-copy';
import { Skeleton, useOffline } from '../States';
import { Text } from '../Text';

export const NEXT = catalogued({ next: 'journey.next' });

/**
 * Prototype 10 (05c): the project's one next step, from the server's rule table (UX-04), never
 * worked out on the phone. It draws nothing while its switch is off, when the read fails or when
 * every step was put off: the page's own rows are then the way on.
 */
export function ProjectNext({
  load,
  quiet = false,
  onBrief,
  onNotNow,
}: {
  load: NextStepLoad;
  /** Something above already holds the screen's one filled button. */
  quiet?: boolean;
  /** "Add your room and budget" links to the project page; on that page it opens the brief. */
  onBrief?: () => void;
  onNotNow: (step: HomeNextStep) => void;
}) {
  useLocale();
  const offline = useOffline();
  if (load.kind === 'loading') return <Skeleton lines={2} />;
  if (load.kind !== 'ready' || !load.step) return null;
  const step = load.step;
  const words = stepWords(step);
  return (
    <View style={styles.next} testID="project-next">
      <Text variant="eyebrow" tone="link">
        {NEXT.next}
      </Text>
      <Text variant="title2" accessibilityRole="header">
        {words.title}
      </Text>
      <Text variant="body" tone="secondary">
        {words.line}
      </Text>
      {load.offline && load.savedAt ? (
        <Text variant="caption" tone="tertiary">
          {SHELL.home.lastUpdated(formatTime(load.savedAt))}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Button
          label={words.go}
          variant={quiet ? 'secondary' : 'primary'}
          onPress={
            step.id === 'add_brief' && onBrief ? onBrief : () => router.push(nextStepHref(step))
          }
          testID="project-next-action"
        />
        {offline ? null : (
          <Button
            label={SHELL.home.notNow}
            accessibilityLabel={SHELL.home.notNowName}
            variant="tertiary"
            size="sm"
            onPress={() => onNotNow(step)}
            testID="project-next-not-now"
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  next: {
    gap: space[8],
    paddingTop: space[16],
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
  },
  actions: { gap: space[4], marginTop: space[8] },
});
