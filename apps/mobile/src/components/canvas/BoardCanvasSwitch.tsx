import type { MoodboardFromBoardResult } from '@tatva/contracts';
import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BoardEditorScreen } from '@/components/editor/BoardEditorScreen';
import { boardProblemOf } from '@/lib/boards';
import { canvasForBoard } from '@/lib/canvas/api';
import { featureOn, useFeatures } from '@/lib/features';
import { moodboardsApi } from '@/lib/moodboards';
import { space } from '@/theme';
import { Button } from '../Button';
import { LeftBehind } from '../moodboards/StartParts';
import { MOODBOARD } from '../moodboards/copy';
import { Banner, Skeleton } from '../States';
import { CanvasScreen } from './CanvasScreen';

/**
 * G-17 task 13: with `features.canvas_phone` on, a board opens the canvas J-56 made from it; with it
 * off, or while the board has not moved yet, the A4 editor exactly as before. Never both: the A4
 * editor writes the board, the canvas writes the canvas document.
 *
 * MB-01 FR-5: with one Moodboard entry on, an old link to a board's page says it is now a moodboard and
 * opens it, made once on first open (the server answers the same one on a retry). If something was left
 * behind the page stops to say so. If it cannot be made, the A4 editor opens under the same message,
 * with "Open it" to try again. A board that is gone, or is someone else's, is no moodboard: its own
 * page opens instead, which says so, or goes to the page of a board shared with this member.
 */
export function BoardCanvasSwitch({ boardId }: { boardId: string }) {
  const features = useFeatures();
  const on = featureOn(features, 'canvas_phone');
  const entry = on && featureOn(features, 'mvx_moodboard_entry');
  const [found, setDoc] = useState<string | null | undefined>(undefined);
  const [left, setLeft] = useState<MoodboardFromBoardResult['skipped']>([]);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!on) return;
    let live = true;
    void (
      entry
        ? moodboardsApi.fromBoard(boardId).then((r) => {
            if (live) setLeft(r.skipped);
            return r.document_id;
          })
        : canvasForBoard(boardId)
    )
      .then((d) => live && setDoc(d))
      .catch((err: unknown) => {
        if (!live) return;
        if (entry && boardProblemOf(err).kind === 'not_found')
          return router.replace(`/boards/${boardId}`);
        setDoc(null);
      });
    return () => {
      live = false;
    };
  }, [on, entry, boardId, again]);
  // With the switch off the A4 editor shows at once; no state is set during the effect for it.
  const doc = on ? found : null;
  if (doc === undefined)
    return (
      <View style={styles.fill}>
        {entry ? (
          <Top>
            <Banner tone="neutral" title={MOODBOARD.nowMoodboard} message={MOODBOARD.preparing} />
          </Top>
        ) : null}
        <Skeleton block={400} />
      </View>
    );
  if (doc && left.length > 0)
    return (
      <Top>
        <Banner tone="neutral" title={MOODBOARD.nowMoodboard} />
        <LeftBehind skipped={left} />
        <Button label={MOODBOARD.openIt} onPress={() => setLeft([])} />
      </Top>
    );
  if (doc) return <CanvasScreen id={doc} />;
  if (!entry) return <BoardEditorScreen boardId={boardId} />;
  return (
    <View style={styles.fill}>
      <Top>
        <Banner
          tone="neutral"
          title={MOODBOARD.nowMoodboard}
          action={
            <Button
              label={MOODBOARD.openIt}
              variant="tertiary"
              onPress={() => {
                setDoc(undefined);
                setAgain((n) => n + 1);
              }}
            />
          }
        />
      </Top>
      <View style={styles.fill}>
        <BoardEditorScreen boardId={boardId} />
      </View>
    </View>
  );
}

/** Clear of the status bar, above whatever follows. */
function Top({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return <View style={[styles.top, { paddingTop: insets.top + space[8] }]}>{children}</View>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  top: { paddingHorizontal: space[16], paddingBottom: space[8], gap: space[8] },
});
