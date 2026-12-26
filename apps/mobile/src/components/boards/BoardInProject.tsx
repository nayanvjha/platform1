import type { SpineProject } from '@tatva/contracts';
import { uuidV4 } from '@tatva/core';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useFeatures } from '@/lib/features';
import { loadSavedLinks } from '@/lib/from-boards';
import { keptOwnProject, ownProject, projectContextOn } from '@/lib/project-context';
import { SPINE_COPY, spineApi, spineOn } from '@/lib/project-spine';
import { size } from '@/theme';
import { Button } from '../Button';
import { Text } from '../Text';
import { JOURNEY_BOARD } from './journey-copy';

/**
 * INT-01 AC-6: a board goes into the member's project in one tap, on the board itself. It names the
 * project worked on last; another project is one step further, in the menu ("Use in project").
 * Already in a project, it says which. With no project, or when the links cannot be read, it draws
 * nothing: the menu still offers both.
 */
export function BoardInProject({
  boardId,
  stamp,
}: {
  boardId: string;
  /** Changes when the menu's sheet moved the board, so the line is read again. */
  stamp: string | null;
}) {
  const features = useFeatures();
  return projectContextOn(features) && spineOn(features) ? (
    <Row key={stamp} boardId={boardId} />
  ) : null;
}

function Row({ boardId }: { boardId: string }) {
  const [offer, setOffer] = useState<SpineProject | null>(() => keptOwnProject());
  const [names, setNames] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // One key for this board and project, so a press after a lost answer never adds it twice.
  const key = useRef(uuidV4());

  useEffect(() => {
    let live = true;
    loadSavedLinks().then(
      (l) => {
        if (!live) return;
        setNames((l.byBoard.get(boardId) ?? []).map((x) => x.projectName));
        setOffer(ownProject(l.editable));
      },
      () => {
        if (live) setOffer(null);
      },
    );
    return () => {
      live = false;
    };
  }, [boardId]);

  const save = async (p: SpineProject) => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await spineApi.attachBoard(p.id, boardId, key.current);
      setNames([p.name]);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  if (names?.length)
    return (
      <View style={styles.row} testID="board-in-project" accessibilityLiveRegion="polite">
        <Text variant="small" tone="secondary">
          {JOURNEY_BOARD.inProject(names)}
        </Text>
      </View>
    );
  if (!offer) return null;
  return (
    <View style={styles.row}>
      <Button
        label={JOURNEY_BOARD.saveTo(offer.name)}
        icon="project"
        variant="secondary"
        size="md"
        fullWidth={false}
        // Until the links are read it holds its place, so nothing below it moves.
        disabled={names === null}
        loading={busy}
        onPress={() => void save(offer)}
        testID="board-save-to-project"
      />
      {failed ? (
        <Text variant="small" tone="secondary" accessibilityLiveRegion="polite">
          {SPINE_COPY.createFailed}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: size.target, justifyContent: 'center', alignItems: 'flex-start' },
});
