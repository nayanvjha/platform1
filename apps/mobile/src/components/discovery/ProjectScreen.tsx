import {
  HomeStoryState,
  PortfolioProjectPublic,
  type AskControl,
  type PublicProjectImage,
} from '@tatva/contracts';
import { ROOM_LABEL } from '@tatva/core';
import { router } from 'expo-router';
import { Icon } from '@tatva/icons/native';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { track } from '@/lib/analytics';
import { useAuth } from '@/lib/auth';
import { useAppFlags } from '@/lib/boards';
import { answersPublic, communityFollowsApi, followsOn } from '@/lib/community-follows';
import { consultationOn } from '@/lib/consultation';
import { formatDay, formatTime } from '@/lib/dates';
import { featureOn, useFeatures } from '@/lib/features';
import { discoveryApi, usePublicRead } from '@/lib/discovery';
import { useFailedPhoto } from '@/lib/failed-photo';
import { DoneOnTatva } from './DoneOnTatva';
import { discoverHref } from '@/lib/nav-v3';
import { onSafetyChange } from '@/lib/safety';
import { signInFlow } from '@/lib/sign-in-flow';
import { publicUrl, shareLink } from '@/lib/share';
import { color, radius, size, space } from '@/theme';
import { AppBar } from '../AppBar';
import { Button } from '../Button';
import { Avatar, SampleTag, VerifiedBadge } from '../Display';
import { ImageViewer, type ViewerImage } from '../ImageViewer';
import { useSaveToBoard } from '../canvas/SaveToBoard';
import { AskSheet, openConsultation, type AskPhoto } from '../community/AskSheet';
import { FollowButton } from '../community/Follow';
import { HOMES } from '../community/homes-copy';
import { StoryPhotos } from '../community/StoryPhotos';
import { Bone, Bones } from '../pro/parts';
import { AFTER, MENU } from '../safety/copy';
import { OverflowMenu } from '../safety/OverflowMenu';
import { useBlockReport, type BlockReportRequest } from '../safety/useBlockReport';
import { Banner, ErrorState, useOffline } from '../States';
import { Text } from '../Text';
import { ContactBar, type ContactState } from './ContactBar';
import { firstName as firstOf, PROFILE, PROJECT } from './copy';
import { useMessageAction } from './MessageAction';
import { PairToggle, type PairSide } from './PairToggle';
import { portfolioWorkHref } from '@/lib/project-routes';
import { dropCache } from '@/lib/offline-cache';

const SCREEN = 'H-34';

/** One position in the project: a photo, or a before and after pair shown as one block. */
interface Position {
  key: string;
  single?: PublicProjectImage;
  pair?: { before: PublicProjectImage; after: PublicProjectImage };
}

/** Photos in their saved order, a pair at the place of its first photo (D-P8-68: whole pairs only). */
export function positionsOf(images: readonly PublicProjectImage[]): Position[] {
  const out: Position[] = [];
  const seen = new Set<string>();
  for (const img of images) {
    if (!img.pair) {
      out.push({ key: img.id, single: img });
      continue;
    }
    if (seen.has(img.pair.key)) continue;
    const other = images.find((o) => o.id === img.pair!.with_image_id);
    if (!other) {
      out.push({ key: img.id, single: img });
      continue;
    }
    seen.add(img.pair.key);
    const before = img.pair.role === 'before' ? img : other;
    const after = img.pair.role === 'before' ? other : img;
    out.push({ key: img.pair.key, pair: { before, after } });
  }
  return out;
}

/** The saved crop's ratio, else the photo's own, else 4:3. */
function ratioOf(img: PublicProjectImage): number {
  if (img.crop) return img.crop.aspect === '1:1' ? 1 : 4 / 3;
  if (img.width && img.height) return img.width / img.height;
  return 4 / 3;
}

