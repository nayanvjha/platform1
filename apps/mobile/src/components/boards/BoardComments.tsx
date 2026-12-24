import { BOARD_COMMENT_MAX, type BoardComment, type BoardItem } from '@tatva/contracts';
import { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { ApiError, NetworkError } from '@/lib/api';
import { boardProblemOf, boardsApi } from '@/lib/boards';
import { formatDay } from '@/lib/dates';
import { useQuietRefresh } from '@/lib/use-quiet-refresh';
import { color, size, space } from '@/theme';
import { Button } from '../Button';
import { useToast } from '../Overlays';
import { useBlockReport } from '../safety/useBlockReport';
import { Banner, Skeleton } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { MEMBER_BOARD } from './member-board-copy';

const COPY = MEMBER_BOARD.comments;
type Load =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; list: BoardComment[]; canComment: boolean; before: string | null };

/** What an item is called here: its title, its picture's words, the note itself, or the colour. */
export function boardItemName(item: BoardItem): string {
  const words =
    item.snapshot.title ?? item.idea?.image.alt ?? item.note_text ?? item.swatch?.name ?? '';
  return words.length > 60 ? `${words.slice(0, 60).trimEnd()}…` : words || COPY.anItem;
}

function whyNot(err: unknown): string {
  if (err instanceof NetworkError) return COPY.offline;
  if (!(err instanceof ApiError)) return COPY.failed;
  switch (err.code) {
    case 'BLOCKED_TEXT':
      return COPY.blockedText;
    case 'RATE_LIMITED':
      return COPY.tooMany;
    case 'FORBIDDEN':
      return COPY.notAllowed;
    default:
      return COPY.failed;
  }
}

/**
 * PT-05 "Can comment" (`mvx_board_collab`): what the people on a board say about it or one item. The
 * server says whether there is a box (`can_comment`): a viewer, and anyone who joined by a link, reads
 * only. A comment goes when the person who wrote it, or the owner, removes it. What was typed stays in
 * the box until it is sent.
 */
