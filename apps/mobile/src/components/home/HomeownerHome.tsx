import {
  HomeContinue,
  HomeFeed,
  type AiStatus,
  type ProfessionalCard as Card,
} from '@tatva/contracts';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { H11 } from '@/components/messaging/copy';
import { ConversationRow } from '@/components/messaging/ConversationRow';
import { openConversation } from '@/components/messaging/InboxScreen';
import { HOME } from '@/components/discovery/copy';
import {
  ProfessionalCard,
  ProfessionalCardSkeleton,
} from '@/components/discovery/ProfessionalCard';
import { openProfile } from '@/components/discovery/ResultParts';
import { Card as Panel, Divider, ListRow } from '@/components/Display';
import { Dialog } from '@/components/Overlays';
import { Bones } from '@/components/pro/parts';
import { useBellAction } from '@/components/notifications/useBellAction';
import { RootBarContext } from '@/components/nav/RootBarContext';
import { Screen } from '@/components/Screen';
import { claimOfflineBanner, ErrorState, useOffline } from '@/components/States';
import { OfflinePanel } from '@/components/states/StateKit';
import { HomeBlocks, HOME_BLOCKS_COPY, homeBlockDrawn } from '@/components/home/HomeBlocks';
import { Text } from '@/components/Text';
import { aiApi } from '@/lib/ai';
import { useScreenViewed } from '@/lib/analytics';
import { useAuth } from '@/lib/auth';
import { useAppFlags } from '@/lib/boards';
import { featureOn, featureState, useFeatures } from '@/lib/features';
import { startChoices } from '@/lib/start-choices';
import { SPINE_COPY, spineOn } from '@/lib/project-spine';
import { P10_COPY } from '@/lib/dashboard';
import { formatDay, formatTime } from '@/lib/dates';
import { useLastSync } from '@/lib/last-sync';
import { useMeHome, waitingLine } from '@/lib/me-home';
import { discoveryApi, usePublicRead } from '@/lib/discovery';
import { siteUrl } from '@/lib/links';
import { createChoices, discoverTarget, type CreateChoiceId } from '@/lib/nav-v3';
import { useProfessionalRole } from '@/lib/pro-onboarding';
import { useSignInFlow } from '@/lib/sign-in-flow';
import { color, radius, size, space } from '@/theme';
import { HomeProjectsSection } from '@/components/project-record/ProjectsList';
import { DesignerHomeCard } from '@/components/ai-workspace/DesignerHomeCard';
import { designerOn } from '@/components/ai-workspace/designer-model';
import { ContinueDraftChip } from './ContinueDraftChip';
import { ContinueList } from './ContinueList';
import { DescribeRoomField } from './DescribeRoomField';
import { HomeLead } from './HomeLead';
import { IdeasRail } from './IdeasRail';
import { IntentTiles } from './IntentTiles';
import { NextStepCard } from './NextStepCard';
import { FeatureTile } from './FeatureTile';
import { START_COPY, StartChooser } from './StartChooser';
import aiAfterPhoto from '../../../assets/home/ai-after.jpg';
import aiBeforePhoto from '../../../assets/home/ai-before.jpg';
import canvasPhoto from '../../../assets/home/canvas.jpg';
import professionalsPhoto from '../../../assets/home/professionals.jpg';
import { useLocale } from '@/lib/i18n';
import { SHELL } from '@/components/nav/shell-copy';

const SCREEN = 'H-10';
/** With one or two professionals "See all" is absent (H-10 "Two professionals only"). */
const RAIL_FROM = 3;
/** H-11 "Conversation only": at most two rows (tatva-home-navigation). */
const H11_ROWS = 2;

/** One block of Home. A1 (hub redesign) replaces or adds slots without rewriting the screen. */
export interface HomeSlot {
  key:
    | 'blocks'
    | 'projects'
    | 'conversations'
    | 'area'
    | 'designer'
    | 'intents'
    | 'ideas'
    | 'tiles'
    | 'near_you'
    | 'how_it_works';
  node: ReactNode;
}

/**
 * The Design with AI band's line (H-10 AI frames, D-A1-05), from `GET /ai/status` while
 * `features.ai` is on. Unknown (loading or the check failed) keeps the band's own line: the band
 * never claims AI is down without the server saying so, and AI-01 explains either way.
 */
