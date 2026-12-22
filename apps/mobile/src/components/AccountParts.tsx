import { Icon } from '@tatva/icons/native';
import { Children, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { color, size, space } from '@/theme';
import { Text } from './Text';

/**
 * A-09 group (Atelier Refined): a serif heading, then rows on the page ground ruled by hairlines
 * above, between and below, with no card fill. An optional caption sits under the rows ("Your
 * public link works once you're verified."). A row that draws nothing (its switch is off) has no
 * height, so its hairline is clipped away with it.
 */
export function RowGroup({
  title,
  note,
  children,
}: {
  title?: string;
  note?: string;
  children: ReactNode;
}) {
  const rows = Children.toArray(children).filter(Boolean);
  return (
    <View style={styles.group}>
      {title ? (
        <Text variant="title2" accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      <View style={styles.rows}>
        {rows.map((row, i) => (
          <View key={i} style={styles.row} testID="row-group-row">
            {row}
            <View style={styles.rule} testID="row-group-rule" />
          </View>
        ))}
      </View>
      {note ? (
        <Text variant="caption" tone="tertiary" style={styles.note}>
          {note}
        </Text>
      ) : null}
    </View>
  );
}

/** Trailing slot for a value row that also navigates (kit listrow value with chevron: true). */
export function ValueChevron({ value, dense = false }: { value: ReactNode; dense?: boolean }) {
  return (
    <View style={styles.trail}>
      {typeof value === 'string' ? (
        <Text variant="small" tone="tertiary" style={styles.value}>
          {value}
        </Text>
      ) : (
        value
      )}
      <Icon
        name="chevron-right"
        size={dense ? size.iconSm : size.iconMd}
        color={color.textTertiary}
      />
    </View>
  );
}

/** Trailing icon for a row that leaves the app for the Tatva website. */
export function ExternalMark() {
  return <Icon name="external-link" size={size.iconMd} color={color.textTertiary} />;
}

const styles = StyleSheet.create({
  group: { gap: space[8] },
  rows: { borderBottomWidth: size.hairline, borderColor: color.borderSubtle },
  row: { overflow: 'hidden' },
  rule: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: size.hairline,
    backgroundColor: color.borderSubtle,
  },
  note: { paddingTop: space[8] },
  // A long value wraps in its own half, so it never squeezes the row's title.
  trail: { flexDirection: 'row', alignItems: 'center', gap: space[8], maxWidth: '50%' },
  value: { flexShrink: 1, textAlign: 'right' },
});
