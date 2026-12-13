import type { PlanFurniture, PlanScene } from '@tatva/contracts';
import {
  CATALOGUE_SIZE_NOTE,
  FURNITURE_BADGES,
  GENERIC_BADGE,
  GENERIC_ESTIMATE_LABEL,
  type CatalogueFurnitureEntry,
  type PlanCommand,
  type SimpleUnits,
} from '@tatva/design';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Switch } from '@/components/Choice';
import { BottomSheet } from '@/components/Overlays';
import { SearchField } from '@/components/SearchField';
import { Banner, Skeleton } from '@/components/States';
import { Text } from '@/components/Text';
import {
  optionSize,
  readCatalogueFurniture,
  replaceCommands,
  replaceFit,
  replaceOptions,
  type ReplaceOption,
} from '@/lib/plan-furniture';
import { stepText } from '@/lib/plan-edit';
import { color, size, space } from '@/theme';
import { PLAN_EDIT } from './copy';

/**
 * Design parity P2.13 (066): Replace one piece of furniture, on the phone. The choices are the
 * generic pieces of the same kind and, while the catalogue is on, the verified products of that
 * kind from `GET /catalogue/products` (no price, D-BF-0920). "Fits here" keeps only what the plan
 * engine can stand near the old piece (`placeFurniture`, the old piece left out); "Check fit" says
 * the engine's answer for the chosen one in words. "Apply to this room" hands the engine's own
 * replace batch (`remove_furniture`, `add_furniture`, same id) to the editor, one undo step;
 * nothing is saved until Save.
 *
 * Not offered, and why: the reference's "Category: All" (a replace keeps the kind, as the engine's
 * own replace does), "Apply to all rooms" (a piece stands in one room, so it has no meaning), a
 * "3D model" chip and an "as of" date (no field in the catalogue answer), and the picture (the
 * catalogue answer carries no image).
 */
export function ReplaceSheet({
  scene,
  piece,
  roomId,
  roomName,
  units,
  catalogueOn,
  onClose,
  onApply,
}: {
  scene: PlanScene;
  piece: PlanFurniture;
  roomId: string;
  roomName: string;
  units: SimpleUnits;
  catalogueOn: boolean;
  onClose: () => void;
  onApply: (cmds: PlanCommand[], label: string) => void;
}) {
  const [catalogue, setCatalogue] = useState<CatalogueFurnitureEntry[] | null>(
    catalogueOn ? null : [],
  );
  const [catalogueFailed, setCatalogueFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [fitsOnly, setFitsOnly] = useState(true);
  const [picked, setPicked] = useState<string | null>(null);
  const [checked, setChecked] = useState<string | null>(null);

  useEffect(() => {
    if (!catalogueOn) return;
    let live = true;
    readCatalogueFurniture(piece.category).then(
      (list) => live && setCatalogue(list),
      () => {
        if (!live) return;
        setCatalogueFailed(true);
        setCatalogue([]);
      },
    );
    return () => {
      live = false;
    };
  }, [catalogueOn, piece.category]);

  const all = useMemo(
    () => (catalogue ? replaceOptions(piece, catalogue, query) : []),
    [catalogue, piece, query],
  );
  const fit = useMemo(() => {
    const m = new Map<string, ReturnType<typeof replaceFit>>();
    for (const o of all) m.set(o.key, replaceFit(scene, piece, roomId, o));
    return m;
  }, [all, scene, piece, roomId]);
  const shown = fitsOnly ? all.filter((o) => fit.get(o.key)?.ok) : all;
  const chosen = shown.find((o) => o.key === picked) ?? null;
  const chosenFit = chosen ? fit.get(chosen.key) : undefined;
  const t = (mm: number) => stepText(mm, units);

  const apply = () => {
    if (!chosen || !chosenFit?.ok) return;
    onApply(replaceCommands(piece, roomId, chosen, chosenFit), chosen.label);
  };

  return (
    <BottomSheet
      visible
      onClose={onClose}
      title={PLAN_EDIT.replaceTitle(piece.item.label)}
      footer={
        <View style={styles.footer}>
          <Button
            label={PLAN_EDIT.replaceApply}
            disabled={!chosen || !chosenFit?.ok}
            reason={!chosen ? PLAN_EDIT.pickPiece : undefined}
            onPress={apply}
            testID="replace-apply"
          />
          <Button
            label={PLAN_EDIT.checkFit}
            variant="secondary"
            disabled={!chosen}
            onPress={() => chosen && setChecked(chosen.key)}
            testID="replace-check"
          />
          {chosen && checked === chosen.key && chosenFit ? (
            <Text
              variant="small"
              tone={chosenFit.ok ? 'secondary' : 'danger'}
              accessibilityLiveRegion="polite"
              testID="replace-fit"
            >
              {chosenFit.ok ? PLAN_EDIT.fitsLine(roomName) : chosenFit.message}
            </Text>
          ) : null}
        </View>
      }
    >
      <View style={styles.body} testID="replace-sheet">
        <Text variant="small" tone="secondary">
          {roomName}
        </Text>
        <SearchField
          label={PLAN_EDIT.searchLibrary}
          placeholder={PLAN_EDIT.searchPlaceholder}
          value={query}
          onChangeText={setQuery}
        />
        <Switch label={PLAN_EDIT.fitsHere} value={fitsOnly} onChange={setFitsOnly} />
        {catalogueFailed ? <Banner tone="neutral" title={PLAN_EDIT.catalogueFailed} /> : null}
        {!catalogue ? (
          <Skeleton preset="row" />
        ) : shown.length === 0 ? (
          <Text variant="body" tone="secondary" testID="replace-empty">
            {fitsOnly && all.length > 0 ? PLAN_EDIT.noFitting : PLAN_EDIT.noOptions}
          </Text>
        ) : (
          <View accessibilityRole="radiogroup">
            {shown.map((o) => (
              <OptionRow
                key={o.key}
                option={o}
                on={chosen?.key === o.key}
                size={PLAN_EDIT.pieceSize(t(optionSize(o).width_mm), t(optionSize(o).depth_mm))}
                onPress={() => {
                  setPicked(o.key);
                  setChecked(null);
                }}
              />
            ))}
          </View>
        )}
      </View>
    </BottomSheet>
  );
}

function OptionRow({
  option,
  on,
  size: sizeLine,
  onPress,
}: {
  option: ReplaceOption;
  on: boolean;
  size: string;
  onPress: () => void;
}) {
  const product = option.kind === 'catalogue';
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      accessibilityLabel={`${option.label}, ${sizeLine}`}
      onPress={onPress}
      style={[styles.option, on && styles.optionOn]}
      testID={`replace-option-${option.key}`}
    >
      <Text variant="label">{option.label}</Text>
      <Text variant="small" tone="secondary">
        {product ? FURNITURE_BADGES.verified : GENERIC_BADGE}
      </Text>
      <View style={styles.chip}>
        <Text variant="caption">{sizeLine}</Text>
      </View>
      <Text variant="caption" tone="tertiary">
        {product ? CATALOGUE_SIZE_NOTE : GENERIC_ESTIMATE_LABEL}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[12] },
  footer: { gap: space[8] },
  option: {
    gap: space[4],
    minHeight: size.target,
    paddingVertical: space[12],
    paddingHorizontal: space[12],
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
  optionOn: {
    backgroundColor: color.surfaceSelected,
    borderLeftWidth: size.indicator,
    borderLeftColor: color.actionPrimary,
  },
  chip: {
    alignSelf: 'flex-start',
    paddingVertical: space[4],
    paddingHorizontal: space[8],
    backgroundColor: color.bgSubtle,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
});
