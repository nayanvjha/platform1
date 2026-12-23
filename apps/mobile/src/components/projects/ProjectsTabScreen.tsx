import { Redirect, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useRootBar } from '@/components/AccountAvatar';
import { MyBoards } from '@/components/boards/MyBoards';
import { BOARDS } from '@/components/boards/copy';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { SegmentTabs } from '@/components/SegmentTabs';
import { useOffline } from '@/components/States';
import { StudioEntry } from '@/components/studio/StudioEntry';
import { useScreenViewed } from '@/lib/analytics';
import { useAuth } from '@/lib/auth';
import { useAppFlags } from '@/lib/boards';
import { useFeatures } from '@/lib/features';
import { SPINE_COPY, spineOn } from '@/lib/project-spine';
import { shortlistOn } from '@/lib/shortlist';
import { SavedProfessionals } from './SavedProfessionals';
import { SpineProjectsScreen } from './SpineScreens';

type Segment = 'homes' | 'boards' | 'professionals';
const LABEL: Record<Segment, string> = {
  homes: 'Homes',
  boards: BOARDS.segBoards,
  professionals: 'Professionals',
};

/**
 * SMC-16 (doc 19 section 3a.4): the Projects tab. Homes is the HP-01 list (behind `project_spine`),
 * Boards is B-01, moved here from Ideas so a board sits beside the home it is for. Each segment
 * shows only while its switch is on, and with neither there is no tab. Professionals (HZ-08) are the
 * ones saved without a project; the next project made takes them onto its shortlist.
 */
export function ProjectsTabScreen() {
  const { state } = useAuth();
  const features = useFeatures();
  const flags = useAppFlags();
  const asked = useLocalSearchParams<{ segment?: string }>().segment;
  const rootBar = useRootBar();
  // UX-03: making a project needs the server; offline the button says why it is off.
  const offline = useOffline();
  const on: Segment[] = [
    ...(spineOn(features) ? (['homes'] as const) : []),
    ...(flags.boards ? (['boards'] as const) : []),
    ...(spineOn(features) && shortlistOn(features) ? (['professionals'] as const) : []),
  ];
  const shown = on.find((s) => s === asked) ?? on[0];
  // Back on this tab: read the homes again, because one may have been made somewhere else.
  const [visit, setVisit] = useState(0);
  useFocusEffect(useCallback(() => setVisit((n) => n + 1), []));
  useScreenViewed(shown === 'homes' ? 'HP-01' : null);
  if (state.kind !== 'signed_in' || !shown) return <Redirect href="/" />;
  const tabs =
    on.length > 1 ? (
      <SegmentTabs
        items={on.map((id) => ({ id, label: LABEL[id] }))}
        value={shown}
        onChange={(segment) => router.setParams({ segment })}
      />
    ) : null;
  if (shown === 'homes')
    return (
      <SpineProjectsScreen
        refreshKey={visit}
        frame={({ body, onNew }) => (
          <Screen tab="projects" title={SPINE_COPY.projects} appBar={rootBar}>
            {tabs}
            {onNew ? (
              <Button
                label={SPINE_COPY.newProjectEntry}
                icon="add"
                variant="secondary"
                size="md"
                fullWidth={false}
                onPress={onNew}
                disabled={offline}
                reason={offline ? SPINE_COPY.newProjectOffline : undefined}
              />
            ) : null}
            {body}
          </Screen>
        )}
      />
    );
  if (shown === 'professionals')
    return (
      <Screen tab="projects" title={SPINE_COPY.projects} appBar={rootBar}>
        {tabs}
        <SavedProfessionals showEmpty />
      </Screen>
    );
  return (
    <Screen tab="projects" title={SPINE_COPY.projects} appBar={rootBar}>
      {tabs}
      <StudioEntry screen="B-01" />
      <MyBoards onBrowseIdeas={flags.canvas ? () => router.navigate('/canvas') : undefined} />
    </Screen>
  );
}
