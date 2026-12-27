import type { scene } from '@tatva/core';
import { useEffect, useRef } from 'react';
import { StyleSheet, View, type AccessibilityActionEvent } from 'react-native';
import { gapOnScreen, type SmartGap } from '@/lib/canvas/smart-guides';
import type { View as Vp } from '@/lib/canvas/viewport';
import { color, radius, space } from '@/theme';
import { useToast } from '../Overlays';
import { Text } from '../Text';
import { SuggestHere } from './board/SuggestHere';
import { EDITOR_WORDS as W } from './ergonomics-copy';

/** One line for the member, with an Undo when it says what was just done. */
export interface Said {
  text: string;
  onUndo?: () => void;
  ms?: number;
}

/** Says each new line in the app's toast. Apart, so the editor needs the toast only when this is on. */
export function EditorToast({ said }: { said: Said | null }) {
  const toast = useToast();
  const last = useRef<Said | null>(null);
  useEffect(() => {
    if (!said || last.current === said) return;
    last.current = said;
    const { onUndo } = said;
    toast(said.text, onUndo ? { label: W.undo, onPress: onUndo } : undefined, said.ms);
  }, [said, toast]);
  return null;
}

/** MB-04 FR-3: a bar in each equal gap, so it is plain which spaces match. */
export function GapMarks({ gaps, v }: { gaps: readonly SmartGap[]; v: Vp }) {
  return (
    <>
      {gaps.map((g) => (
        <View
          key={`${g.axis}:${g.from}`}
          pointerEvents="none"
          testID={`canvas-gap-${g.axis}`}
          style={[styles.gap, g.axis === 'x' ? styles.across : styles.down, gapOnScreen(g, v)]}
        >
          <View style={g.axis === 'x' ? styles.lineAcross : styles.lineDown} />
        </View>
      ))}
    </>
  );
}

/** The angle while two fingers turn an item. */
export function TurnBadge({ degrees, at }: { degrees: number; at: { x: number; y: number } }) {
  return (
    <View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      testID="canvas-turn"
      style={[styles.badge, { left: Math.max(space[8], at.x - 48), top: Math.max(space[8], at.y) }]}
    >
      <Text variant="label" tone="onInverse">
        {W.degrees(degrees)}
      </Text>
    </View>
  );
}

const STEP = 20;
export type ItemAct = 'forward' | 'backward' | 'arrange' | 'delete';

/**
 * The chosen item for a screen reader: its name, and what a finger would do as actions. It lies over
 * the item inside the canvas's own touch area, so a finger still moves the item through it.
 */
export function ChosenItem({
  name,
  rect,
  locked,
  onMove,
  onAct,
}: {
  name: string;
  rect: scene.Rect;
  locked: boolean;
  onMove: (dx: number, dy: number) => void;
  onAct: (what: ItemAct) => void;
}) {
  const moves: Record<string, [number, number]> = {
    left: [-STEP, 0],
    right: [STEP, 0],
    up: [0, -STEP],
    down: [0, STEP],
  };
  const act = (e: AccessibilityActionEvent) => {
    const what = e.nativeEvent.actionName;
    const by = moves[what];
    if (by) onMove(...by);
    else onAct(what as ItemAct);
  };
  return (
    <View
      accessible
      accessibilityLabel={W.selected(name)}
      accessibilityState={{ selected: true }}
      accessibilityActions={[
        ...(locked
          ? []
          : [
              { name: 'left', label: W.moveLeft },
              { name: 'right', label: W.moveRight },
              { name: 'up', label: W.moveUp },
              { name: 'down', label: W.moveDown },
            ]),
        { name: 'forward', label: W.arrangeSheet.forward },
        { name: 'backward', label: W.arrangeSheet.backward },
        { name: 'arrange', label: W.arrange },
        ...(locked ? [] : [{ name: 'delete', label: W.remove }]),
      ]}
      onAccessibilityAction={act}
      testID="canvas-chosen"
      style={[styles.chosen, { left: rect.x, top: rect.y, width: rect.w, height: rect.h }]}
    />
  );
}

/**
 * FR: "Your page is empty. Tap Add to start." The page behind stays in use. MB-08: while Tatva AI
 * suggestions are on, they are offered here too.
 */
export function EmptyPage({ onSuggest }: { onSuggest?: () => void }) {
  return (
    <View
      style={styles.empty}
      pointerEvents={onSuggest ? 'box-none' : 'none'}
      testID="moodboard-empty"
    >
      <Text variant="title3" accessibilityRole="header" style={styles.emptyText}>
        {W.emptyTitle}
      </Text>
      <Text tone="secondary" style={styles.emptyText}>
        {W.emptyBody}
      </Text>
      {onSuggest ? <SuggestHere onPress={onSuggest} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  across: { borderLeftWidth: 1, borderRightWidth: 1, borderColor: color.borderSelected },
  down: { borderTopWidth: 1, borderBottomWidth: 1, borderColor: color.borderSelected },
  lineAcross: { width: '100%', height: 1, backgroundColor: color.borderSelected },
  lineDown: { width: 1, height: '100%', backgroundColor: color.borderSelected },
  badge: {
    position: 'absolute',
    paddingHorizontal: space[12],
    paddingVertical: space[4],
    borderRadius: radius.float,
    backgroundColor: color.surfaceInverse,
  },
  chosen: { position: 'absolute' },
  empty: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '40%',
    gap: space[8],
    paddingHorizontal: space[24],
    alignItems: 'center',
  },
  // Full width: hugging its text, Android measured the title a hair short and cut off "empty".
  emptyText: { alignSelf: 'stretch', textAlign: 'center' },
});
