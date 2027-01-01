import {
  BOARD_SECTIONS_MAX,
  type BoardSection,
  type BoardSections as Sections,
} from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { boardsApi, forgetBoard } from '@/lib/boards';
import { color, size, space } from '@/theme';
import { Button } from '../Button';
import { ListRow } from '../Display';
import { IconButton } from '../IconButton';
import { BottomSheet, useToast } from '../Overlays';
import { Banner } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { BOARDS } from './copy';

/** PT-04 FR-4 and PT-05 FR-7: the words for sections on the phone (PROPOSED). */
export const SECTIONS = {
  moveItem: 'Move to a section',
  moveTitle: 'Move to a section',
  moveBody: 'Choose where this belongs on the board.',
  none: 'This board has no sections yet.',
  here: 'It is here now',
  moved: (name: string) => `Moved to ${name}`,
  moveFailed: "Couldn't move it. Check your connection and try again.",
  gone: 'This board has changed. Here it is now.',
  manage: 'Manage sections',
  add: 'Add a section',
  addLabel: 'New section name',
  addHint: 'For example Kitchen, or Lights.',
  full: `A board can have up to ${BOARD_SECTIONS_MAX} sections.`,
  edit: (name: string) => `Rename or remove ${name}`,
  up: (name: string) => `Move ${name} up`,
  down: (name: string) => `Move ${name} down`,
  nameLabel: 'Section name',
  rename: 'Save name',
  remove: 'Remove section',
  removeTitle: (name: string) => `Remove ${name}?`,
  removeBody: (n: number) =>
    n === 0
      ? 'It is empty, so nothing on the board changes.'
      : `${n === 1 ? 'Its item stays' : `Its ${n} items stay`} on the board, unsorted.`,
  removeConfirm: 'Yes, remove it',
  keep: 'Keep it',
  back: 'Back to all sections',
  taken: 'This board already has a section with that name.',
  blocked: 'Remove phone numbers and links from the name.',
  notAllowed: 'You can no longer change this board.',
  failed: "Couldn't save that change. Try again.",
} as const;

const NAME_MAX = 60;

/** What went wrong with a change to the sections, in words. */
export function sectionProblem(err: unknown): string {
  if (!(err instanceof ApiError)) return SECTIONS.failed;
  if (err.details.rule === 'name_taken') return SECTIONS.taken;
  if (err.details.rule === 'too_many') return SECTIONS.full;
  if (err.code === 'BLOCKED_TEXT') return SECTIONS.blocked;
  if (err.status === 403 || err.status === 404) return SECTIONS.notAllowed;
  return SECTIONS.failed;
}

/**
 * The two section sheets of a board, for its owner (B-02) and for an editor of a shared board
 * (PT-05): "Move to a section" for one item, with Undo, and "Manage sections" to add, rename, order
 * and remove them. Each change is answered with the whole list, handed on through `onChange`.
 */
export function useBoardSections({
  boardId,
  sections,
  onChange,
  onStale,
  offline,
}: {
  boardId: string;
  sections: Sections | null;
  onChange: (next: Sections) => void;
  /** The board is not what the screen shows: read it again. */
  onStale: () => void;
  offline: boolean;
}): { move: (itemId: string) => void; manage: () => void; sheets: ReactNode } {
  const toast = useToast();
  const [moving, setMoving] = useState<string | null>(null);
  const [managing, setManaging] = useState(false);
  const list = sections?.sections ?? [];
  const at = moving ? (list.find((s) => s.item_ids.includes(moving))?.id ?? null) : null;

  const place = (itemId: string, to: string | null) =>
    boardsApi.moveItems(boardId, { item_ids: [itemId], section_id: to }).then((next) => {
      forgetBoard(boardId);
      onChange(next);
      return next;
    });

  function choose(to: string | null) {
    const itemId = moving;
    const from = at;
    setMoving(null);
    if (!itemId || to === from) return;
    const name = list.find((s) => s.id === to)?.name ?? BOARDS.unsorted;
    place(itemId, to).then(
      () =>
        toast(SECTIONS.moved(name), {
          label: BOARDS.undo,
          onPress: () => {
            place(itemId, from).catch(() => toast(SECTIONS.moveFailed));
          },
        }),
      (err: unknown) => {
        const stale = err instanceof ApiError && (err.status === 404 || err.status === 403);
        toast(stale ? SECTIONS.gone : SECTIONS.moveFailed);
        if (stale) onStale();
      },
    );
  }

  const option = (id: string | null, name: string, count: number) => (
    <ListRow
      key={id ?? 'unsorted'}
      title={name}
      supporting={id === at ? SECTIONS.here : BOARDS.sectionCount(count)}
      accessibilityLabel={`${name}, ${id === at ? SECTIONS.here : BOARDS.sectionCount(count)}`}
      trailing={
        id === at ? <Icon name="check" size={size.iconMd} color={color.textPrimary} /> : undefined
      }
      disabled={offline}
      disabledReason={BOARDS.offlineAction}
      onPress={() => choose(id)}
      testID={`move-to-section-${id ?? 'unsorted'}`}
    />
  );

  const sheets = (
    <>
      <BottomSheet
        visible={moving !== null}
        onClose={() => setMoving(null)}
        title={SECTIONS.moveTitle}
      >
        <View style={styles.sheet} testID="move-to-section">
          <Text variant="small" tone="secondary">
            {list.length === 0 ? SECTIONS.none : SECTIONS.moveBody}
          </Text>
          {list.length > 0 ? (
            <View>
              {list.map((s) => option(s.id, s.name, s.item_ids.length))}
              {option(null, BOARDS.unsorted, sections?.unsorted_item_ids.length ?? 0)}
            </View>
          ) : null}
          <Button
            label={list.length === 0 ? SECTIONS.add : SECTIONS.manage}
            variant="tertiary"
            onPress={() => {
              setMoving(null);
              setManaging(true);
            }}
          />
        </View>
      </BottomSheet>
      <ManageSections
        visible={managing}
        boardId={boardId}
        list={list}
        offline={offline}
        onClose={() => setManaging(false)}
        onChange={onChange}
      />
    </>
  );
  return { move: setMoving, manage: () => setManaging(true), sheets };
}

