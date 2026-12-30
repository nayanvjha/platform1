import type { ProjectCard, SpineProject } from '@tatva/contracts';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useHomeNextStep } from '@/lib/home-next-step';
import { stepWords } from '@/lib/journey-words';
import { activeWhen } from '@/lib/me-home';
import { projectHref } from '@/lib/project-routes';
import { ROLE_LABEL, SPINE_COPY } from '@/lib/project-spine';
import { color, size, space } from '@/theme';
import { Text } from '../Text';
import { ProjectNext } from './ProjectNext';
import { ProjectCover, ProjectPhoto } from './ProjectThumb';

/** When it was last worked on, what it holds (nothing said of nothing), and whose it is. */
export function projectLine(p: SpineProject, card?: ProjectCard): string {
  const active = activeWhen(p.last_activity_at);
  return [
    active.charAt(0).toUpperCase() + active.slice(1),
    card?.rooms ? SPINE_COPY.rooms(card.rooms) : null,
    p.asset_count > 0 ? SPINE_COPY.items(p.asset_count) : null,
    p.role === 'owner' ? null : SPINE_COPY.sharedBy(p.owner_first_name),
    p.role === 'owner' ? null : ROLE_LABEL[p.role],
  ]
    .filter(Boolean)
    .join(' · ');
}

const open = (p: SpineProject) => router.push(projectHref(p.id));

/** The home last worked on, first: its photo, its name, and its own next step. */
export function ProjectLead({
  project: p,
  card,
  token,
  menu,
  nextOn,
  quiet,
  stamp,
}: {
  project: SpineProject;
  /** UX-07: its rooms; the step itself is drawn in full below. */
  card?: ProjectCard;
  token: string | null;
  menu?: ReactNode;
  /** `mvx_home_next_step`. Off: nothing is asked for. */
  nextOn: boolean;
  /** An invitation above holds the screen's one filled button. */
  quiet: boolean;
  /** A new value reads the step again. */
  stamp: string;
}) {
  // Only someone who can act on the project is told what to do next.
  const acts = p.role === 'owner' || p.role === 'editor';
  const { load, dismiss } = useHomeNextStep(p.id, nextOn && acts, stamp);
  const line = projectLine(p, card);
  return (
    <View style={styles.lead} testID="project-lead">
      <Pressable
        onPress={() => open(p)}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        <ProjectCover id={p.id} hasCover={p.cover_file_id !== null} token={token} />
      </Pressable>
      <View style={styles.row}>
        <Pressable
          hitSlop={space[2]}
          accessibilityRole="button"
          accessibilityLabel={`${p.name}. ${line}`}
          onPress={() => open(p)}
          style={({ pressed }) => [styles.words, pressed && styles.pressed]}
          testID="project-row"
        >
          <Text variant="title1">{p.name}</Text>
          <Text variant="small" tone="secondary">
            {line}
          </Text>
        </Pressable>
        {menu}
      </View>
      {nextOn && acts ? (
        <ProjectNext load={load} quiet={quiet} onNotNow={(step) => void dismiss(step)} />
      ) : null}
    </View>
  );
}

/** Another home: a square photo, or its first letter, so no two rows look the same. */
export function ProjectRow({
  project: p,
  card,
  token,
  menu,
}: {
  project: SpineProject;
  /** UX-07 section 6: its rooms and its next step, once they are read. */
  card?: ProjectCard;
  token: string | null;
  menu?: ReactNode;
}) {
  const line = projectLine(p, card);
  const next = card?.next ? SPINE_COPY.next(stepWords(card.next).title) : null;
  return (
    <View style={[styles.row, styles.ruled]}>
      <Pressable
        hitSlop={space[2]}
        accessibilityRole="button"
        accessibilityLabel={[p.name, line, next].filter(Boolean).join('. ')}
        onPress={() => open(p)}
        style={({ pressed }) => [styles.row, styles.press, pressed && styles.pressed]}
        testID="project-row"
      >
        <ProjectPhoto id={p.id} name={p.name} hasCover={p.cover_file_id !== null} token={token} />
        <View style={styles.words}>
          <Text variant="label" numberOfLines={2}>
            {p.name}
          </Text>
          <Text variant="caption" tone="tertiary">
            {line}
          </Text>
          {next ? (
            <Text variant="caption" tone="secondary" numberOfLines={2}>
              {next}
            </Text>
          ) : null}
        </View>
      </Pressable>
      {menu}
    </View>
  );
}

const styles = StyleSheet.create({
  lead: { gap: space[16], paddingBottom: space[16] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[12] },
  ruled: {
    paddingVertical: space[12],
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
  },
  press: { flex: 1, minHeight: size.target },
  words: { flex: 1, minWidth: 0, gap: space[4], minHeight: size.target, justifyContent: 'center' },
  pressed: { opacity: 0.6 },
});
