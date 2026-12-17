import { useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { SIDE_PANE } from '@/lib/use-two-pane';
import { color } from '@/theme';
import { EmptyState } from '../EmptyState';
import { PushedScreen } from '../PushedScreen';
import { AiPictureOwner } from './AiPicture';
import { BoardDetailScreen } from './BoardDetailScreen';
import { BOARDS } from './copy';
import { MyBoards } from './MyBoards';

/**
 * SMC-06 (F-72): B-01 beside B-02 on a tablet. Choosing a board changes the right side only, so the
 * list keeps its place; back leaves both. Each side is the phone's own screen, only narrower.
 */
export function BoardsPane({ boardId = null }: { boardId?: string | null }) {
  const [open, setOpen] = useState(boardId);
  // A deleted board leaves the list too: it is read again.
  const [gone, setGone] = useState(0);
  const { width } = useWindowDimensions();
  return (
    <View style={styles.row} testID="boards-two-pane">
      <View style={styles.list}>
        <PushedScreen title={BOARDS.segBoards}>
          <MyBoards key={gone} openId={open} onOpen={setOpen} />
        </PushedScreen>
      </View>
      <View style={styles.detail}>
        {open ? (
          <AiPictureOwner key={open}>
            <BoardDetailScreen
              id={open}
              paneWidth={width - SIDE_PANE}
              onGone={() => {
                setOpen(null);
                setGone((n) => n + 1);
              }}
            />
          </AiPictureOwner>
        ) : (
          <EmptyState icon="view-grid" title={BOARDS.chooseTitle} body={BOARDS.chooseBody} />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row', backgroundColor: color.bgPage },
  list: {
    width: SIDE_PANE,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderColor: color.borderSubtle,
  },
  detail: { flex: 1, justifyContent: 'center' },
});
