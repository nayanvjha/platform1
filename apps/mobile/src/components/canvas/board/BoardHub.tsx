import { RoomType } from '@tatva/contracts';
import { scene } from '@tatva/core';
import type { IconName } from '@tatva/icons/native';
import { Icon } from '@tatva/icons/native';
import { memo, useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet } from 'react-native';
import { presentPages } from '@/lib/canvas/moodboard-share';
import type { useCanvasDoc } from '@/lib/canvas/use-canvas-doc';
import { featureOn, useFeatures } from '@/lib/features';
import { useSteady } from '@/lib/use-steady';
import { color, radius, space } from '@/theme';
import { Text } from '../../Text';
import { AskSheet } from '../ProductsSheet';
import { ASSIST } from './assist-copy';
import { AssistBoard } from './AssistBoard';
import { TAP } from './parts';
import { PALETTE } from './palette-copy';
import { PaletteBoard } from './PaletteBoard';
import { PresentBoard } from './PresentBoard';
import type { AskFor } from './ProductDetail';
import { PRODUCT_WORDS } from './products-copy';
import { ProductsBoard, type ProductsStart } from './ProductsBoard';
import { SHARE_WORDS } from './share-copy';
import { ShareSheet } from './ShareSheet';

type Sheet = 'assist' | 'share' | 'present' | 'products' | 'palette';
interface HubProps {
  id: string;
  canvas: ReturnType<typeof useCanvasDoc>;
  offline: boolean;
  selected: readonly string[];
}
interface Entry {
  key: string;
  label: string;
  /** What a screen reader says, when the short word is not enough. */
  says?: string;
  icon: IconName;
  onPress: () => void;
}

/**
 * What a moodboard can do besides being edited: share, present and export (MB-09), and its products
 * (MB-06), its palette and finishes (MB-05), and
 * Tatva AI suggestions (MB-08). Two pieces, because they belong in two places: `strip`, a row of
 * buttons under the title, and `sheets`, what the buttons open. The editor draws `sheets` after its
 * canvas and toolbar: there a sheet slides over the page, and anything drawn later would cover it.
 * Each entry has its own switch; with all of them off nothing is drawn.
 */
export function useBoardHub({
  id,
  canvas,
  offline,
  selected,
  otherOpen = false,
  onOpen,
  assistFirst = false,
}: HubProps & {
  /** Another of the editor's sheets is open: one at a time, so the hub's own closes. */
  otherOpen?: boolean;
  /** One of the hub's sheets is opening. */
  onOpen?: () => void;
  /** MB-08: start with the Tatva AI brief open, for someone who may edit. */
  assistFirst?: boolean;
}): {
  strip: ReactNode;
  sheets: ReactNode;
  /** MB-06 FR-2: opens the sheet of a product that was tapped; false when there is none to open. */
  openProduct: (id: string) => boolean;
  /** MB-08 FR-1: opens "Suggest with Tatva AI", for an empty page; undefined while it is not offered. */
  suggest?: () => void;
} {
  const features = useFeatures();
  const shareOn = featureOn(features, 'mvx_moodboard_share');
  const productsOn = featureOn(features, 'mvx_moodboard_products');
  const paletteOn = featureOn(features, 'mvx_moodboard_palette');
  // Saves and products are placed by the interior tools, so a suggestion needs both.
  const assistOn =
    featureOn(features, 'mvx_moodboard_assist') && featureOn(features, 'canvas_interior_tools');
  const [sheet, setSheet] = useState<Sheet | null>(assistFirst ? 'assist' : null);
  const [from, setFrom] = useState<ProductsStart>({ at: 'on' });
  const [ask, setAsk] = useState<AskFor | null>(null);
  if (otherOpen && sheet) setSheet(null);
  const open = (s: Sheet) => {
    onOpen?.();
    setSheet(s);
  };
  const sc = canvas.doc?.scene;
  const pages = useMemo(() => (shareOn && sc ? presentPages([...sc.values()]) : []), [shareOn, sc]);
  const one = selected.length === 1 ? sc?.get(selected[0]!) : undefined;
  const products = (start: ProductsStart) => {
    setFrom(start);
    open('products');
  };
  const openProduct = (at: string) => {
    const e = productsOn ? sc?.get(at) : undefined;
    if (e?.type !== 'product' || !e.props.product_id) return false;
    products({ at: 'element', id: at });
    return true;
  };
  const suggest = assistOn && canvas.canEdit && canvas.doc ? () => open('assist') : undefined;
  const entries: Entry[] = [];
  if (shareOn)
    entries.push({
      key: 'share',
      label: SHARE_WORDS.share,
      says: SHARE_WORDS.title,
      icon: 'share',
      onPress: () => open('share'),
    });
  if (productsOn && one?.type === 'product' && one.props.product_id)
    entries.push({
      key: 'product',
      label: PRODUCT_WORDS.thisOne,
      icon: 'edit',
      onPress: () => products({ at: 'element', id: one.id }),
    });
  if (productsOn)
    entries.push({
      key: 'products',
      label: PRODUCT_WORDS.entry,
      icon: 'furniture-seating',
      onPress: () => products({ at: 'on' }),
    });
  if (paletteOn && canvas.canEdit)
    entries.push({
      key: 'palette',
      label: PALETTE.entry,
      says: PALETTE.entrySays,
      icon: 'palette',
      onPress: () => open('palette'),
    });
  if (suggest) entries.push({ key: 'assist', label: ASSIST.entry, icon: 'ai', onPress: suggest });
  if (!entries.length || !canvas.doc) return { strip: null, sheets: null, openProduct, suggest };
  const strip = (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.strip}
      contentContainerStyle={styles.row}
      testID="board-hub"
    >
      {entries.map((e) => (
        <HubEntry key={e.key} entry={e} />
      ))}
    </ScrollView>
  );
  const sheets = (
    <>
      <ShareSheet
        visible={sheet === 'share'}
        onClose={() => setSheet(null)}
        docId={id}
        offline={offline}
        canPresent={pages.length > 0}
        onPresent={() => setSheet('present')}
      />
      <ProductsBoard
        visible={sheet === 'products'}
        start={from}
        onClose={() => setSheet(null)}
        docId={id}
        canvas={canvas}
        offline={offline}
        canAdd={featureOn(features, 'canvas_interior_tools')}
        centre={freeSpot(sc)}
        onAsk={(a) => {
          // One sheet at a time: iOS never shows a second beside the first.
          setSheet(null);
          setAsk(a);
        }}
      />
      <PaletteBoard
        visible={sheet === 'palette'}
        onClose={() => setSheet(null)}
        docId={id}
        canvas={canvas}
        offline={offline}
        selected={selected}
        centre={freeSpot(sc)}
        onProducts={
          productsOn && featureOn(features, 'canvas_interior_tools')
            ? (material) => products({ at: 'add', query: { material } })
            : undefined
        }
      />
      {assistOn ? (
        <AssistBoard
          visible={sheet === 'assist' && canvas.canEdit}
          onClose={() => setSheet(null)}
          docId={id}
          canvas={canvas}
          offline={offline}
          room={briefRoom(sc)}
        />
      ) : null}
      <AskSheet ask={ask} onClose={() => setAsk(null)} />
      <PresentBoard
        visible={sheet === 'present'}
        onClose={() => setSheet(null)}
        docId={id}
        pages={pages}
        files={canvas.doc.files}
        declared={canvas.declared}
      />
    </>
  );
  return { strip, sheets, openProduct, suggest };
}

