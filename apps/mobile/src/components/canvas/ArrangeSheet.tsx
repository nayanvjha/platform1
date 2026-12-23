import { type scene } from '@tatva/core';
import { Icon } from '@tatva/icons/native';
import type { IconName } from '@tatva/icons';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import {
  boxOps,
  canLineUp,
  canSpread,
  lineUpOps,
  spreadOps,
  stackOps,
  type BoxField,
  type Stack,
} from '@/lib/canvas/arrange';
import { color, radius, size, space } from '@/theme';
import { Button } from '../Button';
import { Switch } from '../Choice';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { CanvasSheet } from './CanvasSheet';
import { MINI_TARGET } from './CanvasChrome';
import { EDITOR_WORDS as W } from './ergonomics-copy';

const A = W.arrangeSheet;

/** MB-04 FR-3, FR-5: order, lining up, even spacing and exact numbers. Each press is one undo step. */
export function ArrangeSheet({
  visible,
  onClose,
  sc,
  selected,
  snap,
  onSnap,
  onDuplicate,
  onLock,
  apply,
}: {
  visible: boolean;
  onClose: () => void;
  sc: scene.Scene;
  selected: readonly string[];
  snap: boolean;
  onSnap: (on: boolean) => void;
  onDuplicate: () => void;
  onLock: () => void;
  apply: (ops: scene.SceneOp[]) => void;
}) {
  const one = selected.length === 1 ? sc.get(selected[0]!) : undefined;
  const allLocked = selected.length > 0 && selected.every((id) => sc.get(id)?.locked);
  const send = (ops: scene.SceneOp[]) => {
    if (ops.length) apply(ops);
  };
  const order: [string, IconName, Stack][] = [
    [A.forward, 'arrow-up', 'forward'],
    [A.backward, 'arrow-down', 'backward'],
    [A.front, 'chevron-up', 'front'],
    [A.back, 'chevron-down', 'back'],
  ];
  const lines: [string, IconName, scene.Align][] = [
    [A.left, 'align-start-horizontal', 'left'],
    [A.centre, 'align-centre-horizontal', 'centre'],
    [A.right, 'align-end-horizontal', 'right'],
    [A.top, 'align-start-vertical', 'top'],
    [A.middle, 'align-centre-vertical', 'middle'],
    [A.bottom, 'align-end-vertical', 'bottom'],
  ];
  const lineUp = canLineUp(sc, selected);
  const spread = canSpread(sc, selected);
  return (
    <CanvasSheet visible={visible} onClose={onClose} title={A.title}>
      {selected.length ? (
        <>
          <Group title={A.order}>
            {order.map(([label, icon, to]) => {
              const ops = stackOps(sc, selected, to);
              return (
                <Choice
                  key={to}
                  label={label}
                  icon={icon}
                  disabled={!ops.length}
                  onPress={() => send(ops)}
                />
              );
            })}
            <Choice label={W.duplicate} icon="duplicate" onPress={onDuplicate} />
            <Choice
              label={allLocked ? W.unlock : W.lock}
              icon={allLocked ? 'unlocked' : 'locked'}
              onPress={onLock}
            />
          </Group>
          <Group
            title={one ? A.alignPage : A.align}
            why={lineUp ? undefined : allLocked ? W.locked : A.alignNone}
          >
            {lines.map(([label, icon, how]) => (
              <Choice
                key={how}
                label={label}
                icon={icon}
                disabled={!lineUp}
                onPress={() => send(lineUpOps(sc, selected, how))}
              />
            ))}
          </Group>
          <Group title={A.distribute} why={spread ? undefined : A.distributeNone}>
            {(['x', 'y'] as const).map((axis) => (
              <Choice
                key={axis}
                label={axis === 'x' ? A.across : A.down}
                icon={axis === 'x' ? 'align-centre-horizontal' : 'align-centre-vertical'}
                disabled={!spread}
                onPress={() => send(spreadOps(sc, selected, axis))}
              />
            ))}
          </Group>
          {one ? (
            one.locked ? (
              <Text variant="small" tone="secondary">
                {W.locked}
              </Text>
            ) : (
              // Moved by a finger while the panel is open: the fields show the new numbers.
              <Numbers
                key={[one.id, one.x, one.y, one.w, one.h, one.rotation].join()}
                el={one}
                onDone={(ops) => {
                  send(ops);
                  onClose();
                }}
              />
            )
          ) : null}
        </>
      ) : (
        <Text variant="body" tone="secondary">
          {A.none}
        </Text>
      )}
      <Switch label={A.snap} value={snap} onChange={onSnap} />
      <Text variant="caption" tone="secondary">
        {A.snapHint}
      </Text>
    </CanvasSheet>
  );
}

function Numbers({
  el,
  onDone,
}: {
  el: scene.SceneElement;
  onDone: (ops: scene.SceneOp[]) => void;
}) {
  const [typed, setTyped] = useState<Record<BoxField, string>>({
    x: String(Math.round(el.x)),
    y: String(Math.round(el.y)),
    w: String(Math.round(el.w)),
    h: String(Math.round(el.h)),
    rotation: String(Math.round(el.rotation)),
  });
  const [wrong, setWrong] = useState(false);
  const fields: [BoxField, string][] = [
    ['x', A.x],
    ['y', A.y],
    ['w', A.w],
    ['h', A.h],
    ['rotation', A.rotation],
  ];
  return (
    <View style={styles.group}>
      <Text variant="label" accessibilityRole="header">
        {A.size}
      </Text>
      <Text variant="caption" tone="secondary">
        {A.sizeHint}
      </Text>
      <View style={styles.fields}>
        {fields.map(([k, label]) => (
          <View key={k} style={styles.field}>
            <TextField
              label={label}
              value={typed[k]}
              onChangeText={(text) => {
                setWrong(false);
                setTyped((t) => ({ ...t, [k]: text }));
              }}
              keyboardType="numbers-and-punctuation"
              selectTextOnFocus
              testID={`arrange-${k}`}
            />
          </View>
        ))}
      </View>
      {wrong ? (
        <Text variant="small" tone="danger" accessibilityLiveRegion="polite">
          {A.wrong}
        </Text>
      ) : null}
      <Button
        label={A.done}
        testID="arrange-done"
        onPress={() => {
          const ops = boxOps(el, typed);
          if (ops) onDone(ops);
          else setWrong(true);
        }}
      />
    </View>
  );
}

function Group({
  title,
  why,
  children,
}: {
  title: string;
  /** Why the choices below cannot be used now. */
  why?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.group}>
      <Text variant="label" accessibilityRole="header">
        {title}
      </Text>
      {why ? (
        <Text variant="caption" tone="secondary">
          {why}
        </Text>
      ) : null}
      <View style={styles.choices}>{children}</View>
    </View>
  );
}

function Choice({
  label,
  icon,
  disabled = false,
  onPress,
}: {
  label: string;
  icon: IconName;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.choice, pressed && styles.pressed]}
    >
      <Icon
        name={icon}
        size={size.iconMd}
        color={disabled ? color.textDisabled : color.textPrimary}
      />
      <Text variant="small" style={disabled ? styles.off : undefined}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  group: { gap: space[8] },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  choice: {
    minHeight: MINI_TARGET,
    flexGrow: 1,
    flexBasis: '30%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[8],
    paddingHorizontal: space[12],
    paddingVertical: space[8],
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    borderRadius: radius.control,
  },
  pressed: { backgroundColor: color.surfaceSelected },
  off: { color: color.textDisabled },
  fields: { flexDirection: 'row', flexWrap: 'wrap', gap: space[12] },
  field: { flexGrow: 1, flexBasis: '30%' },
});
