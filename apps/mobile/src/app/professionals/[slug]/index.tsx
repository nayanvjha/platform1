import {
  ProfessionalPage,
  ProfessionalProfile,
  PublicClaims,
  type PublicReview,
  type ReviewSummary,
} from '@tatva/contracts';
import { istMonth, profilePhotoOf } from '@tatva/core';
import { router, useLocalSearchParams } from 'expo-router';
import { Icon, type IconName } from '@tatva/icons/native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/Button';
import { RequestConsultation } from '@/components/messaging/RequestConsultation';
import { ProfileShortlist } from '@/components/projects/ShortlistActions';
import { ContactBar, type ContactState } from '@/components/discovery/ContactBar';
import { monogram, PROFILE, repliesIn, firstName as firstOf } from '@/components/discovery/copy';
import { FactsSheet } from '@/components/discovery/FactsSheet';
import { useMessageAction } from '@/components/discovery/MessageAction';
import { OrderingSheet } from '@/components/discovery/OrderingSheet';
import { ProfessionalExtras } from '@/components/discovery/ProfessionalExtras';
import { ProfileClaims } from '@/components/discovery/ProfileClaims';
import { ProfilePageFacts, ReportAndHelp } from '@/components/discovery/ProfilePageFacts';
import { ProfileReviews } from '@/components/reviews/ProfileReviews';
import { ProjectCard } from '@/components/discovery/ProjectCard';
import { ProfileBadges } from '@/components/discovery/TrustBadges';
import { useProfileBadges } from '@/lib/trust-badges';
import { VerificationRow } from '@/components/discovery/VerificationRow';
import { Avatar, SampleTag, Tag, VerifiedBadge } from '@/components/Display';
import { BottomSheet } from '@/components/Overlays';
import { Bone, Bones } from '@/components/pro/parts';
import { Banner, ErrorState, useOffline } from '@/components/States';
import { AFTER, MENU } from '@/components/safety/copy';
import { OverflowMenu } from '@/components/safety/OverflowMenu';
import { useBlockReport } from '@/components/safety/useBlockReport';
import { Text } from '@/components/Text';
import { track } from '@/lib/analytics';
import { useAuth } from '@/lib/auth';
import { formatDay, formatTime } from '@/lib/dates';
import { useFeatures } from '@/lib/features';
import { REVIEW_COPY } from '@/lib/reviews';
import {
  PROFILE_V2,
  priceBandText,
  profileClaimsApi,
  profileClaimsOn,
  profilePageApi,
  profileV2On,
} from '@/lib/profile-page';
import { discoveryApi, lastOrderingText, peekOf, usePublicRead } from '@/lib/discovery';
import { siteUrl } from '@/lib/links';
import { discoverHref } from '@/lib/nav-v3';
import { onSafetyChange } from '@/lib/safety';
import { signInFlow } from '@/lib/sign-in-flow';
import { publicUrl, shareLink } from '@/lib/share';
import { color, elevation, radius, size, space } from '@/theme';
import { useLocale } from '@/lib/i18n';

const SCREEN = 'H-32';
/** Areas named before "and n more" (H-32 "Long content"). */
const AREAS_SHOWN = 3;
/** Projects shown before "Show all n projects" (W4). */
const WORK_SHOWN = 6;

function RoundButton({
  icon,
  label,
  onPress,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.round, pressed && styles.roundPressed]}
    >
      <Icon name={icon} size={size.iconMd} color={color.textPrimary} />
    </Pressable>
  );
}

/**
 * H-32 professional profile (DISCOVERY-012, 013; P8 phase 3.7): work first, then identity, then
 * trust. One bronze action, "Message {first name}", in a sticky bar. Before P9 a guest signs in
 * and comes back here (AUTH-014), a homeowner reads that messaging opens in the next update, and
 * a professional is asked to switch to (or add) a homeowner profile (D-P8-34). The owner sees how
 * homeowners see it, with no bar. A previous slug is replaced by the current one (D-P8-18). Every
 * cause of "not available" reads the same (PROFILE-017).
 */
