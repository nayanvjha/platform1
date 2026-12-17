import type { HomeProjectSummary } from '@tatva/contracts';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ApiError, NetworkError } from '@/lib/api';
import { useOfflineGate } from '@/lib/connection';
import { SPINE_COPY, spineApi } from '@/lib/project-spine';
import { space } from '@/theme';
import { Button } from '../Button';
import { ListRow } from '../Display';
import { IconButton } from '../IconButton';
import { BottomSheet } from '../Overlays';
import { Banner } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';

type Manageable = Pick<HomeProjectSummary, 'id' | 'name' | 'archived' | 'plan_count'>;

/** The web projects page's `problem()` (`plan-studio/account/ProjectsPage.tsx`), word for word. */
export function manageProblem(e: unknown): string {
  if (e instanceof NetworkError) return SPINE_COPY.manageNetwork;
  if (e instanceof ApiError) {
    if (e.code === 'DESIGN_LIMIT_REACHED')
      return SPINE_COPY.createLimitReached(Number(e.details.limit ?? 20));
    if (e.code === 'PROJECT_ARCHIVED') return SPINE_COPY.manageArchived;
    if (e.status === 404) return SPINE_COPY.manageGone;
  }
  return SPINE_COPY.manageFailed;
}

/** What was just done, for a screen that must answer each differently (the project's own page). */
export type ProjectAction = 'renamed' | 'duplicated' | 'archived' | 'restored' | 'deleted';

/**
 * 018/021 (P2.2): the per-project menu on the Projects screen and the sheets behind it, on the
 * routes the web projects page (DS-009, BF-081) already uses: `PATCH /home-projects/:id`,
 * `POST .../duplicate`, `POST .../archive` and `.../restore`, `DELETE /home-projects/:id`. The
 * rules are the web's: an archived project offers no Rename (the server answers PROJECT_ARCHIVED);
 * delete asks once, naming the project and its number of designs. The server has no "active work"
 * guard on delete and the web adds none, so neither does this. Every action is blocked while
 * another is in flight (none of these routes takes an idempotency key) and while offline. A
 * failure keeps its sheet open with the web's words; success closes it and runs `onChanged`.
 */