export function aiBandLine(status: AiStatus | null, offline: boolean, notSetUp = false): string {
  if (offline) return HOME.aiOffline;
  // EC-003 (D-EC-02): on for testing, but no real AI provider yet; the hub explains.
  if (notSetUp) return HOME.aiNotSetUp;
  if (!status) return HOME.tiles.ai.body;
  // EC-003: the band opens the photo reading; redesign is not built yet (Prompt 009).
  const reading = status.capabilities.room_analysis;
  if (!status.enabled || status.paused || !reading?.enabled) return HOME.aiUnavailable;
  if (reading.remaining === 0 && reading.reset_at) return HOME.aiLimit(formatDay(reading.reset_at));
  return HOME.tiles.ai.body;
}

/** Reads `GET /ai/status` only while `features.ai` is on, again on each `attempt`. */
function useAiBandStatus(on: boolean, attempt: number): AiStatus | null {
  const [status, setStatus] = useState<AiStatus | null>(null);
  useEffect(() => {
    if (!on) return;
    let active = true;
    aiApi
      .status()
      .then((s) => active && setStatus(s))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [on, attempt]);
  return on ? status : null;
}

function openDiscover(params: { category?: string; area?: 'all' } = {}) {
  router.navigate(discoverTarget(params));
}

/**
 * H-10 Home (prompt 70.1, Amendment A; first-open release D-FO): greeting in display type, purpose
 * line, the H-04 area card until it is answered, the door tiles, "Verified professionals near
 * {area}" as one rail of compact cards, and "How Tatva works". No search field and no trades row on
 * Home (70.1 rationale; search lives in Discover and Canvas). Doors: the Professionals Lead tile,
 * then Canvas full width at 16:9 while Shop is not built (H-10 "Shop not launched in a build"),
 * shown only when `features.canvas` or `features.boards` is on, then the Design with AI band
 * (before and after, tagged) while `features.ai` is on, its line from GET /ai/status (D-A1-05).
 * Once anything can be picked up (a conversation, a board with items, an AI design: D-70-3,
 * D-A1-04), H-11 leads with "Pick up where you left off" from GET /home/continue and the doors
 * follow in their Small variant. The tiles render from bundled photographs, so the page is never
 * empty while the rail loads, fails or has no one yet.
 */
export function HomeownerHome() {
  useLocale(); // P3.1: re-render on a language change (Hindi, screens 114 to 119)
  const { state } = useAuth();
  const { areaPromptHidden } = useSignInFlow();
  const params = useLocalSearchParams<{ as?: string; welcome?: string }>();
  const offline = useOffline();
  const [stayed, setStayed] = useState(false);
  const read = usePublicRead('home', discoveryApi.home, HomeFeed);
  // H-11 sources (A1, D-A1-01): their own read, so build 12's strict HomeFeed is untouched.
  const cont = usePublicRead('home:continue', discoveryApi.homeContinue, HomeContinue);
  const flags = useAppFlags();
  // EC-003: the doors honour the central registry (spec 3.1); `/app/features` is the one route.
  const features = useFeatures();
  const aiDoor = featureOn(features, 'room_upload');
  const aiNotSetUp = featureState(features, 'photo_analysis') === 'not_set_up';
  const [chooser, setChooser] = useState(false);
  const choices = startChoices(features);
  const bell = useBellAction();
  const navV3 = useContext(RootBarContext) !== null;
  // UX w2-home: with navigation V3 the redesign choice of the Create sheet's list leads Home.
  const intents = navV3 ? createChoices(features, flags.boards, 'homeowner') : [];
  const lead = intents.find((c) => c.id === 'redesign') ?? null;
  const hasIntent = (id: CreateChoiceId) => intents.some((c) => c.id === id);
  const [focusCount, setFocusCount] = useState(0);
  const aiStatus = useAiBandStatus(aiDoor && !aiNotSetUp, focusCount);
  // R-05-home (015, 017): the signed-in Home's own blocks, one read with an offline copy.
  // Refreshed by `retry` (pull to refresh, and coming back to Home).
  const home = useMeHome(state.kind === 'signed_in');
  const lastSync = useLastSync();
  const synced = lastSync ?? (home.loadedAt ? new Date(home.loadedAt) : null);
  // 017 V2: Home says what offline means here, in place of the shell's general strip.
  useFocusEffect(useCallback(() => claimOfflineBanner(), []));
  const retryHome = read.retry;
  const retryContinue = cont.retry;
  const retryBlocks = home.retry;
  const retry = useCallback(() => {
    retryHome();
    retryContinue();
    retryBlocks();
  }, [retryHome, retryContinue, retryBlocks]);
  // Back on Home (after H-04 saved an area): read again; the cards on screen stay meanwhile.
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focused.current) {
        retry();
        setFocusCount((n) => n + 1);
      }
      focused.current = true;
    }, [retry]),
  );
  // D-70-3 (D-A1-04): the server's answer over the sources that answered; while it is unknown,
  // the conversations GET /home already carries decide, as before A1.
  const fallbackConversations = read.data?.conversations ?? [];
  const continuable: boolean | null = cont.data
    ? cont.data.has_continuable
    : cont.status === 'loading'
      ? null
      : read.data
        ? fallbackConversations.length > 0
        : cont.status === 'failed'
          ? false
          : null;
  // One route, two faces: H-11 is recorded as its own screen (D-P15-07, A1-PLAN T15).
  useScreenViewed(continuable === null ? null : continuable ? 'H-11' : 'H-10');
  if (state.kind !== 'signed_in') return null;
  const me = state.me;
  const first = me.name?.split(' ')[0] ?? null;
  const welcome = params.welcome === '1';
  // P-10 "Active role is homeowner": a link to the professional home asks before switching,
  // never a silent switch (D-P7-112).
  const askSwitch = params.as === 'professional' && me.roles.includes('professional') && !stayed;

  const feed = read.data;
  // The face follows the active role, and the offline copy is per account: after a switch from
  // professional, a saved professional copy must not draw here (it carries Jobs in progress).
  const blocks = home.data?.face === 'homeowner' ? home.data : null;
  // Each older section gives way only when the block that replaces it has something to show, so a
  // failed, switched-off or empty source never leaves Home without a way to projects or messages.
  const projectsDrawn = !!blocks && homeBlockDrawn(blocks, 'projects', offline);
  const continueDrawn = !!blocks && homeBlockDrawn(blocks, 'continue', offline);
  // 015 V2: the waiting count spelled out; offline (017 V3) the count is dropped, never guessed.
  const waitingTotal =
    blocks && !offline && blocks.waiting.status === 'ok' ? blocks.waiting.total : 0;
  const heroLine = welcome
    ? HOME.welcomeLine
    : blocks || lead
      ? waitingLine(waitingTotal)
      : flags.canvas || flags.boards
        ? HOME.lineIdeas
        : HOME.line;
  const locality = feed?.near_you.locality ?? null;
  const cards = feed?.near_you.professionals ?? [];
  const samples = cards.some((c) => c.is_sample);
  const heading = locality ? HOME.near(locality.name, samples) : HOME.inGurugram(samples);

  let near: ReactNode;
  if (read.status === 'loading' && !feed) {
    near = (
      <Bones label={HOME.loading}>
        <View style={styles.rail}>
          <ProfessionalCardSkeleton variant="compact" />
          <ProfessionalCardSkeleton variant="compact" />
        </View>
      </Bones>
    );
  } else if (!feed) {
    near = (
      <ErrorState variant="region" title={HOME.failed} message={HOME.failedBody} onRetry={retry} />
    );
  } else if (cards.length === 0) {
    near = (
      <View style={styles.empty}>
        <Text variant="body">{HOME.empty(locality?.name ?? 'Gurugram')}</Text>
        {locality ? (
          <Button
            label={HOME.seeAllGurugram}
            variant="tertiary"
            size="sm"
            fullWidth={false}
            onPress={() => openDiscover({ area: 'all' })}
          />
        ) : null}
      </View>
    );
  } else {
    // One rail of compact cards bleeding to the right edge (70.1 "Rail cards 240 wide").
    near = (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.bleed}
        contentContainerStyle={styles.rail}
        accessibilityRole="list"
        accessibilityLabel={heading}
      >
        {(cards as Card[]).map((c) => (
          <ProfessionalCard
            key={c.id}
            card={c}
            variant="compact"
            onPress={() => openProfile(c, SCREEN)}
          />
        ))}
      </ScrollView>
    );
  }

  // Before the continue read answers, or when it failed with nothing on the phone, the
  // conversation rows from GET /home stand in, as they did before A1. With both reads failed the
  // app cannot know H-11 applies, so Home shows H-10's rail error with the tiles (D-A1-25).
  const conversations = (feed?.conversations ?? []).slice(0, H11_ROWS);
  const active = continuable === true || (continuable === null && conversations.length > 0);
  const staleContinue = !!cont.data && !!cont.problem && cont.problem.kind !== 'offline';
  const slots: HomeSlot[] = [];
  // PR-14 (PR1.3, D-PR1-16): "Your projects" above Continue, from its own GET /projects; it hides itself.
  if (blocks)
    slots.push({
      key: 'blocks',
      node: (
        <HomeBlocks
          home={blocks}
          offline={offline}
          loadedAt={home.loadedAt}
          stale={!offline && (home.fromCache || home.failed)}
        />
      ),
    });
  if (!projectsDrawn)
    slots.push({ key: 'projects', node: <HomeProjectsSection refreshKey={focusCount} /> });
  if (continueDrawn) {
    // The Continue and Waiting blocks above stand in for H-11 (R-05-home).
  } else if (active && cont.data)
    // H-11 "Pick up where you left off" (70.2, A1): conversations, boards and AI designs from
    // GET /home/continue, ordered needs-you first (D-A1-03), each source failing on its own line.
    slots.push({
      key: 'conversations',
      node: (
        <View style={styles.section}>
          <Text variant="title2" accessibilityRole="header">
            {H11.title}
          </Text>
          {(offline || cont.fromCache || staleContinue) && cont.loadedAt ? (
            <View>
              <Text variant="caption" tone="tertiary">
                {HOME.lastUpdated(formatTime(cont.loadedAt))}
              </Text>
              {staleContinue ? <Text variant="small">{H11.refreshFailed}</Text> : null}
            </View>
          ) : null}
          <ContinueList data={cont.data} onRetry={retryContinue} />
          <View style={styles.start}>
            <Button
              label={H11.allMessages}
              variant="tertiary"
              size="sm"
              fullWidth={false}
              onPress={() => router.navigate('/messages')}
            />
          </View>
        </View>
      ),
    });
  else if (active)
    // Fallback: the conversation rows GET /home carries (D-P8-40, P9.13).
    slots.push({
      key: 'conversations',
      node: (
        <View style={styles.section}>
          <Text variant="title2" accessibilityRole="header">
            {H11.title}
          </Text>
          {(offline || read.fromCache) && read.loadedAt ? (
            <Text variant="caption" tone="tertiary">
              {HOME.lastUpdated(formatTime(read.loadedAt))}
            </Text>
          ) : null}
          <View style={styles.conversations} accessibilityRole="list">
            {conversations.map((c) => (
              <View key={c.id}>
                <ConversationRow conversation={c} onPress={() => openConversation(c, 'H-11')} />
                <Divider />
              </View>
            ))}
          </View>
          <View style={styles.start}>
            <Button
              label={H11.allMessages}
              variant="tertiary"
              size="sm"
              fullWidth={false}
              onPress={() => router.navigate('/messages')}
            />
          </View>
        </View>
      ),
    });
  // UX-04 and UX w2-home: the other intents follow what the person already has under way.
  if (navV3)
    slots.push({
      key: 'intents',
      node: (
        <View style={[styles.intentStack, styles.intentsBelow]}>
          {lead ? (
            <Text variant="title2" accessibilityRole="header">
              {SHELL.home.startFrom}
            </Text>
          ) : null}
          <IntentTiles boards={flags.boards} role="homeowner" lead={lead !== null} />
          <DescribeRoomField />
        </View>
      ),
    });
  if (!me.onboarding.homeowner_done && !areaPromptHidden)
    slots.push({
      key: 'area',
      // H-04 asked in context (MVP-D-119); once saved it moves to Account.
      node: (
        <Panel style={styles.areaCard}>
          <Text variant="title3">{HOME.areaTitle}</Text>
          <Text variant="small" tone="secondary">
            {HOME.areaBody}
          </Text>
          <View style={styles.start}>
            <Button
              label={HOME.areaAction}
              variant="secondary"
              size="sm"
              fullWidth={false}
              onPress={() => router.push('/locality')}
            />
          </View>
        </Panel>
      ),
    });
  // AI-01 (`mvx_ai_designer_entry`): "Redesign my room" and "Resume your redesign" above the tiles.
  // With the photo lead on, the lead is that entry and only "Resume your redesign" stays, beside it.
  if (designerOn(features) && !lead) slots.push({ key: 'designer', node: <DesignerHomeCard /> });
  const aiLine = aiDoor ? aiBandLine(aiStatus, offline, aiNotSetUp) : null;
  // A door shows only while no intent above already opens the same place.
  const doors = {
    professionals: !hasIntent('professional'),
    canvas: (flags.canvas || flags.boards) && !hasIntent('inspiration'),
    ai: lead ? null : aiLine,
  };
  // UX-04 FR-1: "Saved for you", while the Ideas feed is a place this phone can open.
  const inspiration = intents.find((c) => c.id === 'inspiration');
  if (inspiration)
    slots.push({
      key: 'ideas',
      node: <IdeasRail refreshKey={focusCount} offline={offline} allIdeas={inspiration.route} />,
    });
  if (doors.professionals || doors.canvas || doors.ai)
    slots.push({
      key: 'tiles',
      node: (
        <HomeTiles
          professionals={doors.professionals}
          canvas={doors.canvas}
          ai={doors.ai}
          small={active}
          onProfessionals={() => openDiscover()}
          onCanvas={() => router.navigate('/canvas')}
          onAi={() => router.push('/ai')}
        />
      ),
    });
  slots.push({
    key: 'near_you',
    node: (
      <View style={styles.section}>
        <View style={styles.headingRow}>
          <View style={styles.flex}>
            <Text variant="title2" accessibilityRole="header">
              {heading}
            </Text>
            {locality && cards.length > 0 ? (
              <Text variant="caption" tone="tertiary">
                {HOME.reason}
              </Text>
            ) : null}
            {(offline || read.fromCache) && read.loadedAt ? (
              <Text variant="caption" tone="tertiary">
                {HOME.lastUpdated(formatTime(read.loadedAt))}
              </Text>
            ) : null}
          </View>
          {cards.length >= RAIL_FROM ? (
            <Button
              label={HOME.seeAll}
              variant="tertiary"
              size="sm"
              fullWidth={false}
              onPress={() => openDiscover()}
            />
          ) : null}
        </View>
        {near}
      </View>
    ),
  });
  slots.push({
    key: 'how_it_works',
    node: (
      <View style={styles.how}>
        <Text variant="eyebrow" tone="tertiary" accessibilityRole="header">
          {HOME.howTitle}
        </Text>
        {(samples ? [HOME.howSamples, ...HOME.how.slice(1)] : HOME.how).map((line) => (
          <View key={line}>
            <Divider />
            <Text variant="body" style={styles.howLine}>
              {line}
            </Text>
          </View>
        ))}
        <Divider />
        <View style={styles.start}>
          <Button
            label={HOME.howLink}
            variant="tertiary"
            size="sm"
            fullWidth={false}
            disabled={offline}
            onPress={() => void Linking.openURL(siteUrl('/trust')).catch(() => undefined)}
          />
        </View>
      </View>
    ),
  });

  return (
    <Screen
      tab="home"
      title={welcome ? HOME.welcome(first) : lead ? SHELL.home.leadTitle : HOME.hello(first)}
      titleVariant={active && !lead ? 'title1' : 'display'}
      appBar={{
        variant: 'root',
        // SMC-16: with navigation V3 the bar already carries Search before the bell.
        actions: navV3
          ? [bell]
          : [
              {
                icon: 'search',
                label: HOME_BLOCKS_COPY.search,
                onPress: () => router.push('/search'),
              },
              bell,
            ],
      }}
      banner={
        offline ? (
          // UX-03: the kit's one offline line, timed from the last answer (or the saved copy).
          <OfflinePanel lastSync={synced} testID="home-offline" />
        ) : undefined
      }
      refreshing={read.status === 'loading' && !!feed}
      onRefresh={retry}
      refreshDisabled={offline}
    >
      {heroLine ? (
        <Text variant="bodyLg" tone="secondary" style={styles.line}>
          {heroLine}
        </Text>
      ) : null}
      {/* UX-04 and UX w2-home: with navigation V3 the photo lead holds Home's one filled button, then a
          kept draft and the one next step (`mvx_home_next_step`). "Start" stays without V3. */}
      {navV3 ? (
        <View style={styles.intentStack}>
          {lead ? (
            <HomeLead choice={lead} status={aiLine === HOME.tiles.ai.body ? null : aiLine} />
          ) : null}
          {lead && designerOn(features) ? <DesignerHomeCard resumeOnly /> : null}
          <ContinueDraftChip kind="enquiry" />
          <NextStepCard
            enabled={featureOn(features, 'mvx_home_next_step') && spineOn(features)}
            quiet={lead !== null}
          />
        </View>
      ) : null}
      {/* 015 V3: "Start" at full width; EC-S-06's sheet holds the choices. */}
      {!navV3 && choices.length > 0 ? (
        <View style={styles.startFull}>
          <Button
            label={START_COPY.button}
            variant="primary"
            icon="add"
            onPress={() => setChooser(true)}
          />
        </View>
      ) : null}
      {!navV3 ? <StartChooser visible={chooser} onClose={() => setChooser(false)} /> : null}
      {/* G-10: Projects and Library rows, behind `features.project_spine`. */}
      {spineOn(features) && !projectsDrawn ? (
        <View testID="home-spine-rows">
          <ListRow
            icon="project"
            title={SPINE_COPY.projects}
            supporting={SPINE_COPY.projectsRow}
            onPress={() => router.push('/home-projects')}
          />
          <ListRow
            icon="library"
            title={SPINE_COPY.library}
            supporting={SPINE_COPY.libraryRow}
            onPress={() => router.push('/library')}
          />
        </View>
      ) : null}
      {slots.map((s) => (
        <View key={s.key}>{s.node}</View>
      ))}
      {askSwitch ? <RoleSwitchPrompt onStay={() => setStayed(true)} /> : null}
    </Screen>
  );
}

