import type { AiImageRun } from '@tatva/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { underReviewLine } from '@/components/ai/redesign-copy';
import { aiApi, keepRun, useAiStatus } from '@/lib/ai';
import { ApiError } from '@/lib/api';
import { boardsApi } from '@/lib/boards';
import { space } from '@/theme';
import { IDEA_COPY } from './idea-model';
import { WsButton, WsText } from './ws-kit';

/**
 * What a person can do with finished "Start from an idea" pictures: keep them (an unkept output is
 * deleted after `ai.retention_days.unkept_output_days`), or put them on their "My Tatva AI designs"
 * moodboard. A board can be shared, so the server takes only a picture staff have checked
 * (D-RW-04, D-ARD-20); until then the pictures are kept and the screen says so.
 */
export function IdeaKeep({ run, offline }: { run: AiImageRun; offline: boolean }) {
  const { status } = useAiStatus();
  const [busy, setBusy] = useState<'keep' | 'save' | null>(null);
  const [kept, setKept] = useState(false);
  const [boardId, setBoardId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const act = async (what: 'keep' | 'save') => {
    setBusy(what);
    setProblem(null);
    try {
      await keepRun(run.run_id);
      setKept(true);
      if (what === 'save') setBoardId(await saveRun(run));
    } catch (err) {
      // `details.state` is there only when the picture waits for, or failed, a person's check.
      const state = err instanceof ApiError ? err.details.state : undefined;
      setProblem(
        state === 'held' && err instanceof ApiError
          ? underReviewLine(err.details)
          : state === 'checking'
            ? IDEA_COPY.checking
            : IDEA_COPY.actionFailed,
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={{ gap: space[8] }}>
      {boardId ? (
        <WsButton
          label={IDEA_COPY.openBoard}
          testID="ws-idea-open-board"
          onPress={() => router.push({ pathname: '/boards/[id]', params: { id: boardId } })}
        />
      ) : (
        <WsButton
          label={IDEA_COPY.save}
          testID="ws-idea-save"
          busy={busy === 'save'}
          disabled={offline || busy !== null}
          onPress={() => void act('save')}
        />
      )}
      {kept ? null : (
        <WsButton
          label={IDEA_COPY.keep}
          variant="secondary"
          testID="ws-idea-keep"
          busy={busy === 'keep'}
          disabled={offline || busy !== null}
          onPress={() => void act('keep')}
        />
      )}
      <WsText variant="caption" tone="secondary" live testID="ws-idea-keep-line">
        {[
          problem,
          boardId ? IDEA_COPY.saved(IDEA_COPY.board) : kept ? `${IDEA_COPY.kept}.` : null,
          !kept && !problem ? IDEA_COPY.keepNote(status?.retention_days) : null,
        ]
          .filter(Boolean)
          .join(' ')}
      </WsText>
    </View>
  );
}

/** Every picture of the run onto the person's "My Tatva AI designs" board, made the first time. */
async function saveRun(run: AiImageRun): Promise<string> {
  const boards = await boardsApi.list();
  let id = boards.data.find((b) => b.name === IDEA_COPY.board)?.id;
  for (const o of run.outputs) {
    if (!o.file_id) continue;
    try {
      const r = await aiApi.saveToBoard(run.run_id, {
        output_id: o.output_id,
        ...(id ? { board_id: id } : { new_board_name: IDEA_COPY.board }),
      });
      id = r.board_id;
    } catch (err) {
      // Already on the board from an earlier press: nothing to add.
      if (!(id && err instanceof ApiError && err.code === 'BOARD_ITEM_EXISTS')) throw err;
    }
  }
  if (!id) throw new Error('no pictures');
  return id;
}
