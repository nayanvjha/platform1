import {
  ProfessionalPage,
  ProfessionalProfile,
  PublicClaims,
  type PublicReview,
} from '@tatva/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { Icon, type IconName } from '@tatva/icons/native';
import { useEffect, useRef, useState } from 'react';
import {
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
import { useRequestConsultation } from '@/components/messaging/RequestConsultation';
import { ProfileShortlist } from '@/components/projects/ShortlistActions';
import { ContactBar, type ContactState } from '@/components/discovery/ContactBar';
import { PROFILE, firstName as firstOf } from '@/components/discovery/copy';
import { useMessageAction } from '@/components/discovery/MessageAction';
import { ProfileBody } from '@/components/discovery/ProfileBody';
import { ReportAndHelp } from '@/components/discovery/ProfilePageFacts';
import { SampleTag, VerifiedBadge } from '@/components/Display';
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
import { shortlistOn } from '@/lib/shortlist';
import {
  PROFILE_V2,
  profileClaimsApi,
  profileClaimsOn,
  profilePageApi,
  profileV2On,
} from '@/lib/profile-page';
import { discoveryApi, peekOf, usePublicRead } from '@/lib/discovery';
import { siteUrl } from '@/lib/links';
import { discoverHref } from '@/lib/nav-v3';
import { onSafetyChange } from '@/lib/safety';
import { signInFlow } from '@/lib/sign-in-flow';
import { publicUrl, shareLink } from '@/lib/share';
import { color, elevation, radius, size, space } from '@/theme';
import { useLocale } from '@/lib/i18n';

const SCREEN = 'H-32';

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
  const claimsRead = usePublicRead(
    claimsOn && slug ? `profile-claims:${slug}` : null,
    () => profileClaimsApi(slug, SCREEN),
    PublicClaims,
  );
  const facts = v2 ? pageRead.data : null;
  const [solid, setSolid] = useState(false);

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

  const consult = useRequestConsultation(
    p?.slug ?? slug,
    own || Boolean(p?.viewer?.contact_disabled_reason),
  );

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
            onRetry={read.retry}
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
  const openProject = (id: string) =>
    router.push({
      pathname: '/professionals/[slug]/work/[projectId]',
      params: { slug: p?.slug ?? slug, projectId: id, from: SCREEN },
    });
  // HZ-07 FR-3: consultation and shortlist join Message in the sticky bar.
  const pro = p ?? peek;
  const canShortlist = !own && shortlistOn(features);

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
        <ProfileBody
          p={p}
          peek={peek}
          own={own}
          v2={v2}
          page={{ data: facts, failed: pageRead.status === 'failed', retry: pageRead.retry }}
          claims={claimsOn ? claimsRead.data : null}
          updated={
            (offline || read.fromCache) && read.loadedAt
              ? v2
                ? `${PROFILE_V2.savedCopy} · ${PROFILE.lastUpdated(formatTime(read.loadedAt))}`
                : PROFILE.lastUpdated(formatTime(read.loadedAt))
              : null
          }
          promise={!!consult || canShortlist}
          onChecks={() => {
            if (p) track('verification_facts_opened', { professional_id: p.id }, SCREEN);
          }}
          onProject={openProject}
          onReportReview={own ? undefined : reportReview}
          foot={
            v2 ? (
              <ReportAndHelp
                onReport={own ? undefined : openSafety}
                onHelp={() => void Linking.openURL(siteUrl('/help')).catch(() => undefined)}
              />
            ) : null
          }
        />
      </ScrollView>

      <View
        style={[styles.top, { paddingTop: insets.top }, (solid || own) && styles.topSolid]}
        pointerEvents="box-none"
      >
        <View style={styles.bar}>
          <RoundButton icon="back" label={PROFILE.back} onPress={back} />
          {(solid || own) && name ? (
            <View
              style={styles.barTitle}
              accessible
              accessibilityLabel={`${name}, ${p?.is_sample ? 'sample' : 'verified'}`}
            >
              <Text variant="title3" numberOfLines={1} style={styles.flexShrink}>
                {name}
              </Text>
              {p?.is_sample ? <SampleTag /> : <VerifiedBadge compact />}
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
          onConsult={consult ?? undefined}
          shortlist={
            pro && canShortlist ? (
              <ProfileShortlist
                compact
                professionalId={pro.id}
                own={own}
                returnTo={`/professionals/${pro.slug}`}
              />
            ) : undefined
          }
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
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  center: { flex: 1, justifyContent: 'center', paddingHorizontal: size.gutter },
  ownBanner: { paddingHorizontal: size.gutter, paddingBottom: space[12] },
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
});
