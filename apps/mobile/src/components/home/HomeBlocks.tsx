import type {
  HomeBlockId,
  MeHome,
  MeHomeContinueItem,
  MeHomeJob,
  MeHomeProject,
  MeHomeSaved,
  MeHomeWaitingItem,
} from '@tatva/contracts';
import { Icon, type IconName } from '@tatva/icons/native';
import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Divider } from '@/components/Display';
import { Text } from '@/components/Text';
import { API_BASE_URL } from '@/lib/config';
import { formatTime } from '@/lib/dates';
import { localised } from '@/lib/i18n';
import { activeWhen, editedAgo, lastLoaded, roleWord, shortDate } from '@/lib/me-home';
import { inr } from '@/lib/project-record';
import { sessionStore } from '@/lib/session/store';
import { color, radius, size, space } from '@/theme';

/**
 * R-05-home (design parity 015 and 017): the signed-in homeowner Home's own blocks, from
 * `GET /me/home`. Each block draws only when its source answered `ok` with something in it; a
 * failed or switched-off source leaves no hole and no error tile (the rest of Home still works).
 *
 * Offline (017): pictures that did not load say "Picture not loaded", project rows drop their pills
 * and chevrons, and actions that need the server are disabled.
 */

/** Hindi follows design 114 and awaits review (TODO(P3.1-hi-review)); read inside render. */
export const HOME_BLOCKS_COPY = localised({
  en: {
    continue: 'Continue',
    projects: 'Your projects',
    waiting: 'Waiting on you',
    seeAll: 'See all',
    pictureNotLoaded: 'Picture not loaded',
    waitingPill: (n: number) => `${n} waiting`,
    review: 'Review',
    answer: 'Answer',
    open: 'Open',
    search: 'Search',
    // 017 V2, PROPOSED wording from the reference.
    offlineTitle: "You're offline.",
    offlineBody: 'Showing what was loaded. Changes need a connection.',
    // A copy shown while online because the last read failed: never passed off as live.
    lastUpdated: (time: string) => `Last updated ${time}`,
    // 016 V4, V5, V6.
    jobs: 'Jobs in progress',
    saved: 'Recently saved',
    jobStatus: { proposed: 'Proposed', active: 'Active', handover: 'Handover' },
    nextMilestone: (title: string, date: string | null) =>
      date ? `Next: ${title}, ${date}` : `Next: ${title}`,
    nextAccept: (client: string | null) =>
      client ? `Next: Waiting for ${client} to accept` : 'Next: Waiting for the client to accept',
    clientUnknown: 'Client',
    savedUntitled: 'Saved item',
    // What each "Waiting on you" row asks for.
    reviewEstimate: 'Estimate to review',
    reviewChange: 'Change to review',
    sendEstimate: 'Estimate to send',
    confirmMilestones: (n: number) =>
      n > 1 ? `${n} milestones to confirm` : 'Milestone to confirm',
    checkSnags: (n: number) => (n > 1 ? `${n} fixed snags to check` : 'Fixed snag to check'),
    acceptHandover: 'Handover to accept',
    invite: (who: string | null) =>
      who ? `${who} invited you to a project` : 'You are invited to a project',
    planReview: (who: string | null) =>
      who ? `${who} asked you to review a plan` : 'A plan is waiting for your review',
    siteVisit: (who: string | null) =>
      who ? `${who} asked for a site visit` : 'A site visit is waiting for your answer',
    planApproval: 'A plan is waiting for your approval',
  },
  hi: {
    continue: 'जारी रखें',
    projects: 'आपकी परियोजनाएँ',
    // 114 V7.
    waiting: 'आपके लिए रुके काम',
    seeAll: 'सभी देखें',
    pictureNotLoaded: 'तस्वीर लोड नहीं हुई',
    waitingPill: (n: number) => `${n} इंतज़ार में`,
    review: 'देखें',
    answer: 'जवाब दें',
    open: 'खोलें',
    search: 'खोजें',
    offlineTitle: 'आप ऑफ़लाइन हैं।',
    offlineBody: 'जो लोड हुआ था वही दिख रहा है। बदलाव के लिए कनेक्शन चाहिए।',
    lastUpdated: (time: string) => `${time} पर अपडेट हुआ`,
    jobs: 'चल रहे काम',
    saved: 'हाल में सहेजा गया',
    jobStatus: { proposed: 'प्रस्तावित', active: 'चालू', handover: 'हैंडओवर' },
    nextMilestone: (title: string, date: string | null) =>
      date ? `आगे: ${title}, ${date}` : `आगे: ${title}`,
    nextAccept: (client: string | null) =>
      client ? `आगे: ${client} की मंज़ूरी का इंतज़ार` : 'आगे: ग्राहक की मंज़ूरी का इंतज़ार',
    clientUnknown: 'ग्राहक',
    savedUntitled: 'सहेजी गई चीज़',
    reviewEstimate: 'देखने के लिए अनुमान',
    reviewChange: 'देखने के लिए बदलाव',
    sendEstimate: 'भेजने के लिए अनुमान',
    confirmMilestones: (n: number) => (n > 1 ? `पुष्टि के लिए ${n} पड़ाव` : 'पुष्टि के लिए पड़ाव'),
    checkSnags: (n: number) =>
      n > 1 ? `जाँचने के लिए ${n} ठीक की गई कमियाँ` : 'जाँचने के लिए ठीक की गई कमी',
    acceptHandover: 'स्वीकार करने के लिए हैंडओवर',
    invite: (who: string | null) =>
      who ? `${who} ने आपको एक परियोजना में बुलाया` : 'आपको एक परियोजना में बुलाया गया है',
    planReview: (who: string | null) =>
      who ? `${who} ने आपसे एक नक्शा देखने को कहा` : 'एक नक्शा आपके देखने के लिए रुका है',
    siteVisit: (who: string | null) =>
      who ? `${who} ने साइट पर आने को कहा` : 'साइट पर आने का अनुरोध आपके जवाब के लिए रुका है',
    planApproval: 'एक नक्शा आपकी मंज़ूरी के लिए रुका है',
  },
});

