import { FollowingPage, type HomeStory, type ProfessionalCard } from '@tatva/contracts';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { DISCOVER } from '@/components/discovery/copy';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { useAuth } from '@/lib/auth';
import {
  communityFollowsApi,
  isNew,
  readSeen,
  useFollowsRevision,
  writeSeen,
} from '@/lib/community-follows';
import { formatTime } from '@/lib/dates';
import { discoveryApi, NO_FILTERS, usePublicRead } from '@/lib/discovery';
import { onSafetyChange } from '@/lib/safety';
import { publicUrl } from '@/lib/share';
import { signInFlow } from '@/lib/sign-in-flow';
import { space } from '@/theme';
import { FollowedBoardRow, FollowRow } from './Follow';
import { HomeStoryBones, HomeStoryCard, MoreButton } from './HomeStoryCard';
import { HOMES } from './homes-copy';
import { useMorePages } from './use-more-pages';

const SUGGESTED = 3;
const idOf = (s: HomeStory) => s.project_id;
const loadMore = (cursor: string) => communityFollowsApi.following(cursor);

/** What a guest sees in Following and My questions: why, and one way in. */
export function SignInFirst({
  title,
  body,
  context,
  returnTo,
}: {
  title: string;
  body: string;
  context: string;
  returnTo: string;
}) {
  return (
    <EmptyState
      icon="account"
      title={title}
      body={body}
      action={
        <Button
          label={HOMES.signIn}
          onPress={() => {
            signInFlow.startGated(context, returnTo);
            router.push('/sign-in');
          }}
        />
      }
    />
  );
}

/**
 * PT-09 FR-5 Following: new homes from the professionals this member follows, newest first, with a
 * "New" mark since their last visit on this phone. Private to the member.
 */
export function FollowingList() {
  const { state } = useAuth();
  if (state.kind !== 'signed_in')
    return (
      <SignInFirst
        title={HOMES.signInFollowingTitle}
        body={HOMES.signInFollowingBody}
        context={HOMES.signInFollow}
        returnTo="/community?segment=following"
      />
    );
  return <Mine userId={state.me.id} />;
}

function Mine({ userId }: { userId: string }) {
  const offline = useOffline();
  const revision = useFollowsRevision();
  const read = usePublicRead(
    `community-following:${userId}`,
    () => communityFollowsApi.following(),
    FollowingPage,
  );
  const { data, retry, fromCache } = read;
  // A follow or unfollow made while this list is open reads it again.
  const [readAt, setReadAt] = useState(revision);
  useEffect(() => {
    if (revision === readAt) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReadAt(revision);
    retry();
  }, [revision, readAt, retry]);
  // PT-10 FR-3: a reported home leaves this list.
  useEffect(() => onSafetyChange(retry), [retry]);

  // The last visit is read once, before this visit replaces it, so the marks stay while it is open.
  const [seen, setSeen] = useState<{ at: string | null } | null>(null);
  useEffect(() => {
    let live = true;
    void readSeen(userId).then((at) => live && setSeen({ at }));
    return () => {
      live = false;
    };
  }, [userId]);
  useEffect(() => {
    if (!seen || !data || fromCache) return;
    void writeSeen(userId, seen.at, data.data[0]?.published_at ?? null);
  }, [userId, seen, data, fromCache]);

  const pages = useMorePages(data, loadMore, idOf);

  if (!data)
    return read.status === 'failed' || read.status === 'not_found' ? (
      <ErrorState title={HOMES.followingFailed} message={HOMES.failedBody} onRetry={retry} />
    ) : (
      <HomeStoryBones label={HOMES.loadingFollowing} />
    );

  const none = data.professionals.length === 0;
  return (
    <View style={styles.list}>
      {fromCache && read.loadedAt ? (
        <Text variant="caption" tone="tertiary">
          {DISCOVER.lastUpdated(formatTime(read.loadedAt))}
        </Text>
      ) : null}
      {pages.items.length === 0 ? (
        // Someone who follows only boards has them below, so nothing here says it is empty.
        none && data.boards.length > 0 ? null : (
          <EmptyState
            icon="people"
            title={none ? HOMES.followingEmptyTitle : HOMES.noNewTitle}
            body={none ? HOMES.followingEmptyBody : HOMES.noNewBody}
          />
        )
      ) : (
        <>
          {pages.items.map((s) => (
            <HomeStoryCard
              key={s.project_id}
              story={s}
              fresh={seen !== null && isNew(s.published_at, seen.at)}
            />
          ))}
          <MoreButton pages={pages} disabled={offline} />
        </>
      )}
      {none ? <Suggested /> : null}
      {data.boards.length > 0 ? (
        <Section title={HOMES.boards}>
          {data.boards.map((b) => {
            const url = publicUrl(`/p/${b.id}`);
            return (
              <FollowedBoardRow
                key={b.id}
                board={b}
                onOpen={url ? () => void Linking.openURL(url).catch(() => undefined) : undefined}
              />
            );
          })}
        </Section>
      ) : null}
      {none ? null : (
        <Section title={HOMES.youFollow}>
          {data.professionals.map((p) => (
            <FollowRow
              key={p.id}
              professional={p}
              detail={p.is_sample ? HOMES.sample : undefined}
              following
            />
          ))}
        </Section>
      )}
      <Text variant="caption" tone="secondary">
        {HOMES.followPrivate}
      </Text>
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text variant="title3" accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

/** Three verified professionals from the directory; nothing when it cannot be read. */
function Suggested() {
  const { state } = useAuth();
  const own = state.kind === 'signed_in' ? (state.me.professional?.id ?? null) : null;
  const [pros, setPros] = useState<ProfessionalCard[]>([]);
  const load = useCallback(() => {
    let live = true;
    discoveryApi.list(NO_FILTERS).then(
      (r) => live && setPros(r.data.filter((p) => p.id !== own).slice(0, SUGGESTED)),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [own]);
  useEffect(load, [load]);
  if (pros.length === 0) return null;
  return (
    <Section title={HOMES.suggested}>
      {pros.map((p) => (
        <FollowRow key={p.id} professional={p} detail={p.primary_category.name} following={false} />
      ))}
    </Section>
  );
}

const styles = StyleSheet.create({
  list: { gap: space[24] },
  section: { gap: space[12] },
});