function Photo({
  img,
  alt,
  onOpen,
  offline,
}: {
  img: PublicProjectImage;
  alt: string;
  onOpen: () => void;
  offline: boolean;
}) {
  const [failed, setFailed] = useFailedPhoto<boolean>(false);
  const [attempt, setAttempt] = useState(0);
  return (
    <Pressable
      accessibilityRole="imagebutton"
      accessibilityLabel={failed ? (offline ? PROJECT.photoOffline : PROJECT.photoFailed) : alt}
      onPress={() => {
        if (!failed) onOpen();
        else if (!offline) {
          setFailed(false);
          setAttempt((a) => a + 1);
        }
      }}
      style={[styles.photo, { aspectRatio: ratioOf(img) }, failed && styles.photoFailed]}
    >
      {failed ? (
        <Text variant="small" tone="secondary" style={styles.failedText}>
          {offline ? PROJECT.photoOffline : PROJECT.photoFailed}
        </Text>
      ) : (
        <Image
          key={attempt}
          source={{ uri: img.url }}
          style={styles.fill}
          onError={() => setFailed(true)}
          accessibilityIgnoresInvertColors
          accessible={false}
        />
      )}
    </Pressable>
  );
}

/**
 * H-34 project (DISCOVERY-015; P8 phase 3.7): one project top to bottom under one title, each
 * photo at its saved crop with its caption, a before and after pair as one block with its own
 * toggle, the AI declaration in words, and the professional strip. A tap opens the viewer at that
 * photo; `image` opens it at a given photo (A2 C-02). The owner sees no Message action. Every
 * cause of "not available" reads the same; the reason is never shown.
 *
 * PT-09: while `mvx_community_follows` is on this is also the home story page. The photos sit in a
 * fixed grid with Follow, Save and, per photo, the one control the server picked. A switch that is
 * off, or a story the server does not have, leaves the page exactly as it was.
 */