export function waitingTitle(w: MeHomeWaitingItem): string {
  const who = w.actor_first_name;
  switch (w.kind) {
    case 'review_estimate':
      return HOME_BLOCKS_COPY.reviewEstimate;
    case 'review_change':
      return HOME_BLOCKS_COPY.reviewChange;
    case 'send_estimate':
      return HOME_BLOCKS_COPY.sendEstimate;
    case 'confirm_milestones':
      return HOME_BLOCKS_COPY.confirmMilestones(w.count);
    case 'check_snags':
      return HOME_BLOCKS_COPY.checkSnags(w.count);
    case 'accept_handover':
      return HOME_BLOCKS_COPY.acceptHandover;
    case 'invite':
      // An invitation never names its project before it is accepted.
      return HOME_BLOCKS_COPY.invite(who);
    case 'plan_review':
      return HOME_BLOCKS_COPY.planReview(who);
    case 'site_visit':
      return HOME_BLOCKS_COPY.siteVisit(who);
    case 'plan_approval':
      return HOME_BLOCKS_COPY.planApproval;
  }
}

/** The project (homeowner side only) or the job, then the amount as `inr()` writes it. */
export function waitingSub(w: MeHomeWaitingItem): string | null {
  const where = w.home_project?.name ?? w.job_title;
  const money = w.amount_paise != null ? inr(w.amount_paise) : null;
  return [where, money].filter(Boolean).join(', ') || null;
}

export function waitingAction(w: MeHomeWaitingItem): string {
  if (w.kind === 'site_visit') return HOME_BLOCKS_COPY.answer;
  if (w.kind === 'send_estimate') return HOME_BLOCKS_COPY.open;
  return HOME_BLOCKS_COPY.review;
}

export function waitingHref(w: MeHomeWaitingItem): Href {
  switch (w.kind) {
    case 'review_estimate':
    case 'review_change':
    case 'send_estimate':
      return { pathname: '/record/[id]', params: { id: w.subject_id } };
    case 'confirm_milestones':
      return { pathname: '/record/[id]/milestones', params: { id: w.subject_id } };
    case 'check_snags':
      return { pathname: '/record/[id]/issues', params: { id: w.subject_id } };
    case 'accept_handover':
      return { pathname: '/record/[id]/handover', params: { id: w.subject_id } };
    case 'invite':
      return '/home-projects';
    case 'plan_review':
      return { pathname: '/plans/review/[id]', params: { id: w.subject_id } };
    case 'site_visit':
      return { pathname: '/plans/visit/[visitId]', params: { visitId: w.id } };
    case 'plan_approval':
      return '/approvals';
  }
}

