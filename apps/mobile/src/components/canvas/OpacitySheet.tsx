import { scene } from '@tatva/core';
import { StyleSheet, View } from 'react-native';
import { space } from '@/theme';
import { IconButton } from '../IconButton';
import { BottomSheet } from '../Overlays';
import { Text } from '../Text';
import { CANVAS_EDIT } from './canvas-edit-copy';

const STEP = 0.1;

/** SMC-04: how solid one item is, in steps of a tenth; each step shows at once and can be undone. */
export function OpacitySheet({
  visible,
  onClose,
  el,
  onProps,
}: {
  visible: boolean;
  onClose: () => void;
  el: scene.SceneElement;
  onProps: (props: Record<string, unknown>) => void;
}) {
  const now = scene.opacityOf(el.props);
  const to = (by: number) =>
    onProps(scene.fadeProps(el, Math.max(STEP, Math.round((now + by) * 10) / 10)));
  const words = `${Math.round(now * 100)}%`;
  return (
    <BottomSheet visible={visible} onClose={onClose} title={CANVAS_EDIT.opacity}>
      <View style={styles.row}>
        <IconButton
          icon="minus"
          label={CANVAS_EDIT.less}
          disabled={now <= STEP}
          onPress={() => to(-STEP)}
        />
        <Text
          variant="title3"
          style={styles.value}
          accessibilityLabel={`${CANVAS_EDIT.opacity} ${words}`}
          accessibilityLiveRegion="polite"
        >
          {words}
        </Text>
        <IconButton
          icon="add"
          label={CANVAS_EDIT.more}
          disabled={now >= 1}
          onPress={() => to(STEP)}
        />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space[16] },
  value: { minWidth: space[64], textAlign: 'center' },
});
