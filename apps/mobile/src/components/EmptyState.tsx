import { Icon, type IconName } from '@tatva/icons/native';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { color, radius, size, space } from '@/theme';
import { Text } from './Text';

/** 06 §12.36: icon in a 64 pt circle, title-2, one line of body, at most one action. */
export function EmptyState({
  icon,
  title,
  body,
  action,
  tone = 'neutral',
}: {
  icon: IconName;
  title: string;
  body: string;
  action?: ReactNode;
  tone?: 'neutral' | 'danger';
}) {
  return (
    <View style={styles.root}>
      <View
        style={styles.icon}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Icon
          name={icon}
          size={size.iconLg}
          color={tone === 'danger' ? color.dangerText : color.textSecondary}
        />
      </View>
      <Text variant="title2" accessibilityRole="header" style={styles.text}>
        {title}
      </Text>
      <Text variant="body" tone="secondary" style={styles.text}>
        {body}
      </Text>
      {action && <View style={styles.action}>{action}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  // Design parity R-01b (019 V2): an empty state is centred. Every checklist that names its
  // alignment asks for centred, and nothing asks for left.
  root: { gap: space[12], maxWidth: size.readingMax, width: '100%', alignItems: 'center' },
  // Full width, never shrunk to the words: Android measures the serif title a little narrower than
  // it draws it, and "Your library is empty" lost its last word.
  text: { textAlign: 'center', alignSelf: 'stretch' },
  icon: {
    width: size.emptyIconCircle,
    height: size.emptyIconCircle,
    borderRadius: radius.round,
    backgroundColor: color.surfaceRaised,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // The action keeps the width its caller gave it: centring the block must not shrink a
  // full-width button, which EmptyState's 35 call sites rely on.
  action: { marginTop: space[8], alignSelf: 'stretch' },
});
