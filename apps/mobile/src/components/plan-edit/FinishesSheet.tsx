import type { PlanRoom, PlanScene } from '@tatva/contracts';
import type { PlanCommand } from '@tatva/design';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Tabs } from '@/components/Display';
import { BottomSheet } from '@/components/Overlays';
import { Skeleton } from '@/components/States';
import { Text } from '@/components/Text';
import { useLoad } from '@/lib/design';
import { finishOptions, readFinishes, roomFinishCommands } from '@/lib/plan-edit';
import { color, radius, size, space } from '@/theme';
import { PLAN_EDIT } from './copy';

type Surface = 'floor' | 'wall';

/**
 * Design parity P4.1 / P2.13 (066): the Finishes panel for one room. The options are the finishes
 * the plan engine accepts for the surface (`simpleFinishes`, the web's Simple list), named from
 * `GET /catalogue/finishes`. "Apply to this room" and "Apply to all rooms" are the web's DS-033
 * commands (`update_room` with `finishes`), one undo step each; nothing is saved until Save.
 * The swatch colour is catalogue data (a demo colour), never a theme colour; there is no price.
 * The reference's Products tab is `ReplaceSheet` (P2.13), opened per piece from the room's
 * furniture list behind `plan_app_furniture`: a piece belongs to one room, so it is its own sheet
 * rather than a tab of this room-wide one. It uses the engine's own replace (BF-091 `tool-ops.ts`:
 * `remove_furniture` then `add_furniture`), since there is no single replace command.
 */
export function FinishesSheet({
  scene,
  room,
  levelId,
  onClose,
  onApply,
}: {
  scene: PlanScene;
  room: PlanRoom;
  levelId: string;
  onClose: () => void;
  onApply: (cmds: PlanCommand[]) => void;
}) {
  const list = useLoad(readFinishes, 'catalogue-finishes');
  const [surface, setSurface] = useState<Surface>('floor');
  const [picked, setPicked] = useState<string | null>(null);
  const current = room.finishes?.[surface] ?? scene.style[surface];
  const options = list.data ? finishOptions(surface, list.data) : [];
  const onLevel = scene.rooms.filter((r) => r.level_id === levelId).length;
  const chosen = picked && options.some((o) => o.id === picked) ? picked : null;

  return (
    <BottomSheet
      visible
      onClose={onClose}
      title={PLAN_EDIT.finishesTitle(room.name)}
      footer={
        <View style={styles.footer}>
          <Button
            label={PLAN_EDIT.applyRoom}
            disabled={!chosen}
            reason={chosen ? undefined : PLAN_EDIT.pickFinish}
            onPress={() =>
              chosen && onApply(roomFinishCommands(scene, surface, chosen, { roomId: room.id }))
            }
            testID="finish-apply-room"
          />
          {onLevel > 1 ? (
            <Button
              label={PLAN_EDIT.applyAll(onLevel)}
              variant="tertiary"
              disabled={!chosen}
              onPress={() =>
                chosen && onApply(roomFinishCommands(scene, surface, chosen, { levelId }))
              }
              testID="finish-apply-all"
            />
          ) : null}
        </View>
      }
    >
      <View style={styles.body} testID="finishes-sheet">
        <Tabs
          tabs={[
            { key: 'floor' as const, label: PLAN_EDIT.floor },
            { key: 'wall' as const, label: PLAN_EDIT.wall },
          ]}
          value={surface}
          onChange={(s) => {
            setSurface(s);
            setPicked(null);
          }}
        />
        {!list.data ? (
          <Skeleton preset="row" />
        ) : (
          <View accessibilityRole="radiogroup">
            {options.map((f) => {
              const on = chosen === f.id;
              return (
                <Pressable
                  key={f.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={
                    f.id === current ? `${f.label}, ${PLAN_EDIT.current}` : f.label
                  }
                  onPress={() => setPicked(f.id)}
                  style={[styles.option, on && styles.optionOn]}
                  testID={`finish-${f.id}`}
                >
                  <View style={[styles.swatch, { backgroundColor: f.hex }]} />
                  <Text variant="body" style={styles.flex}>
                    {f.label}
                  </Text>
                  {f.id === current ? (
                    <Text variant="caption" tone="secondary">
                      {PLAN_EDIT.current}
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        )}
        <Text variant="caption" tone="tertiary">
          {PLAN_EDIT.demoSwatch}
        </Text>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[12] },
  footer: { gap: space[8] },
  flex: { flex: 1 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    minHeight: size.target,
    paddingVertical: space[8],
    paddingHorizontal: space[12],
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
  optionOn: {
    backgroundColor: color.surfaceSelected,
    borderLeftWidth: size.indicator,
    borderLeftColor: color.actionPrimary,
  },
  swatch: {
    width: space[32],
    height: space[32],
    borderRadius: radius.xs,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
});
