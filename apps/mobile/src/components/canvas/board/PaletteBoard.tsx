import type { CatalogueMaterial, MoodboardPalettes } from '@tatva/contracts';
import { scene } from '@tatva/core';
import type { FinishInfo } from '@tatva/design';
import * as Clipboard from 'expo-clipboard';
import { randomUUID } from 'expo-crypto';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { shareSelection } from '@/lib/canvas/moodboard-share';
import { CANVAS_COLOURS } from '@/lib/canvas/palette';
import { newPlace, spaceAt } from '@/lib/canvas/imports';
import {
  GAP as SWATCH_GAP,
  paletteApi,
  paletteRowOps,
  swatchesToShare,
} from '@/lib/canvas/palette-extract';
import type { useCanvasDoc } from '@/lib/canvas/use-canvas-doc';
import { readFinishes } from '@/lib/plan-edit';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { color, motion, radius, size, space } from '@/theme';
import { Button } from '../../Button';
import { SearchField } from '../../SearchField';
import { SegmentTabs } from '../../SegmentTabs';
import { Banner, Skeleton } from '../../States';
import { Text } from '../../Text';
import { CanvasImage } from '../CanvasImage';
import { CanvasSheet } from '../CanvasSheet';
import { IMPORT_WORDS } from '../editing-copy';
import { SceneView } from '../SceneView';
import { PALETTE as W } from './palette-copy';
import { Chips, TAP } from './parts';

type Tab = 'photo' | 'style' | 'finishes';
type Palette = { name: string; colours: { hex: string; family: string }[] };
type Surface = keyof typeof W.surfaces;
const SIDE = space[80] + space[16];
const PREVIEW = 240;
/** From this text size the two buttons no longer fit beside each other. */
const STACK_SCALE = 1.3;
const words = (v: unknown) => (typeof v === 'string' ? v : '');
/** What the catalogue calls a finish family; paint and gypsum have no product material. */
const MATERIAL: Partial<Record<FinishInfo['family'], CatalogueMaterial>> = {
  wood: 'solid_wood',
  laminate: 'laminate',
  veneer: 'veneer',
  stone: 'stone',
  fabric: 'fabric',
  metal: 'metal',
  tile: 'ceramic',
};

/**
 * MB-05 (`mvx_moodboard_palette`, SCR-23): colours of a photo, ready palettes from the style library
 * and real finishes. Colours are measured by code or come from the library, never from Tatva AI.
 */
export function PaletteBoard(props: Props & { visible: boolean; onClose: () => void }) {
  const { visible, ...rest } = props;
  return visible ? <Body {...rest} /> : null;
}

interface Props {
  docId: string;
  canvas: ReturnType<typeof useCanvasDoc>;
  offline: boolean;
  selected: readonly string[];
  centre: { x: number; y: number };
  /** Opens the product picker for a material; absent when products are off. */
  onProducts?: (material: CatalogueMaterial) => void;
}

