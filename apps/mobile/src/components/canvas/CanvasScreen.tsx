import { BOARD_CHECK_WORDS, pasteName, pasteRefusedLine } from '@tatva/contracts';
import { scene } from '@tatva/core';
import { Icon } from '@tatva/icons/native';
import type { IconName } from '@tatva/icons';
import { router } from 'expo-router';
import * as Crypto from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import { useCallback, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { canvasDocsApi } from '@/lib/canvas/api';
import { hold, useHeld } from '@/lib/canvas/clipboard';
import { alignOps, distributeOps } from '@/lib/canvas/doc';
import { PAPER } from '@/lib/canvas/palette';
import { useCanvasDoc } from '@/lib/canvas/use-canvas-doc';
import {
  clampZoom,
  draggedBy,
  fitRect,
  handleAt,
  handleSpots,
  hitTest,
  toCanvas,
  visibleRect,
  zoomAt,
  type View as Vp,
} from '@/lib/canvas/viewport';
import { useIsOffline } from '@/lib/connection';
import { useCanvasUploads } from '@/lib/canvas/uploads';
import { featureOn, useFeatures } from '@/lib/features';
import { OwnsOfflineNotice } from '@/lib/screen-offline';
import { SIDE_PANE, useTwoPane } from '@/lib/use-two-pane';
import { EDGE_GUARD, HANDLE_TARGET, TAP_SLOP } from '@/lib/editor/gestures';
import { pickImage, uploadFile } from '@/lib/upload';
import { color, radius, space } from '@/theme';
import { Button } from '../Button';
import { ListRow } from '../Display';
import { CanvasToolbar, type Tool as BarTool } from '../editor/CanvasToolbar';
import { EditorTopBar, type TopStatus } from '../editor/EditorTopBar';
import { BottomSheet, Dialog } from '../Overlays';
import { PushedScreen } from '../PushedScreen';
import { OverflowMenu } from '../safety/OverflowMenu';
import { Banner, ErrorState, Skeleton } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { BoardCheckSheet } from './BoardCheckSheet';
import { CANVAS_EDIT } from './canvas-edit-copy';
import {
  FirstSteps,
  MiniBar,
  miniBarAt,
  MoveSheet,
  ToolBar,
  WordsSheet as KeptWordsSheet,
} from './CanvasChrome';
import { DockedSheets } from './CanvasSheet';
import { CommentsSheet, LayersSheet, VersionsSheet } from './CanvasSheets';
import { CropMode } from './CropMode';
import { OpacitySheet } from './OpacitySheet';
import { FillSheet } from './FillSheet';
import { CANVAS_WORDS } from './phone-boards-copy';
import { POLISH_WORDS } from './phone-polish-copy';
import { AddSheet } from './AddSheet';
import { BoardHub } from './board/BoardHub';
import { ProductsSheet } from './ProductsSheet';
import { EDITING_WORDS, IMPORT_WORDS, PALETTE_WORDS } from './editing-copy';
import { paletteApi, swatchRowOps } from '@/lib/canvas/palette-extract';
import { PlanThisSheet } from './PlanThisSheet';
import { SceneView } from './SceneView';
import { guideOnScreen, smartSnap, type SmartGuide } from '@/lib/canvas/smart-guides';

/** The sheets drawn with `CanvasSheet`: on a tablet they stand beside the canvas. */
const BESIDE: ReadonlySet<string> = new Set([
  'layers',
  'comments',
  'versions',
  'templates',
  'plan',
]);

/** The turn handle sits this far above the item; both handles are drawn this big. */
const ROTATE_GAP = 32;
const KNOB = 16;

/**
 * G-17 (09_CANVAS sections 3, 9, 13, 14, 15): a canvas on the phone. The same scene model and op
 * batches as the web (`@tatva/core` `scene`, `/canvas/documents`). One finger pans the empty canvas or
 * moves the selected item; two fingers zoom (or resize the selected item); tap selects; long press
 * adds to the selection; the corner handle resizes and the round handle rotates (15 degree snap).
 * The gesture rules are the A4 editor's: 4 pt tap slop, 24 pt edge guard, 44 pt handles. Gestures run
 * on the JS thread (`runOnJS(true)`, TD-55): no Reanimated in this step.
 */
type Tool = 'select' | 'frame' | 'text' | 'note';
/** The save line in the header, in the board editor's words; a conflict has its own dialog. */
const STATUS: Record<'saved' | 'unsaved' | 'saving' | 'offline' | 'conflict', TopStatus> = {
  saved: 'Saved',
  unsaved: 'Saving',
  saving: 'Saving',
  offline: 'Saved on this phone',
  conflict: null,
};
const TOOLS: { tool: Tool; label: string; icon: IconName }[] = [
  { tool: 'select', label: 'Select', icon: 'select' },
  { tool: 'frame', label: 'Frame', icon: 'frame' },
  { tool: 'text', label: 'Text', icon: 'text' },
  { tool: 'note', label: 'Note', icon: 'sticky' },
];
const SIZE: Record<Exclude<Tool, 'select'>, [number, number]> = {
  frame: [800, 600],
  text: [240, 40],
  note: [200, 200],
};

export function CanvasScreen({
  id,
  openPlan = false,
}: {
  id: string;
  /** SMC-26: a link asked for "Plan this"; opened once, for someone who may edit. */
  openPlan?: boolean;
}) {
  const features = useFeatures();
  const phoneBoards = featureOn(features, 'smc_phone_boards');
  const templates = phoneBoards && featureOn(features, 'smc_templates');
  const planThis =
    phoneBoards && featureOn(features, 'board_brief') && featureOn(features, 'plan_generation');
  // SMC-15: large tools, a small toolbar by the selection and the tablet layout. Off: none of it.
  const polish = featureOn(features, 'smc_canvas_polish');
  // MB-04: smart guides while moving, two-finger tap to fit, a word on locked items.
  const ergonomics = featureOn(features, 'mvx_moodboard_editing');
  const [snapOn, setSnapOn] = useState(true);
  // MB-03: one Add sheet (saved ideas, products, my photos, the project, camera).
  const importsOn = featureOn(features, 'mvx_moodboard_imports');
  const interior = featureOn(features, 'canvas_interior_tools');
  // MB-05: "Colours from this photo" adds the photo's measured colours as swatches under it.
  const paletteOn = featureOn(features, 'mvx_moodboard_palette');
  // MB-06: "What is on this moodboard" lists the real products, with the size in words and no price.
  const productsOn = featureOn(features, 'mvx_moodboard_products');
  const [guides, setGuides] = useState<SmartGuide[]>([]);
  const c = useCanvasDoc(id, phoneBoards);
  const offline = useIsOffline();
  /** SMC-26: the link's "Plan this" has been answered. */
  const [planOpened, setPlanOpened] = useState(false);
  const [notice, setNotice] = useState('');
  // SMC-06 (F-73): a photo that did not finish is sent again when the canvas opens or comes back.
  const uploads = useCanvasUploads(id, phoneBoards && c.canEdit && !offline, () => {
    setNotice(CANVAS_WORDS.upload.placed);
    void c.reload();
  });
  const canCheck = featureOn(features, 'smc_board_check');
  // SMC-04: crop, flip, opacity, copy and paste, behind their own switch.
  const canStyle = featureOn(features, 'smc_canvas_edit');
  const held = useHeld();
  const [cropping, setCropping] = useState<string | null>(null);
  const endCrop = useCallback(() => setCropping(null), []);
  const win = useWindowDimensions();
  const [view, setView] = useState<Vp | null>(null);
  const [chosen, setSelected] = useState<string[]>([]);
  const [tool, setTool] = useState<Tool>('select');
  const [sheet, setSheet] = useState<
    | 'layers'
    | 'comments'
    | 'versions'
    | 'check'
    | 'opacity'
    | 'more'
    | 'words'
    | 'rename'
    | 'templates'
    | 'plan'
    | 'elements'
    | 'item'
    | 'move'
    | 'add'
    | 'products'
    | null
  >(null);
  const [deleting, setDeleting] = useState<'ask' | 'busy' | 'failed' | null>(null);
  /** What a finger is doing right now: the items follow it, and are saved once on release. */
  const [live, setLive] = useState<scene.SceneElement[]>([]);
  const [present, setPresent] = useState<number | null>(null);
  const drag = useRef<{
    kind: 'pan' | 'move' | 'resize' | 'rotate';
    v: Vp;
    start: Map<string, scene.SceneElement>;
    from: { x: number; y: number };
  } | null>(null);
  const pinch = useRef<{ v: Vp; start: Map<string, scene.SceneElement> } | null>(null);
  const insets = useSafeAreaInsets();
  // SMC-06 (F-72): on a tablet a sheet stands beside the canvas, which takes the room that is left.
  // "More options" and the small sheets it opens still cover the canvas, so they take no room.
  const wide = useTwoPane();
  const docked = wide && (phoneBoards || polish);
  const beside = docked && sheet !== null && BESIDE.has(sheet);
  /** SMC-15: the room the canvas really has, once it is on screen. */
  const [room, setRoom] = useState<{ w: number; h: number } | null>(null);
  const area =
    polish && room
      ? room
      : {
          w: win.width - (beside ? SIDE_PANE : 0),
          h: Math.max(1, win.height - 180 - insets.top - insets.bottom),
        };

  const sc = c.doc?.scene;
  // An undo, a restore or somebody else can take a chosen item away.
  const selected = useMemo(() => chosen.filter((i) => sc?.has(i)), [chosen, sc]);
  const v: Vp = useMemo(() => {
    if (view) return view;
    if (!sc) return { x: 0, y: 0, scale: 1 };
    const r = scene.unionRect(
      scene.childrenOf(sc, null).map((e) => ({ x: e.x, y: e.y, w: e.w, h: e.h })),
    );
    return fitRect(r, area.w, area.h);
  }, [view, sc, area.w, area.h]);
  const shown = useMemo(() => {
    if (!sc || !live.length) return sc;
    const m = new Map(sc);
    for (const e of live) m.set(e.id, e);
    return m;
  }, [sc, live]);
  const visible = useMemo(
    () => (sc ? scene.visibleIds(sc, visibleRect(v, area.w, area.h)) : new Set<string>()),
    [sc, v, area.w, area.h],
  );
  const frames = useMemo(
    () =>
      sc
        ? scene
            .childrenOf(sc, null)
            .filter((e) => e.type === 'frame')
            .sort((a, b) => (Math.abs(a.y - b.y) > 40 ? a.y - b.y : a.x - b.x))
        : [],
    [sc],
  );

  if (c.load === 'loading' || !c.doc || !sc || !shown)
    return c.load === 'missing' ? (
      <PushedScreen title="Canvas">
        <ErrorState
          title="This canvas is not available"
          message="It may have been deleted, or you may no longer have access."
        />
      </PushedScreen>
    ) : c.load === 'failed' ? (
      <PushedScreen title="Canvas">
        <ErrorState
          title="This canvas did not load"
          message="Check your connection and try again."
          onRetry={() => void c.reload()}
        />
      </PushedScreen>
    ) : (
      <View style={[styles.fill, { paddingTop: insets.top }]}>
        {polish ? (
          <View accessible accessibilityLabel={POLISH_WORDS.loading} testID="canvas-skeleton">
            <Skeleton block={area.h} />
          </View>
        ) : (
          <Skeleton block={area.h} />
        )}
      </View>
    );

  const edit = c.canEdit && !offline;
  // SMC-26: opening the panel only reads the briefs; a plan starts when the member says so.
  if (openPlan && !planOpened && c.meta) {
    setPlanOpened(true);
    if (planThis && edit) setSheet('plan');
  }
  const one = selected.length === 1 ? sc.get(selected[0]!) : undefined;
  const top = () => scene.childrenOf(sc, null).at(-1)?.z ?? 0;

  /** SMC-09: a finding selects its items and brings them into view. Nothing on the canvas moves. */
  const selectFound = (ids: string[]) => {
    setSheet(null);
    const here = ids.filter((x) => sc.has(x));
    if (!here.length) return setNotice(BOARD_CHECK_WORDS.gone);
    setSelected(here);
    const at = scene.unionRect(here.flatMap((x) => scene.absoluteRect(sc, x) ?? []));
    if (at) setView(fitRect(at, area.w, area.h, 48));
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    AccessibilityInfo.announceForAccessibility(BOARD_CHECK_WORDS.selected(here.length));
  };

  const paste = async () => {
    if (!held || !edit) return;
    const centre = toCanvas(v, area.w / 2, area.h / 2);
    const elements = scene.pasteAt(
      scene.pasteOps(held, () => Crypto.randomUUID(), 0, top()),
      centre,
    );
    const ids = elements.filter((e) => !e.parent_id).map((e) => e.id);
    // Within one canvas nothing about a picture's rights changes, so it is an ordinary edit.
    if (!held.from_document_id || held.from_document_id === id) {
      c.apply(elements.map((element) => ({ op: 'create', element })));
      setSelected(ids);
      return AccessibilityInfo.announceForAccessibility(CANVAS_EDIT.pasted);
    }
    try {
      const r = await canvasDocsApi.paste(id, {
        from_document_id: held.from_document_id,
        elements,
      });
      const left = pasteRefusedLine(r.refused, (x) => pasteName(elements.find((e) => e.id === x)));
      setNotice(left ?? CANVAS_EDIT.pasted);
      if (!r.elements.length) return;
      await c.reload();
      setSelected(ids.filter((x) => r.elements.some((e) => e.id === x)));
    } catch {
      setNotice(CANVAS_EDIT.pasteFailed);
    }
  };

  const create = (at: { x: number; y: number }, tool: Tool) => {
    if (tool === 'select') return;
    const [w, h] = SIZE[tool];
    const id2 = Crypto.randomUUID();
    const base = {
      id: id2,
      parent_id: null,
      z: top() + 1,
      x: Math.round(at.x),
      y: Math.round(at.y),
      w,
      h,
      rotation: 0,
      locked: false,
    };
    const el =
      tool === 'frame'
        ? {
            ...base,
            type: 'frame' as const,
            props: { name: `Frame ${frames.length + 1}`, clip: true, fill: 'white' },
          }
        : tool === 'text'
          ? { ...base, type: 'text' as const, props: { text: 'Text', size: 'm', colour: 'ink' } }
          : { ...base, type: 'sticky' as const, props: { text: 'Note', colour: 'sand' } };
    c.apply([{ op: 'create', element: el }]);
    // The page stays as the person sees it; only an untouched page fits itself to its items.
    setView(v);
    setSelected([id2]);
    setTool('select');
    if (tool !== 'frame') setSheet('words');
    AccessibilityInfo.announceForAccessibility(`${tool} added`);
  };

  const box = one ? scene.absoluteRect(sc, one.id) : null;
  const handleUnder = (x: number, y: number) =>
    box && edit && !one!.locked && present === null
      ? handleAt(v, box, { x, y }, ROTATE_GAP, HANDLE_TARGET)
      : null;
  const tap = Gesture.Tap()
    .runOnJS(true)
    .maxDistance(TAP_SLOP)
    .onEnd((e) => {
      if (present !== null) return;
      const p = toCanvas(v, e.x, e.y);
      if (tool !== 'select' && edit) return create(p, tool);
      if (handleUnder(e.x, e.y)) return;
      const hit = hitTest(sc, p);
      if (ergonomics && edit && hit && sc.get(hit)?.locked) setNotice(EDITING_WORDS.locked);
      setSelected(hit ? [hit] : []);
    });
  // MB-04 FR-9: two fingers tapped together fit everything on the page to the screen.
  const fit = Gesture.Tap()
    .runOnJS(true)
    .minPointers(2)
    .maxDistance(TAP_SLOP * 4)
    .onEnd(() => {
      if (!ergonomics || present !== null) return;
      setView(null);
      AccessibilityInfo.announceForAccessibility(EDITING_WORDS.fitted);
    });
  const long = Gesture.LongPress()
    .runOnJS(true)
    .withTestId('canvas-long')
    .onStart((e) => {
      const hit = hitTest(sc, toCanvas(v, e.x, e.y));
      if (hit) setSelected((s) => (s.includes(hit) ? s.filter((x) => x !== hit) : [...s, hit]));
    });
  // The gesture callbacks below run on touch events, not during render; the React compiler rule
  // cannot see that through the gesture-handler builder chain (W0.01; W2.01 owns the canvas).
  /* eslint-disable react-hooks/refs */
  const pan = Gesture.Pan()
    .runOnJS(true)
    .minDistance(TAP_SLOP)
    .maxPointers(1)
    .onStart((e) => {
      const sx = e.x - e.translationX;
      const sy = e.y - e.translationY;
      // The edge guard: a drag that starts at the screen edge is the system's, never the canvas's.
      if (sx < EDGE_GUARD || sx > area.w - EDGE_GUARD) return (drag.current = null);
      const from = { x: sx, y: sy };
      if (present !== null) return (drag.current = { kind: 'pan', v, start: sc, from });
      const hit = hitTest(sc, toCanvas(v, sx, sy));
      const movable = edit && hit && selected.includes(hit) && !sc.get(hit)?.locked;
      const kind = handleUnder(sx, sy) ?? (movable ? 'move' : 'pan');
      drag.current = { kind, v, start: sc, from };
      setView(v);
    })
    .onUpdate((e) => {
      const d = drag.current;
      if (!d || present !== null) return;
      if (d.kind === 'pan')
        return setView({ ...d.v, x: d.v.x + e.translationX, y: d.v.y + e.translationY });
      if (d.kind === 'resize' || d.kind === 'rotate') {
        if (!one || !box) return;
        const el = d.start.get(one.id)!;
        return setLive([{ ...el, ...draggedBy(d.kind, el, box, d.v, d.from, e) }]);
      }
      const movers = selected.filter((s) => d.start.get(s) && !d.start.get(s)!.locked);
      const snapped = smartSnap(
        d.start,
        movers,
        e.translationX / v.scale,
        e.translationY / v.scale,
        v.scale,
        ergonomics && snapOn,
      );
      const dx = Math.round(snapped.dx);
      const dy = Math.round(snapped.dy);
      setGuides(snapped.guides);
      setLive(movers.map((s) => d.start.get(s)!).map((s) => ({ ...s, x: s.x + dx, y: s.y + dy })));
    })
    .onFinalize(() => {
      setLive([]);
      setGuides([]);
    })
    .onEnd((e) => {
      const d = drag.current;
      drag.current = null;
      if (present !== null) {
        if (Math.abs(e.translationX) > 60)
          setPresent((n) =>
            Math.max(0, Math.min(frames.length - 1, (n ?? 0) + (e.translationX < 0 ? 1 : -1))),
          );
        return;
      }
      if (d && one && box && (d.kind === 'resize' || d.kind === 'rotate')) {
        const fields = draggedBy(d.kind, d.start.get(one.id)!, box, d.v, d.from, e);
        return void c.apply([{ op: 'update', id: one.id, fields }]);
      }
      if (!d || d.kind !== 'move') return;
      const end = smartSnap(
        d.start,
        selected.filter((s) => d.start.get(s) && !d.start.get(s)!.locked),
        e.translationX / v.scale,
        e.translationY / v.scale,
        v.scale,
        ergonomics && snapOn,
      );
      const dx = Math.round(end.dx);
      const dy = Math.round(end.dy);
      c.apply(
        selected
          .filter((s) => !sc.get(s)?.locked)
          .map((s) => ({
            op: 'update',
            id: s,
            fields: { x: d.start.get(s)!.x + dx, y: d.start.get(s)!.y + dy },
          })),
      );
    });
  const zoom = Gesture.Pinch()
    .runOnJS(true)
    .onStart(() => {
      pinch.current = { v, start: sc };
      setView(v);
    })
    .onUpdate((e) => {
      const p = pinch.current;
      if (!p || present !== null) return;
      // Two fingers on a selected item resize it; anywhere else they zoom.
      if (edit && one && !one.locked)
        return setLive([
          {
            ...one,
            w: Math.max(8, Math.round(one.w * e.scale)),
            h: Math.max(8, Math.round(one.h * e.scale)),
          },
        ]);
      setView(zoomAt(p.v, e.scale, e.focalX, e.focalY));
    })
    .onFinalize(() => setLive([]))
    .onEnd((e) => {
      const p = pinch.current;
      pinch.current = null;
      if (p && edit && one && !one.locked) {
        const s = p.start.get(one.id)!;
        c.apply([
          {
            op: 'update',
            id: one.id,
            fields: {
              w: Math.max(8, Math.round(s.w * e.scale)),
              h: Math.max(8, Math.round(s.h * e.scale)),
            },
          },
        ]);
      }
    });
  /* eslint-enable react-hooks/refs */
  // MB-04: the two-finger fit joins only with its switch on, so off is exactly the old arbitration.
  const gestures = Gesture.Race(
    Gesture.Simultaneous(pan, zoom),
    ergonomics ? Gesture.Exclusive(fit, long, tap) : Gesture.Exclusive(long, tap),
  );

  // The two handles of the one selected item, drawn small inside a 44 pt touch area.
  const abs = one ? scene.absoluteRect(shown, one.id) : null;
  const spots = abs && edit && !one?.locked ? handleSpots(v, abs, ROTATE_GAP) : null;

  const addPhoto = async (from: 'library' | 'camera' = 'library'): Promise<'denied' | void> => {
    const picked = await pickImage(from);
    if (picked === 'denied') return 'denied';
    if (!picked) return;
    if (phoneBoards)
      return void uploads
        .add(picked, toCanvas(v, area.w / 2, area.h / 2))
        .catch(() => setNotice(CANVAS_WORDS.upload.failed));
    setNotice('Adding the photo');
    try {
      const up = await uploadFile(picked, 'canvas_asset');
      const centre = toCanvas(v, area.w / 2, area.h / 2);
      const imp = await importPhoto(id, up.fileId, centre);
      setNotice(
        imp
          ? 'Photo added. It shows once it has been checked.'
          : 'The photo could not be added. Try again.',
      );
      if (imp) void c.reload();
    } catch {
      setNotice('The photo could not be added. Try again.');
    }
  };

  const bar = (label: string, icon: IconName, onPress: () => void, disabled = false) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={[styles.barBtn, disabled && styles.dim]}
      hitSlop={8}
    >
      <Icon name={icon} size={20} color={color.textPrimary} />
    </Pressable>
  );

  const words =
    one && (one.type === 'text' || one.type === 'sticky')
      ? typeof one.props.text === 'string'
        ? one.props.text
        : ''
      : null;
  const unlocked = one && !one.locked ? one : null;
  const stack = (to: 'forward' | 'backward') =>
    c.apply(
      selected
        .map((s) => ({ s, z: scene.zFor(sc, s, to) }))
        .filter((x) => x.z !== null)
        .map((x) => ({ op: 'reorder', id: x.s, z: x.z! })),
    );
  const item = (label: string, icon: IconName, onPress: () => void, disabled = false): BarTool => ({
    key: label.toLowerCase().replace(/ /g, '-'),
    label,
    icon,
    onPress,
    disabled,
  });
  const selectionTools: BarTool[] = [
    ...(unlocked && words !== null ? [item('Edit words', 'edit', () => setSheet('words'))] : []),
    ...(canStyle && unlocked && scene.hasPicture(unlocked)
      ? [item(CANVAS_EDIT.crop, 'crop', () => setCropping(unlocked.id), offline)]
      : []),
    ...(paletteOn && one && (one.type === 'image' || one.type === 'product') && one.props.file_id
      ? [
          item(
            PALETTE_WORDS.extract,
            'palette',
            () => {
              setNotice(PALETTE_WORDS.measuring);
              void paletteApi.extract(id, one.id).then(
                (p) => {
                  c.apply(swatchRowOps(one, p.colours, () => Crypto.randomUUID(), top()));
                  setNotice(PALETTE_WORDS.added(p.colours.length));
                },
                () => setNotice(PALETTE_WORDS.failed),
              );
            },
            offline,
          ),
        ]
      : []),
    item('Duplicate', 'duplicate', () =>
      c.apply(
        scene.pasteOps(scene.copyToClipboard(sc, selected), () => Crypto.randomUUID(), 16, top()),
      ),
    ),
    item('Delete', 'delete', () => {
      c.apply(selected.filter((s) => !sc.get(s)?.locked).map((s) => ({ op: 'delete', id: s })));
      setSelected([]);
    }),
    ...(canStyle && unlocked && scene.canFade(unlocked)
      ? [item(CANVAS_EDIT.opacity, 'show', () => setSheet('opacity'))]
      : []),
    ...(canStyle
      ? [
          item(CANVAS_EDIT.copy, 'document', () => {
            hold(scene.copyToClipboard(sc, selected, id));
            setNotice(CANVAS_EDIT.copied);
          }),
        ]
      : []),
    item('Forward', 'arrow-up', () => stack('forward')),
    item('Backward', 'arrow-down', () => stack('backward')),
    item(selected.every((s) => sc.get(s)?.locked) ? 'Unlock' : 'Lock', 'locked', () =>
      c.apply(
        selected.map((s) => ({ op: 'update', id: s, fields: { locked: !sc.get(s)!.locked } })),
      ),
    ),
    ...(ergonomics
      ? [
          item(snapOn ? EDITING_WORDS.snapOff : EDITING_WORDS.snapOn, 'align-centre-vertical', () =>
            setSnapOn((on) => !on),
          ),
        ]
      : []),
    ...(selected.length > 1
      ? [
          item('Align left', 'align-start-horizontal', () =>
            c.apply(alignOps(c.doc!, selected, 'left')),
          ),
          item('Align top', 'align-start-vertical', () =>
            c.apply(alignOps(c.doc!, selected, 'top')),
          ),
        ]
      : []),
    ...(selected.length > 2
      ? [
          item('Spread out', 'align-centre-horizontal', () =>
            c.apply(distributeOps(c.doc!, selected)),
          ),
        ]
      : []),
  ];
  const pageTools: BarTool[] = [
    ...TOOLS.map((t) => ({
      key: t.tool,
      label: t.label,
      icon: t.icon,
      active: tool === t.tool,
      onPress: () => setTool(t.tool),
    })),
    ...(importsOn ? [item(IMPORT_WORDS.add, 'add', () => setSheet('add'), offline)] : []),
    item('Photo', 'image-add', () => void addPhoto(), offline),
    ...(templates
      ? [item(CANVAS_WORDS.templates, 'view-grid', () => setSheet('templates'), offline)]
      : []),
    ...(planThis
      ? [item(CANVAS_WORDS.planThis, 'plan-view', () => setSheet('plan'), offline)]
      : []),
    ...(canStyle && held
      ? [
          item(
            CANVAS_EDIT.paste,
            'add-to-list',
            () => void paste(),
            offline && held.from_document_id !== id,
          ),
        ]
      : []),
  ];

  const target = cropping ? sc.get(cropping) : undefined;
  if (canStyle && edit && scene.hasPicture(target) && !target.locked)
    return (
      <CropMode
        docId={id}
        el={target}
        onCancel={endCrop}
        onApply={(fields) => {
          if (fields) c.apply([{ op: 'update', id: target.id, fields }]);
          endCrop();
        }}
      />
    );

  if (present !== null && frames.length) {
    const f = frames[present]!;
    const pv = fitRect({ x: f.x, y: f.y, w: f.w, h: f.h }, win.width, win.height - 80, 16);
    return (
      <GestureDetector gesture={pan}>
        <View
          style={[styles.fill, { backgroundColor: PAPER }]}
          accessibilityLabel={`Present, frame ${present + 1} of ${frames.length}`}
        >
          <View
            style={{
              transform: [{ translateX: pv.x }, { translateY: pv.y }, { scale: pv.scale }],
              transformOrigin: 'top left',
            }}
          >
            <SceneView
              docId={id}
              sc={sc}
              files={c.doc.files}
              selected={[]}
              visible={visible}
              declared={c.declared}
            />
          </View>
          <View style={styles.presentBar}>
            <Text variant="body">
              Frame {present + 1} of {frames.length}
            </Text>
            {bar(
              'Previous frame',
              'chevron-left',
              () => setPresent(Math.max(0, present - 1)),
              present === 0,
            )}
            {bar(
              'Next frame',
              'chevron-right',
              () => setPresent(Math.min(frames.length - 1, present + 1)),
              present === frames.length - 1,
            )}
            {bar('Leave', 'close', () => setPresent(null))}
          </View>
        </View>
      </GestureDetector>
    );
  }

  const up = CANVAS_WORDS.upload;

  // SMC-15 from here: where the selection is, and the tools drawn round it.
  const onCanvas = scene.unionRect(
    selected.flatMap((s) => scene.absoluteRect(shown ?? sc, s) ?? []),
  );
  const free = selected.filter((s) => !sc.get(s)!.locked);
  const openSheet = (next: NonNullable<typeof sheet>) => {
    // On a phone the sheet covers the lower half, so the selection moves into the upper half first.
    if (polish && !docked && onCanvas)
      setView({
        ...v,
        x: area.w / 2 - (onCanvas.x + onCanvas.w / 2) * v.scale,
        y: area.h / 4 - (onCanvas.y + onCanvas.h / 2) * v.scale,
      });
    setSheet(next);
  };
  const moveBy = (dx: number, dy: number) =>
    c.apply(
      free.map((s) => ({
        op: 'update',
        id: s,
        fields: { x: sc.get(s)!.x + dx, y: sc.get(s)!.y + dy },
      })),
    );
  const scaleBy = (by: number) =>
    c.apply(
      free.map((s) => ({
        op: 'update',
        id: s,
        fields: {
          w: Math.max(8, Math.round(sc.get(s)!.w * by)),
          h: Math.max(8, Math.round(sc.get(s)!.h * by)),
        },
      })),
    );
  const alsoBeside = (t: BarTool) => t.key === 'duplicate' || t.key === 'delete';
  const mini = [
    ...selectionTools.filter(alsoBeside),
    item(POLISH_WORDS.more, 'more', () => openSheet('item')),
  ];
  const selRect = onCanvas
    ? {
        x: v.x + onCanvas.x * v.scale,
        y: v.y + onCanvas.y * v.scale,
        w: onCanvas.w * v.scale,
        h: onCanvas.h * v.scale,
      }
    : null;
  const pageTool = (key: string) => pageTools.filter((t) => t.key === key);
  const shaping = tool === 'frame' || tool === 'note';
  // ref-3 order. A tool whose own switch is off is not there.
  const insert = [
    ...(templates ? pageTools.filter((t) => t.label === CANVAS_WORDS.templates) : []),
    {
      label: POLISH_WORDS.elements,
      icon: 'shape' as const,
      onPress: () => (shaping ? setTool('select') : setSheet('elements')),
      on: shaping,
    },
    ...pageTool('photo').map((t) => ({ ...t, label: POLISH_WORDS.upload })),
    {
      label: 'Text',
      icon: 'text' as const,
      onPress: () => setTool((was) => (was === 'text' ? 'select' : 'text')),
      on: tool === 'text',
    },
    ...pageTools.filter((t) => t.label === CANVAS_EDIT.paste),
  ];
  const layersTool = {
    label: POLISH_WORDS.layers,
    icon: 'layers' as const,
    onPress: () => openSheet('layers'),
    on: sheet === 'layers',
  };
  const panels = [
    {
      label: POLISH_WORDS.edit,
      icon: 'select' as const,
      onPress: () => setSheet(null),
      on: !sheet,
    },
    layersTool,
    {
      label: 'Comments',
      icon: 'comment' as const,
      onPress: () => setSheet('comments'),
      on: sheet === 'comments',
    },
    {
      label: 'Versions',
      icon: 'history' as const,
      onPress: () => setSheet('versions'),
      on: sheet === 'versions',
    },
  ];
  const empty = edit && tool === 'select' && scene.childrenOf(sc, null).length === 0;
  const canvas = (
    <GestureDetector gesture={gestures}>
      <View style={[styles.canvas, { backgroundColor: PAPER }]} collapsable={false}>
        <View
          style={{
            transform: [{ translateX: v.x }, { translateY: v.y }, { scale: clampZoom(v.scale) }],
            transformOrigin: 'top left',
          }}
        >
          <SceneView
            docId={id}
            sc={shown}
            files={c.doc.files}
            selected={selected}
            scale={v.scale}
            visible={visible}
            declared={c.declared}
          />
        </View>
        {spots
          ? (['resize', 'rotate'] as const).map((k) => (
              <View
                key={k}
                pointerEvents="none"
                testID={`canvas-handle-${k}`}
                style={[styles.handle, { left: spots[k].x - KNOB / 2, top: spots[k].y - KNOB / 2 }]}
              />
            ))
          : null}
        {guides.map((g) => (
          <View
            key={`${g.axis}:${g.at}`}
            pointerEvents="none"
            testID={`canvas-guide-${g.axis}`}
            style={[styles.guide, guideOnScreen(g, v)]}
          />
        ))}
        {scene.childrenOf(sc, null).length === 0 && !(polish && edit) ? (
          <Text variant="body" tone="secondary" style={styles.empty}>
            {edit
              ? 'Nothing here yet. Choose Note or Text below, then tap the canvas, or add a photo.'
              : 'Nothing here yet.'}
          </Text>
        ) : null}
      </View>
    </GestureDetector>
  );
  return (
    <DockedSheets.Provider value={docked}>
      <View style={[styles.fill, styles.row]} testID="canvas-screen">
        {polish && wide && edit ? <ToolBar rail tools={insert} /> : null}
        <View style={styles.fill}>
          <EditorTopBar
            name={c.title ?? 'Canvas'}
            status={STATUS[c.doc.status]}
            readOnly={!c.canEdit}
            canUndo={edit && c.doc.history.past.length > 0}
            canRedo={edit && c.doc.history.future.length > 0}
            onDone={() => router.back()}
            onUndo={c.undo}
            onRedo={c.redo}
            onMore={() => setSheet('more')}
          />
          {offline ? (
            <>
              <OwnsOfflineNotice />
              <Banner
                tone="warning"
                title="You're offline"
                message={
                  c.doc.pending.length || c.doc.sending.length
                    ? 'Your last change is kept on this phone and is sent when you are back. You can look until then.'
                    : 'You can look at this canvas. To change it, reconnect.'
                }
              />
            </>
          ) : null}
          <BoardHub id={id} canvas={c} offline={offline} selected={selected} />
          {c.pictureGone ? (
            <Banner
              tone="warning"
              title="That picture is no longer available"
              message="Its owner removed it, so it was not brought back. Nothing else changed."
            />
          ) : null}
          {edit && uploads.stuck ? (
            <Banner
              tone="warning"
              title={up.stuck(uploads.stuck)}
              message={uploads.gone ? up.gone : undefined}
              action={
                <View style={styles.row}>
                  <Button
                    size="sm"
                    variant="secondary"
                    fullWidth={false}
                    label={uploads.gone ? up.again : up.retry}
                    onPress={() => {
                      if (!uploads.gone) return uploads.retry();
                      uploads.remove();
                      void addPhoto();
                    }}
                  />
                  <Button
                    size="sm"
                    variant="tertiary"
                    fullWidth={false}
                    label={up.remove}
                    onPress={uploads.remove}
                  />
                </View>
              }
            />
          ) : null}
          {polish ? (
            <View
              style={styles.canvas}
              testID="canvas-area"
              onLayout={(e) => {
                const { width, height } = e.nativeEvent.layout;
                if (width && height) setRoom({ w: width, h: height });
              }}
            >
              {canvas}
              {empty ? (
                <FirstSteps
                  onPhoto={offline ? undefined : () => void addPhoto()}
                  onText={() => create(toCanvas(v, area.w / 2, area.h / 2), 'text')}
                />
              ) : null}
              {selRect && edit ? (
                <MiniBar at={miniBarAt(selRect, area, mini.length)} tools={mini} />
              ) : null}
            </View>
          ) : (
            canvas
          )}
          {notice || uploads.sending ? (
            <Text variant="caption" style={styles.status} accessibilityLiveRegion="polite">
              {uploads.sending ? up.sending : notice}
            </Text>
          ) : null}
          {polish && edit && tool !== 'select' ? (
            <Text variant="caption" style={styles.status} accessibilityLiveRegion="polite">
              {POLISH_WORDS.place}
            </Text>
          ) : null}
          {polish ? (
            wide ? (
              <ToolBar tools={panels} />
            ) : edit ? (
              <ToolBar tools={[...insert, layersTool]} />
            ) : null
          ) : edit ? (
            <CanvasToolbar tools={selected.length ? selectionTools : pageTools} />
          ) : null}
          {c.doc.status === 'offline' && !offline ? (
            <Banner
              tone="info"
              title="Saved on this phone"
              message="We could not reach Tatva."
              action={
                <Button
                  size="sm"
                  variant="secondary"
                  fullWidth={false}
                  label="Retry"
                  onPress={c.retry}
                />
              }
            />
          ) : null}
        </View>
        <BottomSheet visible={sheet === 'more'} onClose={() => setSheet(null)} title="More options">
          {canCheck ? (
            <ListRow
              title={BOARD_CHECK_WORDS.title}
              onPress={() => setSheet('check')}
              testID="canvas-check"
            />
          ) : null}
          {/* SMC-15: what already stands on the screen as a tool is not listed here again. */}
          {polish && (edit || wide) ? null : (
            <ListRow title="Layers" onPress={() => setSheet('layers')} />
          )}
          {polish && wide ? null : (
            <>
              <ListRow title="Comments" onPress={() => setSheet('comments')} />
              <ListRow title="Versions" onPress={() => setSheet('versions')} />
            </>
          )}
          {productsOn ? (
            <ListRow
              title="What is on this moodboard"
              onPress={() => setSheet('products')}
              testID="canvas-products"
            />
          ) : null}
          {polish && planThis && edit ? (
            <ListRow title={CANVAS_WORDS.planThis} onPress={() => setSheet('plan')} />
          ) : null}
          {polish && !frames.length ? (
            <ListRow title="Present" disabled disabledReason={POLISH_WORDS.noFrames} />
          ) : null}
          {frames.length ? (
            <ListRow
              title="Present"
              onPress={() => {
                setSheet(null);
                setPresent(0);
              }}
            />
          ) : null}
          {c.canEdit && !offline ? (
            <ListRow title="Rename" onPress={() => setSheet('rename')} testID="canvas-rename" />
          ) : null}
          {c.meta?.role === 'owner' && !offline ? (
            <ListRow
              title="Delete canvas"
              onPress={() => {
                setSheet(null);
                setDeleting('ask');
              }}
              testID="canvas-delete"
            />
          ) : null}
        </BottomSheet>
        <WordsSheet
          key={`title-${c.meta?.title ?? ''}`}
          visible={sheet === 'rename'}
          title="Rename"
          label="Name"
          max={120}
          initial={c.meta?.title ?? ''}
          onClose={() => setSheet(null)}
          onSave={(title) => {
            setSheet(null);
            canvasDocsApi
              .rename(id, title)
              .then(c.renamed)
              .catch(() => setNotice('The name was not saved. Try again.'));
          }}
        />
        <Dialog
          visible={deleting !== null}
          title="Delete this canvas?"
          body="It goes away for everyone in the project, with everything on it."
          confirmLabel="Delete"
          submittingLabel="Deleting"
          destructive
          submitting={deleting === 'busy'}
          error={deleting === 'failed' ? 'It was not deleted. Try again.' : undefined}
          onConfirm={() => {
            setDeleting('busy');
            canvasDocsApi
              .remove(id)
              .then(() => router.back())
              .catch(() => setDeleting('failed'));
          }}
          onCancel={() => setDeleting(null)}
        />
        {polish && sheet === 'words' && one && words !== null ? (
          // SMC-15: typed words are kept however the sheet closes.
          <KeptWordsSheet
            key={one.id}
            text={words}
            max={one.type === 'text' ? 5000 : 2000}
            onClose={(text) => {
              setSheet(null);
              if (text !== words)
                c.apply([{ op: 'update', id: one.id, fields: { props: { ...one.props, text } } }]);
            }}
          />
        ) : null}
        {!polish && one && words !== null ? (
          <WordsSheet
            key={one.id}
            visible={sheet === 'words'}
            title="Your words"
            label="Words"
            max={2000}
            multiline
            initial={words === 'Note' || words === 'Text' ? '' : words}
            onClose={() => setSheet(null)}
            onSave={(text) => {
              setSheet(null);
              if (text !== words)
                c.apply([{ op: 'update', id: one.id, fields: { props: { ...one.props, text } } }]);
            }}
          />
        ) : null}
        <LayersSheet
          visible={sheet === 'layers'}
          onClose={() => setSheet(null)}
          sc={sc}
          canEdit={edit}
          selected={selected}
          onSelect={(i) => {
            setSelected([i]);
            setSheet(null);
          }}
          apply={c.apply}
        />
        {canCheck ? (
          <BoardCheckSheet
            visible={sheet === 'check'}
            onClose={() => setSheet(null)}
            docId={id}
            offline={offline}
            onSelect={selectFound}
          />
        ) : null}
        {productsOn ? (
          <ProductsSheet
            visible={sheet === 'products'}
            onClose={() => setSheet(null)}
            docId={id}
            offline={offline}
          />
        ) : null}
        {importsOn && edit ? (
          <AddSheet
            visible={sheet === 'add'}
            onClose={() => setSheet(null)}
            docId={id}
            interior={interior}
            inProject={!!c.meta?.project_id}
            centre={toCanvas(v, area.w / 2, area.h / 2)}
            offline={offline}
            onAdded={(n) => {
              setNotice(n ? IMPORT_WORDS.added(n) : IMPORT_WORDS.noneAdded);
              if (n) void c.reload();
            }}
            onCamera={() => addPhoto('camera')}
          />
        ) : null}
        {canStyle && edit && one && scene.canFade(one) ? (
          <OpacitySheet
            visible={sheet === 'opacity'}
            onClose={() => setSheet(null)}
            el={one}
            onProps={(props) => c.apply([{ op: 'update', id: one.id, fields: { props } }])}
          />
        ) : null}
        <CommentsSheet
          visible={sheet === 'comments'}
          onClose={() => setSheet(null)}
          docId={id}
          canComment={c.canComment && !offline}
          at={toCanvas(v, area.w / 2, area.h / 2)}
        />
        <VersionsSheet
          visible={sheet === 'versions'}
          onClose={() => setSheet(null)}
          docId={id}
          settled={c.doc.status === 'saved'}
          canEdit={edit}
          onRestored={() => void c.reload()}
        />
        {polish ? (
          <>
            <OverflowMenu
              visible={sheet === 'elements'}
              title={POLISH_WORDS.elements}
              items={[
                { label: 'Frame', icon: 'frame', onPress: () => setTool('frame') },
                { label: 'Note', icon: 'sticky', onPress: () => setTool('note') },
              ]}
              onClose={() => setSheet(null)}
            />
            <OverflowMenu
              visible={sheet === 'item' && selected.length > 0}
              title={
                selected.length > 1
                  ? POLISH_WORDS.moreItems(selected.length)
                  : POLISH_WORDS.moreItem
              }
              items={[
                ...selectionTools
                  .filter((t) => !alsoBeside(t))
                  .map(({ label, icon, onPress, disabled }) => ({
                    label,
                    icon,
                    onPress,
                    disabled,
                  })),
                {
                  label: POLISH_WORDS.moveResize,
                  icon: 'hand' as const,
                  disabled: !free.length,
                  disabledReason: POLISH_WORDS.lockedItem,
                  onPress: () => setSheet('move'),
                },
              ]}
              onClose={() => setSheet(null)}
            />
            <MoveSheet
              visible={sheet === 'move' && selected.length > 0}
              onClose={() => setSheet(null)}
              onMove={moveBy}
              onScale={scaleBy}
            />
          </>
        ) : null}
        {sheet === 'templates' ? (
          <FillSheet
            docId={id}
            projectId={c.meta?.project_id ?? null}
            places={scene.hasPlaces(sc)}
            saved={c.doc.status === 'saved'}
            onFilled={c.filled}
            undoable={c.fillUndoable}
            onUndo={c.undo}
            onClose={() => setSheet(null)}
          />
        ) : null}
        {sheet === 'plan' ? (
          <PlanThisSheet
            docId={id}
            projectId={c.meta?.project_id ?? null}
            onClose={() => setSheet(null)}
          />
        ) : null}
        <Dialog
          visible={edit && c.held > 0}
          title={CANVAS_WORDS.restore.title}
          body={CANVAS_WORDS.restore.body}
          confirmLabel={CANVAS_WORDS.restore.yes}
          cancelLabel={CANVAS_WORDS.restore.no}
          onConfirm={c.restore}
          onCancel={c.discard}
          // Android back leaves the question, and the changes, for next time.
          onRequestClose={() => router.back()}
        />
        <Dialog
          visible={c.doc.status === 'conflict'}
          title="This design changed on another device"
          body="Keep your changes, or use the version saved elsewhere."
          confirmLabel="Keep mine"
          cancelLabel="Use theirs"
          onConfirm={() => void c.keepMine()}
          onCancel={() => void c.useTheirs()}
        />
      </View>
    </DockedSheets.Provider>
  );
}

