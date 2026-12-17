import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { BackHandler, ScrollView, StyleSheet, View } from 'react-native';
import { SIDE_PANE } from '@/lib/use-two-pane';
import { color, space } from '@/theme';
import { IconButton } from '../IconButton';
import { BottomSheet } from '../Overlays';
import { Text } from '../Text';

/** True inside a canvas that has room for its sheets at the side (SMC-06, F-72). */
export const DockedSheets = createContext(false);

interface Props {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}

/** A canvas sheet: from the bottom on a phone, a panel beside the canvas on a tablet. */
export function CanvasSheet(props: Props) {
  if (!useContext(DockedSheets)) return <BottomSheet {...props} />;
  return props.visible ? <Dock {...props} /> : null;
}

function Dock({ onClose, title, children }: Props) {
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
      <ScrollView
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        {children}
      </ScrollView>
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
});
