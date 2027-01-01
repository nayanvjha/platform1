import {
  AI_SELECTION_COPY as C,
  WHOLE_HOME,
  type AiSelection,
  type AiSelectionRoom,
  type AiSelectionTarget,
  type AiSelectionWrite,
} from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { aiSelectionsApi } from '@/lib/ai-selections';
import { SPINE_COPY } from '@/lib/project-spine';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { color, motion, size, space } from '@/theme';

import { Button } from '../Button';
import { ListRow } from '../Display';
import { BottomSheet, Dialog } from '../Overlays';
import { Text } from '../Text';
import { useNewProject } from './NewProjectSheet';

/** The room picker: the project's rooms, "Whole home" last. */
export function RoomSheet({
  visible,
  rooms,
  chosen,
  onPick,
  onClose,
}: {
  visible: boolean;
  rooms: readonly AiSelectionRoom[];
  /** The room it is in now, null for the whole home. */
  chosen: string | null;
  onPick: (key: string | null) => void;
  onClose: () => void;
}) {
  return (
    <BottomSheet visible={visible} onClose={onClose} title={C.roomTitle}>
      {[...rooms, { key: null, name: WHOLE_HOME }].map((r) => (
        <ListRow
          key={r.key ?? 'home'}
          title={r.name}
          trailing={
            r.key === chosen ? (
              <Icon name="check" size={size.iconMd} color={color.textPrimary} />
            ) : undefined
          }
          accessibilityLabel={r.key === chosen ? `${r.name}, ${C.chosen}` : r.name}
          onPress={() => onPick(r.key)}
          testID={`selection-room-${r.key ?? 'home'}`}
        />
      ))}
    </BottomSheet>
  );
}

const takenRoom = (e: unknown): string | null =>
  e instanceof ApiError && e.code === 'AI_SELECTION_ROOM_TAKEN'
    ? typeof e.details.room_name === 'string'
      ? e.details.room_name
      : WHOLE_HOME
    : null;

/**
 * INT-02 FR-1: "Use in my project" on a Tatva AI picture. One press files it under the project for
 * the design's own room and makes it the chosen one there; then it reads "In My home" with "Change
 * room". A room that already has a chosen picture asks first. A member with more than one project
 * says which, one with none starts one. Give it a `key` per picture.
 */