export function BoardComments({
  boardId,
  items,
  about,
  onAbout,
  offline,
  onGone,
}: {
  boardId: string;
  items: readonly BoardItem[];
  /** The item the next comment is about; null for the whole board. */
  about: string | null;
  onAbout: (itemId: string | null) => void;
  offline: boolean;
  /** The board is not shared with this person any more. */
  onGone: () => void;
}) {
  const toast = useToast();
  const safety = useBlockReport('B-06');
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [older, setOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let active = true;
    boardsApi.comments(boardId).then(
      (r) => {
        if (active)
          setLoad({
            kind: 'ready',
            list: r.data,
            canComment: r.can_comment,
            before: r.next_before,
          });
      },
      (err: unknown) => {
        if (!active) return;
        if (boardProblemOf(err).kind === 'not_found') onGone();
        else setLoad({ kind: 'failed' });
      },
    );
    return () => {
      active = false;
    };
    // `onGone` is the screen's own reload: asked for once per read, never a reason to read again.
  }, [boardId, tick]);

  // What the others write or delete shows without leaving, as the board's items do. An answer asked
  // for before a change made here is dropped. Older comments already opened stay below the newest.
  const changes = useRef(0);
  useQuietRefresh(load.kind === 'ready' && !offline && !busy && !older, () => {
    const mine = changes.current;
    boardsApi.comments(boardId).then(
      (r) => {
        if (mine !== changes.current) return;
        setLoad((l) => {
          if (l.kind !== 'ready') return l;
          const last = r.data[r.data.length - 1];
          const at = last && r.next_before ? l.list.findIndex((c) => c.id === last.id) : -1;
          const below = at < 0 ? [] : l.list.slice(at + 1);
          return {
            kind: 'ready',
            list: [...r.data, ...below],
            canComment: r.can_comment,
            before: below.length ? l.before : r.next_before,
          };
        });
      },
      (err: unknown) => {
        if (mine === changes.current && boardProblemOf(err).kind === 'not_found') onGone();
      },
    );
  });

  if (load.kind === 'loading') return <Skeleton lines={3} />;
  if (load.kind === 'failed')
    return (
      <Banner
        tone="danger"
        title={COPY.loadFailed}
        action={
          <Button
            label={MEMBER_BOARD.retry}
            variant="tertiary"
            size="sm"
            fullWidth={false}
            onPress={() => {
              setLoad({ kind: 'loading' });
              setTick((t) => t + 1);
            }}
          />
        }
      />
    );

  const nameOf = (id: string) => {
    const item = items.find((i) => i.id === id);
    return item ? boardItemName(item) : COPY.anItem;
  };
  const patch = (next: (list: BoardComment[]) => BoardComment[], before?: string | null) => {
    changes.current += 1;
    setLoad((l) =>
      l.kind === 'ready'
        ? { ...l, list: next(l.list), before: before === undefined ? l.before : before }
        : l,
    );
  };

  async function send() {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    setError(null);
    try {
      const made = await boardsApi.addComment(boardId, {
        body,
        ...(about ? { item_id: about } : {}),
      });
      patch((list) => [made, ...list.filter((c) => c.id !== made.id)]);
      setText('');
      onAbout(null);
      toast(COPY.added);
    } catch (err) {
      setError(whyNot(err));
    } finally {
      setBusy(false);
    }
  }

  async function more(before: string) {
    if (older) return;
    setOlder(true);
    try {
      const r = await boardsApi.comments(boardId, before);
      patch((list) => {
        const seen = new Set(list.map((c) => c.id));
        return [...list, ...r.data.filter((c) => !seen.has(c.id))];
      }, r.next_before);
    } catch {
      toast(COPY.loadFailed);
    } finally {
      setOlder(false);
    }
  }

  function remove(c: BoardComment) {
    Alert.alert(COPY.removeTitle, c.body.length > 120 ? `${c.body.slice(0, 120)}…` : c.body, [
      { text: MEMBER_BOARD.cancel, style: 'cancel' },
      {
        text: COPY.remove,
        style: 'destructive',
        onPress: () => {
          boardsApi.removeComment(boardId, c.id).then(
            () => {
              patch((list) => list.filter((x) => x.id !== c.id));
              toast(COPY.removed);
            },
            () => toast(COPY.removeFailed),
          );
        },
      },
    ]);
  }

  return (
    <View style={styles.wrap} testID="board-comments">
      {load.canComment ? (
        <View style={styles.box}>
          <TextField
            label={about ? COPY.boxAbout(nameOf(about)) : COPY.box}
            value={text}
            onChangeText={(t) => {
              setText(t);
              setError(null);
            }}
            multiline
            maxLength={BOARD_COMMENT_MAX}
            showCounter={text.length > BOARD_COMMENT_MAX - 100}
            editable={!busy}
            error={error}
            testID="board-comment-box"
          />
          {about ? (
            <Button
              label={COPY.wholeBoard}
              variant="tertiary"
              size="sm"
              fullWidth={false}
              onPress={() => onAbout(null)}
            />
          ) : null}
          <Button
            label={COPY.send}
            variant="secondary"
            loading={busy}
            disabled={offline || text.trim().length === 0}
            reason={offline ? COPY.offline : undefined}
            onPress={() => void send()}
            testID="board-comment-send"
          />
        </View>
      ) : (
        <Text variant="small" tone="secondary">
          {COPY.readOnly}
        </Text>
      )}
      {load.list.length === 0 ? (
        <Text variant="body" tone="secondary">
          {load.canComment ? COPY.none : COPY.noneToRead}
        </Text>
      ) : (
        load.list.map((c) => {
          const who = c.mine ? COPY.you : (c.author_name ?? COPY.former);
          const on = c.item_id ? COPY.on(nameOf(c.item_id)) : c.on_item ? COPY.onGone : null;
          return (
            <View key={c.id} style={styles.comment} testID={`board-comment-${c.id}`}>
              {/* Read as one: who, what about, the words, the day. */}
              <View accessible style={styles.words}>
                <Text variant="label">{who}</Text>
                {on ? (
                  <Text variant="caption" tone="tertiary">
                    {on}
                  </Text>
                ) : null}
                <Text variant="body">{c.body}</Text>
                <Text variant="caption" tone="tertiary">
                  {formatDay(c.created_at)}
                </Text>
              </View>
              {!c.mine && c.author_name ? (
                <Button
                  label={COPY.report}
                  accessibilityLabel={COPY.reportA11y(who)}
                  variant="tertiary"
                  fullWidth={false}
                  disabled={offline}
                  onPress={() =>
                    safety.open({
                      target: { kind: 'board_comment', first: who, quote: c.body },
                      report: { target_type: 'board_comment', target_id: c.id },
                      block: { board_comment_id: c.id },
                      // It may be held now, or the board closed by the block.
                      onDone: () => setTick((t) => t + 1),
                    })
                  }
                />
              ) : null}
              {c.can_delete ? (
                <Button
                  label={COPY.remove}
                  accessibilityLabel={COPY.removeA11y(who)}
                  variant="tertiary"
                  fullWidth={false}
                  disabled={offline}
                  onPress={() => remove(c)}
                />
              ) : null}
            </View>
          );
        })
      )}
      {safety.sheet}
      {load.before ? (
        <Button
          label={COPY.older}
          variant="tertiary"
          loading={older}
          disabled={offline}
          onPress={() => void more(load.before!)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space[16] },
  box: { gap: space[8] },
  comment: {
    gap: space[4],
    paddingBottom: space[12],
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
  words: { gap: space[4] },
});
