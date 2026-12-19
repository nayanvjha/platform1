import type { BoardInvitations, SharedWithMe } from '@tatva/contracts';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { boardsApi } from '@/lib/boards';
import { featureOn, useFeatures } from '@/lib/features';
import { space } from '@/theme';
import { Button } from '../Button';
import { ListRow } from '../Display';
import { useToast } from '../Overlays';
import { PushedScreen } from '../PushedScreen';
import { Banner, ErrorState, Skeleton, useOffline } from '../States';
import { Text } from '../Text';
import { PEOPLE } from './BoardPeople';

/** PT-05 copy (PROPOSED). */
export const SHARED = {
  title: 'Shared boards',
  entry: 'Invitations and shared boards',
  entryCount: (n: number) => (n === 1 ? '1 invitation waiting' : `${n} invitations waiting`),
  invitations: 'Invitations',
  sharedWithYou: 'Shared with you',
  from: (owner: string, role: string) => `From ${owner}. You ${role.toLowerCase()}.`,
  accept: 'Accept',
  accepted: (name: string) => `You joined ${name}.`,
  none: 'No invitations or shared boards yet. When family invites you to a board, it shows here.',
  failed: "Couldn't load your shared boards.",
  retry: 'Try again',
  items: (n: number) => (n === 1 ? '1 item' : `${n} items`),
  joining: 'Joining the board',
  joined: 'You joined the board. It is listed under Shared with you.',
  linkGone: 'This invite link has expired or was stopped. Ask for a new one.',
  offline: 'Connect to answer invitations.',
} as const;

/**
 * PT-05 (`mvx_board_collab`): the invited member's screen. Invitations waiting with Accept, then
 * the boards shared with them (owner, their role in words, item count). TODO(UX-03): states kit.
 */
export function BoardInvitationsScreen() {
  const offline = useOffline();
  const toast = useToast();
  const [tick, setTick] = useState(0);
  const [data, setData] = useState<{ inv: BoardInvitations; shared: SharedWithMe } | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([boardsApi.invitations(), boardsApi.sharedWithMe()]).then(
      ([inv, shared]) => {
        if (!active) return;
        setData({ inv, shared });
        setFailed(false);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [tick]);

  async function accept(boardId: string, name: string) {
    setBusy(boardId);
    try {
      await boardsApi.acceptInvitation(boardId);
      toast(SHARED.accepted(name));
      setTick((t) => t + 1);
    } catch {
      toast(SHARED.failed);
    } finally {
      setBusy(null);
    }
  }

  return (
    <PushedScreen title={SHARED.title}>
      <View style={styles.body} testID="board-invitations">
        {offline ? <Banner tone="warning" title={SHARED.offline} /> : null}
        {failed ? (
          <ErrorState
            title={SHARED.failed}
            message={SHARED.failed}
            onRetry={() => setTick((t) => t + 1)}
          />
        ) : !data ? (
          <Skeleton lines={3} />
        ) : data.inv.data.length === 0 && data.shared.data.length === 0 ? (
          <Text variant="body" tone="secondary">
            {SHARED.none}
          </Text>
        ) : (
          <>
            {data.inv.data.length > 0 ? (
              <View style={styles.section}>
                <Text variant="eyebrow" tone="tertiary" accessibilityRole="header">
                  {SHARED.invitations}
                </Text>
                {data.inv.data.map((i) => (
                  <ListRow
                    key={i.board_id}
                    title={i.board_name}
                    supporting={SHARED.from(i.owner_name, PEOPLE.role[i.role])}
                    trailing={
                      <Button
                        label={SHARED.accept}
                        size="sm"
                        fullWidth={false}
                        loading={busy === i.board_id}
                        disabled={offline}
                        onPress={() => void accept(i.board_id, i.board_name)}
                      />
                    }
                    testID={`board-invitation-${i.board_id}`}
                  />
                ))}
              </View>
            ) : null}
            {data.shared.data.length > 0 ? (
              <View style={styles.section}>
                <Text variant="eyebrow" tone="tertiary" accessibilityRole="header">
                  {SHARED.sharedWithYou}
                </Text>
                {data.shared.data.map((b) => (
                  <ListRow
                    key={b.board_id}
                    title={b.name}
                    supporting={`${SHARED.from(b.owner_name, PEOPLE.role[b.role])} ${SHARED.items(b.item_count)}`}
                    onPress={() =>
                      router.push({ pathname: '/boards/member/[id]', params: { id: b.board_id } })
                    }
                    testID={`board-shared-${b.board_id}`}
                  />
                ))}
              </View>
            ) : null}
          </>
        )}
      </View>
    </PushedScreen>
  );
}

/**
 * PT-05: the row on My boards that opens this screen, with the number of invitations waiting.
 * Nothing while the switch is off or for a guest.
 */
export function SharedBoardsEntry() {
  const on = featureOn(useFeatures(), 'mvx_board_collab');
  const [waiting, setWaiting] = useState<number | null>(null);
  useEffect(() => {
    if (!on) return;
    let active = true;
    boardsApi.invitations().then(
      (r) => {
        if (active) setWaiting(r.data.length);
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [on]);
  if (!on) return null;
  return (
    <ListRow
      icon="share"
      title={SHARED.entry}
      supporting={waiting ? SHARED.entryCount(waiting) : undefined}
      onPress={() => router.push('/boards/invitations')}
      testID="shared-boards-entry"
    />
  );
}

const styles = StyleSheet.create({
  body: { gap: space[16] },
  section: { gap: space[8] },
});