/** One text to write: a note's words, or the canvas's name. The phone could change neither. */
function WordsSheet({
  visible,
  title,
  label,
  max,
  multiline = false,
  initial,
  onClose,
  onSave,
}: {
  visible: boolean;
  title: string;
  label: string;
  max: number;
  multiline?: boolean;
  initial: string;
  onClose: () => void;
  onSave: (text: string) => void;
}) {
  const [text, setText] = useState(initial);
  return (
    <BottomSheet visible={visible} onClose={onClose} title={title}>
      <View style={styles.words}>
        <TextField
          label={label}
          value={text}
          onChangeText={setText}
          multiline={multiline}
          maxLength={max}
          testID="canvas-words"
        />
        <Button
          label="Save"
          disabled={!text.trim()}
          onPress={() => onSave(text.trim())}
          testID="canvas-words-save"
        />
      </View>
    </BottomSheet>
  );
}

async function importPhoto(
  docId: string,
  fileId: string,
  at: { x: number; y: number },
): Promise<boolean> {
  try {
    const { api } = await import('@/lib/api');
    const { CanvasOpResult } = await import('@tatva/contracts');
    await api.request(`/canvas/documents/${encodeURIComponent(docId)}/import`, {
      method: 'POST',
      body: { source: 'file', file_id: fileId, x: Math.round(at.x), y: Math.round(at.y) },
      schema: CanvasOpResult,
      screenId: 'B-04',
    });
    return true;
  } catch {
    return false;
  }
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: color.bgPage },
  row: { flexDirection: 'row' },
  words: { gap: space[16] },
  status: { paddingHorizontal: space[16], paddingVertical: space[4] },
  canvas: { flex: 1, overflow: 'hidden' },
  barBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.float,
  },
  dim: { opacity: 0.4 },
  // MB-04: a smart guide, one hairline in the selection colour.
  guide: { position: 'absolute', backgroundColor: color.borderSelected },
  handle: {
    position: 'absolute',
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
    borderWidth: 2,
    borderColor: color.borderSelected,
    backgroundColor: color.surfaceRaised,
  },
  empty: {
    position: 'absolute',
    top: '45%',
    alignSelf: 'center',
    textAlign: 'center',
    paddingHorizontal: space[24],
  },
  presentBar: {
    position: 'absolute',
    bottom: space[16],
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[8],
    backgroundColor: color.surfaceRaised,
    borderRadius: radius.float,
    paddingHorizontal: space[12],
  },
});
