import { Redirect, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useRootBar } from '@/components/AccountAvatar';
import { MyBoards } from '@/components/boards/MyBoards';
import { BOARDS } from '@/components/boards/copy';
import { Button } from '@/components/Button';
import { SavedItemsList } from '@/components/saved/SavedItemsList';
import { SAVED_ITEMS } from '@/components/saved/saved-items-copy';
import { Screen } from '@/components/Screen';
import { SegmentTabs } from '@/components/SegmentTabs';
import { useOffline } from '@/components/States';
import { StudioEntry } from '@/components/studio/StudioEntry';
import { useScreenViewed } from '@/lib/analytics';
import { useAuth } from '@/lib/auth';
import { useAppFlags } from '@/lib/boards';
import { featureOn, useFeatures } from '@/lib/features';
import { SPINE_COPY, spineOn } from '@/lib/project-spine';
import { shortlistOn } from '@/lib/shortlist';
import { ProjectShortlists } from './ProjectShortlists';
import { SavedProfessionals } from './SavedProfessionals';
import { SpineProjectsScreen } from './SpineScreens';
import { t } from '@/lib/t';
import { useLocale } from '@/lib/i18n';

type Segment = 'homes' | 'boards' | 'ideas' | 'products' | 'professionals';
const label = (s: Segment): string =>
  ({
    homes: t('journey.projects.homes'),
    boards: BOARDS.segBoards,
    ideas: SAVED_ITEMS.ideas,
    products: SAVED_ITEMS.products,
    professionals: t('journey.projects.professionals'),
  })[s];

/**
 * SMC-16 (doc 19 section 3a.4): the Projects tab. Homes is the HP-01 list (behind `project_spine`),
 * Boards is B-01, moved here from Ideas so a board sits beside the home it is for. Each segment
 * shows only while its switch is on, and with neither there is no tab. Ideas and Products (UX-06
 * FR-1) show what is on those boards, thing by thing; they store nothing. Professionals (HZ-08) are the
 * ones saved without a project; the next project made takes them onto its shortlist.
 */
export function ProjectsTabScreen() {
  useLocale();
  const { state } = useAuth();
  const features = useFeatures();
  const flags = useAppFlags();
  const asked = useLocalSearchParams<{ segment?: string }>().segment;
  const rootBar = useRootBar();
  // UX-03: making a project needs the server; offline the button says why it is off.
  const offline = useOffline();
  const on: Segment[] = [
    ...(spineOn(features) ? (['homes'] as const) : []),
    ...(flags.boards ? (['boards', 'ideas'] as const) : []),
    ...(flags.boards && featureOn(features, 'catalogue') ? (['products'] as const) : []),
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
        items={on.map((id) => ({ id, label: label(id) }))}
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
        <ProjectShortlists />
        <SavedProfessionals showEmpty />
      </Screen>
    );
  if (shown === 'ideas' || shown === 'products')
    return (
      <Screen tab="projects" title={SPINE_COPY.projects} appBar={rootBar}>
        {tabs}
        <SavedItemsList key={shown} kind={shown === 'ideas' ? 'idea' : 'product'} />
      </Screen>
    );
  return (
    <Screen tab="projects" title={SPINE_COPY.projects} appBar={rootBar}>
      {tabs}
      <StudioEntry screen="B-01" />
      <MyBoards savedSpace />
    </Screen>
  );
}