/** Both pieces together, for a place with nothing drawn after them. */
export function BoardHub(props: HubProps) {
  const { strip, sheets } = useBoardHub(props);
  return (
    <>
      {strip}
      {sheets}
    </>
  );
}

/** The room the moodboard's own brief names (MB-02), to start the Tatva AI brief from. */
function briefRoom(sc: Map<string, scene.SceneElement> | undefined): RoomType | undefined {
  for (const e of sc?.values() ?? []) {
    const r = RoomType.safeParse((e.props.brief as { room?: unknown } | undefined)?.room);
    if (e.type === 'frame' && r.success) return r.data;
  }
  return undefined;
}

/**
 * Where a new thing goes: the middle of the first page, a step further along for each product there
 * already, so two added one after the other do not hide each other.
 */
export function freeSpot(sc: Map<string, scene.SceneElement> | undefined) {
  const top = sc ? scene.childrenOf(sc, null) : [];
  const box = top.find((e) => e.type === 'frame') ?? scene.unionRect(top);
  if (!box) return { x: 0, y: 0 };
  const all = sc ? [...sc.values()] : [];
  const step = (all.filter((e) => e.type === 'product').length % 8) * 32;
  return { x: Math.round(box.x + box.w / 2 + step), y: Math.round(box.y + box.h / 2 + step) };
}

function HubEntry({ entry: e }: { entry: Entry }) {
  const press = useSteady(e.onPress);
  return <EntryFace name={e.key} label={e.label} says={e.says} icon={e.icon} onPress={press} />;
}

/** Drawn again only when what it shows changes (MB-04 AC-2). */
const EntryFace = memo(function EntryShown({
  name,
  label,
  says,
  icon,
  onPress,
}: Omit<Entry, 'key'> & { name: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={says ?? label}
      onPress={onPress}
      style={({ pressed }) => [styles.entry, pressed && styles.pressed]}
      testID={`hub-${name}`}
    >
      <Icon name={icon} size={20} color={color.textPrimary} />
      <Text variant="label">{label}</Text>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  strip: { flexGrow: 0 },
  /** No gap: the entries' own padding parts them, and all three fit at font scale 1.3. */
  row: { paddingHorizontal: space[12] },
  entry: {
    minHeight: TAP,
    minWidth: TAP,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[8],
    paddingHorizontal: space[12],
    borderRadius: radius.ctl,
  },
  pressed: { backgroundColor: color.bgSubtle },
});
