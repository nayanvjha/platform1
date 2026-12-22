import { communitySegment, type CommunitySegment } from '@tatva/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { useRootBar } from '@/components/AccountAvatar';
import { DiscoverView } from '@/components/discovery/DiscoverView';
import { Screen } from '@/components/Screen';
import { SegmentTabs } from '@/components/SegmentTabs';
import { Text } from '@/components/Text';
import { COMMUNITY } from './community-tab-copy';
import { CommunityProjects } from './CommunityProjects';

const SEGMENTS: readonly { id: CommunitySegment; label: string }[] = [
  { id: 'professionals', label: COMMUNITY.professionals },
  { id: 'projects', label: COMMUNITY.projects },
];

/**
 * S-18m Community, first release (doc 19 section 3a.4): Professionals (the H-30 list, unchanged)
 * and Projects (their published work). Questions join with A18, public boards with SMC-20, posts
 * with community waves 2 and 3; until then they are absent, not empty. The segment lives in the
 * link, so a deep link always lands on it, and changing it is not a back step.
 */
export function CommunityScreen() {
  const rootBar = useRootBar();
  const segment = communitySegment(useLocalSearchParams<{ segment?: string }>().segment);
  const tabs = (
    <>
      <Text variant="body" tone="secondary" testID="community-line">
        {COMMUNITY.line}
      </Text>
      <SegmentTabs
        items={SEGMENTS}
        value={segment}
        onChange={(s) => router.setParams({ segment: s })}
      />
    </>
  );
  if (segment === 'professionals') return <DiscoverView title={COMMUNITY.title} header={tabs} />;
  return (
    <Screen title={COMMUNITY.title} appBar={rootBar}>
      {tabs}
      <CommunityProjects />
    </Screen>
  );
}
