import { scene } from '@tatva/core';
import {
  COPIED_REFERENCE_WARNING as COPIED_WARNING,
  DECLARED_AI_COPY,
  type DeclaredAi,
  GENERATED_PICTURE_LABEL as GENERATED_LABEL,
  OUTPUT_LEVEL_LABELS,
} from '@tatva/contracts';
import { type ComponentProps, memo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Line, Polygon } from 'react-native-svg';
import { BADGE_BG, BADGE_FG, canvasColour, MATCH_WORDS } from '@/lib/canvas/palette';
import { radius, space } from '@/theme';
import { Text as AppText } from '../Text';
import { CanvasImage } from './CanvasImage';

/**
 * Words on the page are part of the picture: each piece has a fixed size in canvas units and the
 * page is enlarged by pinching. Grown by the phone's text size they ran out of their pieces.
 */
const Text = (props: ComponentProps<typeof AppText>) => (
  <AppText {...props} maxFontSizeMultiplier={1} />
);

/**
 * G-17: the shared canvas scene drawn with plain views (09_CANVAS sections 3 and 13). Children sit
 * inside their parent (boxes are relative to it); frames clip; siblings are ordered by fractional z;
 * rotation turns an element about its own box. Views rather than SVG for the whole scene because
 * private pictures need the bearer header that only `Image` sends (recorded in G-17-RECORD.md).
 * "Made with Tatva AI", match labels and credits are always drawn; a price never is.
 */
export interface SceneViewProps {
  docId: string;
  sc: Map<string, scene.SceneElement>;
  files: Map<string, string | null>;
  selected: readonly string[];
  visible: ReadonlySet<string>;
  /** The zoom, so the line around a chosen item stays as thick on screen however far out. */
  scale?: number;
  /** SMC-07 C: what each picture's own file said about AI, by file. */
  declared: ReadonlyMap<string, DeclaredAi>;
  /** Empty template places say what to add; only while the moodboard is being edited. */
  places?: boolean;
  /** Where `docId` lives: a canvas (the default) or a template. */
  from?: 'documents' | 'templates';
  /** Moves everything on the page right and down, so it lies inside the box ScenePage gives it. */
  origin?: number;
  /** A screen reader's double-tap on an item. Must keep its identity: a drawn item is not drawn again for it. */
  onChoose?: (id: string) => void;
}

/** The label for a picture whose own file says AI was used; a Tatva AI picture keeps its own mark. */
function declaredLabel(
  e: scene.SceneElement,
  fileId: string | null | undefined,
  declared: ReadonlyMap<string, DeclaredAi>,
): string {
  const said = e.props.made_with_ai || !fileId ? undefined : declared.get(fileId);
  return said ? DECLARED_AI_COPY[said].label : '';
}

export function describe(e: scene.SceneElement, parentName?: string, said = ''): string {
  const p = e.props;
  const kind =
    e.type === 'plan_snapshot'
      ? 'Plan'
      : e.type === 'swatch'
        ? 'Colour'
        : e.type === 'sticky'
          ? 'Note'
          : e.type.charAt(0).toUpperCase() + e.type.slice(1);
  const name =
    typeof p.name === 'string' ? p.name : typeof p.text === 'string' ? p.text.slice(0, 40) : '';
  const parts = [
    kind,
    name,
    p.generated
      ? `${GENERATED_LABEL}, ${OUTPUT_LEVEL_LABELS[1]}`
      : p.made_with_ai
        ? `Made with Tatva AI, ${OUTPUT_LEVEL_LABELS[1]}, ${scene.TATVA_AI_LABEL}`
        : said,
    scene.isSuggested(e) ? scene.SUGGESTED_LABEL : '',
    typeof p.match === 'string' && p.from === 'design' ? (MATCH_WORDS[p.match] ?? '') : '',
    parentName ? `in frame ${parentName}` : '',
  ];
  return parts.filter(Boolean).join(', ');
}

