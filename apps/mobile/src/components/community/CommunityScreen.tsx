import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet } from 'react-native';
import { useRootBar } from '@/components/AccountAvatar';
import { DiscoverView } from '@/components/discovery/DiscoverView';
import { Screen } from '@/components/Screen';
import { SegmentTabs } from '@/components/SegmentTabs';
import { Text } from '@/components/Text';
import { questionsOn, followsOn, tabSegment, type TabSegment } from '@/lib/community-follows';
import { useFeatures } from '@/lib/features';
import { space } from '@/theme';
import { usePortfolioWords } from '@/lib/portfolio-words';
import { COMMUNITY } from './community-tab-copy';
import { CommunityProjects } from './CommunityProjects';
import { FollowingList } from './FollowingList';
import { HomesList } from './HomesList';
import { HOMES } from './homes-copy';
import { MyQuestions } from './MyQuestions';

const SEGMENTS: readonly { id: TabSegment; label: string }[] = [
  { id: 'professionals', label: COMMUNITY.professionals },
  { id: 'projects', label: COMMUNITY.projects },
];

/**
 * S-18m Community, first release (doc 19 section 3a.4): Professionals (the H-30 list, unchanged)
 * and Projects (their published work). Questions join with A18, public boards with SMC-20, posts
 * with community waves 2 and 3; until then they are absent, not empty. The segment lives in the
 * link, so a deep link always lands on it, and changing it is not a back step.
 *
 * PT-09 (`mvx_community_follows`): the segments are Homes, Following and, with
 * `mvx_photo_questions`, My questions. Professional discovery stays at `?segment=professionals`,
 * where the app's own links lead, and opens from a row on Homes.
 */
export function CommunityScreen() {
  const rootBar = useRootBar();
  const w = usePortfolioWords();
  const features = useFeatures();
  const segment = tabSegment(useLocalSearchParams<{ segment?: string }>().segment, features);
  const items: readonly { id: TabSegment; label: string }[] = followsOn(features)
    ? [
        { id: 'homes', label: HOMES.homes },
        { id: 'following', label: HOMES.following },
        ...(questionsOn(features) ? [{ id: 'questions' as const, label: HOMES.questions }] : []),
      ]
    : SEGMENTS.map((s) => ({ ...s, label: w(s.label) }));
  const tabs = (
    <>
      <Text variant="body" tone="secondary" style={styles.line} testID="community-line">
        {COMMUNITY.line}
      </Text>
      <SegmentTabs
        items={items}
        value={segment}
        onChange={(s) => router.setParams({ segment: s })}
      />
    </>
  );
  if (segment === 'professionals') return <DiscoverView title={COMMUNITY.title} header={tabs} />;
  return (
    <Screen tab="community" title={COMMUNITY.title} appBar={rootBar}>
      {tabs}
      {segment === 'homes' ? (
        <HomesList />
      ) : segment === 'following' ? (
        <FollowingList />
      ) : segment === 'questions' ? (
        <MyQuestions />
      ) : (
        <CommunityProjects />
      )}
    </Screen>
  );
}

// The line belongs to the title above it, as on Home.
const styles = StyleSheet.create({ line: { marginTop: -space[16] } });