/**
 * The doors, "1, 2, 1" in the sheet. Without Shop the Canvas door takes the full width at 16:9;
 * without Canvas the Professionals Lead tile stands alone. Tiles are a list named "Explore Tatva".
 */
function HomeTiles({
  professionals,
  canvas,
  ai,
  small,
  onProfessionals,
  onCanvas,
  onAi,
}: {
  professionals: boolean;
  canvas: boolean;
  /** The Design with AI band's line while `features.ai` is on; null leaves the band out. */
  ai: string | null;
  small: boolean;
  onProfessionals: () => void;
  onCanvas: () => void;
  onAi: () => void;
}) {
  return (
    <View
      style={[styles.tiles, small && styles.tilesAfterList]}
      accessibilityRole="list"
      accessibilityLabel={HOME.tilesLabel}
    >
      {professionals ? (
        <FeatureTile
          variant="lead"
          small={small}
          title={HOME.tiles.professionals.title}
          description={HOME.tiles.professionals.body}
          icon="people"
          image={professionalsPhoto}
          onPress={onProfessionals}
        />
      ) : null}
      {canvas ? (
        <FeatureTile
          variant="band"
          small={small}
          title={HOME.tiles.canvas.title}
          description={HOME.tiles.canvas.body}
          icon="dashboard"
          image={canvasPhoto}
          onPress={onCanvas}
        />
      ) : null}
      {ai ? (
        // The band pushes AI-01 on the Home stack (D-70-4); AI-01 explains when AI cannot run.
        <FeatureTile
          variant="band"
          small={small}
          title={HOME.tiles.ai.title}
          description={ai}
          icon="ai"
          image={aiBeforePhoto}
          after={aiAfterPhoto}
          onPress={onAi}
        />
      ) : null}
    </View>
  );
}