export function UseInProject({
  versionId,
  disabledReason,
  asConcept = false,
}: {
  versionId: string;
  /** Why nothing can be pressed now: offline, or the picture is still being checked. */
  disabledReason: string | null;
  /** AI-12 "Save to project": kept beside the room's chosen picture, never in its place. */
  asConcept?: boolean;
}) {
  const [target, setTarget] = useState<AiSelectionTarget | null>(null);
  const [mine, setMine] = useState<{ projectId: string; name: string; at: AiSelection } | null>(
    null,
  );
  const [rooms, setRooms] = useState<readonly AiSelectionRoom[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'project' | 'room' | null>(null);
  const [ask, setAsk] = useState<{ room: string; yes: () => void } | null>(null);
  const inFlight = useRef(false);
  const writes = useRef(0);
  const reduced = useReducedMotion();
  const [pop] = useState(() => new Animated.Value(1));

  const take = (t: AiSelectionTarget) => {
    setTarget(t);
    setRooms(t.rooms);
    setMine(
      t.project && t.selection
        ? { projectId: t.project.id, name: t.project.name, at: t.selection }
        : null,
    );
  };
  // Read each time the page comes to the front: the picture may have left the project elsewhere.
  useFocusEffect(
    useCallback(() => {
      let live = true;
      const before = writes.current;
      aiSelectionsApi.target(versionId).then(
        (t) => {
          // A press since then knows better than this answer.
          if (live && before === writes.current) take(t);
        },
        () => undefined, // The press asks again and says so if it fails.
      );
      return () => {
        live = false;
      };
    }, [versionId]),
  );

  const settle = (w: AiSelectionWrite) => {
    const at = w.list.selections.find((x) => x.id === w.selection_id);
    if (!at) return;
    setMine({ projectId: w.list.project_id, name: w.list.project_name, at });
    setRooms(w.list.rooms);
  };
  const say = (e: unknown) =>
    setNote(e instanceof ApiError && e.code === 'AI_OUTPUT_UNDER_REVIEW' ? C.checking : C.failed);

  /** One write at a time; `again` runs it once more after the member agrees to replace. */
  const write = async (send: (replace: boolean) => Promise<AiSelectionWrite>, replace = false) => {
    if (inFlight.current) return;
    inFlight.current = true;
    writes.current += 1;
    setBusy(true);
    setNote(null);
    try {
      settle(await send(replace));
      setAsk(null);
      if (!reduced) {
        pop.setValue(0.6);
        Animated.timing(pop, {
          toValue: 1,
          duration: motion.colour,
          useNativeDriver: true,
        }).start();
      }
    } catch (e) {
      const room = replace ? null : takenRoom(e);
      if (room) setAsk({ room, yes: () => void write(send, true) });
      else {
        setAsk(null);
        say(e);
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const chooseIn = (projectId: string) =>
    write((replace) =>
      aiSelectionsApi.choose(projectId, {
        redesign_version_id: versionId,
        replace,
        ...(asConcept ? { role: 'concept' as const } : {}),
      }),
    );

  const start = useNewProject(async (p) => {
    await chooseIn(p.id);
    return false;
  });

  const press = async () => {
    if (busy) return;
    let t = target;
    if (!t) {
      setBusy(true);
      setNote(null);
      try {
        t = await aiSelectionsApi.target(versionId);
        take(t);
      } catch (e) {
        return say(e);
      } finally {
        setBusy(false);
      }
      if (t.selection) return;
    }
    if (t.project) return void chooseIn(t.project.id);
    if (t.projects.length > 0) return setSheet('project');
    setNote(C.noProject);
    start.open();
  };

  const why = disabledReason ?? note;
  return (
    <View style={styles.wrap} testID="use-in-project">
      {mine ? (
        <View style={styles.row}>
          <View
            style={styles.done}
            accessible
            accessibilityLabel={`${C.inProject(mine.name)}. ${mine.at.room_name}`}
          >
            <Animated.View style={{ transform: [{ scale: pop }] }}>
              <Icon name="check" size={size.iconMd} color={color.textPrimary} />
            </Animated.View>
            <View style={styles.flex}>
              <Text variant="label" testID="use-in-project-done">
                {C.inProject(mine.name)}
              </Text>
              <Text variant="caption" tone="secondary">
                {mine.at.room_name}
              </Text>
            </View>
          </View>
          <Button
            label={C.changeRoom}
            variant="tertiary"
            fullWidth={false}
            disabled={disabledReason !== null || busy}
            onPress={() => setSheet('room')}
            testID="use-in-project-room"
          />
        </View>
      ) : (
        <Button
          label={asConcept ? C.save : C.use}
          variant="secondary"
          loading={busy}
          disabled={disabledReason !== null}
          onPress={() => void press()}
          testID="use-in-project-button"
        />
      )}
      {why ? (
        <Text variant="caption" tone="secondary" accessibilityLiveRegion="polite">
          {why}
        </Text>
      ) : null}
      <BottomSheet
        visible={sheet === 'project'}
        onClose={() => setSheet(null)}
        title={SPINE_COPY.pickProject}
      >
        {(target?.projects ?? []).map((p) => (
          <ListRow
            key={p.id}
            icon="project"
            title={p.name}
            onPress={() => {
              setSheet(null);
              void chooseIn(p.id);
            }}
            testID={`use-in-${p.id}`}
          />
        ))}
      </BottomSheet>
      {mine ? (
        <RoomSheet
          visible={sheet === 'room'}
          rooms={rooms}
          chosen={mine.at.room_key}
          onClose={() => setSheet(null)}
          onPick={(key) => {
            setSheet(null);
            if (key !== mine.at.room_key)
              void write((replace) =>
                aiSelectionsApi.change(mine.projectId, mine.at.id, { room_key: key, replace }),
              );
          }}
        />
      ) : null}
      <Dialog
        visible={ask !== null}
        title={C.replaceTitle(ask?.room ?? '')}
        body={C.replaceBody}
        confirmLabel={C.replaceConfirm}
        cancelLabel={C.cancel}
        submitting={busy}
        onConfirm={() => ask?.yes()}
        onCancel={() => setAsk(null)}
      />
      {start.sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space[4] },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space[8] },
  done: {
    flex: 1,
    minWidth: 160,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[8],
  },
  flex: { flex: 1 },
});
