import { Icon } from '@tatva/icons/native';
import type { IconName } from '@tatva/icons';
import { memo, type RefObject, useEffect, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { HANDLE_TARGET } from '@/lib/editor/gestures';
import { useSteady } from '@/lib/use-steady';
import { color, radius, space, typography } from '@/theme';
import { Button } from '../Button';
import { Text } from '../Text';
import { SuggestHere } from './board/SuggestHere';
import { CanvasSheet } from './CanvasSheet';
import { POLISH_WORDS } from './phone-polish-copy';

/**
 * SMC-15 (S-10, ref-3 order): the polished chrome of the phone and tablet canvas. Chrome only: no
 * tool, gesture, save path or scene change. Drawn while `features.smc_canvas_polish` is on.
 */

/** A tool in the bar: larger than the smallest target, with its name written under it. */
export const TOOL_TARGET = 56;
/** A button of the small toolbar that floats by the selection. */
export const MINI_TARGET = 48;

export interface Tool {
  label: string;
  icon: IconName;
  onPress: () => void;
  on?: boolean;
  disabled?: boolean;
}

/** The named tools: a row along the bottom of a phone, a rail down the left of a tablet. */
export function ToolBar({ tools, rail = false }: { tools: Tool[]; rail?: boolean }) {
  return (
    <View
      style={rail ? styles.rail : styles.row}
      accessibilityLabel={POLISH_WORDS.tools}
      testID="canvas-tools"
    >
      {tools.map((t) => (
        <ToolButton key={t.label} tool={t} rail={rail} />
      ))}
    </View>
  );
}

function ToolButton({ tool, rail }: { tool: Tool; rail: boolean }) {
  const press = useSteady(tool.onPress);
  return (
    <ToolFace
      label={tool.label}
      icon={tool.icon}
      on={!!tool.on}
      disabled={!!tool.disabled}
      rail={rail}
      onPress={press}
    />
  );
}

type FaceProps = Required<Tool> & { rail: boolean };

/** MB-04 AC-2: every change to the board draws the editor; its tools only when they look different. */
const ToolFace = memo(function ToolShown({ label, icon, on, disabled, rail, onPress }: FaceProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.tool, !rail && styles.share, on && styles.on, disabled && styles.dim]}
    >
      <Icon name={icon} size={20} color={color.textPrimary} />
      <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={1.3}>
        {label}
      </Text>
    </Pressable>
  );
});

/**
 * Where the small toolbar stands: above the selection and its rotate handle, below it when there is
 * no room above, and always whole inside the canvas.
 */
export function miniBarAt(
  sel: { x: number; y: number; w: number; h: number },
  area: { w: number; h: number },
  buttons: number,
): { left: number; top: number; width: number } {
  const width = buttons * MINI_TARGET;
  const gap = space[8];
  const above = sel.y - HANDLE_TARGET * 1.2 - gap - MINI_TARGET;
  const below = sel.y + sel.h + HANDLE_TARGET / 2 + gap;
  const inside = (v: number, max: number) => Math.min(Math.max(v, gap), Math.max(gap, max - gap));
  return {
    left: inside(sel.x + sel.w / 2 - width / 2, area.w - width),
    top: inside(above >= gap ? above : below, area.h - MINI_TARGET),
    width,
  };
}

/** The small toolbar by the selection: the two commonest actions and everything else under More. */
export function MiniBar({
  at,
  tools,
  placeRef,
}: {
  at: { left: number; top: number; width: number };
  tools: Tool[];
  /** Told where the bar is while it shows, so the page can leave a touch on it alone. */
  placeRef?: RefObject<{ left: number; top: number; width: number } | null>;
}) {
  const { left, top, width } = at;
  useEffect(() => {
    if (!placeRef) return;
    placeRef.current = { left, top, width };
    return () => {
      placeRef.current = null;
    };
  }, [placeRef, left, top, width]);
  return (
    <View
      style={[styles.mini, at]}
      accessibilityLabel="Selection"
      testID="canvas-mini"
      // Only the buttons take a touch, never the canvas around them.
      pointerEvents="box-none"
    >
      {tools.map((t) => (
        <MiniButton key={t.label} tool={t} />
      ))}
    </View>
  );
}

function MiniButton({ tool }: { tool: Tool }) {
  const press = useSteady(tool.onPress);
  return <MiniFace label={tool.label} icon={tool.icon} onPress={press} />;
}