/**
 * What a screen reader says for an item. The item is one stop, so words drawn in it are not read by
 * themselves: whatever is drawn is said here, a note to its end, and whose picture it is.
 */
export function spoken(e: scene.SceneElement, parentName?: string, said = ''): string {
  const p = e.props;
  const words = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const whole =
    (e.type === 'text' || e.type === 'sticky') && words(p.text)
      ? { ...e, props: { ...p, name: words(p.text) } }
      : e.type === 'swatch' && !words(p.name)
        ? { ...e, props: { ...p, name: words(p.hex) } }
        : e;
  return [
    describe(whole, undefined, said),
    e.type === 'swatch' && p.family !== p.name ? words(p.family) : '',
    e.type === 'product' ? words(p.size_line) : '',
    p.made_with_ai === true &&
    (p.generated as { copied_reference?: boolean } | undefined)?.copied_reference
      ? COPIED_WARNING
      : '',
    e.type === 'image' && words(p.credit) ? `by ${words(p.credit)}` : '',
    parentName ? `in frame ${parentName}` : '',
  ]
    .filter(Boolean)
    .join(', ');
}

/** Half the side of the box behind a moving page. Things further from the start than this are drawn but not read. */
const REACH = 20_000;

/**
 * A page that is moved and zoomed. Android leaves whatever lies outside its parent's box out of what
 * a screen reader can reach, and a box holding only placed items has no height, so nothing on a
 * moodboard was ever read. The box reaches past the drawing on every side; what is seen is the same.
 */
export function ScenePage({
  at,
  testID,
  ...props
}: SceneViewProps & { at: { x: number; y: number; scale: number }; testID?: string }) {
  return (
    <View
      testID={testID}
      pointerEvents="box-none"
      style={[
        styles.page,
        { transform: [{ translateX: at.x }, { translateY: at.y }, { scale: at.scale }] },
      ]}
    >
      <SceneView {...props} origin={REACH} />
    </View>
  );
}

export function SceneView(props: SceneViewProps) {
  return (
    <>
      {scene.childrenOf(props.sc, null).map((e) => (
        <Node key={e.id} e={e} {...props} />
      ))}
    </>
  );
}

type NodeProps = SceneViewProps & { e: scene.SceneElement };

const ACTIVATE = [{ name: 'activate' }];

/** Each parent's children, found once per scene rather than once per item. */
const INDEX = new WeakMap<scene.Scene, Map<string, scene.SceneElement[]>>();
function childrenIn(sc: scene.Scene, id: string): scene.SceneElement[] {
  let index = INDEX.get(sc);
  if (!index) {
    index = new Map();
    for (const e of sc.values())
      if (e.parent_id) index.set(e.parent_id, [...(index.get(e.parent_id) ?? []), e]);
    INDEX.set(sc, index);
  }
  return index.get(id) ?? [];
}

/**
 * MB-04 AC-1: while one item is dragged only that item (and the page it is on) is drawn again. An
 * item is the same when nothing it draws changed: itself, what is on it, its file, whether it is
 * chosen, whether it is on screen.
 */
function sameNode(a: NodeProps, b: NodeProps): boolean {
  if (a.docId !== b.docId || a.from !== b.from || a.declared !== b.declared) return false;
  if (a.places !== b.places) return false;
  if (scene.creditInside(a.sc, a.e.id) !== scene.creditInside(b.sc, b.e.id)) return false;
  const parent = (p: NodeProps) => (p.e.parent_id ? p.sc.get(p.e.parent_id)?.props.name : null);
  if (parent(a) !== parent(b)) return false;
  const same = (x: scene.SceneElement, y: scene.SceneElement): boolean => {
    if (x !== y || a.files.get(x.id) !== b.files.get(x.id)) return false;
    if (a.visible.has(x.id) !== b.visible.has(x.id)) return false;
    const chosen = b.selected.includes(x.id);
    if (a.selected.includes(x.id) !== chosen || (chosen && a.scale !== b.scale)) return false;
    const was = childrenIn(a.sc, x.id);
    const now = childrenIn(b.sc, x.id);
    return was.length === now.length && was.every((c, i) => same(c, now[i]!));
  };
  return same(a.e, b.e);
}

