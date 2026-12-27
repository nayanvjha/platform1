/*
 * AI-06 FR-2: a moodboard's own colours for a wall, a ceiling or cabinet fronts. The moodboard the
 * design already takes pictures from opens by itself; any other is one choice away. Only its colour
 * swatches are read, and nothing on the moodboard changes.
 */

import {
  SURFACE_COPY as C,
  moodboardColours,
  type CanvasDocument,
  type CanvasDocumentFull,
} from '@tatva/contracts';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { canvasDocsApi } from '@/lib/canvas/api';
import { space } from '@/theme';
import { WsButton, WsNote, WsText } from './ws-kit';

/** `gone`: the server has no such moodboard for this member any more. */
type Load<T> = { of: string; data: T | null; gone?: boolean };

export function MoodboardColours({
  boardId,
  online,
  children,
}: {
  /** The moodboard this design already uses, or null. */
  boardId: string | null;
  online: boolean;
  /** Draws the colours the way the other rows of the picker are drawn. */
  children: (title: string, colours: string[]) => ReactNode;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [boards, setBoards] = useState<Load<CanvasDocument[]> | null>(null);
  const [board, setBoard] = useState<Load<CanvasDocumentFull> | null>(null);
  // The design's own moodboard may have been deleted since: then it is not offered, and no error is
  // shown for something that cannot come back.
  const lost = picked === null && board?.gone === true && board.of.startsWith(`${boardId}|`);
  const id = picked ?? (lost ? null : boardId);

  useEffect(() => {
    if (!choosing || !online) return;
    let live = true;
    const of = String(attempt);
    canvasDocsApi.list().then(
      (r) => live && setBoards({ of, data: r.data }),
      () => live && setBoards({ of, data: null }),
    );
    return () => {
      live = false;
    };
  }, [choosing, online, attempt]);
  useEffect(() => {
    if (!id || !online) return;
    let live = true;
    const of = `${id}|${attempt}`;
    canvasDocsApi.read(id).then(
      (r) => live && setBoard({ of, data: r }),
      (e: unknown) =>
        live && setBoard({ of, data: null, gone: e instanceof ApiError && e.status === 404 }),
    );
    return () => {
      live = false;
    };
  }, [id, online, attempt]);

  const retry = (title: string, testID: string) => (
    <WsNote
      title={title}
      tone="danger"
      testID={testID}
      action={
        <WsButton
          testID={`${testID}-retry`}
          label={C.tryAgain}
          small
          onPress={() => setAttempt((n) => n + 1)}
        />
      }
    />
  );
  const list = boards?.of === String(attempt) ? boards : null;
  const read = id && board?.of === `${id}|${attempt}` ? board : null;
  // What was read stays usable when the connection goes.
  const shown = read?.data ?? (id && board?.data?.document.id === id ? board.data : null);
  const colours = shown ? moodboardColours(shown.elements) : [];
  return (
    <View style={s.gap} testID="surface-moodboard">
      {shown && colours.length > 0
        ? children(C.fromMoodboard(shown.document.title), colours)
        : null}
      {shown && colours.length === 0 ? (
        <WsText variant="small" tone="secondary" live testID="surface-moodboard-empty">
          {C.moodboardNoColours}
        </WsText>
      ) : null}
      {id && !shown && online && !read ? (
        <WsText variant="small" tone="secondary" live>
          {C.moodboardColoursLoading}
        </WsText>
      ) : null}
      {read && !read.data && !shown && online
        ? retry(C.moodboardColoursFailed, 'surface-moodboard-failed')
        : null}
      <WsButton
        testID="surface-moodboard-choose"
        label={id ? C.otherMoodboard : C.moodboard}
        variant="tertiary"
        small
        expanded={choosing}
        onPress={() => setChoosing((v) => !v)}
      />
      {!choosing ? null : !online ? (
        <WsNote title={C.moodboardOffline} testID="surface-moodboard-offline" />
      ) : !list ? (
        <WsText variant="small" tone="secondary" live>
          {C.moodboardLoading}
        </WsText>
      ) : !list.data ? (
        retry(C.moodboardFailed, 'surface-moodboards-failed')
      ) : list.data.length === 0 ? (
        <WsText variant="small" tone="secondary" live testID="surface-moodboards-none">
          {C.moodboardsNone}
        </WsText>
      ) : (
        <View style={s.gap} accessibilityLabel={C.chooseMoodboard}>
          <WsText variant="label" header>
            {C.chooseMoodboard}
          </WsText>
          {list.data.map((d) => (
            <WsButton
              key={d.id}
              testID={`surface-moodboard-${d.id}`}
              label={d.title}
              variant="secondary"
              small
              onPress={() => {
                setPicked(d.id);
                setChoosing(false);
              }}
            />
          ))}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({ gap: { gap: space[8] } });
