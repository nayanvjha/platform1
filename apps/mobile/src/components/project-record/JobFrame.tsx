import type { Project } from '@tatva/contracts';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { AppBar } from '@/components/AppBar';
import { OverflowMenu } from '@/components/safety/OverflowMenu';
import { Banner, claimOfflineBanner } from '@/components/States';
import { Text } from '@/components/Text';
import { color, radius, size, space } from '@/theme';
import { JOB } from './job-copy';
import { jobHref } from '@/lib/project-routes';
import { jobWords } from '@/lib/project-words';

export type JobTab = 'needs' | 'milestones' | 'issues' | 'handover' | 'files';

const ORDER: JobTab[] = ['needs', 'milestones', 'issues', 'handover', 'files'];

/** Where each tab lives. "Needs you" and Files are the job overview (PR-01) and its Files tab. */
export function jobTabHref(id: string, tab: JobTab): string {
  switch (tab) {
    case 'needs':
      return jobHref(id);
    case 'files':
      return jobHref(id, [], { tab: 'files' });
    default:
      return jobHref(id, [tab]);
  }
}

/**
 * The job header (reference 095 to 105): back, the job title over "counterpart, home project" and a
 * More menu with the job's other views. `subtitle` is built by the screen from what it knows.
 */
export function JobAppBar({
  title,
  subtitle,
  projectId,
  onBack,
}: {
  title: string;
  subtitle: string | null;
  projectId: string | null;
  onBack: () => void;
}) {
  const [menu, setMenu] = useState(false);
  return (
    <>
      <AppBar
        variant="back"
        onBack={onBack}
        title={
          <View style={styles.titleBox}>
            <Text variant="title3" accessibilityRole="header" numberOfLines={1}>
              {title}
            </Text>
            {subtitle ? (
              <Text variant="caption" tone="secondary" numberOfLines={1} testID="job-subtitle">
                {subtitle}
              </Text>
            ) : null}
          </View>
        }
        actions={
          projectId ? [{ icon: 'more', label: JOB.more, onPress: () => setMenu(true) }] : undefined
        }
      />
      {projectId ? (
        <OverflowMenu
          visible={menu}
          title={JOB.menuTitle}
          onClose={() => setMenu(false)}
          items={[
            {
              label: JOB.menuHome,
              onPress: () => router.push(jobHref(projectId)),
            },
            {
              label: JOB.menuActivity,
              onPress: () => router.push(jobHref(projectId, ['activity'])),
            },
          ]}
        />
      ) : null}
    </>
  );
}

/** "Meera Nair, Rao residence": the other person, then the home project when it is known. */
export function jobSubtitle(counterpart: string, home?: string | null, words = false): string {
  // UX-07: with the project words on, the Project comes first: "Rao residence, Job with Meera Nair".
  if (words) return [home, jobWords().with(counterpart)].filter(Boolean).join(', ');
  return home ? `${counterpart}, ${home}` : counterpart;
}

/**
 * The job tab strip shared by the execution screens: Needs you (with the count of what waits on the
 * viewer), Milestones, Issues, Handover, Files. Tabs swap in place (replace), so back leaves the job.
 */
export function JobTabs({
  project,
  value,
  id,
  waiting,
}: {
  project?: Pick<Project, 'id' | 'needs_me' | 'waiting_count'>;
  value: JobTab;
  /** 104 V1: the strip stays usable while the body loads, from the id and the cached count. */
  id?: string;
  waiting?: number;
}) {
  const projectId = project?.id ?? id ?? '';
  // undefined means "not known yet", which is not the same as zero: a partial header draws the
  // strip with no badge rather than asserting that nothing waits on the viewer.
  const count = project ? (project.waiting_count ?? project.needs_me.length) : waiting;
  const hasBadge = count !== undefined && count > 0;
  // The strip is drawn afresh on every tab, so a chosen tab past the edge is brought into view.
  const row = useRef<ScrollView>(null);
  const { width } = useWindowDimensions();
  const showChosen = (e: LayoutChangeEvent) => {
    const { x, width: w } = e.nativeEvent.layout;
    const past = x + w + size.gutter - width;
    if (past > 0) row.current?.scrollTo({ x: past, animated: false });
  };
  return (
    <View style={styles.strip}>
      <ScrollView
        ref={row}
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole="tablist"
        accessibilityLabel={JOB.tabsLabel}
        contentContainerStyle={styles.tabs}
        testID="job-tabs"
      >
        {ORDER.map((key) => {
          const active = key === value;
          const label = JOB.tabs[key];
          return (
            <Pressable
              key={key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={key === 'needs' && hasBadge ? JOB.needsCount(count) : label}
              onPress={() => {
                if (!active) router.replace(jobTabHref(projectId, key));
              }}
              onLayout={active ? showChosen : undefined}
              style={styles.tab}
              testID={`job-tab-${key}`}
            >
              <View style={styles.tabRow}>
                <Text variant="label" tone={active ? 'primary' : 'secondary'}>
                  {label}
                </Text>
                {key === 'needs' && hasBadge ? (
                  <View style={styles.badge} testID="job-needs-count">
                    <Text variant="caption" style={styles.badgeText}>
                      {String(count)}
                    </Text>
                  </View>
                ) : null}
              </View>
              <View style={[styles.line, active && styles.lineOn]} />
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** The screen's own offline banner (105): what is off and what can still be read. */
export function JobOfflineBanner({ message }: { message: string }) {
  // 105 V1: this banner stands in place of the app-wide offline strip. Without the claim both are
  // drawn and the screen says it twice.
  useFocusEffect(useCallback(() => claimOfflineBanner(), []));
  return (
    <View style={styles.offline} testID="job-offline">
      <Banner tone="warning" icon="offline" title={JOB.offlineTitle} message={message} />
    </View>
  );
}

const styles = StyleSheet.create({
  titleBox: { minWidth: 0 },
  strip: { borderBottomWidth: size.hairline, borderBottomColor: color.borderSubtle },
  tabs: { paddingHorizontal: size.gutter, gap: space[16] },
  tab: { minHeight: size.row, justifyContent: 'flex-end' },
  tabRow: { flexDirection: 'row', alignItems: 'center', gap: space[4], paddingBottom: space[8] },
  line: { height: space[2], backgroundColor: 'transparent' },
  lineOn: { backgroundColor: color.actionPrimary },
  badge: {
    minWidth: space[20],
    minHeight: space[20],
    paddingHorizontal: space[4],
    borderRadius: radius.round,
    backgroundColor: color.surfaceInverse,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: color.textOnInverse },
  offline: { paddingHorizontal: size.gutter, paddingTop: space[8] },
});
