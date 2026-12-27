import { designerOn } from '@/components/ai-workspace/designer-model';
import type { IconName } from '@tatva/icons';
import { Icon } from '@tatva/icons/native';
import { router, type Href } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { featureState, useFeatures } from '@/lib/features';
import { localised } from '@/lib/i18n';
import { spineOn } from '@/lib/project-spine';
import { color, size, space } from '@/theme';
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
 * 023: the project page opens on what you can do next, one to a row. Each opens a screen that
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
      // INT-01 FR-5: it is told which project it was opened from.
      href: designerOn(features)
        ? { pathname: '/ai/designer', params: { home_project: projectId } }
        : workspace
          ? '/ai/workspace'
          : '/ai/room-photo',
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
    {
      key: 'ask',
      label: START_COPY.ask,
      icon: 'people',
      href: { pathname: '/discover/results', params: { project: projectId } },
    },
  ];
  return (
    <View style={styles.block} testID="project-start">
      <Text variant="title2" accessibilityRole="header">
        {START_COPY.title}
      </Text>
      <View>
        {tiles.map((t) => {
          const off = offline && !t.opens;
          return (
            <Pressable
              key={t.key}
              accessibilityRole="button"
              accessibilityLabel={t.label}
              accessibilityState={{ disabled: off }}
              disabled={off}
              onPress={() => router.push(t.href)}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              testID={`project-start-${t.key}`}
            >
              <Icon
                name={t.icon}
                size={size.iconMd}
                color={off ? color.textDisabled : color.textPrimary}
              />
              <Text variant="body" style={[styles.label, off && styles.labelOff]}>
                {t.label}
              </Text>
              <Icon name="chevron-right" size={size.iconSm} color={color.textTertiary} />
            </Pressable>
          );
        })}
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
  row: {
    minHeight: space[48],
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    paddingVertical: space[12],
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
  },
  pressed: { backgroundColor: color.bgSubtle },
  labelOff: { color: color.textDisabled },
  label: { flex: 1 },
});
