import type { scene } from '@tatva/core';
import { Icon } from '@tatva/icons/native';
import type { IconName } from '@tatva/icons';
import { memo, useMemo, useState } from 'react';
import { Animated, Pressable, StyleSheet, View, type AccessibilityActionEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { canvasColour } from '@/lib/canvas/palette';
import { dropOps, stackOps } from '@/lib/canvas/arrange';
import { layerRows, placesMoved, type LayerRow } from '@/lib/canvas/layer-rows';
import { color, radius, size, space } from '@/theme';
import { Text } from '../Text';
import { CanvasImage } from './CanvasImage';
import { CanvasSheet } from './CanvasSheet';
import { MINI_TARGET } from './CanvasChrome';
import { EDITOR_WORDS as W } from './ergonomics-copy';

const L = W.layerList;
/** Every row is this tall, so a drag in points is a number of rows. */
export const ROW = 64;
/** A swipe past this deletes; a shorter one springs back. */
const SWIPE = 96;

const ICON: Record<scene.ElementType, IconName> = {
  image: 'image',
  product: 'furniture-seating',
  text: 'text',
  sticky: 'sticky',
  shape: 'shape',
  line: 'connector',
  frame: 'frame',
  group: 'group',
  swatch: 'palette',
  plan_snapshot: 'plan-view',
  video: 'present',
};

/**
 * MB-04 FR-4: every item, top first, with its picture, name, eye and lock. A tap finds it on the
 * page; the handle drags it through the pile; a swipe to the left deletes it (the toast undoes it).
 * All of it is in the row's own actions too, for TalkBack and VoiceOver.
 */
export function LayerList({
  visible,
  onClose,
  docId,
  sc,
  files,
  removed,
  canEdit,
  selected,
  onSelect,
  onDelete,
  onLocked,
  apply,
}: {
  visible: boolean;
  onClose: () => void;
  docId: string;
  sc: scene.Scene;
  files: ReadonlyMap<string, string | null>;
  /** Items whose saved idea is gone; the picture itself stays (MB-03 FR-8). */
  removed?: ReadonlySet<string>;
  canEdit: boolean;
  selected: readonly string[];
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  /** Someone tried to delete a locked item. */
  onLocked: () => void;
  apply: (ops: scene.SceneOp[]) => void;
}) {
  const rows = useMemo(() => (visible ? layerRows(sc) : []), [visible, sc]);
  const [scrollable, setScrollable] = useState(true);
  return (
    <CanvasSheet visible={visible} onClose={onClose} title={W.layers} scrollable={scrollable}>
      <Text variant="caption" tone="secondary">
        {rows.length ? L.hint : L.empty}
      </Text>
      <View accessibilityRole="list">
        {rows.map((r) => (
          <Row
            key={r.id}
            row={r}
            docId={docId}
            fileId={files.get(r.id) ?? fileOf(sc.get(r.id))}
            hex={hexOf(sc.get(r.id))}
            gone={!!removed?.has(r.id)}
            on={selected.includes(r.id)}
            canEdit={canEdit}
            onSelect={onSelect}
            onDelete={(id) => (r.locked ? onLocked() : onDelete(id))}
            onHold={(held) => setScrollable(!held)}
            onDrop={(id, by) => apply(dropOps(sc, id, placesMoved(rows, id, by)))}
            onStack={(id, to) => apply(stackOps(sc, [id], to))}
            onField={(id, fields) => apply([{ op: 'update', id, fields }])}
          />
        ))}
      </View>
    </CanvasSheet>
  );
}

const fileOf = (e: scene.SceneElement | undefined) =>
  typeof e?.props.file_id === 'string' ? e.props.file_id : null;
const hexOf = (e: scene.SceneElement | undefined): string | null => {
  if (e?.type === 'swatch') return typeof e.props.hex === 'string' ? e.props.hex : null;
  if (e?.type === 'sticky') return canvasColour(e.props.colour ?? 'sand', 'sand');
  return null;
};

interface RowProps {
  row: LayerRow;
  docId: string;
  fileId: string | null;
  hex: string | null;
  gone: boolean;
  on: boolean;
  canEdit: boolean;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onHold: (held: boolean) => void;
  onDrop: (id: string, by: number) => void;
  onStack: (id: string, to: 'front' | 'back') => void;
  onField: (id: string, fields: { locked?: boolean; hidden?: boolean }) => void;
}

const same = (a: RowProps, b: RowProps) =>
  a.fileId === b.fileId &&
  a.hex === b.hex &&
  a.gone === b.gone &&
  a.on === b.on &&
  a.canEdit === b.canEdit &&
  a.onDrop === b.onDrop &&
  JSON.stringify(a.row) === JSON.stringify(b.row);

const Row = memo(function Row({
  row: r,
  docId,
  fileId,
  hex,
  gone,
  on,
  canEdit,
  onSelect,
  onDelete,
  onHold,
  onDrop,
  onStack,
  onField,
}: RowProps) {
  const [lift] = useState(() => new Animated.Value(0));
  const [slide] = useState(() => new Animated.Value(0));
  const [held, setHeld] = useState(false);
  const back = (v: Animated.Value) =>
    Animated.timing(v, { toValue: 0, duration: 120, useNativeDriver: true }).start();
  const reorder = Gesture.Pan()
    .runOnJS(true)
    .withTestId(`layer-drag-${r.id}`)
    .minDistance(2)
    .onStart(() => {
      setHeld(true);
      onHold(true);
    })
    .onUpdate((e) => lift.setValue(e.translationY))
    .onEnd((e) => {
      const by = Math.round(e.translationY / ROW);
      if (by) onDrop(r.id, by);
    })
    .onFinalize(() => {
      setHeld(false);
      onHold(false);
      lift.setValue(0);
    });
  const swipe = Gesture.Pan()
    .runOnJS(true)
    .withTestId(`layer-swipe-${r.id}`)
    .enabled(canEdit)
    .activeOffsetX(-16)
    .failOffsetY([-12, 12])
    .onUpdate((e) => slide.setValue(Math.min(0, e.translationX)))
    .onEnd((e) => {
      if (e.translationX < -SWIPE) onDelete(r.id);
    })
    .onFinalize(() => back(slide));
  const actions = canEdit
    ? [
        ...(r.canUp ? [{ name: 'up', label: L.up }] : []),
        ...(r.canDown ? [{ name: 'down', label: L.down }] : []),
        ...(r.canUp ? [{ name: 'front', label: L.front }] : []),
        ...(r.canDown ? [{ name: 'back', label: L.back }] : []),
        { name: 'delete', label: W.remove },
      ]
    : [];
  const act = (e: AccessibilityActionEvent) => {
    const what = e.nativeEvent.actionName;
    if (what === 'up') onDrop(r.id, -1);
    else if (what === 'down') onDrop(r.id, 1);
    else if (what === 'front' || what === 'back') onStack(r.id, what);
    else if (what === 'delete') onDelete(r.id);
  };
  const line = gone ? L.sourceGone : r.from ? L.from(r.from) : r.name === r.kind ? null : r.kind;
  const said = [
    r.name,
    r.name === r.kind ? null : r.kind,
    r.ai ? 'made with Tatva AI' : null,
    r.from ? L.from(r.from) : null,
    gone ? L.sourceGone : null,
    r.locked ? L.isLocked : null,
    r.hidden ? L.isHidden : null,
  ];
  return (
    <View style={styles.slot} testID={`layer-${r.id}`}>
      <View style={styles.under} importantForAccessibility="no-hide-descendants">
        <Icon name="delete" size={size.iconMd} color={color.dangerText} />
        <Text variant="label" tone="danger">
          {W.remove}
        </Text>
      </View>
      <GestureDetector gesture={swipe}>
        <Animated.View
          style={[
            styles.row,
            { paddingLeft: Math.min(r.depth, 2) * space[16] },
            on && styles.on,
            held && styles.held,
            { transform: [{ translateY: lift }, { translateX: slide }] },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={said.filter(Boolean).join(', ')}
            accessibilityHint={L.choose}
            accessibilityState={{ selected: on }}
            accessibilityActions={actions}
            onAccessibilityAction={act}
            onPress={() => onSelect(r.id)}
            style={styles.main}
          >
            <View style={[styles.thumb, r.hidden && styles.dim]}>
              {fileId ? (
                <CanvasImage docId={docId} fileId={fileId} onScreen={false} label="" />
              ) : hex ? (
                // The item's own colour, not a theme colour.
                <View style={[StyleSheet.absoluteFill, { backgroundColor: hex }]} />
              ) : (
                <Icon name={ICON[r.type]} size={size.iconMd} color={color.textSecondary} />
              )}
            </View>
            <View style={styles.words}>
              <Text variant="label" numberOfLines={1} tone={r.hidden ? 'tertiary' : 'primary'}>
                {r.name}
              </Text>
              {line ? (
                <Text variant="caption" tone="secondary" numberOfLines={1}>
                  {line}
                </Text>
              ) : null}
            </View>
          </Pressable>
          {canEdit ? (
            <>
              <RowButton
                icon={r.ownHidden ? 'hide' : 'show'}
                quiet={!r.ownHidden}
                label={r.ownHidden ? L.show(r.name) : L.hide(r.name)}
                onPress={() => onField(r.id, { hidden: !r.ownHidden })}
              />
              <RowButton
                icon={r.locked ? 'locked' : 'unlocked'}
                quiet={!r.locked}
                label={r.locked ? L.unlock(r.name) : L.lock(r.name)}
                onPress={() => onField(r.id, { locked: !r.locked })}
              />
              <GestureDetector gesture={reorder}>
                {/* The row's actions do the same for a screen reader. */}
                <View
                  collapsable={false}
                  style={styles.button}
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                >
                  <Icon name="menu" size={size.iconMd} color={color.textSecondary} />
                </View>
              </GestureDetector>
            </>
          ) : null}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}, same);

function RowButton({
  icon,
  label,
  quiet,
  onPress,
}: {
  icon: IconName;
  label: string;
  quiet: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={styles.button}
    >
      <Icon name={icon} size={size.iconMd} color={quiet ? color.textTertiary : color.textPrimary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  slot: { height: ROW },
  under: {
    ...StyleSheet.absoluteFill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: space[8],
    paddingRight: space[16],
    backgroundColor: color.dangerBg,
  },
  row: {
    height: ROW,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: color.surfaceRaised,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: color.borderSubtle,
  },
  on: { backgroundColor: color.surfaceSelected },
  held: { zIndex: 1, borderWidth: 1, borderColor: color.borderSelected },
  main: {
    flex: 1,
    minWidth: 0,
    minHeight: MINI_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
  },
  thumb: {
    width: space[40],
    height: space[40],
    borderRadius: radius.field,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.bgSunken,
  },
  dim: { opacity: 0.4 },
  words: { flex: 1, minWidth: 0 },
  button: {
    width: MINI_TARGET,
    height: MINI_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