export default function ProfileScreen() {
  useLocale(); // P3.1: re-render on a language change (Hindi, screens 114 to 119)
  const { slug = '', from } = useLocalSearchParams<{ slug: string; from?: string }>();
  const { state } = useAuth();
  const me = state.kind === 'signed_in' ? state.me : null;
  const offline = useOffline();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const read = usePublicRead(
    `profile:${slug}`,
    () => discoveryApi.profile(slug, SCREEN),
    ProfessionalProfile,
  );
  const p = read.data;
  const peek = peekOf(slug);
  // HZ-07: the page v2 when its switch is on and its facts route answers; else the old page.
  const features = useFeatures();
  const v2On = profileV2On(features);
  const pageRead = usePublicRead(
    v2On && slug ? `profile-page:${slug}` : null,
    () => profilePageApi(slug, SCREEN),
    ProfessionalPage,
  );
  const v2 = v2On && pageRead.status !== 'not_found';
  // HZ-03 part 2 seam: "Checked by Tatva" reads its own route; a 404 or a failure leaves it out.
  const claimsOn = v2 && profileClaimsOn(features);
  const badges = useProfileBadges(slug);
  const claimsRead = usePublicRead(
    claimsOn && slug ? `profile-claims:${slug}` : null,
    () => profileClaimsApi(slug, SCREEN),
    PublicClaims,
  );
  const facts = v2 ? pageRead.data : null;
  const [summary, setSummary] = useState<ReviewSummary | null>(null);
  const onSummary = useCallback((s: ReviewSummary) => setSummary(s), []);
  const [solid, setSolid] = useState(false);
  const [sheet, setSheet] = useState<
    'facts' | 'ordering' | 'areas' | 'switch' | 'add' | 'roles' | null
  >(null);
  const [allWork, setAllWork] = useState(false);
  const [bioOpen, setBioOpen] = useState(false);

  // D-P8-18: the API follows the 301 to the current slug; the route takes it over.
  useEffect(() => {
    if (p && p.slug !== slug)
      router.replace({ pathname: '/professionals/[slug]', params: { slug: p.slug } });
  }, [p, slug]);

  const own =
    !!p && (p.viewer?.is_self === true || (!!me?.professional && me.professional.id === p.id));
  // profile_viewed once, not for the owner (13 §2.2).
  const viewed = useRef<string | null>(null);
  useEffect(() => {
    if (!p || own || viewed.current === p.id || read.fromCache) return;
    viewed.current = p.id;
    track(
      'profile_viewed',
      {
        professional_id: p.id,
        source_screen_id: from && /^[A-Z]{1,3}-\d{2}$/.test(from) ? from : null,
        viewer_role: me?.active_role ?? null,
      },
      SCREEN,
    );
  }, [p, own, from, me?.active_role, read.fromCache]);

  const coverH = (width * 3) / 4;
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) =>
    setSolid(e.nativeEvent.contentOffset.y > coverH - size.appBar - insets.top);

  const name = p?.display_name ?? peek?.display_name ?? '';
  const first = firstOf(name);
  const shareUrl = p ? publicUrl(p.share_url) : null;
  const { onMessage, dialogs } = useMessageAction(first, `/professionals/${p?.slug ?? slug}`, {
    slug: p?.slug ?? slug ?? null,
    viewer: p ? p.viewer : undefined,
  });
  const back = () => (router.canGoBack() ? router.back() : router.replace(discoverHref()));

  // A-22 from the top bar's overflow (SAFETY-001, D-P8-33): a person target, by profile.
  const safety = useBlockReport('H-32');
  const [menu, setMenu] = useState(false);
  const retry = read.retry;
  useEffect(() => onSafetyChange(retry), [retry]);
  const openSafety = () => {
    if (!p) return;
    if (!me) {
      // A guest signs in first and comes back to this profile (AUTH-014, trust-safety 176).
      signInFlow.startGated(AFTER.signIn, `/professionals/${p.slug}`);
      router.push('/sign-in');
      return;
    }
    safety.open({
      target: { kind: 'user', first },
      report: { target_type: 'user', professional_id: p.id },
      block: { professional_id: p.id },
      onDone: retry,
    });
  };

  // HZ-05: report one review; a guest signs in first and comes back here.
  const reportReview = (r: PublicReview) => {
    if (!p) return;
    if (!me) {
      signInFlow.startGated(AFTER.signIn, `/professionals/${p.slug}`);
      router.push('/sign-in');
      return;
    }
    safety.open({
      target: { kind: 'review', first, quote: r.body },
      report: { target_type: 'review', target_id: r.id },
      promise: null,
      thanks: REVIEW_COPY.reportThanks,
    });
  };

  if (read.status === 'not_found') {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
        <View style={styles.bar}>
          <RoundButton icon="back" label={PROFILE.back} onPress={back} />
        </View>
        <View style={styles.center}>
          <ErrorState
            variant="not-available"
            title={PROFILE.goneTitle}
            message={PROFILE.goneBody}
            action={
              <Button
                label={PROFILE.backToDiscover}
                onPress={() => router.replace(discoverHref())}
              />
            }
          />
        </View>
      </SafeAreaView>
    );
  }
  if (read.status === 'failed') {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
        <View style={styles.bar}>
          <RoundButton icon="back" label={PROFILE.back} onPress={back} />
        </View>
        <View style={styles.center}>
          <ErrorState
            variant="page"
            title={PROFILE.failed}
            message={PROFILE.failedBody}
            onRetry={offline ? undefined : read.retry}
          />
        </View>
      </SafeAreaView>
    );
  }

  const contact: ContactState = !p
    ? 'loading'
    : own
      ? 'own'
      : offline
        ? 'offline'
        : p.viewer?.contact_disabled_reason === 'blocked'
          ? 'blocked'
          : p.viewer?.contact_disabled_reason === 'account_restricted'
            ? 'restricted'
            : p.viewer?.contact_disabled_reason === 'declined_wait'
              ? 'waiting'
              : p.viewer?.conversation_id &&
                  (p.viewer.conversation_status === 'new' ||
                    p.viewer.conversation_status === 'active')
                ? 'open'
                : 'ready';
  const cover = p ? (p.cover ?? null) : (peek?.cover ?? null);
  const trade = p?.primary_category.name ?? peek?.primary_category.name ?? '';
  const areas = p?.localities.map((l) => l.name) ?? [];
  const projects = p?.projects ?? [];
  const shown = allWork ? projects : projects.slice(0, WORK_SHOWN);
  const openProject = (id: string) =>
    router.push({
      pathname: '/professionals/[slug]/work/[projectId]',
      params: { slug: p?.slug ?? slug, projectId: id, from: SCREEN },
    });
  const replies = p ? repliesIn(p.first_reply_median_s) : null;
  const priceBand = facts ? priceBandText(facts.budget_bands) : null;
  // FR-2: the count always beside the rating; "New on Tatva" below the minimum (HZ-05).
  const ratingLine = summary
    ? summary.rating_avg !== null
      ? REVIEW_COPY.ratingLine(summary.rating_avg, summary.review_count)
      : `${REVIEW_COPY.newOnTatva} · ${REVIEW_COPY.count(summary.review_count)}`
    : null;

  // The projects section; the old page shows it first, the page v2 after the rates (FR-1).
  const work = p ? (
    <View style={styles.section}>
      <Text variant="title2" accessibilityRole="header">
        {PROFILE.work}
      </Text>
      {projects.length === 0 ? (
        <View style={styles.empty}>
          <Text variant="body" tone="secondary">
            {PROFILE.noWork(first)}
          </Text>
        </View>
      ) : projects.length <= 3 ? (
        projects.map((pr) => (
          <ProjectCard
            key={pr.id}
            project={pr}
            trade={trade}
            compact={false}
            onPress={() => openProject(pr.id)}
          />
        ))
      ) : (
        <>
          <ProjectCard
            project={shown[0]!}
            trade={trade}
            compact={false}
            onPress={() => openProject(shown[0]!.id)}
          />
          <View style={styles.grid}>
            {shown.slice(1).map((pr) => (
              <View key={pr.id} style={styles.cell}>
                <ProjectCard
                  project={pr}
                  trade={trade}
                  compact
                  onPress={() => openProject(pr.id)}
                />
              </View>
            ))}
          </View>
          {projects.length > WORK_SHOWN && !allWork ? (
            <Button
              label={PROFILE.showAllProjects(projects.length)}
              accessibilityHint={`${projects.length - WORK_SHOWN} more`}
              variant="tertiary"
              fullWidth={false}
              onPress={() => setAllWork(true)}
            />
          ) : null}
        </>
      )}
    </View>
  ) : null;

  return (
    <View style={styles.safe}>
      <ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: space[48] }}
      >
        {own ? (
          <View style={[styles.ownBanner, { paddingTop: insets.top + size.appBar }]}>
            <Banner
              tone="info"
              title={PROFILE.ownTitle}
              action={
                <Button
                  label={PROFILE.editProfile}
                  variant="secondary"
                  size="sm"
                  fullWidth={false}
                  onPress={() => router.push('/pro/profile')}
                />
              }
            />
          </View>
        ) : null}
        <View style={[styles.cover, { height: coverH }, !cover && styles.coverMark]}>
          {/* The list's small copy stays underneath, so the picture never blanks while the large one loads. */}
          {cover && peek?.cover && peek.cover.url !== cover.url ? (
            <Image
              testID="cover-small"
              source={{ uri: peek.cover.url }}
              style={StyleSheet.absoluteFill}
              accessible={false}
              accessibilityIgnoresInvertColors
            />
          ) : null}
          {cover ? (
            <Image
              source={{ uri: cover.url }}
              style={styles.fill}
              accessibilityLabel={cover.alt}
              accessibilityIgnoresInvertColors
            />
          ) : trade ? (
            <Text variant="display" tone="secondary" accessible={false}>
              {monogram(trade)}
            </Text>
          ) : null}
        </View>
        <View style={styles.column}>
          <View style={styles.avatar}>
            {/* MVP-T5: the professional's own approved photo, else initials. */}
            <Avatar
              name={name || ' '}
              uri={p ? (profilePhotoOf(p)?.url ?? null) : null}
              size="lg"
              loading={!name}
            />
          </View>
          {name ? (
            <Text variant="title1" accessibilityRole="header">
              {name}
            </Text>
          ) : null}
          {!p ? (
            <Bones label={PROFILE.loading}>
              <Bone width="55%" height={space[16]} />
              <Bone width="80%" height={space[40]} round />
              <Bone width="70%" height={space[16]} />
              <Bone width="60%" height={space[16]} />
              <Bone width="50%" height={space[16]} />
              <Bone height={coverH * 0.8} />
              <Bone height={coverH * 0.8} />
            </Bones>
          ) : (
            <>
              {p.is_sample ? <SampleTag /> : null}
              {p.business_name ? (
                <Text variant="body" tone="secondary">
                  {p.business_name}
                </Text>
              ) : null}
              {p.viewer?.reported_at ? (
                <Banner
                  tone="info"
                  title={AFTER.reportedProfile(formatDay(p.viewer.reported_at))}
                />
              ) : null}
              <VerificationRow
                checks={p.verification.checks}
                verifiedAt={p.verification.verified_at}
                onPress={() => {
                  track('verification_facts_opened', { professional_id: p.id }, SCREEN);
                  setSheet('facts');
                }}
              />
              <ProfileBadges badges={badges} />
              {claimsOn ? <ProfileClaims claims={claimsRead.data} /> : null}
              <View style={styles.facts}>
                {v2 && ratingLine ? (
                  <Text variant="label" testID="profile-rating">
                    {ratingLine}
                  </Text>
                ) : null}
                <Text variant="body">{p.categories.map((c) => c.name).join(', ')}</Text>
                {priceBand ? (
                  <Text variant="body" testID="profile-price-band">
                    {priceBand}
                  </Text>
                ) : null}
                {areas.length > 0 ? (
                  <Text variant="body">
                    {PROFILE.worksIn(areas.slice(0, AREAS_SHOWN).join(', '))}
                    {areas.length > AREAS_SHOWN ? (
                      <Text
                        variant="body"
                        tone="link"
                        accessibilityRole="button"
                        onPress={() => setSheet('areas')}
                      >
                        {` ${PROFILE.andMore(areas.length - AREAS_SHOWN)}`}
                      </Text>
                    ) : null}
                  </Text>
                ) : null}
                {p.years_experience !== null ? (
                  <Text variant="body">{PROFILE.years(p.years_experience)}</Text>
                ) : null}
                {p.team_size !== null ? (
                  <Text variant="body">{PROFILE.team(p.team_size)}</Text>
                ) : null}
                {replies ? (
                  <Text variant="small" tone="secondary">
                    {replies}
                  </Text>
                ) : null}
                {(offline || read.fromCache) && read.loadedAt ? (
                  <Text variant="caption" tone="tertiary">
                    {v2
                      ? `${PROFILE_V2.savedCopy} · ${PROFILE.lastUpdated(formatTime(read.loadedAt))}`
                      : PROFILE.lastUpdated(formatTime(read.loadedAt))}
                  </Text>
                ) : null}
              </View>

              {!v2 ? work : null}

              <RequestConsultation
                slug={p.slug}
                hidden={own || Boolean(p.viewer?.contact_disabled_reason)}
              />
              {p.bio ? (
                <View style={styles.section}>
                  <Text variant="title2" accessibilityRole="header">
                    {PROFILE.about}
                  </Text>
                  <Text variant="bodyLg" numberOfLines={bioOpen ? undefined : 4}>
                    {p.bio}
                  </Text>
                  {!bioOpen && p.bio.length > 160 ? (
                    <Button
                      label={PROFILE.readMore}
                      variant="tertiary"
                      size="sm"
                      fullWidth={false}
                      onPress={() => setBioOpen(true)}
                    />
                  ) : null}
                </View>
              ) : null}
              {p.services.length > 0 ? (
                <View style={styles.section}>
                  <Text variant="title2" accessibilityRole="header">
                    {PROFILE.services}
                  </Text>
                  <View style={styles.tags}>
                    {p.services.map((s) => (
                      <Tag key={s.id} label={s.name} />
                    ))}
                  </View>
                </View>
              ) : null}
              {v2 ? (
                <ProfilePageFacts
                  page={facts}
                  failed={pageRead.status === 'failed'}
                  onRetry={pageRead.retry}
                />
              ) : null}
              <ProfessionalExtras pro={p} />
              <ProfileShortlist
                professionalId={p.id}
                own={own}
                returnTo={`/professionals/${p.slug}`}
              />
              {v2 ? work : null}
              <ProfileReviews
                slug={p.slug}
                onSummary={onSummary}
                onReport={own ? undefined : reportReview}
              />
              {v2 ? (
                <ReportAndHelp
                  onReport={own ? undefined : openSafety}
                  onHelp={() => void Linking.openURL(siteUrl('/help')).catch(() => undefined)}
                />
              ) : null}
            </>
          )}
        </View>
      </ScrollView>

      <View
        style={[styles.top, { paddingTop: insets.top }, (solid || own) && styles.topSolid]}
        pointerEvents="box-none"
      >
        <View style={styles.bar}>
          <RoundButton icon="back" label={PROFILE.back} onPress={back} />
          {(solid || own) && name ? (
            <View style={styles.barTitle} accessible accessibilityLabel={`${name}, verified`}>
              <Text variant="title3" numberOfLines={1} style={styles.flexShrink}>
                {name}
              </Text>
              <VerifiedBadge compact />
            </View>
          ) : (
            <View style={styles.flex} />
          )}
          {shareUrl ? (
            <RoundButton
              icon="share"
              label={PROFILE.share}
              onPress={() => void shareLink(name, shareUrl).catch(() => undefined)}
            />
          ) : null}
          {/* H4: never on one's own profile (H5, trust-safety 175). */}
          {p && !own ? (
            <RoundButton icon="more-vertical" label={MENU.more} onPress={() => setMenu(true)} />
          ) : null}
        </View>
      </View>

      {contact !== 'own' && (p || peek) ? (
        <ContactBar
          firstName={first}
          state={contact}
          onMessage={onMessage}
          loadingReason={PROFILE.loading}
          waitDate={p?.viewer?.reenquiry_after ? formatDay(p.viewer.reenquiry_after) : undefined}
        />
      ) : null}

      {dialogs}
      <OverflowMenu
        visible={menu}
        title={MENU.more}
        onClose={() => setMenu(false)}
        items={[{ label: MENU.blockOrReport, icon: 'report', onPress: openSafety }]}
      />
      {safety.sheet}
      {p ? (
        <>
          <FactsSheet
            visible={sheet === 'facts'}
            onClose={() => setSheet(null)}
            firstName={first}
            checks={p.verification.checks}
            verifiedAt={p.verification.verified_at}
            verifiedMonth={istMonth(p.verification.verified_at)}
            onOrdering={() => setSheet('ordering')}
            onHowItWorks={() => void Linking.openURL(siteUrl('/trust')).catch(() => undefined)}
            offline={offline}
          />
          <OrderingSheet
            visible={sheet === 'ordering'}
            onClose={() => setSheet(null)}
            text={lastOrderingText()}
          />
          <BottomSheet
            visible={sheet === 'areas'}
            onClose={() => setSheet(null)}
            title={PROFILE.areasTitle}
          >
            {areas.map((a) => (
              <Text key={a} variant="body" style={styles.areaRow}>
                {a}
              </Text>
            ))}
          </BottomSheet>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  center: { flex: 1, justifyContent: 'center', paddingHorizontal: size.gutter },
  cover: {
    width: '100%',
    backgroundColor: color.bgSunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverMark: { backgroundColor: color.bgSubtle },
  fill: { width: '100%', height: '100%' },
  column: {
    width: '100%',
    maxWidth: size.readingMax,
    alignSelf: 'center',
    paddingHorizontal: size.gutter,
    gap: space[12],
  },
  avatar: { marginTop: -size.avatar.lg / 2 },
  ownBanner: { paddingHorizontal: size.gutter, paddingBottom: space[12] },
  // Prototype 9 (05c): the facts sit between two hairlines, one quiet block under the name.
  facts: {
    gap: space[4],
    paddingVertical: space[12],
    borderTopWidth: size.hairline,
    borderBottomWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
  section: { gap: space[16], paddingTop: space[40] - space[12] },
  empty: { padding: space[20], borderRadius: radius.tile, backgroundColor: color.bgSubtle },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[12] },
  cell: { width: '47%', flexGrow: 1 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  pressed: { transform: [{ scale: 0.98 }] },
  tabular: { fontVariant: ['tabular-nums'] },
  top: { position: 'absolute', top: 0, left: 0, right: 0 },
  topSolid: {
    backgroundColor: color.bgPage,
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[8],
    minHeight: size.appBar,
    paddingHorizontal: space[12],
  },
  barTitle: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[8] },
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  round: {
    width: size.target,
    height: size.target,
    borderRadius: radius.round,
    backgroundColor: color.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.soft,
  },
  roundPressed: { backgroundColor: color.bgSubtle },
  areaRow: { paddingVertical: space[12] },
});