// The inner name differs on purpose: called Node, the items on a page would use the plain one, not the memo.
const Node = memo(function DrawnNode({ e, ...props }: NodeProps) {
  // G-17 gap: a hidden layer (hidden on the web, saved for everyone) is not drawn, nor what it holds.
  if (e.hidden) return null;
  const p = e.props;
  const children = scene.childrenOf(props.sc, e.id);
  const parent = e.parent_id ? props.sc.get(e.parent_id) : undefined;
  const said = declaredLabel(e, props.files.get(e.id), props.declared);
  const label = spoken(
    e,
    typeof parent?.props.name === 'string' ? parent.props.name : undefined,
    said,
  );
  const from = e.parent_id ? 0 : (props.origin ?? 0);
  const box = {
    position: 'absolute' as const,
    left: e.x + from,
    top: e.y + from,
    width: Math.max(1, e.w),
    height: Math.max(1, e.h),
    transform: e.rotation ? [{ rotate: `${e.rotation}deg` }] : [],
  };
  const sel = props.selected.includes(e.id);
  const { onChoose } = props;
  /**
   * One stop per item for a screen reader, with its name said once. What holds items is not a stop and
   * has no name: it would take the stop from what is inside it, and each item says which page it is on.
   */
  const holds = children.some((c) => !c.hidden);
  const stop = holds
    ? { testID: `el-${e.id}` }
    : {
        accessible: true,
        accessibilityLabel: label,
        testID: `el-${e.id}`,
        ...(onChoose
          ? {
              accessibilityState: { selected: sel },
              accessibilityActions: ACTIVATE,
              onAccessibilityAction: () => onChoose(e.id),
            }
          : null),
      };
  const line = { borderWidth: 2 / (props.scale ?? 1) };
  const fileId = props.files.get(e.id) ?? (typeof p.file_id === 'string' ? p.file_id : null);
  let body: React.ReactNode = null;
  switch (e.type) {
    case 'frame':
      return (
        <View
          style={[
            box,
            {
              backgroundColor: canvasColour(p.fill, 'white'),
              overflow: p.clip === false ? 'visible' : 'hidden',
            },
            // W2.03: a Tatva AI room picture's frame is dashed, never like a reference picture's.
            p.generated
              ? { borderStyle: 'dashed', borderWidth: 2, borderColor: canvasColour('ink', 'ink') }
              : null,
          ]}
          {...stop}
        >
          {p.generated ? (
            <View style={styles.badge}>
              <Text variant="caption" style={{ color: BADGE_FG }}>
                {`${GENERATED_LABEL}, ${OUTPUT_LEVEL_LABELS[1]}`}
              </Text>
            </View>
          ) : null}
          {children.map((c) => (
            <Node key={c.id} e={c} {...props} />
          ))}
          {props.places && scene.emptyPlace(props.sc, e.id) && typeof p.name === 'string' ? (
            <View style={styles.place}>
              <Text
                variant="label"
                numberOfLines={2}
                // In canvas units, like everything on the page: it grows and shrinks with the place.
                style={{
                  color: canvasColour('ink', 'ink'),
                  textAlign: 'center',
                  fontSize: Math.min(28, e.w / 8),
                  lineHeight: Math.min(28, e.w / 8) * 1.3,
                }}
              >
                {`+ ${p.name}`}
              </Text>
            </View>
          ) : null}
          {scene.isSuggested(e) ? (
            <View style={[styles.badge, { top: scene.suggestedTop(e) }]}>
              <Text variant="caption" style={{ color: BADGE_FG }}>
                {scene.SUGGESTED_LABEL}
              </Text>
            </View>
          ) : null}
          {sel ? <View pointerEvents="none" style={[styles.selected, line]} /> : null}
        </View>
      );
    case 'group':
      return (
        <View style={box} {...stop}>
          {children.map((c) => (
            <Node key={c.id} e={c} {...props} />
          ))}
          {sel ? <View pointerEvents="none" style={[styles.selected, line]} /> : null}
        </View>
      );
    case 'shape':
      body = (
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: canvasColour(p.fill, 'sage'),
              borderColor: canvasColour(p.stroke, 'ink'),
              borderWidth: p.stroke === 'none' ? 0 : Number(p.stroke_width ?? 1),
              borderRadius: p.shape === 'ellipse' ? 9999 : 0,
              opacity: scene.opacityOf(p),
            },
          ]}
        />
      );
      break;
    case 'sticky':
      body = (
        <View
          style={[
            StyleSheet.absoluteFill,
            styles.pad,
            { backgroundColor: canvasColour(p.colour ?? 'sand', 'sand') },
          ]}
        >
          <Text variant="body">{typeof p.text === 'string' ? p.text : ''}</Text>
        </View>
      );
      break;
    case 'text':
      body = (
        <Text
          variant={p.size === 'l' ? 'title2' : p.size === 's' ? 'caption' : 'body'}
          style={{
            opacity: scene.opacityOf(p),
            color: canvasColour(p.colour, 'ink'),
            textAlign:
              p.align === 'right'
                ? 'right'
                : p.align === 'centre' || p.align === 'center'
                  ? 'center'
                  : 'left',
          }}
        >
          {typeof p.text === 'string' ? p.text : ''}
        </Text>
      );
      break;
    case 'line': {
      const pts = Array.isArray(p.points) ? (p.points as number[]) : [0, 0, e.w, e.h];
      const stroke = canvasColour(p.stroke, 'ink');
      const [x1, y1, x2, y2] = pts.slice(-4) as [number, number, number, number];
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const s = 10;
      body = (
        <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
          <Line
            x1={pts[0]}
            y1={pts[1]}
            x2={x2}
            y2={y2}
            stroke={stroke}
            strokeWidth={Number(p.stroke_width ?? 2)}
          />
          {p.arrow ? (
            <Polygon
              points={`${x2},${y2} ${x2 - s * Math.cos(ang - 0.4)},${y2 - s * Math.sin(ang - 0.4)} ${x2 - s * Math.cos(ang + 0.4)},${y2 - s * Math.sin(ang + 0.4)}`}
              fill={stroke}
            />
          ) : null}
        </Svg>
      );
      break;
    }
    case 'swatch': {
      const hex =
        typeof p.hex === 'string' && /^#[0-9a-f]{6}$/i.test(p.hex)
          ? p.hex
          : canvasColour('sand', 'sand');
      body = (
        <View style={[StyleSheet.absoluteFill, styles.card]}>
          <View style={{ flex: 2, backgroundColor: hex, opacity: scene.opacityOf(p) }} />
          <View style={styles.pad}>
            <Text variant="caption">{typeof p.name === 'string' ? p.name : hex}</Text>
            {typeof p.family === 'string' && p.family !== p.name ? (
              <Text variant="caption" tone="secondary">
                {p.family}
              </Text>
            ) : null}
          </View>
        </View>
      );
      break;
    }
    case 'image':
    case 'product':
    case 'plan_snapshot': {
      const card = e.type === 'product';
      const label2 =
        card && p.from === 'design' && typeof p.match === 'string' ? MATCH_WORDS[p.match] : null;
      body = (
        <View
          style={[
            StyleSheet.absoluteFill,
            card
              ? styles.card
              : // A faded picture shows the canvas through it, not its own ground.
                {
                  backgroundColor:
                    fileId && scene.opacityOf(p) < 1 ? undefined : canvasColour('sand', 'sand'),
                },
          ]}
        >
          <View style={{ flex: card ? 2 : 1, overflow: 'hidden' }}>
            {fileId ? (
              <CanvasImage
                docId={props.docId}
                from={props.from}
                fileId={fileId}
                onScreen={props.visible.has(e.id)}
                label={label}
                look={p}
              />
            ) : null}
          </View>
          {card ? (
            <View style={styles.pad}>
              <Text variant="body">{typeof p.name === 'string' ? p.name : 'Product'}</Text>
              {label2 ? (
                <Text variant="caption" tone="secondary">
                  {label2}
                </Text>
              ) : null}
              {typeof p.size_line === 'string' ? (
                <Text variant="caption" tone="secondary">
                  {p.size_line}
                </Text>
              ) : null}
            </View>
          ) : null}
          {said ? (
            <View style={styles.badge}>
              <Text variant="caption" style={{ color: BADGE_FG }}>
                {said}
              </Text>
            </View>
          ) : null}
          {p.made_with_ai === true ? (
            <View style={styles.badge}>
              <Text variant="caption" style={{ color: BADGE_FG }}>
                {p.generated ? GENERATED_LABEL : 'Made with Tatva AI'}
              </Text>
              {/* W1.01: the level words with the mark, as in exports and share pages. */}
              <Text variant="caption" style={{ color: BADGE_FG }}>
                {OUTPUT_LEVEL_LABELS[1]}
              </Text>
              {/* AI-12: the one label travels with a concept picture put on a moodboard. */}
              {p.generated ? null : (
                <Text variant="caption" style={{ color: BADGE_FG }}>
                  {scene.TATVA_AI_LABEL}
                </Text>
              )}
              {(p.generated as { copied_reference?: boolean } | undefined)?.copied_reference ? (
                <Text variant="caption" style={{ color: BADGE_FG }}>
                  {COPIED_WARNING}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>
      );
      break;
    }
    default:
      break;
  }
  return (
    <View style={box} {...stop}>
      {body}
      {e.type === 'image' && typeof p.credit === 'string' && p.credit ? (
        scene.creditInside(props.sc, e.id) ? (
          <View style={styles.creditInside}>
            <Text variant="caption" style={{ color: BADGE_FG }}>
              {p.credit}
            </Text>
          </View>
        ) : (
          <Text variant="caption" tone="secondary" style={styles.credit} numberOfLines={1}>
            {p.credit}
          </Text>
        )
      ) : null}
      {sel ? <View pointerEvents="none" style={[styles.selected, line]} /> : null}
    </View>
  );
}, sameNode);

const styles = StyleSheet.create({
  page: {
    position: 'absolute',
    left: -REACH,
    top: -REACH,
    width: 2 * REACH,
    height: 2 * REACH,
    transformOrigin: [REACH, REACH, 0],
  },
  pad: { padding: space[8] },
  card: {
    backgroundColor: canvasColour('white', 'white'),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: canvasColour('muted', 'muted'),
  },
  badge: {
    position: 'absolute',
    left: 8,
    top: 8,
    backgroundColor: BADGE_BG,
    borderRadius: radius.xs,
    paddingHorizontal: 6, // token-lint-ignore: badge inset between space[4] and space[8], kept as shipped
    paddingVertical: space[2],
  },
  place: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    padding: space[8],
  },
  credit: { position: 'absolute', left: 4, top: '100%' },
  // In a template's place, or at the foot of a page, the line below would be cut off.
  creditInside: {
    position: 'absolute',
    left: 0,
    bottom: 0,
    maxWidth: '100%',
    backgroundColor: BADGE_BG,
    paddingHorizontal: space[4],
    paddingVertical: space[2],
  },
  selected: {
    ...StyleSheet.absoluteFill,
    borderColor: canvasColour('accent', 'accent'),
  },
});
