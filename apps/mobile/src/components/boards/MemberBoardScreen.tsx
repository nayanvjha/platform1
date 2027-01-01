import type {
  BoardActivity,
  BoardAddedBy,
  BoardDetail,
  BoardItem,
  BoardSections,
  BoardViewerRole,
} from '@tatva/contracts';
import { boardRoleAtLeast } from '@tatva/contracts';
import { IdempotencyKeys, ROOM_LABEL } from '@tatva/core';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { boardProblemOf, boardsApi } from '@/lib/boards';
import { formatDay } from '@/lib/dates';
import { featureOn, refreshFeatures, useFeatures } from '@/lib/features';
import { useQuietRefresh } from '@/lib/use-quiet-refresh';
import { color, size, space } from '@/theme';
import { AppBar } from '../AppBar';
import { Button } from '../Button';
import { MasonryGrid, type MasonryItem } from '../canvas/MasonryGrid';
import { PaletteStrip } from '../canvas/PaletteStrip';
import { FilterChip, ListRow } from '../Display';
import { useToast } from '../Overlays';
import { OverflowMenu } from '../safety/OverflowMenu';
import { Banner, ErrorState, Skeleton, useOffline } from '../States';
import { StatusScreen } from '../StatusScreen';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { aspectOf, BoardItemTile } from './BoardItemTile';
import { BoardComments, boardItemName } from './BoardComments';
import { groupBySection } from './board-groups';
import { activePeople, BoardFaces, type Member } from './BoardFaces';
import { BoardPeople, PEOPLE } from './BoardPeople';
import { SECTIONS, useBoardSections } from './BoardSections';
import { BOARDS } from './copy';
import { MEMBER_BOARD, activityLine } from './member-board-copy';

type Tab = 'board' | 'comments' | 'recent' | 'people';
type Load =
  | { kind: 'loading' }
  | {
      kind: 'ready';
      board: BoardDetail;
      role: BoardViewerRole;
      owner: string;
      people: readonly Member[];
    }
  | { kind: 'gone' }
  | { kind: 'paused' }
  | { kind: 'failed' };

async function readShared(boardId: string) {
  const [board, members, by] = await Promise.all([
    boardsApi.asMember(boardId),
    boardsApi.members(boardId),
    boardsApi.addedBy(boardId).catch(() => ({ board_id: boardId, items: [] })),
  ]);
  const load: Load = {
    kind: 'ready',
    board,
    role: members.viewer_role,
    owner: members.members.find((m) => m.role === 'owner')?.name ?? 'The owner',
    people: activePeople(members),
  };
  return { load, added: by.items };
}

/**
 * A board that answers 404: the person was taken off it, or shared boards are switched off for
 * everyone. The switches are read again first, so the screen never blames the owner for the second.
 */
async function goneOrPaused(): Promise<Load> {
  const features = await refreshFeatures();
  // Only when the server says so: an answer without this switch decides nothing.
  return { kind: features.mvx_board_collab?.state === 'off' ? 'paused' : 'gone' };
}

/**
 * PT-05 (`mvx_board_collab`): the contents of a board shared with me. The board's items in the
 * masonry, under its sections when it has any, each non-owner item with "Added by {name}"; an editor
 * may add a note, arrange the sections (FR-7), and move and remove only what they added (FR-1); a viewer or commenter does not change it. "Comments" is where everyone but a viewer
 * says what they think, about the board or one item. "Recent" lists the activity, "People" the
 * members, and "Leave this board" is always there for a collaborator. A removed member reads a
 * neutral "no longer shared with you" with no board name. Offline the board stays readable from
 * the last answer and adding is paused. TODO(UX-03): the shared states kit.
 */