function Body({
  docId,
  canvas,
  offline,
  selected,
  centre,
  onProducts,
  onClose,
}: Props & { onClose: () => void }) {
  const sc = canvas.doc?.scene;
  const one = selected.length === 1 ? sc?.get(selected[0]!) : undefined;
  const photo = one && scene.hasPicture(one) && one.type !== 'plan_snapshot' ? one : undefined;
  const swatch = one?.type === 'swatch' ? one : undefined;
  const [tab, setTab] = useState<Tab>(swatch ? 'finishes' : photo ? 'photo' : 'style');
  const [found, setFound] = useState<Palette | null>(null);
  const [style, setStyle] = useState<Palette | null>(null);
  const [preview, setPreview] = useState<Palette | null>(null);
  const [said, setSaid] = useState<{ tone: 'success' | 'danger'; words: string } | null>(null);
  const [sharing, setSharing] = useState(false);
  const palette = tab === 'photo' ? found : tab === 'style' ? style : null;
  /** A free place on the page for a row of `n` swatches, small enough to stay inside it. */
  const spot = (n: number) => {
    const space = spaceAt(sc ?? new Map<string, scene.SceneElement>(), centre);
    const gaps = SWATCH_GAP * (n - 1);
    const room = space.page ? space.page.w * 0.8 - gaps : Infinity;
    const side = Math.floor(Math.min(SIDE, room / n));
    const { x, y, parent_id, z, beside } = newPlace(
      sc ?? new Map<string, scene.SceneElement>(),
      space,
      side * n + gaps,
      side,
    );
    return { at: { x, y, side, parent_id }, z, beside };
  };
  const good = (words: string, beside = false) =>
    setSaid({ tone: 'success', words: beside ? `${words} ${IMPORT_WORDS.beside}` : words });

  const add = (colours: Palette['colours']) => {
    if (!colours.length) return;
    const { at, z, beside } = spot(colours.length);
    canvas.apply(paletteRowOps(at, colours, randomUUID, z));
    good(W.added, beside);
  };
  const copy = async (hex: string) => {
    const ok = await Clipboard.setStringAsync(hex.toUpperCase()).catch(() => false);
    setSaid(
      ok
        ? { tone: 'success', words: W.copied(hex.toUpperCase()) }
        : { tone: 'danger', words: W.copyFailed },
    );
  };
  const onBoard = sc ? swatchesToShare(sc, selected) : [];
  const share = async () => {
    setSharing(true);
    setSaid(null);
    try {
      await shareSelection(docId, onBoard, 'Tatva palette');
    } catch {
      setSaid({ tone: 'danger', words: W.shareFailed });
    } finally {
      setSharing(false);
    }
  };
  const choose = (f: FinishInfo) => {
    const surface = f.surfaces[0] ?? 'furniture';
    const finish = { finish_id: f.id, name: f.label, family: f.family, surface };
    const props = { hex: f.hex.toLowerCase(), name: f.label, finish };
    if (swatch) {
      canvas.apply([
        { op: 'update', id: swatch.id, fields: { props: { ...swatch.props, ...props } } },
      ]);
      return good(W.finishSet(f.label));
    }
    const { at, z, beside } = spot(1);
    const [op] = paletteRowOps(at, [{ hex: props.hex, family: f.label }], randomUUID, z);
    if (op?.op === 'create') canvas.apply([{ ...op, element: { ...op.element, props } }]);
    good(W.finishAdded(f.label), beside);
  };

  // Closing or Android back leaves the preview first, as Cancel does.
  const cancel = useCallback(() => {
    setPreview(null);
  }, []);
  const plan = useRecolour(sc, preview);
  if (preview && plan && canvas.doc)
    return (
      <CanvasSheet
        visible
        onClose={cancel}
        title={W.title}
        footer={
          <Pair short>
            <Button
              label={W.apply}
              disabled={!plan.ops.length}
              onPress={() => {
                canvas.apply(plan.ops);
                setPreview(null);
                good(W.applied);
              }}
              testID="recolour-apply"
            />
            <Button label={W.cancel} variant="secondary" onPress={cancel} />
          </Pair>
        }
      >
        <Preview
          name={preview.name}
          plan={plan}
          before={canvas.doc.scene}
          docId={docId}
          canvas={canvas}
        />
      </CanvasSheet>
    );
  // Below what scrolls, so the button and what it did are in sight however long the list is.
  const footer =
    said || palette ? (
      <View style={styles.group}>
        {said ? <Banner tone={said.tone} title={said.words} /> : null}
        {palette ? (
          <Pair>
            <Button label={W.add} onPress={() => add(palette.colours)} testID="palette-add" />
            <Button
              label={W.recolour}
              variant="secondary"
              onPress={() => setPreview(palette)}
              testID="palette-recolour"
            />
          </Pair>
        ) : null}
      </View>
    ) : null;
  return (
    <CanvasSheet visible onClose={onClose} title={W.title} footer={footer}>
      <View style={styles.body} testID="palette-board">
        {swatch ? (
          <View style={styles.row}>
            <View style={styles.grow}>
              <Text variant="label">{W.setOn(words(swatch.props.name))}</Text>
            </View>
            <Button
              size="md"
              variant="secondary"
              fullWidth={false}
              label={W.copy}
              onPress={() => void copy(words(swatch.props.hex))}
            />
            <MaterialLink finish={swatch.props.finish} onProducts={onProducts} />
          </View>
        ) : null}
        <SegmentTabs
          items={[
            { id: 'photo', label: W.photo },
            { id: 'style', label: W.style },
            { id: 'finishes', label: W.finishes },
          ]}
          value={tab}
          onChange={(t) => {
            setSaid(null);
            setTab(t);
          }}
        />
        {tab === 'photo' ? (
          <FromPhoto
            docId={docId}
            photo={photo}
            offline={offline}
            found={found}
            onFound={setFound}
            onCopy={(hex) => void copy(hex)}
          />
        ) : tab === 'style' ? (
          <FromStyle offline={offline} value={style} onChange={setStyle} />
        ) : (
          <Finishes hint={swatch ? null : W.addFinish} onChoose={choose} />
        )}
        {onBoard.length ? (
          <>
            <Button
              label={W.share}
              icon="share"
              variant="tertiary"
              loading={sharing}
              loadingLabel={W.sharing}
              disabled={offline}
              onPress={() => void share()}
              testID="palette-share"
            />
            <Text variant="caption" tone="secondary">
              {W.shareHint}
            </Text>
          </>
        ) : null}
      </View>
    </CanvasSheet>
  );
}