const MiniFace = memo(function MiniShown({
  label,
  icon,
  onPress,
}: Pick<Tool, 'label' | 'icon' | 'onPress'>) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={styles.miniBtn}
    >
      <Icon name={icon} size={20} color={color.textPrimary} />
    </Pressable>
  );
});

/** An empty canvas offers its first step. The space around the buttons stays the canvas's. */
export function FirstSteps({
  onPhoto,
  onText,
  onSuggest,
}: {
  onPhoto?: () => void;
  onText: () => void;
  /** MB-08: undefined while Tatva AI suggestions are off. */
  onSuggest?: () => void;
}) {
  return (
    <View style={styles.first} pointerEvents="box-none" testID="canvas-first">
      <Text variant="title3" accessibilityRole="header">
        {POLISH_WORDS.emptyTitle}
      </Text>
      <Text tone="secondary" style={styles.centre}>
        {POLISH_WORDS.emptyBody}
      </Text>
      <View style={styles.firstRow}>
        {onPhoto ? (
          <Button
            variant="secondary"
            fullWidth={false}
            label={POLISH_WORDS.addPhoto}
            onPress={onPhoto}
          />
        ) : null}
        <Button
          variant="secondary"
          fullWidth={false}
          label={POLISH_WORDS.addText}
          onPress={onText}
        />
      </View>
      {onSuggest ? <SuggestHere onPress={onSuggest} /> : null}
    </View>
  );
}

/** The words of a text or a note. They are kept however the sheet closes, as on the web. */
export function WordsSheet({
  text,
  max,
  onClose,
}: {
  text: string;
  /** As many as the server takes: 5,000 for a text, 2,000 for a note. */
  max: number;
  onClose: (next: string) => void;
}) {
  const [value, setValue] = useState(text);
  return (
    <CanvasSheet visible onClose={() => onClose(value)} title={POLISH_WORDS.words}>
      <TextInput
        accessibilityLabel={POLISH_WORDS.wordsField}
        value={value}
        onChangeText={setValue}
        maxLength={max}
        multiline
        autoFocus
        selectTextOnFocus
        style={styles.words}
      />
      <Button label={POLISH_WORDS.done} onPress={() => onClose(value)} />
    </CanvasSheet>
  );
}

/** The move and resize a finger does, as buttons, for anyone who cannot drag. It stays open. */
export function MoveSheet({
  visible,
  onClose,
  onMove,
  onScale,
}: {
  visible: boolean;
  onClose: () => void;
  onMove: (dx: number, dy: number) => void;
  onScale: (by: number) => void;
}) {
  const w = POLISH_WORDS;
  const rows: [string, () => void][] = [
    [w.up, () => onMove(0, -20)],
    [w.down, () => onMove(0, 20)],
    [w.left, () => onMove(-20, 0)],
    [w.right, () => onMove(20, 0)],
    [w.larger, () => onScale(1.1)],
    [w.smaller, () => onScale(1 / 1.1)],
  ];
  return (
    <CanvasSheet visible={visible} onClose={onClose} title={w.moveResize}>
      <View style={styles.moves}>
        {rows.map(([label, onPress]) => (
          <View key={label} style={styles.move}>
            <Button variant="secondary" label={label} onPress={onPress} />
          </View>
        ))}
      </View>
    </CanvasSheet>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    paddingHorizontal: space[4],
    paddingVertical: space[4],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: color.borderSubtle,
  },
  rail: {
    width: 80,
    padding: space[4],
    gap: space[4],
    borderRightWidth: StyleSheet.hairlineWidth,
    borderColor: color.borderSubtle,
  },
  tool: {
    minWidth: TOOL_TARGET,
    minHeight: TOOL_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[2],
    borderRadius: radius.float,
  },
  share: { flex: 1 },
  on: { backgroundColor: color.surfaceSelected },
  dim: { opacity: 0.4 },
  mini: {
    position: 'absolute',
    flexDirection: 'row',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.borderSubtle,
    borderRadius: radius.float,
    backgroundColor: color.surfaceRaised,
  },
  miniBtn: {
    width: MINI_TARGET,
    height: MINI_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  first: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '35%',
    alignItems: 'center',
    gap: space[8],
    paddingHorizontal: space[24],
  },
  centre: { textAlign: 'center' },
  firstRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space[8] },
  words: {
    ...typography.body,
    minHeight: 96,
    padding: space[12],
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.borderSubtle,
    borderRadius: radius.control,
    color: color.textPrimary,
    textAlignVertical: 'top',
  },
  moves: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  move: { flexBasis: '47%', flexGrow: 1 },
});
