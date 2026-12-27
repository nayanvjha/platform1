import type { BoardPrivacy, BoardPrivacyState } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { boardsApi } from '@/lib/boards';
import { formatDay } from '@/lib/dates';
import { space } from '@/theme';
import { FilterChip } from '../Display';
import { useToast } from '../Overlays';
import { Skeleton } from '../States';
import { Text } from '../Text';
import { PRIVACY } from './member-board-copy';

const ORDER: readonly BoardPrivacy[] = ['private', 'collaborative', 'link', 'public'];

/**
 * PT-05 FR-6 (owner only, `mvx_board_collab`): who can see the board, in words. Private is the
 * default. "Anyone with the link" asks for a new 7-day view-only link through `onShareLink`
 * (which also opens the phone share sheet); "Public" is tried and the server answers "Publishing
 * opens soon" until PT-08 can check every item. TODO(UX-03): states kit.
 */
export function BoardPrivacyControl({
  boardId,
  offline,
  onShareLink,
  refreshKey = 0,
}: {
  boardId: string;
  offline: boolean;
  onShareLink: () => Promise<void>;
  /** Bumped by the parent after it makes a link, so the chosen value follows. */
  refreshKey?: number;
}) {
  const toast = useToast();
  const [state, setState] = useState<BoardPrivacyState | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let active = true;
    boardsApi.privacy(boardId).then(
      (v) => {
        if (active) setState(v);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [boardId, tick, refreshKey]);

  async function choose(next: BoardPrivacy) {
    if (offline || !state || next === state.privacy) return;
    if (next === 'link') {
      await onShareLink();
      setTick((t) => t + 1);
      return;
    }
    try {
      const saved = await boardsApi.setPrivacy(boardId, next);
      setState(saved);
      toast(
        next === 'private' && saved.privacy !== 'private'
          ? PRIVACY.removeFirst
          : PRIVACY.saved(PRIVACY.options[saved.privacy].label),
      );
    } catch (err) {
      toast(err instanceof ApiError && err.status === 422 ? PRIVACY.publicSoon : PRIVACY.failed);
    }
  }

  if (!state && !failed) {
    return (
      <View style={styles.wrap} testID="board-privacy-loading">
        <Text variant="label">{PRIVACY.title}</Text>
        <Skeleton preset="row" />
      </View>
    );
  }
  if (!state || !Object.hasOwn(PRIVACY.options, state.privacy)) return null;
  return (
    <View style={styles.wrap} testID="board-privacy">
      <Text variant="label">{PRIVACY.title}</Text>
      <View style={styles.chips} accessibilityRole="radiogroup">
        {ORDER.map((p) => (
          <FilterChip
            key={p}
            label={PRIVACY.options[p].label}
            selected={state.privacy === p}
            disabled={offline}
            onPress={() => void choose(p)}
            testID={`board-privacy-${p}`}
          />
        ))}
      </View>
      <Text variant="small" tone="secondary">
        {PRIVACY.options[state.privacy].hint}
        {state.privacy === 'link' && state.link_expires_at
          ? ` ${PRIVACY.linkUntil(formatDay(state.link_expires_at))}`
          : ''}
      </Text>
      {offline ? (
        <Text variant="small" tone="secondary">
          {PRIVACY.offline}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space[8] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});
