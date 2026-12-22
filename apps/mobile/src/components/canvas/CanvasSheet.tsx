import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { BackHandler, ScrollView, StyleSheet, View } from 'react-native';
import { SIDE_PANE } from '@/lib/use-two-pane';
import { color, space } from '@/theme';
import { IconButton } from '../IconButton';
import { BottomSheet } from '../Overlays';
import { Text } from '../Text';
import { PinnedSheet, PinnedSheets } from './PinnedSheet';

/** True inside a canvas that has room for its sheets at the side (SMC-06, F-72). */
export const DockedSheets = createContext(false);

interface Props {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** False while a row inside is being dragged, so the panel does not scroll under it. */
  scrollable?: boolean;
  /** Stays above what scrolls (a search field, tabs). */
  head?: ReactNode;
  /** Stays below what scrolls (the button that finishes). */
  footer?: ReactNode;
  /** In the phone editor: the share of the screen it opens at. */
  opensAt?: number;
}

/**
 * A canvas sheet: from the bottom on a phone, a panel beside the canvas on a tablet. MB-04: in the
 * phone moodboard editor it slides over the page and leaves the rest of the page in use.
 */
export function CanvasSheet(props: Props) {
  const docked = useContext(DockedSheets);
  const pinned = useContext(PinnedSheets) !== null;
  if (!docked && pinned) return props.visible ? <PinnedSheet {...props} /> : null;
  if (!docked) {
    const { scrollable: _s, opensAt: _o, head, children, ...rest } = props;
    return (
      <BottomSheet {...rest}>
        {head}
        {children}
      </BottomSheet>
    );
  }
  return props.visible ? <Dock {...props} /> : null;
}

function Dock({ onClose, title, children, scrollable = true, head, footer }: Props) {
  useEffect(() => {
    // Android back closes the panel first, then leaves the canvas, as a sheet does.
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);
  return (
    <View style={styles.dock} testID="canvas-dock" accessibilityLabel={title}>
      <View style={styles.head}>
        <Text variant="title3" accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
        <IconButton icon="close" label="Close" onPress={onClose} />
      </View>
      {head ? <View style={styles.fixed}>{head}</View> : null}
      <ScrollView
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        scrollEnabled={scrollable}
      >
        {children}
      </ScrollView>
      {footer ? <View style={styles.fixed}>{footer}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  dock: {
    width: SIDE_PANE,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderColor: color.borderSubtle,
    backgroundColor: color.surfaceRaised,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: space[16],
    paddingRight: space[4],
  },
  title: { flex: 1 },
  body: { padding: space[16], gap: space[12] },
  fixed: { paddingHorizontal: space[16], paddingVertical: space[8], gap: space[8] },
});