function ManageSections({
  visible,
  boardId,
  list,
  offline,
  onClose,
  onChange,
}: {
  visible: boolean;
  boardId: string;
  list: readonly BoardSection[];
  offline: boolean;
  onClose: () => void;
  onChange: (next: Sections) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [name, setName] = useState('');
  const [added, setAdded] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const chosen = list.find((s) => s.id === open) ?? null;
  const full = list.length >= BOARD_SECTIONS_MAX;
  const off = busy || offline;

  const toList = () => {
    setOpen(null);
    setRemoving(false);
    setError(null);
  };
  const run = (change: () => Promise<Sections>, done?: () => void) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(null);
    change()
      .then(
        (next) => {
          forgetBoard(boardId);
          onChange(next);
          done?.();
        },
        (err: unknown) => setError(sectionProblem(err)),
      )
      .finally(() => {
        working.current = false;
        setBusy(false);
      });
  };
  const add = () => {
    const text = added.trim();
    if (text)
      run(
        () => boardsApi.addSection(boardId, text),
        () => setAdded(''),
      );
  };

  const failed = error ? <Banner tone="danger" title={error} /> : null;
  return (
    <BottomSheet
      visible={visible}
      onClose={() => {
        toList();
        onClose();
      }}
      title={chosen ? chosen.name : SECTIONS.manage}
      dismissible={!busy}
    >
      {chosen && removing ? (
        <View style={styles.sheet} testID="section-remove">
          {failed}
          <Text variant="label" accessibilityRole="header">
            {SECTIONS.removeTitle(chosen.name)}
          </Text>
          <Text variant="body" tone="secondary">
            {SECTIONS.removeBody(chosen.item_ids.length)}
          </Text>
          <Button
            label={SECTIONS.removeConfirm}
            variant="destructive-confirm"
            loading={busy}
            disabled={offline}
            reason={offline ? BOARDS.offlineAction : undefined}
            onPress={() => run(() => boardsApi.removeSection(boardId, chosen.id), toList)}
          />
          <Button
            label={SECTIONS.keep}
            variant="tertiary"
            disabled={busy}
            onPress={() => {
              setError(null);
              setRemoving(false);
            }}
          />
        </View>
      ) : chosen ? (
        <View style={styles.sheet} testID="section-edit">
          {failed}
          <TextField
            label={SECTIONS.nameLabel}
            value={name}
            onChangeText={setName}
            maxLength={NAME_MAX}
            editable={!off}
          />
          <Button
            label={SECTIONS.rename}
            loading={busy}
            disabled={offline || !name.trim() || name.trim() === chosen.name}
            reason={offline ? BOARDS.offlineAction : undefined}
            onPress={() =>
              run(() => boardsApi.updateSection(boardId, chosen.id, { name: name.trim() }), toList)
            }
          />
          <Button
            label={SECTIONS.remove}
            variant="tertiary"
            disabled={off}
            onPress={() => setRemoving(true)}
          />
          <Button label={SECTIONS.back} variant="tertiary" disabled={busy} onPress={toList} />
        </View>
      ) : (
        <View style={styles.sheet} testID="manage-sections">
          {offline ? <Banner tone="neutral" icon="offline" title={BOARDS.offlineAction} /> : null}
          {failed}
          {list.length === 0 ? (
            <Text variant="small" tone="secondary">
              {SECTIONS.none}
            </Text>
          ) : (
            <View>
              {list.map((s, i) => (
                <View key={s.id} style={styles.row} testID={`section-row-${s.id}`}>
                  <View style={styles.flex}>
                    <ListRow
                      title={s.name}
                      supporting={BOARDS.sectionCount(s.item_ids.length)}
                      accessibilityLabel={`${SECTIONS.edit(s.name)}, ${BOARDS.sectionCount(s.item_ids.length)}`}
                      disabled={off}
                      onPress={() => {
                        setName(s.name);
                        setError(null);
                        setOpen(s.id);
                      }}
                    />
                  </View>
                  <IconButton
                    icon="arrow-up"
                    label={SECTIONS.up(s.name)}
                    disabled={off || i === 0}
                    onPress={() =>
                      run(() => boardsApi.updateSection(boardId, s.id, { position: i - 1 }))
                    }
                  />
                  <IconButton
                    icon="arrow-down"
                    label={SECTIONS.down(s.name)}
                    disabled={off || i === list.length - 1}
                    onPress={() =>
                      run(() => boardsApi.updateSection(boardId, s.id, { position: i + 1 }))
                    }
                  />
                </View>
              ))}
            </View>
          )}
          {full ? (
            <Text variant="small" tone="secondary" testID="sections-full">
              {SECTIONS.full}
            </Text>
          ) : (
            <>
              <TextField
                label={SECTIONS.addLabel}
                helper={SECTIONS.addHint}
                value={added}
                onChangeText={setAdded}
                maxLength={NAME_MAX}
                editable={!off}
                // On a long list the keyboard lies over the button, so its own key adds too.
                returnKeyType="done"
                onSubmitEditing={add}
              />
              <Button
                label={SECTIONS.add}
                variant="secondary"
                loading={busy}
                disabled={offline || !added.trim()}
                reason={offline ? BOARDS.offlineAction : undefined}
                onPress={add}
              />
            </>
          )}
        </View>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  sheet: { gap: space[12] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
});