/**
 * Two buttons beside each other, so the colours above them stay in sight; stacked at large text
 * unless their words are `short` enough to fit at every size.
 */
function Pair({ short, children }: { short?: boolean; children: [ReactNode, ReactNode] }) {
  const { fontScale } = useWindowDimensions();
  const stacked = !short && fontScale >= STACK_SCALE;
  return (
    <View style={stacked ? styles.stack : styles.pair}>
      <View style={!stacked && styles.grow}>{children[0]}</View>
      <View style={!stacked && styles.grow}>{children[1]}</View>
    </View>
  );
}

function MaterialLink({
  finish,
  onProducts,
}: {
  finish: unknown;
  onProducts?: (m: CatalogueMaterial) => void;
}) {
  const family = (finish as { family?: FinishInfo['family'] } | undefined)?.family;
  const material = family ? MATERIAL[family] : undefined;
  if (!material || !onProducts) return null;
  return (
    <Button
      size="md"
      variant="secondary"
      fullWidth={false}
      label={W.products}
      onPress={() => onProducts(material)}
    />
  );
}

function FromPhoto({
  docId,
  photo,
  offline,
  found,
  onFound,
  onCopy,
}: {
  docId: string;
  photo: scene.SceneElement | undefined;
  offline: boolean;
  found: Palette | null;
  onFound: (p: Palette | null) => void;
  onCopy: (hex: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  if (!photo)
    return (
      <View style={styles.group}>
        <Text variant="label">{W.selectPhoto}</Text>
        <Text variant="body" tone="secondary">
          {W.selectPhotoHelp}
        </Text>
      </View>
    );
  const find = async () => {
    setBusy(true);
    setFailed(null);
    try {
      const p = await paletteApi.extract(docId, photo.id);
      onFound({ name: W.photo, colours: p.colours });
    } catch (e) {
      setFailed(e instanceof ApiError && e.code === 'RATE_LIMITED' ? W.limit : W.unreadable);
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.group}>
      {/* Once its colours are found they take its place: the photo is on the moodboard above. */}
      {found && !busy ? null : (
        <View style={styles.thumb}>
          <CanvasImage
            docId={docId}
            fileId={String(photo.props.file_id)}
            onScreen
            label={W.photo}
          />
        </View>
      )}
      {offline ? <Banner tone="warning" title={W.connect} /> : null}
      {failed && !offline ? <Banner tone="danger" title={failed} /> : null}
      {busy ? <Skeleton block={TAP} /> : null}
      {found && !busy ? (
        <>
          <View style={styles.chips}>
            {found.colours.map((c) => (
              <ColourChip key={c.hex} {...c} onCopy={onCopy} />
            ))}
          </View>
          <Text variant="small" tone="secondary">
            {W.honest}
          </Text>
          <Text variant="caption" tone="secondary">
            {W.copyHint}
          </Text>
        </>
      ) : (
        <Button
          label={W.find}
          loading={busy}
          loadingLabel={W.finding}
          disabled={offline}
          onPress={() => void find()}
          testID="find-colours"
        />
      )}
    </View>
  );
}

function ColourChip({
  hex,
  family,
  onCopy,
}: {
  hex: string;
  family: string;
  onCopy: (hex: string) => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={W.colourLabel(family, hex.toUpperCase())}
      accessibilityHint={W.copyHint}
      accessibilityActions={[{ name: 'longpress', label: W.copy }]}
      onAccessibilityAction={() => onCopy(hex)}
      onLongPress={() => onCopy(hex)}
      style={styles.chip}
      testID={`colour-${hex}`}
    >
      <View style={[styles.square, { backgroundColor: hex }]} />
      <Text variant="caption">{family}</Text>
      <Text variant="caption" tone="secondary">
        {hex.toUpperCase()}
      </Text>
    </Pressable>
  );
}

function FromStyle({
  offline,
  value,
  onChange,
}: {
  offline: boolean;
  value: Palette | null;
  onChange: (p: Palette) => void;
}) {
  const [list, setList] = useState<MoodboardPalettes['palettes'] | 'failed' | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    void paletteApi.ready().then(
      (r) => live && setList(r.palettes),
      () => live && setList('failed'),
    );
    return () => {
      live = false;
    };
  }, [tries]);
  if (list === null) return <Skeleton block={space[160]} />;
  if (list === 'failed')
    return (
      <View style={styles.group}>
        <Banner tone={offline ? 'warning' : 'danger'} title={offline ? W.offlineList : W.failed} />
        <Button
          label={W.retry}
          variant="secondary"
          onPress={() => {
            setList(null);
            setTries((n) => n + 1);
          }}
        />
      </View>
    );
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={W.style}>
      {list.map((p) => {
        const on = value?.name === p.name;
        return (
          <Pressable
            key={p.id}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={`${p.name}, ${p.colours.map((c) => c.family).join(', ')}`}
            onPress={() => onChange({ name: p.name, colours: p.colours })}
            style={[styles.style, on && styles.on]}
            testID={`palette-${p.id}`}
          >
            <Text variant="label" style={styles.grow}>
              {p.name}
            </Text>
            <View style={styles.strip}>
              {p.colours.map((c) => (
                <View key={c.hex} style={[styles.bit, { backgroundColor: c.hex }]} />
              ))}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function Finishes({ hint, onChoose }: { hint: string | null; onChoose: (f: FinishInfo) => void }) {
  const [all, setAll] = useState<readonly FinishInfo[] | null>(null);
  const [q, setQ] = useState('');
  const [surface, setSurface] = useState<Surface>('all');
  useEffect(() => {
    let live = true;
    // The app carries its own list, so this never fails and works offline.
    void readFinishes().then((f) => live && setAll(f));
    return () => {
      live = false;
    };
  }, []);
  const word = q.trim().toLowerCase();
  const shown = (all ?? []).filter(
    (f) =>
      (surface === 'all' || f.surfaces.some((s) => s === surface)) &&
      (!word || `${f.label} ${f.family}`.toLowerCase().includes(word)),
  );
  return (
    <View style={styles.group}>
      <SearchField value={q} onChangeText={setQ} label={W.search} placeholder={W.search} />
      <Chips
        label={W.surface}
        items={(Object.keys(W.surfaces) as Surface[]).map((s) => [s, W.surfaces[s]] as const)}
        value={surface}
        onChange={setSurface}
      />
      {hint ? (
        <Text variant="small" tone="secondary">
          {hint}
        </Text>
      ) : null}
      {all === null ? <Skeleton block={space[160]} /> : null}
      {all && !shown.length ? <Text variant="body">{W.noFinish}</Text> : null}
      <View style={styles.chips}>
        {shown.map((f) => (
          <Pressable
            key={f.id}
            accessibilityRole="button"
            accessibilityLabel={`${f.label}, ${f.family}`}
            onPress={() => onChoose(f)}
            style={({ pressed }) => [styles.finish, pressed && styles.on]}
            testID={`finish-${f.id}`}
          >
            <View style={[styles.square, { backgroundColor: f.hex }]} />
            <Text variant="caption">{f.label}</Text>
          </Pressable>
        ))}
      </View>
      <Text variant="small" tone="secondary">
        {W.sample}
      </Text>
    </View>
  );
}

/** What the moodboard becomes in these colours; null while nothing is previewed. */
function useRecolour(sc: Map<string, scene.SceneElement> | undefined, palette: Palette | null) {
  return useMemo(() => {
    if (!sc || !palette) return null;
    const els = [...sc.values()];
    const r = scene.recolour(
      els,
      palette.colours.map((c) => ({ hex: c.hex, name: c.family })),
      CANVAS_COLOURS,
    );
    const props = new Map(
      r.ops.flatMap((o) => (o.op === 'update' && o.fields.props ? [[o.id, o.fields.props]] : [])),
    );
    const next = new Map(
      els.map((e) => [e.id, props.has(e.id) ? { ...e, props: props.get(e.id)! } : e]),
    );
    return { ...r, sc: next, visible: new Set(next.keys()) };
  }, [sc, palette]);
}

/** The moodboard as it would look, drawn from the same scene; nothing changes until Apply. */
function Preview({
  name,
  plan,
  before,
  docId,
  canvas,
}: {
  name: string;
  /** The page as it is now, under the preview while it fades in. */
  before: Map<string, scene.SceneElement>;
  plan: NonNullable<ReturnType<typeof useRecolour>>;
  docId: string;
  canvas: ReturnType<typeof useCanvasDoc>;
}) {
  const [width, setWidth] = useState(0);
  const doc = canvas.doc!;
  const box = scene.unionRect(scene.childrenOf(plan.sc, null));
  const scale = box && width ? Math.min(width / box.w, PREVIEW / box.h) : 0;
  const reduced = useReducedMotion();
  const [fade] = useState(() => new Animated.Value(reduced ? 1 : 0));
  const ready = scale > 0;
  useEffect(() => {
    if (reduced) {
      fade.setValue(1);
      return;
    }
    if (!ready) return;
    const run = Animated.timing(fade, {
      toValue: 1,
      duration: motion.fast,
      useNativeDriver: true,
    });
    run.start();
    return () => run.stop();
  }, [fade, ready, reduced]);
  const place = box && {
    transform: [
      { translateX: (width - box.w * scale) / 2 - box.x * scale },
      { translateY: (PREVIEW - box.h * scale) / 2 - box.y * scale },
      { scale },
    ],
    transformOrigin: 'top left',
  };
  const drawn = (sc: Map<string, scene.SceneElement>) => (
    <SceneView
      docId={docId}
      sc={sc}
      files={doc.files}
      selected={[]}
      visible={plan.visible}
      declared={canvas.declared}
    />
  );
  return (
    <View style={styles.body} testID="recolour-preview" accessibilityLiveRegion="polite">
      <Banner tone="neutral" title={W.previewing(name)} />
      <View
        style={styles.preview}
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      >
        {box && scale ? (
          <>
            {/* MB-05 section 6: the new colours fade in over the page as it is now. */}
            {reduced ? null : (
              <View style={StyleSheet.absoluteFill} testID="recolour-before">
                <View style={place}>{drawn(before)}</View>
              </View>
            )}
            <Animated.View
              style={[StyleSheet.absoluteFill, { opacity: fade }]}
              testID="recolour-after"
            >
              <View style={place}>{drawn(plan.sc)}</View>
            </Animated.View>
          </>
        ) : null}
      </View>
      <Text variant="body">
        {[plan.changed ? W.changes(plan.changed) : W.noChange, plan.kept ? W.kept(plan.kept) : '']
          .filter(Boolean)
          .join('. ')}
      </Text>
      <Text variant="small" tone="secondary">
        {W.photosStay}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[12], paddingBottom: space[16] },
  group: { gap: space[12] },
  stack: { gap: space[8] },
  pair: { flexDirection: 'row', gap: space[8] },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[8] },
  grow: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[12] },
  chip: { minWidth: TAP, maxWidth: SIDE, gap: space[4] },
  finish: { width: SIDE, minHeight: TAP, gap: space[4], borderRadius: radius.ctl },
  square: {
    width: TAP,
    height: TAP,
    borderRadius: radius.ctl,
    borderWidth: size.hairline,
    borderColor: color.borderStrong,
  },
  thumb: { width: SIDE, height: SIDE, borderRadius: radius.ctl, overflow: 'hidden' },
  style: {
    minHeight: TAP,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    paddingHorizontal: space[8],
    borderRadius: radius.ctl,
  },
  on: {
    backgroundColor: color.bgSubtle,
    borderColor: color.borderStrong,
    borderWidth: size.hairline,
  },
  strip: { flexDirection: 'row' },
  bit: {
    width: space[24],
    height: space[32],
    borderWidth: size.hairline,
    borderColor: color.borderDefault,
  },
  preview: {
    height: PREVIEW,
    overflow: 'hidden',
    borderRadius: radius.ctl,
    backgroundColor: color.bgSubtle,
  },
});
