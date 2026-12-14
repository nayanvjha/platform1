import type {
  MeHome,
  MeHomeContinueItem,
  MeHomeProject,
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
import { activeWhen, editedAgo, lastLoaded, roleWord } from '@/lib/me-home';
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

export const HOME_BLOCKS_COPY = {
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
} as const;

export function waitingTitle(w: MeHomeWaitingItem): string {
  const who = w.actor_first_name;
  switch (w.kind) {
    case 'review_estimate':
      return 'Estimate to review';
    case 'review_change':
      return 'Change to review';
    case 'send_estimate':
      return 'Estimate to send';
    case 'confirm_milestones':
      return w.count > 1 ? `${w.count} milestones to confirm` : 'Milestone to confirm';
    case 'check_snags':
      return w.count > 1 ? `${w.count} fixed snags to check` : 'Fixed snag to check';
    case 'invite':
      // An invitation never names its project before it is accepted.
      return who ? `${who} invited you to a project` : 'You are invited to a project';
    case 'plan_review':
      return who ? `${who} asked you to review a plan` : 'A plan is waiting for your review';
    case 'site_visit':
      return who ? `${who} asked for a site visit` : 'A site visit is waiting for your answer';
    case 'plan_approval':
      return 'A plan is waiting for your approval';
  }
}

/** "Rao residence, Rs 12,40,000": the project (homeowner side only) or the job, then the amount. */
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
          icon={chevron ? 'chevron-right' : undefined}
          onPress={onSeeAll}
        />
      ) : null}
    </View>
  );
}

function ContinueCard({ item, offline }: { item: MeHomeContinueItem; offline: boolean }) {
  const [failed, setFailed] = useState(false);
  const picture = item.image && !failed;
  const sub =
    item.image && failed && offline
      ? HOME_BLOCKS_COPY.pictureNotLoaded
      : editedAgo(item.updated_at);
  return (
    <Pressable
      style={styles.card}
      accessibilityRole="button"
      accessibilityLabel={`${item.title}, ${sub}`}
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
        ) : item.image ? null : (
          <Icon name={GLYPH[item.kind]} size={size.iconLg} color={color.textSecondary} />
        )}
      </View>
      <Text variant="body" numberOfLines={1}>
        {item.title}
      </Text>
      <Text variant="caption" tone="secondary" numberOfLines={1}>
        {sub}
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
          source={{
            uri: `${API_BASE_URL}/home-projects/${encodeURIComponent(project.id)}/cover/image?variant=thumb`,
            headers: { Authorization: `Bearer ${token}` },
          }}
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
}: {
  home: MeHome;
  offline: boolean;
  loadedAt: string | null;
}) {
  const token = useToken();
  const blocks = home.order.map((id) => {
    if (id === 'continue' && home.continue.status === 'ok' && home.continue.items.length > 0)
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
              <ContinueCard key={`${c.kind}:${c.id}`} item={c} offline={offline} />
            ))}
          </ScrollView>
        </View>
      );
    if (id === 'projects' && home.projects.status === 'ok' && home.projects.items.length > 0)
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
    if (
      id === 'waiting' &&
      !offline &&
      home.waiting.status === 'ok' &&
      home.waiting.items.length > 0
    )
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
  return <View testID="home-blocks">{blocks}</View>;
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
  pill: {
    backgroundColor: color.surfaceSelected,
    borderRadius: radius.ctl,
    paddingHorizontal: space[8],
    paddingVertical: space[2],
  },
});