export function ProjectScreen({
  id,
  slug,
  image,
  from,
}: {
  id: string;
  /** Known when opened at the web path `/professionals/{slug}/work/{id}`. */
  slug?: string;
  image?: string;
  from?: string;
}) {
  const { state } = useAuth();
  const me = state.kind === 'signed_in' ? state.me : null;
  const offline = useOffline();
  const read = usePublicRead(
    `project:${id}`,
    () => discoveryApi.project(id, SCREEN),
    PortfolioProjectPublic,
  );
  const p = read.data;
  const [titleInBar, setTitleInBar] = useState(false);
  const [sides, setSides] = useState<Record<string, PairSide>>({});
  const [viewer, setViewer] = useState<number | null>(null);
  const [profileName, setProfileName] = useState<string | null | undefined>(undefined);

  const own = !!p && !!me?.professional && me.professional.id === p.professional.id;
  const name = p?.professional.display_name ?? '';
  const first = firstOf(name);
  const profilePath = `/professionals/${p?.professional.slug ?? slug ?? ''}`;
  const { onMessage, askAbout, dialogs } = useMessageAction(
    first,
    slug ? `${profilePath}/work/${id}` : portfolioWorkHref(id),
    { slug: p?.professional.slug ?? slug ?? null },
  );

  // C-04 from the viewer while `features.boards` is on (MB-3, OD-18); a guest signs in first.
  const features = useFeatures();
  const lookOn = featureOn(features, 'mvx_look_search');
  const flags = useAppFlags();
  const saver = useSaveToBoard(slug ? `${profilePath}/work/${id}` : portfolioWorkHref(id), {
    knowsSaved: flags.boards,
  });

  // A-22 from the bar's overflow and the viewer (SAFETY-001): never on one's own project.
  const safety = useBlockReport('H-34');
  const [menu, setMenu] = useState(false);
  const retry = read.retry;
  useEffect(() => onSafetyChange(retry), [retry]);
  const report = (request: BlockReportRequest) => {
    if (!me) {
      // A guest signs in first and comes back here (AUTH-014, trust-safety 176).
      signInFlow.startGated(
        AFTER.signIn,
        slug ? `${profilePath}/work/${id}` : portfolioWorkHref(id),
      );
      router.push('/sign-in');
      return;
    }
    // PT-10 FR-3: the reported project, or its only photo, is left; another photo reads again.
    const gone = request.report.target_type === 'portfolio_project' || p?.images.length === 1;
    safety.open({
      ...request,
      onDone: (result) => {
        if (result !== 'reported' || !gone) return retry();
        dropCache(`project:${id}`);
        if (router.canGoBack()) router.back();
        else router.replace(discoverHref());
      },
    });
  };
  const reportProject = () => {
    if (!p) return;
    report({
      target: {
        kind: 'portfolio_project',
        first,
        title: p.title,
        thumbUri: p.images[0]?.url ?? null,
      },
      report: { target_type: 'portfolio_project', target_id: p.id },
      block: { professional_id: p.professional.id },
    });
  };

  // PT-09: the caller's own state on this home. Kept per account: a guest's answer is not a member's.
  const storyRead = usePublicRead(
    followsOn(features) ? `home-story:${me?.id ?? 'guest'}:${id}` : null,
    () => communityFollowsApi.homeState(id),
    HomeStoryState,
  );
  const story = storyRead.data;
  // The photos wait for the answer, so the page never swaps one layout for the other.
  const storyPending = followsOn(features) && !story && storyRead.status === 'loading';
  const [asking, setAsking] = useState<AskPhoto | null>(null);
  /** The server refused a question since the page was read (`QUESTIONS_CLOSED`). */
  const [askClosed, setAskClosed] = useState(false);
  const consult = consultationOn(features);
  const picked: AskControl = !story || own ? 'none' : askClosed ? 'consultation' : story.ask;
  // The consultation request is a screen of its own switch; without it there is nothing to open.
  const ask: AskControl = picked === 'consultation' && !consult ? 'none' : picked;
  const askPhoto = (img: PublicProjectImage, alt: string) => {
    if (!me) {
      signInFlow.startGated(HOMES.signInAsk, `${profilePath}/work/${id}`);
      router.push('/sign-in');
      return;
    }
    setAsking({ id: img.id, url: img.url, alt });
  };

  const cover = p ? (p.images.find((i) => i.id === p.cover_image_id) ?? p.images[0] ?? null) : null;
  const positions = useMemo(() => (p ? positionsOf(p.images) : []), [p]);
  const total = p?.images.length ?? 0;
  const imageAt = (i: number) => {
    const pos = positions[i];
    return pos ? (pos.single ?? pos.pair!.after) : null;
  };
  const altOf = (img: PublicProjectImage, n: number) =>
    img.caption ?? (p ? PROJECT.photoAlt(n, total, p.title) : '');
  const viewerImages: ViewerImage[] = positions.map((pos, i) => {
    const img = pos.single ?? pos.pair!.after;
    const side = (x: PublicProjectImage) => ({
      uri: x.url,
      alt: altOf(x, i + 1),
      caption: x.caption,
    });
    return {
      key: pos.key,
      uri: img.url,
      alt: altOf(img, i + 1),
      caption: img.caption,
      ...(pos.pair ? { pair: { before: side(pos.pair.before), after: side(pos.pair.after) } } : {}),
    };
  });

  // `image` opens the viewer at that photo once the project is here (state adjusted in render).
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  if (p && image && openedAt !== image) {
    setOpenedAt(image);
    const at = positions.findIndex(
      (pos) =>
        pos.single?.id === image || pos.pair?.before.id === image || pos.pair?.after.id === image,
    );
    if (at >= 0) setViewer(at);
  }

  // portfolio_project_viewed once, not for the owner (13 §2.2).
  const viewed = useRef<string | null>(null);
  useEffect(() => {
    if (!p || own || viewed.current === p.id || read.fromCache) return;
    viewed.current = p.id;
    track(
      'portfolio_project_viewed',
      {
        professional_id: p.professional.id,
        project_id: p.id,
        image_count: p.images.length,
        source_screen_id: from && /^[A-Z]{1,3}-\d{2}$/.test(from) ? from : null,
      },
      SCREEN,
    );
  }, [p, own, from, read.fromCache]);

  // Not available: offer the profile only when it is still there.
  useEffect(() => {
    if (read.status !== 'not_found' || !slug) return;
    let active = true;
    discoveryApi
      .profile(slug)
      .then((pr) => active && setProfileName(pr.display_name))
      .catch(() => active && setProfileName(null));
    return () => {
      active = false;
    };
  }, [read.status, slug]);

  if (read.status === 'not_found') {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
        <AppBar variant="back" />
        <View style={styles.center}>
          <ErrorState
            variant="not-available"
            title={PROJECT.goneTitle}
            message={PROJECT.goneBody}
            action={
              slug && profileName ? (
                <Button
                  label={PROJECT.seeProfile(firstOf(profileName))}
                  onPress={() =>
                    router.replace({ pathname: '/professionals/[slug]', params: { slug } })
                  }
                />
              ) : (
                <Button
                  label={PROFILE.backToDiscover}
                  onPress={() => router.replace(discoverHref())}
                />
              )
            }
          />
        </View>
      </SafeAreaView>
    );
  }
  if (read.status === 'failed') {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
        <AppBar variant="back" />
        <View style={styles.center}>
          <ErrorState
            variant="page"
            title={PROJECT.failed}
            message={PROJECT.failedBody}
            onRetry={read.retry}
          />
        </View>
      </SafeAreaView>
    );
  }

  const shareUrl = p ? publicUrl(`/professionals/${p.professional.slug}/work/${p.id}`) : null;
  const contact: ContactState = !p
    ? 'loading'
    : own
      ? 'own'
      : offline
        ? 'offline'
        : p.viewer?.contact_disabled_reason === 'blocked'
          ? 'blocked'
          : 'ready';
  const facts = p
    ? [
        p.room_type ? ROOM_LABEL[p.room_type] : null,
        p.locality?.name ?? null,
        p.year ? String(p.year) : null,
        PROFILE.photos(p.images.length),
      ].filter((x): x is string => !!x)
    : [];
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) =>
    setTitleInBar(e.nativeEvent.contentOffset.y > space[80] * 3);
  const coverAt = cover ? positions.findIndex((pos) => pos.single?.id === cover.id) : -1;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <AppBar
        variant="back"
        title={titleInBar && p ? p.title : undefined}
        actions={[
          ...(shareUrl && p
            ? [
                {
                  icon: 'share' as const,
                  label: PROJECT.share,
                  onPress: () => void shareLink(p.title, shareUrl).catch(() => undefined),
                },
              ]
            : []),
          ...(p && !own
            ? [{ icon: 'more-vertical' as const, label: MENU.more, onPress: () => setMenu(true) }]
            : []),
        ]}
      />
      <ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={styles.scroll}
      >
        {!p ? (
          <Bones label={PROJECT.loading}>
            <Bone height={space[80] * 3} />
            <View style={styles.column}>
              <Bone width="70%" height={space[24]} />
              <Bone width="50%" height={space[16]} />
              <Bone height={space[80] * 2} />
            </View>
          </Bones>
        ) : (
          <>
            {cover && !(story && total === 1) ? (
              <Pressable
                accessibilityRole="imagebutton"
                accessibilityLabel={altOf(cover, 1)}
                onPress={() => setViewer(Math.max(0, coverAt))}
                style={[styles.cover, { aspectRatio: ratioOf(cover) }]}
              >
                <Image
                  source={{ uri: cover.url }}
                  style={styles.fill}
                  accessibilityIgnoresInvertColors
                  accessible={false}
                />
              </Pressable>
            ) : null}
            <View style={styles.column}>
              <Text variant="title1" accessibilityRole="header">
                {p.title}
              </Text>
              {p.is_sample ? <SampleTag /> : null}
              {p.viewer?.reported_at ? (
                <Banner
                  tone="info"
                  title={AFTER.reportedProject(formatDay(p.viewer.reported_at))}
                />
              ) : null}
              <View style={styles.facts}>
                {facts.map((f, i) => (
                  <View key={f} style={styles.factItem}>
                    {i > 0 ? <View style={styles.rule} /> : null}
                    <Text variant="small" tone="secondary" style={styles.tabular}>
                      {f}
                    </Text>
                  </View>
                ))}
              </View>
              <DoneOnTatva projectId={p.id} />
              {p.ai_edited ? (
                <View style={styles.ai}>
                  <Icon name="status-info" size={size.iconSm} color={color.infoText} />
                  <Text variant="small" style={styles.aiText}>
                    {PROJECT.aiLong}
                  </Text>
                </View>
              ) : null}
              {p.description ? <Text variant="bodyLg">{p.description}</Text> : null}
              {(offline || read.fromCache) && read.loadedAt ? (
                <Text variant="caption" tone="tertiary">
                  {`Last updated ${formatTime(read.loadedAt)}`}
                </Text>
              ) : null}
              {story ? (
                <View style={styles.storyActions}>
                  {story.can_follow && !own ? (
                    <FollowButton
                      professional={story.professional}
                      following={story.following}
                      returnTo={`${profilePath}/work/${id}`}
                      onChange={storyRead.retry}
                    />
                  ) : null}
                  {flags.boards && cover ? (
                    <Button
                      label={HOMES.save}
                      icon={saver.saved.has(cover.id) ? 'saved' : 'save'}
                      variant="secondary"
                      size="md"
                      fullWidth={false}
                      onPress={() =>
                        saver.open({ portfolioImageId: cover.id, roomType: p.room_type })
                      }
                    />
                  ) : null}
                </View>
              ) : null}
              {story ? (
                <StoryPhotos
                  images={p.images}
                  title={p.title}
                  ask={ask}
                  answers={answersPublic(features)}
                  offline={offline}
                  onOpen={(img) =>
                    setViewer(
                      Math.max(
                        0,
                        positions.findIndex((pos) =>
                          [pos.single?.id, pos.pair?.before.id, pos.pair?.after.id].includes(
                            img.id,
                          ),
                        ),
                      ),
                    )
                  }
                  onAsk={askPhoto}
                  onConsult={() => openConsultation(p.professional.slug)}
                  onReport={own ? undefined : report}
                />
              ) : null}
              {(story || storyPending ? [] : positions).map((pos, i) => {
                if (pos.single && pos.single.id === cover?.id) return null;
                if (pos.single)
                  return (
                    <View key={pos.key} style={styles.block}>
                      <Photo
                        img={pos.single}
                        alt={altOf(pos.single, i + 1)}
                        onOpen={() => setViewer(i)}
                        offline={offline}
                      />
                      {pos.single.caption ? (
                        <Text variant="small" tone="secondary">
                          {pos.single.caption}
                        </Text>
                      ) : null}
                    </View>
                  );
                const side = sides[pos.key] ?? 'after';
                const shown = pos.pair![side];
                return (
                  <View key={pos.key} style={styles.block}>
                    <PairToggle
                      value={side}
                      onChange={(v) => setSides((s) => ({ ...s, [pos.key]: v }))}
                    />
                    <Photo
                      key={shown.id}
                      img={shown}
                      alt={altOf(shown, i + 1)}
                      onOpen={() => setViewer(i)}
                      offline={offline}
                    />
                    {shown.caption ? (
                      <Text variant="small" tone="secondary">
                        {shown.caption}
                      </Text>
                    ) : null}
                  </View>
                );
              })}
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={PROJECT.strip(
                  name,
                  p.professional.primary_category.name,
                  p.is_sample,
                )}
                onPress={() =>
                  router.push({
                    pathname: '/professionals/[slug]',
                    params: { slug: p.professional.slug, from: SCREEN },
                  })
                }
                style={({ pressed }) => [styles.strip, pressed && styles.stripPressed]}
              >
                <Avatar name={name} size="md" />
                <View style={styles.stripText}>
                  {/* On its own line: beside the marks a name was squeezed to nothing. */}
                  <Text variant="label" numberOfLines={2} testID="project-strip-name">
                    {name}
                  </Text>
                  <View style={styles.stripMarks}>
                    {p.is_sample ? <SampleTag /> : <VerifiedBadge compact />}
                  </View>
                  <Text variant="small" tone="secondary">
                    {p.professional.primary_category.name}
                  </Text>
                </View>
                <Text variant="label" tone="link">
                  {PROJECT.viewProfile}
                </Text>
                <Icon name="chevron-right" size={size.iconSm} color={color.textTertiary} />
              </Pressable>
            </View>
          </>
        )}
      </ScrollView>
      {contact !== 'own' ? (
        <ContactBar
          firstName={first || ' '}
          state={contact}
          onMessage={onMessage}
          loadingReason={PROJECT.loading}
        />
      ) : null}
      {dialogs}
      <ImageViewer
        visible={viewer !== null}
        images={viewerImages}
        index={viewer ?? 0}
        onClose={() => setViewer(null)}
        offline={offline}
        onSave={
          p && flags.boards
            ? (i) => {
                const img = imageAt(i);
                setViewer(null);
                if (img) saver.open({ portfolioImageId: img.id, roomType: p.room_type });
              }
            : undefined
        }
        onAsk={
          // One ask for one photo: the server's choice for the home first, the older one otherwise.
          p && ask === 'ask' && !offline
            ? (i) => {
                const img = imageAt(i);
                setViewer(null);
                if (img) askPhoto(img, altOf(img, i + 1));
              }
            : p && ask === 'none' && lookOn && !own && !offline && contact !== 'blocked'
              ? (i) => {
                  const img = imageAt(i);
                  setViewer(null);
                  if (img) askAbout(`source=idea&image=${img.id}`);
                }
              : undefined
        }
        isSaved={(i) => saver.saved.has(imageAt(i)?.id ?? '')}
        onReport={
          p && !own
            ? (i) => {
                const pos = positions[i];
                const img = pos ? (pos.single ?? pos.pair!.after) : null;
                setViewer(null);
                if (!img) return;
                report({
                  target: {
                    kind: 'portfolio_image',
                    first,
                    caption: img.caption,
                    thumbUri: img.url,
                  },
                  report: { target_type: 'portfolio_image', target_id: img.id },
                  block: { professional_id: p.professional.id },
                });
              }
            : undefined
        }
      />
      <OverflowMenu
        visible={menu}
        title={MENU.more}
        onClose={() => setMenu(false)}
        items={[{ label: MENU.reportProject, icon: 'report' as const, onPress: reportProject }]}
      />
      {safety.sheet}
      {saver.sheet}
      {story ? (
        <AskSheet
          photo={asking}
          professional={story.professional}
          onClose={() => setAsking(null)}
          onClosed={() => setAskClosed(true)}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  center: { flex: 1, justifyContent: 'center', paddingHorizontal: size.gutter },
  scroll: { paddingBottom: space[48] },
  column: {
    width: '100%',
    maxWidth: size.readingMax,
    alignSelf: 'center',
    paddingHorizontal: size.gutter,
    paddingTop: space[20],
    gap: space[16],
  },
  cover: { width: '100%', backgroundColor: color.bgSunken },
  fill: { width: '100%', height: '100%' },
  facts: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', rowGap: space[4] },
  factItem: { flexDirection: 'row', alignItems: 'center' },
  rule: {
    width: size.hairline,
    height: space[16],
    backgroundColor: color.borderDefault,
    marginHorizontal: space[8],
  },
  tabular: { fontVariant: ['tabular-nums'] },
  ai: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: space[8],
    paddingVertical: space[4],
    paddingHorizontal: space[12],
    borderRadius: radius.ctl,
    backgroundColor: color.infoBg,
  },
  aiText: { color: color.infoText, flexShrink: 1 },
  block: { gap: space[8], paddingBottom: space[12] },
  // Wraps, so large text puts Save under Follow instead of cutting either.
  storyActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  photo: {
    width: '100%',
    borderRadius: radius.img,
    overflow: 'hidden',
    backgroundColor: color.bgSunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoFailed: { backgroundColor: color.bgSubtle, padding: space[16] },
  failedText: { textAlign: 'center' },
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    minHeight: size.row,
    marginTop: space[16],
    paddingVertical: space[12],
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
  },
  stripPressed: { backgroundColor: color.bgSubtle },
  stripText: { flex: 1, gap: space[2] },
  stripMarks: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[8] },
});
