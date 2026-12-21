import {
  journeySteps,
  type JourneyCountKey,
  type JourneyStepKey,
  type ProjectAssetKind,
  type ProjectProgress,
} from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { featureOn, type Features } from '@/lib/features';
import { spineApi } from '@/lib/project-spine';
import { color, radius, size, space } from '@/theme';
import { ListRow } from '../Display';
import { Text } from '../Text';

/** SMC-26 words (PROPOSED), the web card's own where the tool is the same. */
export const JOURNEY_APP = {
  title: 'Your home journey',
  none: 'Nothing yet',
  has: 'Has something',
  toPlan: 'Convert to plan',
} as const;

const enc = encodeURIComponent;
/** From this width the steps stand side by side, as on the web (S-17). */
const RAIL_FROM = 768;

/** How a step with nothing in it begins: an existing screen, or nothing while its switch is off. */
function start(step: JourneyStepKey, f: Features): { label: string; href: string } | null {
  switch (step) {
    case 'discover':
      return featureOn(f, 'inspiration_feed')
        ? { label: 'Start with ideas', href: '/canvas' }
        : null;
    case 'create':
      return featureOn(f, 'collections') ? { label: 'Choose a board', href: '/boards' } : null;
    case 'design':
      return featureOn(f, 'plan_generation') ? { label: 'Draw a plan', href: '/plans' } : null;
    case 'specify':
      return { label: 'Find a professional', href: '/discover/results' };
    case 'execute':
      return null;
  }
}

/**
 * SMC-26 (S-17, switch `smc_journey`): the home's five steps on the phone and tablet, with what
 * each one holds, counted by the server from the records in one read. Each count opens its list. A
 * step with nothing in it offers one way to begin to someone who can edit. No percentage, no
 * "current step" and no price. If the read fails the card stays away and the lists below are as
 * they were.
 */
export function JourneyCard({
  id,
  owner,
  canEdit,
  features,
  onShow,
}: {
  id: string;
  owner: boolean;
  canEdit: boolean;
  features: Features;
  /** Filters the project's items below to one kind, or shows them all. */
  onShow: (kind: ProjectAssetKind | undefined) => void;
}) {
  const { width } = useWindowDimensions();
  const rail = width >= RAIL_FROM;
  const [p, setP] = useState<ProjectProgress | null>(null);
  useEffect(() => {
    let live = true;
    spineApi.progress(id).then(
      (r) => live && setP(r),
      () => live && setP(null),
    );
    return () => {
      live = false;
    };
  }, [id]);
  if (!p) return null;

  const steps = journeySteps(p);
  const go = (href: string) => router.push(href);
  const open = (key: JourneyCountKey) => {
    switch (key) {
      case 'designs':
        return onShow(undefined);
      case 'boards':
        return onShow('board');
      case 'canvases':
        return onShow('canvas_document');
      case 'plans':
        // "Your home plans" lists the owner's own plans; anyone else opens the current one.
        return go(p.plan_id && (p.plans === 1 || !owner) ? `/plans/${enc(p.plan_id)}` : '/plans');
      case 'estimates':
      case 'quotations':
        return p.job_id ? go(`/record/${enc(p.job_id)}`) : undefined;
      case 'approvals':
        return go('/approvals');
    }
  };

  return (
    <View style={styles.card} testID="journey">
      <Text variant="title3" accessibilityRole="header">
        {JOURNEY_APP.title}
      </Text>
      {rail ? null : (
        // Prototype 10 (05c): the steps at a glance. A filled mark means the step holds something;
        // there is still no "current step" and no percentage (SMC-26).
        <View style={styles.marks} testID="journey-marks">
          {steps.map((s) => {
            const has = s.counts.length > 0;
            return (
              <View
                key={s.key}
                style={styles.markCol}
                accessible
                accessibilityLabel={`${s.title}: ${has ? JOURNEY_APP.has : JOURNEY_APP.none}`}
              >
                <View style={[styles.mark, has && styles.markOn]}>
                  {has ? (
                    <Icon name="check" size={size.iconSm} color={color.textOnAction} />
                  ) : null}
                </View>
                <Text variant="caption" tone={has ? 'primary' : 'tertiary'} numberOfLines={1}>
                  {s.title}
                </Text>
              </View>
            );
          })}
        </View>
      )}
      <View style={rail ? styles.rail : undefined}>
        {steps.map((s) => {
          const first = canEdit ? start(s.key, features) : null;
          return (
            <View
              key={s.key}
              style={[styles.step, rail ? styles.column : null]}
              testID={`journey-${s.key}`}
            >
              <Text variant="label">{s.title}</Text>
              {s.counts.map((c) => (
                <ListRow
                  key={c.key}
                  title={c.label}
                  accessibilityLabel={`${s.title}: ${c.label}`}
                  onPress={() => open(c.key)}
                  testID={`journey-count-${c.key}`}
                />
              ))}
              {s.counts.length > 0 ? null : first ? (
                <ListRow
                  title={first.label}
                  accessibilityLabel={`${s.title}: ${first.label}`}
                  onPress={() => go(first.href)}
                  testID={`journey-start-${s.key}`}
                />
              ) : (
                <Text variant="small" tone="secondary">
                  {JOURNEY_APP.none}
                </Text>
              )}
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: space[12], paddingVertical: space[12] },
  rail: { flexDirection: 'row', gap: space[16] },
  step: {
    paddingTop: space[12],
    paddingBottom: space[8],
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
  },
  column: { flex: 1, minWidth: 0 },
  marks: { flexDirection: 'row', paddingVertical: space[8] },
  markCol: { flex: 1, alignItems: 'center', gap: space[8], minWidth: 0 },
  mark: {
    width: space[24],
    height: space[24],
    borderRadius: radius.round,
    borderWidth: size.hairline,
    borderColor: color.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markOn: { backgroundColor: color.actionPrimary, borderColor: color.actionPrimary },
});