export function useProjectActions(onChanged: (what: ProjectAction) => void) {
  const [menu, setMenu] = useState<Manageable | null>(null);
  const [renaming, setRenaming] = useState<{ p: Manageable; name: string } | null>(null);
  const [deleting, setDeleting] = useState<Manageable | null>(null);
  // 021: the delete button turns on only once the project's name is typed exactly.
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const gate = useOfflineGate();
  const blocked = busy || gate.disabled;

  const run = async (what: ProjectAction, fn: () => Promise<unknown>, done: () => void) => {
    if (blocked) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
      setBusy(false);
      done();
      onChanged(what);
    } catch (e) {
      setBusy(false);
      setError(manageProblem(e));
    }
  };

  const openMenu = (p: Manageable) => {
    setError(null);
    setMenu(p);
  };
  const closeAll = () => {
    if (busy) return;
    setMenu(null);
    setRenaming(null);
    setDeleting(null);
  };

  const menuSheet = (
    <BottomSheet
      visible={menu !== null && !renaming && !deleting}
      onClose={closeAll}
      title={menu?.name ?? ''}
      dismissible={!busy}
    >
      {error ? <Banner tone="danger" title={error} /> : null}
      {menu && !menu.archived ? (
        <ListRow
          icon="edit"
          title={SPINE_COPY.rename}
          disabled={blocked}
          disabledReason={gate.reason}
          onPress={() => {
            setError(null);
            setRenaming({ p: menu, name: menu.name });
          }}
          testID="project-rename"
        />
      ) : null}
      {menu ? (
        <ListRow
          icon="duplicate"
          title={SPINE_COPY.duplicate}
          disabled={blocked}
          disabledReason={gate.reason}
          onPress={() =>
            void run(
              'duplicated',
              () => spineApi.duplicate(menu.id),
              () => setMenu(null),
            )
          }
          testID="project-duplicate"
        />
      ) : null}
      {menu ? (
        <ListRow
          icon={menu.archived ? 'undo' : 'archive'}
          title={menu.archived ? SPINE_COPY.restore : SPINE_COPY.archive}
          disabled={blocked}
          disabledReason={gate.reason}
          onPress={() =>
            void run(
              menu.archived ? 'restored' : 'archived',
              () => spineApi.archive(menu.id, !menu.archived),
              () => setMenu(null),
            )
          }
          testID="project-archive"
        />
      ) : null}
      {menu ? (
        <ListRow
          icon="delete"
          title={SPINE_COPY.delete}
          destructive
          disabled={blocked}
          disabledReason={gate.reason}
          onPress={() => {
            setError(null);
            setTyped('');
            setDeleting(menu);
          }}
          testID="project-delete"
        />
      ) : null}
    </BottomSheet>
  );

  const trimmed = renaming?.name.trim() ?? '';
  const renameSheet = (
    <BottomSheet
      visible={renaming !== null}
      onClose={closeAll}
      title={SPINE_COPY.rename}
      dismissible={!busy}
    >
      <View style={styles.body}>
        {error ? <Banner tone="danger" title={error} /> : null}
        <TextField
          testID="project-rename-name"
          label={SPINE_COPY.projectName}
          value={renaming?.name ?? ''}
          onChangeText={(t) => renaming && setRenaming({ p: renaming.p, name: t })}
          maxLength={80}
          error={renaming && trimmed.length === 0 ? SPINE_COPY.projectNameEmpty : null}
          autoFocus
        />
        <Button
          testID="project-rename-save"
          label={SPINE_COPY.saveName}
          loading={busy}
          disabled={gate.disabled || trimmed.length === 0}
          reason={gate.disabled ? gate.reason : undefined}
          onPress={() =>
            renaming &&
            void run(
              'renamed',
              () => spineApi.rename(renaming.p.id, trimmed),
              () => {
                setRenaming(null);
                setMenu(null);
              },
            )
          }
        />
        <Button label={SPINE_COPY.cancel} variant="secondary" disabled={busy} onPress={closeAll} />
      </View>
    </BottomSheet>
  );

  const deleteSheet = (
    <BottomSheet
      visible={deleting !== null}
      onClose={closeAll}
      title={deleting ? SPINE_COPY.deleteTitle(deleting.name) : SPINE_COPY.delete}
      dismissible={!busy}
      footer={
        <>
          <Button
            label={SPINE_COPY.cancel}
            variant="secondary"
            disabled={busy}
            onPress={closeAll}
          />
          <Button
            testID="project-delete-confirm"
            label={SPINE_COPY.yesDelete}
            variant="destructive-confirm"
            loading={busy}
            loadingLabel={SPINE_COPY.deleting}
            icon="delete"
            disabled={gate.disabled || typed.trim() !== (deleting?.name ?? '')}
            reason={
              gate.disabled
                ? gate.reason
                : typed.trim() !== (deleting?.name ?? '')
                  ? SPINE_COPY.deleteTypeHelp
                  : undefined
            }
            onPress={() =>
              deleting &&
              void run(
                'deleted',
                () => spineApi.remove(deleting.id),
                () => {
                  setDeleting(null);
                  setMenu(null);
                },
              )
            }
          />
        </>
      }
    >
      {error ? <Banner tone="danger" title={error} /> : null}
      {deleting ? (
        <View style={styles.body}>
          <Text variant="body">{SPINE_COPY.deleteConfirm()}</Text>
          <Text variant="label">{SPINE_COPY.deleteUndo}</Text>
          <TextField
            testID="project-delete-name"
            label={SPINE_COPY.deleteTypeLabel}
            placeholder={deleting.name}
            value={typed}
            onChangeText={setTyped}
            maxLength={80}
            autoFocus
          />
        </View>
      ) : null}
    </BottomSheet>
  );

  return {
    openMenu,
    sheets: (
      <>
        {menuSheet}
        {renameSheet}
        {deleteSheet}
      </>
    ),
  };
}

/** The "..." beside a row the member owns; a sibling of the row, so each is its own button. */
export function ProjectMenuButton({ name, onPress }: { name: string; onPress: () => void }) {
  return (
    <IconButton
      icon="more"
      label={SPINE_COPY.projectMenu(name)}
      onPress={onPress}
      variant="outline"
    />
  );
}

const styles = StyleSheet.create({
  body: { gap: space[16] },
});