/** 016 V5: "Next: Site visit with Rohit Sethi, 14 Dec 2026"; a proposed job waits for the client. */
export function jobNext(j: MeHomeJob): string | null {
  if (j.status === 'proposed') return HOME_BLOCKS_COPY.nextAccept(j.client_first_name);
  if (j.status === 'active' && j.next)
    return HOME_BLOCKS_COPY.nextMilestone(
      j.next.title,
      j.next.due_date ? shortDate(`${j.next.due_date}T00:00:00Z`) : null,
    );
  return null;
}

/**
 * Whether a block draws: its source answered `ok` with something in it (Waiting also needs a
 * connection; Jobs and Recently saved are the professional face's, 016). The older sections a
 * block stands in for give way only when this is true.
 */
export function homeBlockDrawn(home: MeHome, id: HomeBlockId, offline: boolean): boolean {
  switch (id) {
    case 'continue':
      return home.continue.status === 'ok' && home.continue.items.length > 0;
    case 'projects':
      return home.projects.status === 'ok' && home.projects.items.length > 0;
    case 'waiting':
      return !offline && home.waiting.status === 'ok' && home.waiting.items.length > 0;
    case 'jobs':
      return (
        home.face === 'professional' && home.jobs.status === 'ok' && home.jobs.items.length > 0
      );
    case 'saved':
      return (
        home.face === 'professional' && home.saved.status === 'ok' && home.saved.items.length > 0
      );
  }
}

export function continueHref(c: MeHomeContinueItem): Href {
  switch (c.kind) {
    case 'plan':
      return { pathname: '/plans/[id]', params: { id: c.id } };
    case 'canvas':
      return { pathname: '/canvases/[id]', params: { id: c.id } };
    case 'room_design':
      return { pathname: '/design/[id]', params: { id: c.id } };
    case 'board':
      return { pathname: '/boards/[id]', params: { id: c.id } };
  }
}

const GLYPH: Record<MeHomeContinueItem['kind'], IconName> = {
  plan: 'plan-view',
  canvas: 'layers',
  room_design: 'image',
  board: 'image',
};

function useToken(): string | null {
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void sessionStore
      .get()
      .then((t) => live && setToken(t))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return token;
}

function SectionHead({
  title,
  count,
  onSeeAll,
  chevron,
}: {
  title: string;
  count?: number;
  onSeeAll?: () => void;
  chevron: boolean;
}) {
  return (
    <View style={styles.head}>
      <View style={styles.headTitle}>
        <Text variant="title2" accessibilityRole="header">
          {title}
        </Text>
        {count != null ? (
          <Text variant="title3" tone="secondary" accessibilityLabel={`${count} items`}>
            {String(count)}
          </Text>
        ) : null}
      </View>
      {onSeeAll ? (
        <Button
          label={HOME_BLOCKS_COPY.seeAll}
          variant="tertiary"
          size="sm"
          fullWidth={false}
          trailingIcon={chevron ? 'chevron-right' : undefined}
          onPress={onSeeAll}
        />
      ) : null}
    </View>
  );
}

