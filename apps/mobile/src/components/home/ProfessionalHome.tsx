import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Linking, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppBar } from '@/components/AppBar';
import { Button } from '@/components/Button';
import { Card } from '@/components/Display';
import { Stack } from '@/components/Layout';
import { Bone, Bones, FinishList } from '@/components/pro/parts';
import { HOME_BLOCKS_COPY } from '@/components/home/HomeBlocks';
import { OfflinePanel } from '@/components/states/StateKit';
import { Banner, ErrorState, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { WeekCounts } from '@/components/verification/StatusParts';
import { VerificationBanner } from '@/components/verification/VerificationBanner';
import { VerificationChip } from '@/components/verification/VerificationChip';
import { EnquiryBlock } from '@/components/messaging/EnquiryBlock';
import { P10_ENQUIRIES } from '@/components/messaging/copy';
import { HOME } from '@/components/discovery/copy';
import { useAuth } from '@/lib/auth';
import { useInbox } from '@/lib/inbox';
import {
  bannerInput,
  bannerRoute,
  deletionTitle,
  greeting,
  homeChecklist,
  P10_ERROR_CODE,
  needsNewPrimary,
  P10_COPY,
  P10_SLOTS,
  type P10Slot,
} from '@/lib/dashboard';
import { usePortfolioWords } from '@/lib/portfolio-words';
import { formatTime } from '@/lib/dates';
import { supportMailto, websiteUrl } from '@/lib/links';
import { usePhotoChecks } from '@/lib/photo-checks';
import { useHomeShape } from '@/lib/home-shape';
import { useProfessional } from '@/lib/professional';
import { useTabTop } from '@/lib/tab-top';
import { chipState, useVerificationDashboard, verificationDraft } from '@/lib/verification';
import { color, size, space } from '@/theme';
import { useBellAction } from '../notifications/useBellAction';
import { useAccountAvatar } from '../AccountAvatar';
import { proBoardShown, ProBoardsBlock, useProBoard } from './ProBoardsBlock';
import { ProProjectsSection, proProjectsShown } from '../project-record/ProjectsList';
import { useProjects } from '@/lib/project-record';
import { useFeatures } from '@/lib/features';
import { pipelineOn } from '@/lib/pro-pipeline';
import { useLastSync } from '@/lib/last-sync';
import { useMeHome, useMeHomeMore } from '@/lib/me-home';
import { startChoices } from '@/lib/start-choices';
import { ContinueDraftChip } from './ContinueDraftChip';
import { HomeBlocks, homeBlockDrawn } from './HomeBlocks';
import { MyTrustBadges } from '../discovery/TrustBadges';
import { ProQuestionsEntry } from '../community/ProQuestionsEntry';
import { PipelineToday } from '../pro/PipelineToday';
import { ProfessionalWaits, VerifiedLine, WorkWithProfessionals } from './ProfessionalMore';
import { START_COPY, StartChooser } from './StartChooser';
import { useLocale } from '@/lib/i18n';

function openSupport() {
  const url = supportMailto('Verification') ?? websiteUrl('/help');
  if (url) void Linking.openURL(url);
}

/**
 * P-10 Professional home (messaging-professional main sheet, P7-PLAN T31). The header carries
 * the verification chip while not verified (D-P7-21, D-P7-22); the page leads with the greeting
 * and the one verification banner, then what is missing, the 7-day counts and "Preview your
 * profile". Blocks are drawn from `P10_SLOTS` in order so P9 and Amendment A add theirs in
 * place. A failed refresh keeps the session's last answer with its time; nothing older than the
 * session is shown, so the banner is never guessed.
 */
export function ProfessionalHome() {
  useLocale();
  const bell = useBellAction();
  const avatar = useAccountAvatar();
  const w = usePortfolioWords();
  const { state } = useAuth();
  const me = state.kind === 'signed_in' ? state.me : null;
  const offline = useOffline();
  const top = useTabTop('home');
  const { pro, refresh: refreshPro } = useProfessional();
  const checks = usePhotoChecks();
  const { dash, at, error, refresh, reload } = useVerificationDashboard();
  const [draft, setDraft] = useState<{ owner: string; fresh: boolean } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // P-10 enquiries (P9.13, design parity P2.11): everything waiting on the professional, oldest
  // wait first, one read for the All, New and Waiting on you tabs.
  const enquiries = useInbox(me ? `${me.id}|professional` : null, 'needs_reply');
  // QA-06: on a slow connection every read shares one thin line, so what Home opens with goes
  // first and the parts further down ask once those have answered or failed.
  const answered = (!!dash || !!error) && enquiries.status !== 'loading';
  const [calm, setCalm] = useState(answered);
  if (answered && !calm) setCalm(true);
  // R-05-home (016): the same `GET /me/home` read as the homeowner Home, professional face.
  const home = useMeHome(!!me);
  const lastSync = useLastSync();
  // UX-03: the strip's Last synced is the last answer heard, else the newest saved copy shown here.
  const saved = [home.loadedAt, at]
    .filter((t): t is string => !!t)
    .map((t) => new Date(t))
    .filter((d) => !Number.isNaN(d.getTime()))
    .sort((x, y) => y.getTime() - x.getTime())[0];
  const synced = lastSync ?? saved ?? null;
  const blocks = home.data?.face === 'professional' ? home.data : null;
  const later = useMeHomeMore(!!me, 0, calm);
  const features = useFeatures();
  const choices = startChoices(features);
  const [chooser, setChooser] = useState(false);

  // The "Finish later" draft lives on this phone only; there is no draft state on the server.
  const owner = me?.id ?? null;
  const notStarted = dash?.banner.state === 'not_started';
  const readDraft = useCallback(() => {
    if (!owner || !notStarted) return;
    void verificationDraft.read(owner).then((r) => setDraft({ owner, fresh: r.kind === 'fresh' }));
  }, [owner, notStarted]);
  useEffect(readDraft, [readDraft]);
  const draftFresh = notStarted && draft?.owner === owner && draft.fresh;

  // Back from P-06, P-11, P-12 and the other tabs: read again without clearing the page.
  const first = useRef(true);
  const [boardsKey, setBoardsKey] = useState(0);
  const proBoard = useProBoard(boardsKey, calm);
  const projects = useProjects(20, 'PR-13', boardsKey, calm);
  useFocusEffect(
    useCallback(() => {
      if (first.current) {
        first.current = false;
        return;
      }
      refresh();
      refreshPro();
      readDraft();
      home.retry();
      later.retry();
      setBoardsKey((k) => k + 1);
    }, [refresh, refreshPro, readDraft, home.retry, later.retry]),
  );

  function pull() {
    setRefreshing(true);
    refresh();
    refreshPro();
    readDraft();
    enquiries.refresh();
    home.retry();
    later.retry();
    setBoardsKey((k) => k + 1);
    // The page re-reads in place; the spinner only acknowledges the gesture.
    setTimeout(() => setRefreshing(false), 600);
  }

  const chip = chipState(pro?.verification_status, dash);
  const name = me?.name ?? pro?.display_name ?? null;
  const go = (href: Href) => router.push(href);
  // An older section gives way only when the block that replaces it draws (as the homeowner Home).
  const jobsDrawn = !!blocks && homeBlockDrawn(blocks, 'jobs', offline);

  // QA-06: what this Home looked like last time holds the room above the saved blocks. Grey only:
  // no banner or enquiry is shown from an old copy.
  const shape = useHomeShape(owner);
  const held = (key: string) => {
    const height = shape.kept?.[key];
    return height ? (
      <Bones label={P10_COPY.loadingLabel} now>
        <Bone height={height} />
      </Bones>
    ) : null;
  };
  const blocksNode = blocks ? (
    <>
      <View onLayout={(e) => shape.measure('today', e.nativeEvent.layout.height)}>
        {pipelineOn(features) ? <PipelineToday held={shape.kept?.today} /> : null}
      </View>
      <ProQuestionsEntry />
      <View onLayout={(e) => shape.measure('badges', e.nativeEvent.layout.height)}>
        <MyTrustBadges held={shape.kept?.badges} />
      </View>
      <HomeBlocks
        home={blocks}
        offline={offline}
        loadedAt={home.loadedAt}
        stale={!offline && (home.fromCache || home.failed)}
        afterJobs={later.data ? <ProfessionalWaits more={later.data} offline={offline} /> : null}
      />
      {later.data ? <WorkWithProfessionals more={later.data} /> : null}
    </>
  ) : null;
  const early = !dash && !!blocks && !!shape.kept;
  const enquiriesHeld = enquiries.status === 'loading' && !!shape.kept?.enquiries;
  let above: string[] | null = null;

  // One shape for the saved page and the answered one, so the blocks stay mounted between the two.
  const page = (parts: { key: string; node: ReactNode }[], updated: ReactNode = null) => (
    <>
      {updated}
      {parts
        .filter((p) => !!p.node)
        .map(({ key, node }) => (
          <View
            key={key}
            testID={`p10-${key}`}
            onLayout={(e) => shape.measure(key, e.nativeEvent.layout.height)}
          >
            {node}
          </View>
        ))}
    </>
  );

  let body: ReactNode;
  if (!dash && error) {
    const failed = (
      <ErrorState
        title={P10_COPY.errorTitle}
        message={P10_COPY.errorBody}
        code={P10_ERROR_CODE}
        onRetry={reload}
      />
    );
    body = page([{ key: 'blocks', node: early ? blocksNode : null }], failed);
  } else if (early) {
    const banners = P10_SLOTS.slice(0, P10_SLOTS.indexOf('checklist'));
    body = page([
      ...banners.map((key) => ({ key, node: held(key) })),
      {
        key: 'enquiries',
        node:
          enquiries.rows.length > 0 ? (
            <EnquiryBlock rows={enquiries.rows} more={enquiries.hasMore} offline={offline} />
          ) : enquiriesHeld ? (
            held('enquiries')
          ) : null,
      },
      { key: 'checklist', node: held('checklist') },
      { key: 'blocks', node: blocksNode },
    ]);
  } else if (!dash) {
    // Header and greeting at once; after 300 ms the banner, three rows and two counts.
    body = (
      <Bones label={P10_COPY.loadingLabel}>
        <Bone height={space[80] + space[16]} />
        <Bone height={size.row} />
        <Bone height={size.row} />
        <Bone height={size.row} />
        <View style={styles.counts}>
          <View style={styles.flex}>
            <Bone height={space[64]} />
          </View>
          <View style={styles.flex}>
            <Bone height={space[64]} />
          </View>
        </View>
      </Bones>
    );
  } else {
    const banner = bannerInput(dash, draftFresh);
    const rows = homeChecklist(dash.missing_items, pro, checks);
    const verified = dash.banner.state === 'verified';
    const slot: Record<P10Slot, () => ReactNode> = {
      deletion: () =>
        dash.deletion ? (
          <Banner
            tone="warning"
            title={deletionTitle(dash.deletion.execute_after)}
            message={P10_COPY.deletionBody}
            action={
              <Button
                label={P10_COPY.openAccount}
                variant="tertiary"
                size="sm"
                fullWidth={false}
                onPress={() => go('/account')}
              />
            }
          />
        ) : null,
      verification: () =>
        banner ? (
          <VerificationBanner
            input={banner}
            offline={offline}
            urgent={banner.state === 'rejected'}
            onAction={() => {
              const to = bannerRoute(banner);
              if (to) go(to);
              else openSupport();
            }}
          />
        ) : null,
      // Beneath the last known banner; it is not a verification banner (pro-verification).
      refresh: () =>
        error && !offline ? (
          <Banner
            tone="neutral"
            title={P10_COPY.refreshFailed}
            action={
              <Button
                label={P10_COPY.tryAgain}
                variant="tertiary"
                size="sm"
                fullWidth={false}
                onPress={refresh}
              />
            }
          />
        ) : null,
      new_primary: () =>
        needsNewPrimary(dash.missing_items) ? (
          <Banner
            tone="warning"
            title={P10_COPY.newPrimaryTitle}
            message={P10_COPY.newPrimaryBody}
            action={
              <Button
                label={P10_COPY.newPrimaryAction}
                variant="tertiary"
                size="sm"
                fullWidth={false}
                onPress={() => go('/onboarding/pro/category?from=edit')}
              />
            }
          />
        ) : null,
      checklist: () =>
        rows.length ? (
          <FinishList
            title={P10_COPY.checklistTitle}
            card
            items={rows.map((r) => ({ label: w(r.label), onPress: () => go(r.route) }))}
          />
        ) : null,
      // Enquiries with tabs and Reply (P9.13, P2.11); with none, verified shows the calm empty
      // block. A first read that failed says so instead of claiming there are none.
      enquiries: () =>
        enquiriesHeld ? (
          held('enquiries')
        ) : enquiries.rows.length > 0 ? (
          <EnquiryBlock rows={enquiries.rows} more={enquiries.hasMore} offline={offline} />
        ) : enquiries.status === 'failed' ? (
          <Text variant="small" tone="secondary">
            {offline || enquiries.offline ? P10_ENQUIRIES.offlineNone : P10_ENQUIRIES.loadFailed}
          </Text>
        ) : verified && enquiries.status === 'ready' ? (
          <Card style={styles.block}>
            <Text variant="title3" accessibilityRole="header">
              {P10_COPY.noEnquiriesTitle}
            </Text>
            <Text variant="small" tone="secondary">
              {w(P10_COPY.noEnquiriesBody)}
            </Text>
            <View style={styles.start}>
              <Button
                label={w(P10_COPY.addProject)}
                size="md"
                fullWidth={false}
                onPress={() => go('/portfolio')}
              />
            </View>
          </Card>
        ) : null,
      projects: () =>
        !jobsDrawn && proProjectsShown(projects) ? <ProProjectsSection load={projects} /> : null,
      counts: () => (
        <WeekCounts
          counts={
            dash.counts
              ? { views: dash.counts.profile_views_7d, enquiries: dash.counts.enquiries_7d }
              : null
          }
        />
      ),
      purchases: () =>
        proBoardShown(proBoard.load) && proBoard.load ? (
          <ProBoardsBlock load={proBoard.load} onRetry={proBoard.retry} />
        ) : null,
      preview: () => (
        <View style={[styles.start, styles.flush]}>
          <Button
            label={P10_COPY.preview}
            variant="tertiary"
            size="sm"
            fullWidth={false}
            onPress={() => go('/onboarding/pro/preview')}
          />
        </View>
      ),
    };
    // 016: the new blocks follow the status banners. 088, 089: a client already waiting comes before
    // everything but the banners, so the enquiry is not under the profile list and "Continue".
    const waiting = enquiries.rows.length > 0 || enquiriesHeld;
    const sections = P10_SLOTS.flatMap((key): (P10Slot | 'blocks')[] => {
      if (key === 'checklist') return waiting ? ['enquiries', key] : [key];
      if (key === 'enquiries') return waiting ? ['blocks'] : ['blocks', key];
      return [key];
    });
    // 016: the blocks follow the status banners (verification stays for anyone not verified, G3)
    // and come before the older P-10 sections, which stay below them.
    const parts = sections
      .map((key) => ({ key, node: key === 'blocks' ? blocksNode : slot[key]() }))
      .filter((p) => !!p.node);
    const cut = parts.findIndex((p) => p.key === 'blocks');
    if (cut >= 0 && enquiries.status !== 'loading')
      above = [...(verified ? ['line'] : []), ...parts.slice(0, cut).map((p) => p.key)];
    body = page(
      parts,
      (offline || error) && at ? (
        <Text variant="caption" tone="tertiary">
          {HOME_BLOCKS_COPY.lastUpdated(formatTime(new Date(at)))}
        </Text>
      ) : null,
    );
  }

  useEffect(() => shape.keep(above));

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <AppBar
        variant="root"
        actions={[bell]}
        avatar={avatar}
        status={
          chip ? (
            // The header verification chip opens P-11 (D-P7-21, D-P7-22, D-P7-106).
            <VerificationChip state={chip} onPress={() => go('/pro/verification')} />
          ) : undefined
        }
      />
      {/* 089: said here, as on the homeowner's Home, in place of the app's general strip. */}
      {offline ? <OfflinePanel lastSync={synced} testID="home-offline" /> : null}
      <ScrollView
        ref={top}
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={pull}
            tintColor={color.textSecondary}
          />
        }
      >
        <Stack gap={16} style={styles.column}>
          <View>
            <Text variant="title1" accessibilityRole="header">
              {/* 016 V2: "Hello, Meera" with no sub line where the blocks draw, and while they are on
                  their way, so the words do not change a moment after the page opens. */}
              {blocks || !home.failed
                ? HOME.hello(name?.trim().split(/\s+/)[0] ?? null)
                : greeting(name)}
            </Text>
            {dash?.banner.state === 'verified' ? (
              <View
                testID="verified-line"
                onLayout={(e) => shape.measure('line', e.nativeEvent.layout.height)}
              >
                <VerifiedLine />
              </View>
            ) : early ? (
              held('line')
            ) : null}
          </View>
          {blocks && choices.length > 0 ? (
            <Button
              label={START_COPY.button}
              variant="primary"
              icon="add"
              onPress={() => setChooser(true)}
            />
          ) : null}
          <ContinueDraftChip kind="quote" />
          {body}
        </Stack>
      </ScrollView>
      <StartChooser visible={chooser} onClose={() => setChooser(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: size.gutter,
    paddingTop: space[16],
    paddingBottom: space[48],
  },
  column: { width: '100%', maxWidth: size.readingMax, alignSelf: 'center' },
  block: { gap: space[8], padding: space[16] },
  // A text button lines its words up with the cards; its own side padding hangs outside.
  flush: { marginLeft: -space[20] },
  start: { alignSelf: 'flex-start' },
  counts: { flexDirection: 'row', gap: space[12] },
  flex: { flex: 1 },
});
