/*
 * 050, 051 "Send to board": puts one Tatva AI picture on one of the member's own moodboards, or on
 * a new one, with the existing `POST /ai/runs/:id/save-to-board`. Not the same as "Make the
 * moodboard", which composes a whole new board from the design. A picture that was not kept is
 * deleted after a while, so it is kept first (the screen's own Save). A board can be shared, so the
 * server takes only a checked picture (D-ARD-20); the screen offers this only then.
 */

import type { BoardCard } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { underReviewLine } from '@/components/ai/redesign-copy';
import { BottomSheet } from '@/components/Overlays';
import { aiApi } from '@/lib/ai';
import { ApiError } from '@/lib/api';
import { forgetBoard, loadBoardList } from '@/lib/boards';
import { space } from '@/theme';
import { t } from './workspace-copy';
import { WsButton, WsChips, WsText } from './ws-kit';

const NEW = 'new';

type Load = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; boards: BoardCard[] };

export function SendToBoardSheet({
  runId,
  outputId,
  offline,
  onKeep,
  onClose,
  onSent,
}: {
  runId: string;
  outputId: string;
  offline: boolean;
  /** Keeps the picture when it is not kept yet; false when that did not work. Absent: kept. */
  onKeep?: () => Promise<boolean>;
  onClose: () => void;
  onSent: (board: { id: string; name: string }) => void;
}) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    loadBoardList().then(
      (r) => {
        if (!live) return;
        setLoad({ kind: 'ready', boards: r.value.data });
        // Nothing to choose between: the new board is the answer.
        if (r.value.data.length === 0) setPick(NEW);
      },
      () => live && setLoad({ kind: 'failed' }),
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  async function send() {
    if (!pick || load.kind !== 'ready') return;
    const name =
      pick === NEW ? t('ws.board.new_name') : (load.boards.find((b) => b.id === pick)?.name ?? '');
    setBusy(true);
    setProblem(null);
    try {
      if (onKeep && !(await onKeep())) {
        setProblem(t('ws.board.failed'));
        return;
      }
      const r = await aiApi.saveToBoard(runId, {
        output_id: outputId,
        ...(pick === NEW ? { new_board_name: name } : { board_id: pick }),
      });
      forgetBoard(r.board_id);
      onSent({ id: r.board_id, name });
    } catch (err) {
      const known = err instanceof ApiError ? err : null;
      setProblem(
        known?.code === 'BOARD_ITEM_EXISTS'
          ? t('ws.board.already', { name })
          : // `details.state` is there only when the picture waits for, or failed, a person's check.
            known?.details.state !== undefined
            ? underReviewLine(known.details)
            : t('ws.board.failed'),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <BottomSheet visible onClose={onClose} title={t('ws.board.title')} tabletPanel>
      <View style={s.body} testID="ws-board-sheet">
        {load.kind === 'loading' ? (
          <WsText variant="small" tone="secondary">
            {t('ws.board.loading')}
          </WsText>
        ) : load.kind === 'failed' ? (
          <>
            <WsText variant="small" tone="danger">
              {t('ws.board.load_failed')}
            </WsText>
            <WsButton
              testID="ws-board-retry"
              label={t('ws.details.retry')}
              variant="secondary"
              small
              onPress={() => {
                setLoad({ kind: 'loading' });
                setAttempt((n) => n + 1);
              }}
            />
          </>
        ) : (
          <>
            <WsChips
              label={t('ws.board.title')}
              value={pick ?? ''}
              disabled={busy}
              options={[
                ...load.boards.map((b) => ({ value: b.id, label: b.name })),
                // Made by an earlier press: it is in the list, so a second one is not offered.
                ...(load.boards.some((b) => b.name === t('ws.board.new_name'))
                  ? []
                  : [{ value: NEW, label: t('ws.board.new', { name: t('ws.board.new_name') }) }]),
              ]}
              onChange={(v) => {
                setPick(v);
                setProblem(null);
              }}
            />
            {onKeep ? (
              <WsText variant="caption" tone="secondary" testID="ws-board-keeps">
                {t('ws.board.keeps')}
              </WsText>
            ) : null}
            {problem ? (
              <WsText variant="small" tone="danger" live testID="ws-board-problem">
                {problem}
              </WsText>
            ) : null}
            <WsButton
              testID="ws-board-send"
              label={busy ? t('ws.board.sending') : t('ws.board.send')}
              busy={busy}
              disabled={offline || busy || pick === null}
              onPress={() => void send()}
            />
          </>
        )}
      </View>
    </BottomSheet>
  );
}

const s = StyleSheet.create({ body: { gap: space[12] } });