function ContinueCard({
  item,
  offline,
  professional,
}: {
  item: MeHomeContinueItem;
  offline: boolean;
  professional: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const picture = item.image && !failed;
  // 015 V4 the edit time; 016 V3 the home project's name, and no line when there is none.
  const sub =
    item.image && failed && offline
      ? HOME_BLOCKS_COPY.pictureNotLoaded
      : professional
        ? (item.home_project?.name ?? null)
        : editedAgo(item.updated_at);
  return (
    <Pressable
      style={styles.card}
      accessibilityRole="button"
      accessibilityLabel={sub ? `${item.title}, ${sub}` : item.title}
      onPress={() => router.push(continueHref(item))}
    >
      <View style={styles.cardImage}>
        {picture ? (
          <Image
            source={{ uri: item.image!.url }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
            accessibilityIgnoresInvertColors
            testID={`continue-image-${item.id}`}
            onError={() => setFailed(true)}
          />
        ) : (
          <Icon name={GLYPH[item.kind]} size={size.iconLg} color={color.textSecondary} />
        )}
      </View>
      <Text variant="body" numberOfLines={1}>
        {item.title}
      </Text>
      {sub ? (
        <Text variant="caption" tone="secondary" numberOfLines={1}>
          {sub}
        </Text>
      ) : null}
    </Pressable>
  );
}

function JobRow({ job, offline }: { job: MeHomeJob; offline: boolean }) {
  const who = job.client_first_name ?? HOME_BLOCKS_COPY.clientUnknown;
  const status = HOME_BLOCKS_COPY.jobStatus[job.status];
  const next = jobNext(job);
  return (
    <Pressable
      style={styles.row}
      accessibilityRole="button"
      accessibilityLabel={[who, status, job.title, next].filter(Boolean).join(', ')}
      onPress={() => router.push({ pathname: '/record/[id]', params: { id: job.id } })}
    >
      <View style={styles.flex}>
        <View style={styles.jobHead}>
          <Text variant="body" numberOfLines={1}>
            {who}
          </Text>
          <View style={styles.pill}>
            <Text variant="caption">{status}</Text>
          </View>
        </View>
        {/* DEV-04: the job title only; the home project is never named on the professional side. */}
        <Text variant="caption" tone="secondary" numberOfLines={1}>
          {job.title}
        </Text>
        {next ? (
          <Text variant="caption" tone="secondary" numberOfLines={2}>
            {next}
          </Text>
        ) : null}
      </View>
      {offline ? null : (
        <Icon name="chevron-right" size={size.iconSm} color={color.textSecondary} />
      )}
    </Pressable>
  );
}

function SavedCard({ item }: { item: MeHomeSaved }) {
  const title = item.title ?? HOME_BLOCKS_COPY.savedUntitled;
  return (
    <Pressable
      style={styles.card}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${item.home_project.name}`}
      onPress={() =>
        router.push({ pathname: '/home-projects/[id]', params: { id: item.home_project.id } })
      }
    >
      <View style={styles.cardImage}>
        <Icon name="saved" size={size.iconLg} color={color.textSecondary} />
      </View>
      <Text variant="body" numberOfLines={1}>
        {title}
      </Text>
      <Text variant="caption" tone="secondary" numberOfLines={1}>
        {item.home_project.name}
      </Text>
    </Pressable>
  );
}

function ProjectThumb({ project, token }: { project: MeHomeProject; token: string | null }) {
  const [failed, setFailed] = useState(false);
  return (
    <View style={styles.thumb}>
      {project.has_cover && token && !failed ? (
        <Image
          // A list, even of one: Android's Image sends the headers of a list only (RN 0.86).
          source={[
            {
              uri: `${API_BASE_URL}/home-projects/${encodeURIComponent(project.id)}/cover/image?variant=thumb`,
              headers: { Authorization: `Bearer ${token}` },
            },
          ]}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
          onError={() => setFailed(true)}
        />
      ) : (
        <Icon name="project" size={size.iconMd} color={color.textSecondary} />
      )}
    </View>
  );
}

export function HomeBlocks({
  home,
  offline,
  loadedAt,
  stale = false,
}: {
  home: MeHome;
  offline: boolean;
  loadedAt: string | null;
  /** Online, but the last read failed: what shows is an older copy, so it says when it is from. */
  stale?: boolean;
}) {
  const token = useToken();
  const professional = home.face === 'professional';
  const drawn = (id: HomeBlockId) => homeBlockDrawn(home, id, offline);
  const blocks = home.order.map((id) => {
    if (id === 'continue' && drawn(id) && home.continue.status === 'ok')
      return (
        <View key={id} style={styles.section} testID="home-continue">
          <SectionHead title={HOME_BLOCKS_COPY.continue} chevron={false} />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.bleed}
            contentContainerStyle={styles.rail}
            accessibilityRole="list"
            accessibilityLabel={HOME_BLOCKS_COPY.continue}
          >
            {home.continue.items.map((c) => (
              <ContinueCard
                key={`${c.kind}:${c.id}`}
                item={c}
                offline={offline}
                professional={professional}
              />
            ))}
          </ScrollView>
        </View>
      );
    if (id === 'jobs' && drawn(id) && home.jobs.status === 'ok')
      return (
        <View key={id} style={styles.section} testID="home-jobs">
          <SectionHead
            title={HOME_BLOCKS_COPY.jobs}
            count={home.jobs.total}
            chevron={!offline}
            onSeeAll={() => router.push('/pro/records')}
          />
          <View accessibilityRole="list">
            {home.jobs.items.map((j) => (
              <View key={j.id}>
                <JobRow job={j} offline={offline} />
                <Divider />
              </View>
            ))}
          </View>
        </View>
      );
    if (id === 'saved' && drawn(id) && home.saved.status === 'ok')
      return (
        <View key={id} style={styles.section} testID="home-saved">
          <SectionHead
            title={HOME_BLOCKS_COPY.saved}
            chevron={!offline}
            onSeeAll={() => router.push('/home-projects')}
          />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.bleed}
            contentContainerStyle={styles.rail}
            accessibilityRole="list"
            accessibilityLabel={HOME_BLOCKS_COPY.saved}
          >
            {home.saved.items.map((a) => (
              <SavedCard key={a.asset_id} item={a} />
            ))}
          </ScrollView>
        </View>
      );
    if (id === 'projects' && drawn(id) && home.projects.status === 'ok')
      return (
        <View key={id} style={styles.section} testID="home-projects-block">
          <SectionHead
            title={HOME_BLOCKS_COPY.projects}
            chevron={!offline}
            onSeeAll={() => router.push('/home-projects')}
          />
          <View accessibilityRole="list">
            {home.projects.items.map((p, i) => {
              const pill = !offline && p.waiting_count > 0;
              const sub = offline
                ? i === 0 && loadedAt
                  ? `${roleWord(p.role)}, ${lastLoaded(loadedAt)}`
                  : roleWord(p.role)
                : `${roleWord(p.role)}, ${activeWhen(p.last_activity_at)}`;
              return (
                <View key={p.id}>
                  <Pressable
                    style={styles.row}
                    accessibilityRole="button"
                    accessibilityLabel={`${p.name}, ${sub}${pill ? `, ${HOME_BLOCKS_COPY.waitingPill(p.waiting_count)}` : ''}`}
                    onPress={() =>
                      router.push({ pathname: '/home-projects/[id]', params: { id: p.id } })
                    }
                  >
                    <ProjectThumb project={p} token={token} />
                    <View style={styles.flex}>
                      <Text variant="body" numberOfLines={1}>
                        {p.name}
                      </Text>
                      <Text variant="caption" tone="secondary" numberOfLines={1}>
                        {sub}
                      </Text>
                    </View>
                    {pill ? (
                      <View style={styles.pill}>
                        <Text variant="caption">
                          {HOME_BLOCKS_COPY.waitingPill(p.waiting_count)}
                        </Text>
                      </View>
                    ) : offline ? null : (
                      <Icon name="chevron-right" size={size.iconSm} color={color.textSecondary} />
                    )}
                  </Pressable>
                  <Divider />
                </View>
              );
            })}
          </View>
        </View>
      );
    if (id === 'waiting' && drawn(id) && home.waiting.status === 'ok')
      return (
        <View key={id} style={styles.section} testID="home-waiting">
          <SectionHead
            title={HOME_BLOCKS_COPY.waiting}
            count={home.waiting.total}
            chevron={false}
          />
          <View accessibilityRole="list">
            {home.waiting.items.map((w) => {
              const sub = waitingSub(w);
              return (
                <View key={`${w.kind}:${w.id}`}>
                  <View style={styles.row}>
                    <View style={styles.flex}>
                      <Text variant="body">{waitingTitle(w)}</Text>
                      {sub ? (
                        <Text variant="caption" tone="secondary">
                          {sub}
                        </Text>
                      ) : null}
                    </View>
                    <Button
                      label={waitingAction(w)}
                      variant="secondary"
                      size="sm"
                      fullWidth={false}
                      disabled={offline}
                      accessibilityLabel={`${waitingAction(w)}: ${waitingTitle(w)}`}
                      onPress={() => router.push(waitingHref(w))}
                    />
                  </View>
                  <Divider />
                </View>
              );
            })}
          </View>
        </View>
      );
    return null;
  });
  return (
    <View testID="home-blocks">
      {stale && loadedAt ? (
        <Text variant="caption" tone="tertiary" style={styles.stale}>
          {HOME_BLOCKS_COPY.lastUpdated(formatTime(loadedAt))}
        </Text>
      ) : null}
      {blocks}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: space[12], paddingTop: space[24] },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headTitle: { flexDirection: 'row', alignItems: 'baseline', gap: space[8] },
  bleed: { marginRight: -size.gutter },
  rail: { gap: space[12], paddingRight: size.gutter },
  card: { width: 152, gap: space[4] },
  cardImage: {
    height: 114,
    borderRadius: radius.img,
    backgroundColor: color.bgSunken,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space[4],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    minHeight: size.target,
    paddingVertical: space[12],
  },
  thumb: {
    width: 48,
    height: 48,
    borderRadius: radius.tile,
    backgroundColor: color.bgSunken,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: { flex: 1, gap: space[2] },
  stale: { paddingTop: space[16] },
  jobHead: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
  pill: {
    backgroundColor: color.surfaceSelected,
    borderRadius: radius.ctl,
    paddingHorizontal: space[8],
    paddingVertical: space[2],
  },
});
