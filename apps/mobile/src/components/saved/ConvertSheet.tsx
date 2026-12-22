import {
  FROM_BOARDS_DEFAULT_NAME,
  FROM_BOARDS_MAX,
  type BoardCard,
  type HomeProjectFromBoards,
  type SpineProject,
} from '@tatva/contracts';
import { uuidV4 } from '@tatva/core';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { useOfflineGate } from '@/lib/connection';
import { makeProjectFromBoards, type SavedLinks } from '@/lib/from-boards';
import { SPINE_COPY } from '@/lib/project-spine';
import { projectHref } from '@/lib/project-routes';
import { space } from '@/theme';
import { Button } from '../Button';
import { Checkbox } from '../Choice';
import { ListRow } from '../Display';
import { BottomSheet, useToast } from '../Overlays';
import { Banner } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { SAVED } from './copy';

/**
 * UX-06: "Make a project from your saves". A checklist of the member's boards, then either a name
 * and "Create project", or one of their projects to add the boards to. The host mounts it afresh
 * on every opening, so `preselected` is only the first state. A retry of the same request carries
 * the same key, so one press never makes two projects.
 */
export function ConvertSheet({
  boards,
  links,
  preselected,
  startIn,
  onClose,
  onDone,
}: {
  boards: readonly BoardCard[];
  links: SavedLinks;
  preselected: readonly string[];
  startIn: 'new' | 'existing';
  onClose: () => void;
  /** The boards were linked: the host reads the links again. */
  onDone: () => void;
}) {
  const toast = useToast();
  const gate = useOfflineGate(SAVED.offline);
  const [mode, setMode] = useState(startIn);
  const [picked, setPicked] = useState(() => preselected.slice(0, FROM_BOARDS_MAX));
  const [name, setName] = useState(FROM_BOARDS_DEFAULT_NAME);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const attempt = useRef({ body: '', key: '' });

  const full = picked.length >= FROM_BOARDS_MAX;
  const blocked = gate.disabled || picked.length === 0;
  const reason = gate.reason ?? (picked.length === 0 ? SAVED.pickOne : undefined);

  const send = async (project: SpineProject | null) => {
    if (busy || blocked) return;
    const title = name.trim();
    const body: HomeProjectFromBoards = {
      board_ids: picked,
      ...(project ? { project_id: project.id } : title ? { name: title } : {}),
    };
    // The key belongs to one request: a changed choice is a new request.
    const text = JSON.stringify(body);
    if (attempt.current.body !== text) attempt.current = { body: text, key: uuidV4() };
    setBusy(true);
    setFailed(null);
    try {
      const done = await makeProjectFromBoards(body, attempt.current.key);
      onClose();
      onDone();
      if (project) {
        toast(done.linked === 0 ? SAVED.already : SAVED.added(done.linked, project.name));
      } else {
        toast(SAVED.created(done.linked));
        router.push(projectHref(done.project_id));
      }
    } catch (e) {
      setBusy(false);
      setFailed(
        e instanceof ApiError && e.code === 'DESIGN_LIMIT_REACHED'
          ? SPINE_COPY.createLimitReached(Number(e.details.limit ?? 20))
          : SPINE_COPY.createFailed,
      );
    }
  };

  return (
    <BottomSheet
      visible
      onClose={() => (busy ? undefined : onClose())}
      dismissible={!busy}
      title={mode === 'new' ? SAVED.newTitle : SAVED.existingTitle}
    >
      <View style={styles.body}>
        {failed ? <Banner tone="danger" title={failed} /> : null}
        <Text variant="small" tone="secondary">
          {SAVED.linkLine}
        </Text>
        <View>
          {boards.map((b) => {
            const on = picked.includes(b.id);
            const inProjects = links.byBoard.get(b.id);
            return (
              <Checkbox
                key={b.id}
                label={SAVED.board(b.name, b.item_count)}
                description={inProjects ? SAVED.inProject(inProjects) : undefined}
                checked={on}
                disabled={busy || (!on && full)}
                reason={!on && full ? SAVED.max(FROM_BOARDS_MAX) : undefined}
                onChange={(next) =>
                  setPicked((l) => (next ? [...l, b.id] : l.filter((id) => id !== b.id)))
                }
              />
            );
          })}
        </View>
        {full && boards.length > FROM_BOARDS_MAX ? (
          <Text variant="caption" tone="tertiary">
            {SAVED.max(FROM_BOARDS_MAX)}
          </Text>
        ) : null}
        {mode === 'new' ? (
          <>
            <TextField
              testID="convert-name"
              label={SPINE_COPY.projectName}
              value={name}
              onChangeText={setName}
              maxLength={80}
            />
            <Button
              testID="convert-create"
              label={SAVED.create}
              loading={busy}
              loadingLabel={SAVED.creating}
              disabled={blocked}
              reason={reason}
              onPress={() => void send(null)}
            />
          </>
        ) : (
          <View>
            <Text variant="eyebrow" tone="tertiary">
              {SAVED.pickProject}
            </Text>
            {links.editable.map((p) => (
              <ListRow
                key={p.id}
                icon="project"
                title={p.name}
                disabled={blocked || busy}
                disabledReason={reason}
                onPress={() => void send(p)}
                testID={`convert-project-${p.id}`}
              />
            ))}
          </View>
        )}
        {links.editable.length > 0 ? (
          <Button
            testID="convert-switch"
            label={mode === 'new' ? SAVED.toExisting : SAVED.toNew}
            variant="tertiary"
            disabled={busy}
            onPress={() => {
              setFailed(null);
              setMode(mode === 'new' ? 'existing' : 'new');
            }}
          />
        ) : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({ body: { gap: space[16] } });