function RoleSwitchPrompt({ onStay }: { onStay: () => void }) {
  const role = useProfessionalRole();
  return (
    <Dialog
      visible
      title={P10_COPY.roleTitle}
      body={P10_COPY.roleBody}
      confirmLabel={P10_COPY.roleConfirm}
      submittingLabel="Switching"
      cancelLabel={P10_COPY.roleStay}
      submitting={role.switching}
      error={role.error}
      onConfirm={() => void role.switchToProfessional()}
      onCancel={onStay}
    />
  );
}

const styles = StyleSheet.create({
  line: { marginTop: -space[16] },
  areaCard: { gap: space[8], backgroundColor: color.surfaceSelected, borderWidth: 0 },
  start: { alignSelf: 'flex-start', marginTop: space[4] },
  startFull: { marginTop: space[8] },
  intentStack: { gap: space[24] },
  intentsBelow: { paddingTop: space[16] },
  section: { gap: space[16], paddingTop: space[16] },
  conversations: {
    marginHorizontal: -size.gutter,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.borderSubtle,
  },
  headingRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space[8] },
  flex: { flex: 1, gap: space[4] },
  bleed: { marginRight: -size.gutter },
  rail: { flexDirection: 'row', gap: space[12], paddingRight: size.gutter },
  tiles: { gap: space[12] },
  tilesAfterList: { paddingTop: space[8] },
  empty: {
    gap: space[8],
    padding: space[16],
    borderRadius: radius.tile,
    backgroundColor: color.bgSubtle,
  },
  how: { gap: space[8], paddingTop: space[16] },
  howLine: { paddingVertical: space[12] },
});
