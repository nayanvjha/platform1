import type { CanvasSlotFillResult } from '@tatva/contracts';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { canvasDocsApi } from '@/lib/canvas/api';
import { space } from '@/theme';
import { Button } from '../Button';
import { Select } from '../Select';
import { Text } from '../Text';
import { CanvasSheet } from './CanvasSheet';
import { CANVAS_WORDS } from './phone-boards-copy';
import { useBoardChoices } from './use-board-choices';

type Result = NonNullable<CanvasSlotFillResult['result']>;

/**
 * SMC-06 (S-11 on the phone): put one of my boards into the places of this canvas. The plan comes
 * first and changes nothing; after the write, Keep or Undo. Below it, the way to all templates.
 */
export function FillSheet({
  docId,
  projectId,
  places,
  saved,
  onFilled,
  undoable,
  onUndo,
  onClose,
}: {
  docId: string;
  projectId: string | null;
  places: boolean;
  /** The server fills its own copy, so what is on the phone has to be saved first. */
  saved: boolean;
  onFilled: (places: string[], result: Result) => void;
  /** The fill is still the last step: beside the canvas on a tablet, other changes may follow it. */
  undoable: boolean;
  onUndo: () => void;
  onClose: () => void;
}) {
  const boards = useBoardChoices();
  const [board, setBoard] = useState<string | null>(null);
  const [plan, setPlan] = useState<CanvasSlotFillResult | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle');
  // The board a person chose last is the one whose plan shows, whichever answer comes last.
  const turn = useRef(0);
  const [filling, setFilling] = useState(false);
  const ask = async (id: string, apply: boolean) => {
    const mine = ++turn.current;
    setState('busy');
    setFilling(apply);
    try {
      const r = await canvasDocsApi.fillFromBoard(docId, id, apply);
      if (mine !== turn.current) return;
      setPlan(r);
      if (apply && r.result) {
        onFilled(
          r.assignments.map((a) => a.slot_id),
          r.result,
        );
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      }
      setState(apply && r.result ? 'done' : 'idle');
    } catch {
      if (mine === turn.current) setState('failed');
    } finally {
      if (mine === turn.current) setFilling(false);
    }
  };
  const n = plan?.assignments.length ?? 0;
  const w = CANVAS_WORDS.fill;
  const words =
    state === 'busy'
      ? w.checking
      : state === 'failed'
        ? w.failed
        : !saved
          ? w.saving
          : !plan
            ? ''
            : n === 0
              ? w.nothing
              : w.will(n, plan.slots_left);
  return (
    <CanvasSheet visible onClose={onClose} title={CANVAS_WORDS.templates}>
      <View style={styles.body}>
        {!places ? (
          <Text tone="secondary">{w.noPlaces}</Text>
        ) : state === 'done' ? (
          <>
            <Text accessibilityLiveRegion="polite">{w.done}</Text>
            <Button label={w.keep} onPress={onClose} />
            {undoable ? (
              <Button
                variant="secondary"
                label={w.undo}
                onPress={() => {
                  onUndo();
                  onClose();
                }}
              />
            ) : null}
          </>
        ) : boards?.length === 0 ? (
          <Text tone="secondary">{w.noBoards}</Text>
        ) : (
          <>
            <Select
              label={w.label}
              placeholder={w.choose}
              value={board}
              options={boards ?? []}
              loading={boards === null}
              // The server is writing: its answer has to reach the canvas, so no other choice now.
              disabled={filling}
              onChange={(id) => {
                setBoard(id);
                setPlan(null);
                void ask(id, false);
              }}
            />
            {words ? <Text accessibilityLiveRegion="polite">{words}</Text> : null}
            {board && (n > 0 || state === 'failed') ? (
              <Button
                label={w.action}
                loading={state === 'busy'}
                disabled={!saved}
                onPress={() => void ask(board, true)}
              />
            ) : null}
          </>
        )}
        {state === 'done' ? null : (
          <Button
            variant="tertiary"
            label={w.browse}
            onPress={() => {
              onClose();
              router.push({
                pathname: '/canvases/templates',
                params: projectId ? { project: projectId } : {},
              });
            }}
          />
        )}
      </View>
    </CanvasSheet>
  );
}

const styles = StyleSheet.create({ body: { gap: space[16] } });
