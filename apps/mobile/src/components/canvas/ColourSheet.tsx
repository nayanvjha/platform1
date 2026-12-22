import type { scene } from '@tatva/core';
import { Icon } from '@tatva/icons/native';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { CANVAS_COLOURS } from '@/lib/canvas/palette';
import { color, radius, size, space } from '@/theme';
import { Text } from '../Text';
import { CanvasSheet } from './CanvasSheet';
import { MINI_TARGET } from './CanvasChrome';
import { EDITOR_WORDS as W } from './ergonomics-copy';

/** Which of an item's words holds its colour. A picture has none. */
const KEY: Partial<Record<scene.ElementType, 'colour' | 'fill' | 'stroke'>> = {
  text: 'colour',
  sticky: 'colour',
  shape: 'fill',
  frame: 'fill',
  line: 'stroke',
};

/** MB-04: the Colour tool. The canvas's own colours on every chosen item that can take one. */
export function ColourSheet({
  visible,
  onClose,
  sc,
  selected,
  apply,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  sc: scene.Scene;
  selected: readonly string[];
  apply: (ops: scene.SceneOp[]) => void;
  /** Room for more ways to choose a colour, under the canvas's own. */
  children?: ReactNode;
}) {
  const items = selected.flatMap((id) => {
    const e = sc.get(id);
    return e && KEY[e.type] ? [e] : [];
  });
  const now = items.map((e) => e.props[KEY[e.type]!]);
  return (
    <CanvasSheet visible={visible} onClose={onClose} title={W.colour}>
      {items.length ? (
        <View style={styles.row}>
          {Object.entries(CANVAS_COLOURS).map(([name, hex]) => {
            const on = now.every((c) => c === name);
            const label = (W.colours as Record<string, string>)[name] ?? name;
            return (
              <Pressable
                key={name}
                accessibilityRole="radio"
                accessibilityLabel={label}
                accessibilityState={{ checked: on }}
                onPress={() => {
                  if (!on)
                    apply(
                      items.map((e) => ({
                        op: 'update',
                        id: e.id,
                        fields: { props: { ...e.props, [KEY[e.type]!]: name } },
                      })),
                    );
                }}
                style={styles.choice}
              >
                {/* The canvas's own colour, as it is drawn on the page. */}
                <View style={[styles.spot, { backgroundColor: hex }, on && styles.on]} />
                <View style={styles.name}>
                  {on ? <Icon name="check" size={size.iconSm} color={color.textPrimary} /> : null}
                  <Text variant="caption">{label}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <Text variant="body" tone="secondary">
          {W.noColour}
        </Text>
      )}
      {children}
    </CanvasSheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[12] },
  choice: {
    minWidth: MINI_TARGET + space[16],
    minHeight: MINI_TARGET,
    alignItems: 'center',
    gap: space[4],
  },
  spot: {
    width: MINI_TARGET,
    height: MINI_TARGET,
    borderRadius: radius.control,
    borderWidth: size.hairline,
    borderColor: color.borderDefault,
  },
  on: { borderWidth: 2, borderColor: color.borderSelected },
  name: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
});
