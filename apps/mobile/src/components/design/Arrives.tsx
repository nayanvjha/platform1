import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRevealInSheet } from '@/lib/sheet-reveal';
import { space } from '@/theme';

/** What has just arrived (a message, a reply, the layouts) is scrolled to; it lands below the brief. */
export function Arrives({ on = true, children }: { on?: boolean; children: ReactNode }) {
  const shown = useRevealInSheet<View>(on);
  return (
    <View {...shown} collapsable={false} style={styles.turn}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({ turn: { gap: space[8] } });