export function MemberBoardScreen({ boardId }: { boardId: string }) {
  const { state } = useAuth();
  const me = state.kind === 'signed_in' ? state.me : null;
  const offline = useOffline();
  const toast = useToast();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [added, setAdded] = useState<BoardAddedBy['items']>([]);
  const [tab, setTab] = useState<Tab>('board');
  const [activity, setActivity] = useState<BoardActivity | null | 'failed'>(null);
  const [note, setNote] = useState('');
  const [about, setAbout] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const keys = useRef(new IdempotencyKeys());
  const [tick, setTick] = useState(0);
  // Each read has a turn: an answer that is no longer the newest one asked for is dropped.
  const turn = useRef(0);
  const reload = () => setTick((t) => t + 1);
  const features = useFeatures();
  const sectionsOn =
    featureOn(features, 'mvx_save_v2') && featureOn(features, 'smc_board_sections');
  const [sections, setSections] = useState<BoardSections | null>(null);
  const [menuFor, setMenuFor] = useState<BoardItem | null>(null);
  const arrange = useBoardSections({
    boardId,
    sections,
    onChange: setSections,
    onStale: reload,
    offline,
  });
  const shown = load.kind === 'ready' ? load.board : null;
  useEffect(() => {
    if (!sectionsOn || !shown) return;
    let active = true;
    boardsApi.sections(boardId).then(
      (s) => {
        if (active) setSections(s);
      },
      // Sections are extra: without them the board is one plain grid.
      () => {
        if (active) setSections(null);
      },
    );
    return () => {
      active = false;
    };
    // Read again whenever the board was: what the others filed shows too.
  }, [boardId, sectionsOn, shown]);

  useEffect(() => {
    let active = true;
    turn.current += 1;
    readShared(boardId).then(
      (next) => {
        if (!active) return;
        setAdded(next.added);
        setLoad(next.load);
      },
      (err: unknown) => {
        if (!active) return;
        if (boardProblemOf(err).kind !== 'not_found') return setLoad({ kind: 'failed' });
        void goneOrPaused().then((l) => active && setLoad(l));
      },
    );
    return () => {
      active = false;
    };
  }, [boardId, tick]);

  // PT-05: what the others add shows without leaving. Being taken off the board shows too; any
  // other failure changes nothing.
  useQuietRefresh(load.kind === 'ready' && !offline && !busy, () => {
    const mine = turn.current;
    readShared(boardId).then(
      (next) => {
        if (mine !== turn.current) return;
        setAdded(next.added);
        setLoad(next.load);
      },
      (err: unknown) => {
        if (mine !== turn.current || boardProblemOf(err).kind !== 'not_found') return;
        void goneOrPaused().then((l) => mine === turn.current && setLoad(l));
      },
    );
  });

  useEffect(() => {
    if (tab !== 'recent') return;
    let active = true;
    boardsApi.activity(boardId).then(
      (a) => {
        if (active) setActivity(a);
      },
      () => {
        if (active) setActivity('failed');
      },
    );
    return () => {
      active = false;
    };
  }, [tab, boardId]);

  if (load.kind === 'paused') {
    return (
      <StatusScreen
        title={MEMBER_BOARD.paused}
        body={MEMBER_BOARD.pausedBody}
        action={
          <Button label={MEMBER_BOARD.backToBoards} onPress={() => router.replace('/boards')} />
        }
      />
    );
  }
  if (load.kind === 'gone') {
    return (
      <StatusScreen
        title={MEMBER_BOARD.gone}
        body={MEMBER_BOARD.goneBody}
        action={
          <Button label={MEMBER_BOARD.back} onPress={() => router.replace('/boards/invitations')} />
        }
      />
    );
  }

  const board = load.kind === 'ready' ? load.board : null;
  const role: BoardViewerRole = load.kind === 'ready' ? load.role : 'viewer';
  const canEdit = boardRoleAtLeast(role, 'editor');
  const canComment = boardRoleAtLeast(role, 'commenter');
  const addedBy = new Map(added.map((a) => [a.item_id, a]));
  const items = (board?.items ?? []).filter((i) => i.state === 'ok');
  const notes = items.filter((i) => i.kind === 'note');
  const tiles = items.filter((i) => i.kind !== 'note');

  async function addNote() {
    const text = note.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      await boardsApi.addMemberItem(
        boardId,
        { kind: 'note', note_text: text },
        keys.current.keyFor(`note:${text}`),
      );
      keys.current.release(`note:${text}`);
      setNote('');
      toast(MEMBER_BOARD.noteAdded);
      reload();
    } catch (err) {
      toast(
        err instanceof ApiError && err.status === 403
          ? MEMBER_BOARD.notAllowed
          : MEMBER_BOARD.noteFailed,
      );
    } finally {
      setBusy(false);
    }
  }

  async function removeMine(itemId: string) {
    try {
      await boardsApi.removeMemberItem(boardId, itemId);
      toast(MEMBER_BOARD.itemRemoved);
      reload();
    } catch {
      toast(MEMBER_BOARD.removeFailed);
    }
  }

  function leave() {
    if (!me) return;
    Alert.alert(MEMBER_BOARD.leaveTitle, MEMBER_BOARD.leaveBody, [
      { text: MEMBER_BOARD.cancel, style: 'cancel' },
      {
        text: MEMBER_BOARD.leaveConfirm,
        style: 'destructive',
        onPress: () => {
          void boardsApi.leaveBoard(boardId, me.id).then(
            () => {
              toast(MEMBER_BOARD.left);
              router.replace('/boards/invitations');
            },
            () => toast(MEMBER_BOARD.failedTitle),
          );
        },
      },
    ]);
  }

  const header = board ? (
    <View style={styles.header}>
      {offline ? <Banner tone="warning" title={MEMBER_BOARD.offline} /> : null}
      <Text variant="eyebrow" tone="tertiary">
        {MEMBER_BOARD.eyebrow}
      </Text>
      <Text variant="title1" accessibilityRole="header">
        {board.name}
      </Text>
      <Text variant="small" tone="secondary" testID="member-board-role">
        {role === 'owner'
          ? MEMBER_BOARD.ownerLine
          : MEMBER_BOARD.roleLine(load.kind === 'ready' ? load.owner : '', role)}
      </Text>
      <Text variant="caption" tone="tertiary">
        {[
          items.length === 1 ? '1 item' : `${items.length} items`,
          board.room_type ? ROOM_LABEL[board.room_type] : null,
          `Updated ${formatDay(board.last_edited_at)}`,
        ]
          .filter(Boolean)
          .join(' · ')}
      </Text>
      <BoardFaces
        people={load.kind === 'ready' ? load.people : []}
        onPress={() => setTab('people')}
      />
      <PaletteStrip
        colours={board.palette.map((s, i) => ({
          hex: s.hex,
          name: s.name,
          weight: board.palette.length - i,
        }))}
      />
      <View style={styles.chips} accessibilityRole="radiogroup">
        {(['board', 'comments', 'recent', 'people'] as const).map((t) => (
          <FilterChip
            key={t}
            label={MEMBER_BOARD.tabs[t]}
            selected={tab === t}
            onPress={() => {
              setAbout(null);
              setTab(t);
            }}
            testID={`member-board-tab-${t}`}
          />
        ))}
      </View>
      {tab === 'board' && canEdit ? (
        <View style={styles.add}>
          {role === 'owner' ? null : (
            <Text variant="small" tone="secondary">
              {MEMBER_BOARD.ideasHint}
              {sectionsOn && sections ? ` ${MEMBER_BOARD.sectionsHint}` : ''}
            </Text>
          )}
          {sectionsOn && sections ? (
            <Button
              label={SECTIONS.manage}
              variant="tertiary"
              disabled={offline}
              onPress={arrange.manage}
              testID="member-board-sections"
            />
          ) : null}
          <TextField
            label={MEMBER_BOARD.noteLabel}
            value={note}
            onChangeText={setNote}
            maxLength={500}
            editable={!busy && !offline}
            testID="member-board-note"
          />
          <Button
            label={MEMBER_BOARD.addNote}
            variant="secondary"
            loading={busy}
            disabled={offline || note.trim().length === 0}
            reason={offline ? PEOPLE.offline : undefined}
            onPress={() => void addNote()}
            testID="member-board-add-note"
          />
        </View>
      ) : null}
      {tab === 'board' && !canComment ? (
        <Text variant="small" tone="secondary">
          {MEMBER_BOARD.viewOnly}
        </Text>
      ) : null}
    </View>
  ) : null;

  const captionFor = (itemId: string) => {
    const a = addedBy.get(itemId);
    return a ? MEMBER_BOARD.addedBy(a.name) : null;
  };

  /** The owner's own notes carry no "added by": to anyone else they are not "Your note". */
  const noteCaptionFor = (itemId: string) =>
    captionFor(itemId) ??
    (role === 'owner' || load.kind !== 'ready' ? BOARDS.yourNote : BOARDS.ownerNote(load.owner));

  const masonry: MasonryItem[] = [...tiles, ...notes].map((item) => ({
    id: item.id,
    aspect: item.kind === 'note' ? 1 : aspectOf(item),
    render: ({ width }) => {
      const by = addedBy.get(item.id);
      return (
        <View>
          <BoardItemTile
            item={item}
            width={width}
            noteCaption={noteCaptionFor(item.id)}
            onMenu={by?.mine && canEdit ? () => setMenuFor(item) : undefined}
          />
          {by && item.kind !== 'note' ? (
            <Text variant="caption" tone="tertiary" testID={`added-by-${item.id}`}>
              {MEMBER_BOARD.addedBy(by.name)}
            </Text>
          ) : null}
          {canComment ? (
            <Button
              label={MEMBER_BOARD.comments.onItem}
              accessibilityLabel={MEMBER_BOARD.comments.onItemA11y(boardItemName(item))}
              variant="tertiary"
              // As wide as the tile: the wide side padding split the word at large text.
              onPress={() => {
                setAbout(item.id);
                setTab('comments');
              }}
              testID={`member-board-comment-${item.id}`}
            />
          ) : null}
        </View>
      );
    },
  }));

  // PT-04 SCR-15, for the people it is shared with: the same tiles, under their sections.
  const cells = new Map(masonry.map((m) => [m.id, m]));
  const groups = groupBySection([...tiles, ...notes], sectionsOn ? sections : null);

  // The owner has nothing to leave.
  const footer =
    board && role !== 'owner' ? (
      <View style={styles.bar}>
        <Button
          label={MEMBER_BOARD.leave}
          variant="tertiary"
          disabled={offline}
          onPress={leave}
          testID="member-board-leave"
        />
      </View>
    ) : null;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
      <AppBar variant="back" title={board?.name} />
      {/* As PushedScreen: Android draws edge to edge, so its keyboard would cover the comment box. */}
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        {load.kind === 'loading' ? (
          <View style={styles.pad} testID="member-board-loading">
            <Skeleton preset="image" />
            <Skeleton lines={3} />
          </View>
        ) : load.kind === 'failed' ? (
          <View style={styles.pad}>
            <ErrorState
              title={MEMBER_BOARD.failedTitle}
              message={MEMBER_BOARD.failedBody}
              onRetry={reload}
            />
          </View>
        ) : tab === 'board' ? (
          masonry.length === 0 ? (
            <View style={styles.pad}>
              {header}
              <Text variant="body">{MEMBER_BOARD.empty}</Text>
            </View>
          ) : groups ? (
            <ScrollView keyboardShouldPersistTaps="handled">
              <View style={styles.pad}>{header}</View>
              {groups.map((g) => (
                <View key={g.key} testID={`member-board-section-${g.key}`}>
                  <View
                    style={styles.sectionHead}
                    accessible
                    accessibilityRole="header"
                    accessibilityLabel={BOARDS.sectionA11y(g.name, g.items.length)}
                  >
                    <Text variant="title3">{g.name}</Text>
                    <Text variant="small" tone="secondary">
                      {BOARDS.sectionCount(g.items.length)}
                    </Text>
                  </View>
                  <MasonryGrid
                    items={g.items.flatMap((i) => cells.get(i.id) ?? [])}
                    status="loaded"
                    listLabel={`${board?.name ?? ''}, ${g.name}`}
                    nested
                  />
                </View>
              ))}
            </ScrollView>
          ) : (
            <MasonryGrid
              items={masonry}
              status="loaded"
              listLabel={board?.name ?? ''}
              header={<View style={styles.pad}>{header}</View>}
            />
          )
        ) : (
          <ScrollView contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
            {header}
            {tab === 'comments' ? (
              <BoardComments
                boardId={boardId}
                items={items}
                about={about}
                onAbout={setAbout}
                offline={offline}
                onGone={() => void goneOrPaused().then(setLoad)}
              />
            ) : tab === 'recent' ? (
              activity === 'failed' ? (
                <Banner tone="danger" title={MEMBER_BOARD.recentFailed} />
              ) : activity === null ? (
                <Skeleton lines={3} />
              ) : activity.data.length === 0 ? (
                <Text variant="body" tone="secondary">
                  {MEMBER_BOARD.noRecent}
                </Text>
              ) : (
                activity.data.map((a) => (
                  <ListRow
                    key={a.id}
                    title={activityLine(a)}
                    supporting={formatDay(a.created_at)}
                    testID={`member-board-activity-${a.id}`}
                  />
                ))
              )
            ) : (
              <BoardPeople boardId={boardId} offline={offline} />
            )}
          </ScrollView>
        )}
      </KeyboardAvoidingView>
      {footer}
      <OverflowMenu
        visible={menuFor !== null}
        title={menuFor ? MEMBER_BOARD.itemActions(boardItemName(menuFor)) : ''}
        onClose={() => setMenuFor(null)}
        items={
          menuFor
            ? [
                ...(sectionsOn && sections
                  ? [
                      {
                        label: SECTIONS.moveItem,
                        icon: 'dashboard' as const,
                        disabled: offline,
                        disabledReason: BOARDS.offlineAction,
                        onPress: () => arrange.move(menuFor.id),
                      },
                    ]
                  : []),
                {
                  label: MEMBER_BOARD.removeItem,
                  icon: 'delete' as const,
                  destructive: true,
                  disabled: offline,
                  disabledReason: BOARDS.offlineAction,
                  onPress: () => void removeMine(menuFor.id),
                },
              ]
            : []
        }
      />
      {arrange.sheets}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safe: { flex: 1, backgroundColor: color.bgPage },
  pad: { paddingHorizontal: size.gutter, gap: space[16], paddingBottom: space[16] },
  header: { gap: space[12] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  add: { gap: space[8] },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: size.gutter,
    marginTop: space[16],
    marginBottom: space[8],
  },
  bar: {
    paddingHorizontal: size.gutter,
    paddingVertical: space[8],
    borderTopWidth: size.hairline,
    borderTopColor: color.borderDefault,
  },
});
