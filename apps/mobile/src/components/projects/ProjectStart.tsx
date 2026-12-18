import { designerOn } from '@/components/ai-workspace/designer-model';
import type { IconName } from '@tatva/icons';
import { Icon } from '@tatva/icons/native';
import { router, type Href } from 'expo-router';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { featureState, useFeatures } from '@/lib/features';
import { localised } from '@/lib/i18n';
import { spineOn } from '@/lib/project-spine';
import { color, radius, size, space } from '@/theme';
import { useOffline } from '../States';
import { Text } from '../Text';

export const START_COPY = localised({
  en: {
    title: 'Start',
    picture: 'Picture a room',
    newPlan: 'Start a plan',
    openPlan: 'Open the plan',
    plans: 'Open the plans',
    board: 'New board',
    ask: 'Find a professional',
    offline: 'Starting something new needs a connection.',
  } as const,
  hi: {
    title: 'शुरू करें',
    picture: 'कमरे की तस्वीर बनाएँ',
    newPlan: 'नक्शा शुरू करें',
    openPlan: 'नक्शा खोलें',
    plans: 'नक्शे खोलें',
    board: 'नया बोर्ड',
    ask: 'प्रोफ़ेशनल खोजें',
    offline: 'नया काम शुरू करने के लिए इंटरनेट चाहिए।',
  },
});

/**
 * 023: the project page opens on what you can do next, two to a row. Each tile opens a screen that
 * exists; "Upload photos" from the reference is left out, since the phone has no project upload.
 */
export function ProjectStart({
  projectId,
  planIds,
}: {
  projectId: string;
  planIds: string[] | null;
}) {
  const features = useFeatures();
  const offline = useOffline();
  // At larger text a half-width tile would break a word in two, so each tile takes the full width.
  const stacked = useWindowDimensions().fontScale > 1.2;
  const workspace = featureState(features, 'ai_workspace') === 'on';
  const n = planIds?.length ?? 0;
  const tiles: {
    key: string;
    label: string;
    icon: IconName;
    href: Href;
    /** What is already made still opens without a connection. */
    opens?: boolean;
  }[] = [
    {
      key: 'picture',
      label: START_COPY.picture,
      icon: 'ai',
      // AI-01: the guided room designer when it is on.
      href: designerOn(features) ? '/ai/designer' : workspace ? '/ai/workspace' : '/ai/room-photo',
    },
    {
      key: 'plan',
      label: n === 0 ? START_COPY.newPlan : n === 1 ? START_COPY.openPlan : START_COPY.plans,
      icon: 'plan-view',
      href:
        n === 0
          ? { pathname: '/plans/new', params: { project: projectId } }
          : n === 1
            ? { pathname: '/plans/[id]', params: { id: planIds![0]! } }
            : '/plans',
      opens: n > 0,
    },
    {
      key: 'board',
      label: START_COPY.board,
      icon: 'dashboard',
      // A board made from here belongs to this home (only while projects hold boards).
      href: spineOn(features)
        ? { pathname: '/boards/new', params: { project: projectId } }
        : '/boards/new',
    },
    { key: 'ask', label: START_COPY.ask, icon: 'people', href: '/discover/results' },
  ];
  return (
    <View style={styles.block} testID="project-start">
      <Text variant="title2" accessibilityRole="header">
        {START_COPY.title}
      </Text>
      <View style={styles.grid}>
        {[tiles.slice(0, 2), tiles.slice(2)].map((row, i) => (
          <View key={i} style={stacked ? styles.grid : styles.row}>
            {row.map((t) => {
              const off = offline && !t.opens;
              return (
                <Pressable
                  key={t.key}
                  accessibilityRole="button"
                  accessibilityLabel={t.label}
                  accessibilityState={{ disabled: off }}
                  disabled={off}
                  onPress={() => router.push(t.href)}
                  style={({ pressed }) => [
                    styles.tile,
                    stacked && styles.tileStacked,
                    pressed && styles.pressed,
                    off && styles.off,
                  ]}
                  testID={`project-start-${t.key}`}
                >
                  <Icon
                    name={t.icon}
                    size={size.iconMd}
                    color={off ? color.textDisabled : color.textPrimary}
                  />
                  <Text variant="label" style={[styles.label, off && styles.labelOff]}>
                    {t.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
      {offline ? (
        <Text variant="caption" tone="secondary">
          {START_COPY.offline}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: space[12] },
  grid: { gap: space[8] },
  row: { flexDirection: 'row', gap: space[8] },
  tile: {
    flex: 1,
    minHeight: space[64],
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    paddingHorizontal: space[12],
    paddingVertical: space[12],
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.borderDefault,
    backgroundColor: color.surfaceCard,
  },
  // A tile across the page takes its height from its words, not a share of the column.
  tileStacked: { flex: 0 },
  pressed: { backgroundColor: color.bgSubtle },
  off: { backgroundColor: color.bgSubtle },
  labelOff: { color: color.textDisabled },
  label: { flex: 1 },
});
