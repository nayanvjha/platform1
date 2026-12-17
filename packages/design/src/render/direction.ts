import type {
  DesignSceneAny,
  LibraryMaterial,
  RoomDirection,
  RoomDirectionAnswer,
  RoomLight,
  RoomMaterialChoice,
  ValidationReport,
} from '@tatva/contracts';
import { footprint, normaliseDegrees } from '../geometry';
import { DEMO_MATERIALS, libraryItem, libraryMaterial } from '../library';
import { upgradeScene } from '../outline';
import { roomCameras, type RoomCamera } from './camera';
import { renderRoom, type RoomRender } from './raster';
import { roomModel } from './room-model';

/**
 * The words between the room and the two models. Claude reads `visualFacts` and answers from closed
 * lists (`RoomDirectionAnswer`); `acceptDirection` keeps only what the lists and the room allow;
 * `pictureWords` writes the image model's instruction. The instruction carries no sizes: the exact
 * drawing does. Pure and deterministic.
 */

/** What each view shows, best first: the view with most of the room's pieces in it. */
export function viewsOf(scene: DesignSceneAny): { camera: RoomCamera; sees: string[] }[] {
  const model = roomModel(scene);
  return roomCameras(scene)
    .map((camera) => {
      const r = renderRoom(model, camera, { width: 168, height: 112, smooth: false });
      const count = new Map<number, number>();
      for (const v of r.part) count.set(v, (count.get(v) ?? 0) + 1);
      const seen = model.parts
        .map((p, i) => ({ p, share: (count.get(i + 1) ?? 0) / r.part.length }))
        .filter((x) => x.p.kind === 'piece' && x.share > 0.004);
      // A piece filling the front of the picture hides the room, so shares stop counting at a fifth.
      const score =
        seen.length +
        seen.reduce((s, x) => s + Math.min(0.2, x.share), 0) -
        (camera.id === 'above' ? 99 : 0);
      return { camera, sees: seen.map((x) => x.p.id), score };
    })
    .sort((a, b) => b.score - a.score)
    .map(({ camera, sees }) => ({ camera, sees }));
}

const SURFACES = ['floor', 'wall', 'ceiling'] as const;
type Surface = (typeof SURFACES)[number];
const SURFACE_LABEL: Record<Surface, string> = {
  floor: 'Floor',
  wall: 'Walls',
  ceiling: 'Ceiling',
};
const SURFACE_FAMILIES: Record<Surface, readonly LibraryMaterial['family'][]> = {
  floor: ['wood', 'tile', 'stone'],
  wall: ['paint'],
  ceiling: ['paint', 'gypsum'],
};
/** Wood made for furniture, or a floor, named by its id. */
const FLOOR_ONLY = new Set(['floor-oak', 'tile-vitrified-ivory', 'tile-grey']);

export function materialsFor(scene: DesignSceneAny, target: string): LibraryMaterial[] {
  if ((SURFACES as readonly string[]).includes(target)) {
    const s = target as Surface;
    return DEMO_MATERIALS.filter(
      (m) =>
        SURFACE_FAMILIES[s].includes(m.family) && (m.family !== 'wood' || m.id === 'floor-oak'),
    );
  }
  const piece = scene.objects.find((o) => o.id === target);
  if (!piece) return [];
  const item = libraryItem(piece.catalog_id);
  const families = new Set(
    (item?.material_ids ?? []).map((id) => libraryMaterial(id)?.family).filter(Boolean),
  );
  const own = new Set(item?.material_ids ?? []);
  return DEMO_MATERIALS.filter(
    (m) => own.has(m.id) || (families.has(m.family) && !FLOOR_ONLY.has(m.id)),
  );
}

const currentMaterial = (scene: DesignSceneAny, target: string): string | null => {
  if (target === 'floor') return scene.room.floor_material_id;
  if (target === 'wall') return scene.room.wall_material_id;
  if (target === 'ceiling') return scene.ceiling.material_id;
  return scene.objects.find((o) => o.id === target)?.material_id ?? null;
};
const targetLabel = (scene: DesignSceneAny, target: string): string =>
  (SURFACES as readonly string[]).includes(target)
    ? SURFACE_LABEL[target as Surface]
    : (scene.objects.find((o) => o.id === target)?.label ?? target);

/** The stored room as facts for Claude, with the closed lists it must answer from. */
const FACES: Record<number, string> = { 0: 'bottom', 90: 'left', 180: 'top', 270: 'right' };

/** Where a piece stands, in words a reader cannot mix up: the walls it touches and the way it faces. */
function standing(scene: DesignSceneAny, o: DesignSceneAny['objects'][number]): string {
  const poly = footprint(o);
  const [xs, ys] = [poly.map((p) => p.x), poly.map((p) => p.y)];
  const gaps = [
    ['left', Math.min(...xs)],
    ['right', scene.room.width.value_mm - Math.max(...xs)],
    ['top', Math.min(...ys)],
    ['bottom', scene.room.depth.value_mm - Math.max(...ys)],
  ] as const;
  const at = gaps.filter(([, gap]) => gap < 80).map(([wall]) => `the ${wall} wall`);
  const faces = FACES[normaliseDegrees(o.rotation_deg)];
  return `${at.length ? `against ${at.join(' and ')}` : 'free of every wall'}${faces ? `, its front towards the ${faces} wall` : ''}`;
}

export function visualFacts(
  scene: DesignSceneAny,
  report: ValidationReport,
  views: ReturnType<typeof viewsOf>,
): string {
  const { room } = scene;
  const size = (m: { value_mm: number; state: string }) =>
    `${m.value_mm} mm${m.state === 'estimated' ? ' (estimated)' : ''}`;
  const targets = [...SURFACES, ...scene.objects.map((o) => o.id)];
  return [
    `Room: ${room.room_type}, ${size(room.width)} from left to right, ${size(room.depth)} from top to bottom, ceiling ${size(room.ceiling_height)}. x runs right and y runs down from the top left corner.`,
    `Openings: ${room.openings.map((o) => `${o.id} is a ${o.kind} in the ${{ north: 'top', south: 'bottom', west: 'left', east: 'right' }[o.wall]} wall, ${o.width.value_mm} wide, starting ${o.offset_mm} along${o.kind !== 'door' ? '' : o.swing === 'sliding' ? ', sliding' : o.swing?.startsWith('in') ? ', opening into the room' : o.swing === 'out' ? ', opening outwards' : ''}`).join('; ') || 'none'}.`,
    `Pieces: ${scene.objects.map((o) => `${o.id} is "${o.label}" (${o.category}), ${o.width_mm} by ${o.depth_mm} by ${o.height_mm} high, centre at ${Math.round(o.x_mm)}, ${Math.round(o.y_mm)}, ${standing(scene, o)}`).join('; ') || 'none'}.`,
    `Checks already done by code: ${
      report.findings
        .filter((f) => f.severity !== 'info')
        .slice(0, 8)
        .map((f) => f.message.replace(/\.+$/, ''))
        .join(' | ') || 'nothing to fix'
    }.`,
    'A concern must follow from the facts above: a piece against a wall is not in the middle of the room, and a door that opens outwards takes no floor here.',
    'Finishes. For each target: what is recorded, then the ids you may choose from.',
    ...targets.map((t) => {
      const list = materialsFor(scene, t)
        .map((m) => `${m.id} (${m.label})`)
        .join(', ');
      return `- ${t} = ${targetLabel(scene, t)}: recorded ${currentMaterial(scene, t) ?? 'none'}; choose from ${list || 'nothing'}`;
    }),
    `Views: ${views.map((v) => `${v.camera.id} (${v.camera.label}) shows ${v.sees.join(', ') || 'no pieces'}`).join('; ')}.`,
  ].join('\n');
}

const FALLBACK: Record<Surface, string> = {
  floor: 'tile-vitrified-ivory',
  wall: 'paint-ivory',
  ceiling: 'gypsum-white',
};

/** Tatva's own plain choices, used when Claude cannot answer. */
export function codeDirection(
  scene: DesignSceneAny,
  carried: Record<string, string>,
): RoomDirection {
  const choices: RoomMaterialChoice[] = [];
  for (const t of [...SURFACES, ...scene.objects.map((o) => o.id)]) {
    if (currentMaterial(scene, t)) continue;
    const id =
      carried[t] ??
      ((SURFACES as readonly string[]).includes(t)
        ? FALLBACK[t as Surface]
        : libraryItem(scene.objects.find((o) => o.id === t)!.catalog_id)?.default_material_id);
    const m = libraryMaterial(id);
    if (m)
      choices.push({
        target: t,
        target_label: targetLabel(scene, t),
        material_id: m.id,
        material_label: m.label,
        why: carried[t] ? 'Kept from your last picture of this room.' : 'A plain, easy choice.',
        applied: true,
      });
  }
  return {
    source: 'code',
    title: 'A calm, natural room',
    summary: 'Your own finishes where you chose them, and plain, easy choices for the rest.',
    light: 'daylight',
    light_why: '',
    materials: choices,
    concerns: [],
    camera_id: null,
    camera_why: '',
  };
}

const NUMBERY = /\d|₹|\b(?:rs|inr|mm|cm|feet|foot|inch(?:es)?|met(?:re|er)s?)\b/i;

/**
 * Keeps what Claude chose only where it named a real part of the room and a finish from that part's
 * list. A finish the member recorded is never replaced: a different idea stays a suggestion.
 * Finishes carried from an earlier picture win over a new guess, so the room stays the same room.
 */
export function acceptDirection(
  scene: DesignSceneAny,
  answer: RoomDirectionAnswer,
  carried: Record<string, string>,
): { direction: RoomDirection; dropped: string[] } {
  const base = codeDirection(scene, carried);
  const dropped: string[] = [];
  const materials = new Map(base.materials.map((m) => [m.target, m]));
  for (const c of answer.materials) {
    const allowed = materialsFor(scene, c.target);
    const m = allowed.find((x) => x.id === c.material_id);
    if (!m) {
      dropped.push(`${c.target}:${c.material_id}`);
      continue;
    }
    const recorded = currentMaterial(scene, c.target);
    if (recorded === m.id || (!recorded && carried[c.target])) continue;
    materials.set(c.target, {
      target: c.target,
      target_label: targetLabel(scene, c.target),
      material_id: m.id,
      material_label: m.label,
      why: NUMBERY.test(c.why) ? '' : c.why,
      applied: !recorded,
    });
  }
  const views = new Set(roomCameras(scene).map((c) => c.id));
  const camera = answer.camera_id && views.has(answer.camera_id) ? answer.camera_id : null;
  return {
    dropped,
    direction: {
      source: 'tatva_ai',
      // Sizes and prices come from code, never from a model's sentence.
      title: NUMBERY.test(answer.title) ? base.title : answer.title,
      summary: NUMBERY.test(answer.summary) ? base.summary : answer.summary,
      light: answer.light,
      light_why: NUMBERY.test(answer.light_why) ? '' : answer.light_why,
      materials: [...materials.values()],
      concerns: answer.concerns.filter((c) => !NUMBERY.test(c)),
      camera_id: camera,
      camera_why: camera && !NUMBERY.test(answer.camera_why) ? answer.camera_why : '',
    },
  };
}

/** The room with the direction's finishes put where none was recorded. The layout is untouched. */
export function dressScene<S extends DesignSceneAny>(scene: S, direction: RoomDirection): S {
  const pick = new Map(
    direction.materials.filter((m) => m.applied).map((m) => [m.target, m.material_id]),
  );
  return {
    ...scene,
    room: {
      ...scene.room,
      floor_material_id: scene.room.floor_material_id ?? pick.get('floor') ?? null,
      wall_material_id: scene.room.wall_material_id ?? pick.get('wall') ?? null,
    },
    ceiling: {
      ...scene.ceiling,
      material_id: scene.ceiling.material_id ?? pick.get('ceiling') ?? null,
    },
    objects: scene.objects.map((o) => ({
      ...o,
      material_id: o.material_id ?? pick.get(o.id) ?? null,
    })),
  };
}

const LIGHT_WORDS: Record<RoomLight, string> = {
  daylight:
    'Light it as a bright, clear day: soft natural daylight filling the room, gentle shadows, no lamps needed.',
  evening:
    'Light it as evening: it is dark outside, and warm lamplight and ceiling light fill the room with soft pools of light.',
  warm_indirect:
    'Light it with warm, indirect light washing softly down the walls from hidden sources near the ceiling, calm and even, with no visible fittings added on the floor.',
  soft_overcast: 'Light it as a soft, cloudy day: even, cool, gentle light with faint shadows.',
};

const ROOM_WORDS: Record<string, string> = {
  living: 'living room',
  bedroom: 'bedroom',
  master_bedroom: 'main bedroom',
  kids_bedroom: "children's bedroom",
  kitchen: 'kitchen',
  dining: 'dining room',
  bathroom: 'bathroom',
  balcony: 'balcony',
  study: 'study',
  pooja: 'prayer room',
  foyer: 'entrance hall',
  utility: 'utility room',
  other: 'room',
};

/** Pieces that are not made in a room finish. */
const MADE_OF: readonly [string, string][] = [
  [
    'shower-',
    'clear, see-through glass panels between the thin metal frame drawn, with the shower head inside',
  ],
  ['wc-', 'in glossy white ceramic'],
  ['fridge-', 'in a smooth, light metal finish'],
];

/** A label without its sizes ("Low TV unit, 1.8 m" reads "low TV unit"). */
export const plainLabel = (label: string): string => {
  const cut = label
    .split(',')
    .filter((p) => !/\d/.test(p))
    .join(',')
    .replace(/\S*\d\S*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const s = cut || 'piece of furniture';
  return /^[A-Z]{2}/.test(s) ? s : s[0]!.toLowerCase() + s.slice(1);
};
const article = (w: string) => (/^[aeiou]/i.test(w) ? 'an' : 'a');

/** The room's part of the instruction: what each thing in the drawing is, from left to right. */
export function pictureWords(
  scene: DesignSceneAny,
  direction: RoomDirection,
  light: RoomLight,
  render: RoomRender,
): string {
  const dressed = upgradeScene(dressScene(scene, direction));
  const { width: W, height: H, part, parts } = render;
  const seen = new Map<number, { n: number; x: number }>();
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const v = part[y * W + x]!;
      if (!v) continue;
      const s = seen.get(v) ?? { n: 0, x: 0 };
      s.n += 1;
      s.x += x;
      seen.set(v, s);
    }
  const inView = [...seen]
    .map(([v, s]) => ({ part: parts[v - 1]!, share: s.n / (W * H), x: s.x / s.n / W }))
    .filter((s) => s.share > 0.002);
  const side = (x: number) =>
    x < 0.34 ? 'on the left' : x > 0.66 ? 'on the right' : 'in the middle of the picture';
  const name = (id: string | null) => libraryMaterial(id)?.label.toLowerCase() ?? null;
  const out: string[] = [];
  const type = ROOM_WORDS[dressed.room.room_type] ?? 'room';
  out.push(`This is ${article(type)} ${type} in an Indian home.`);
  const surfaces = [
    dressed.room.floor_material_id && `the floor is ${name(dressed.room.floor_material_id)}`,
    dressed.room.wall_material_id && `the walls are ${name(dressed.room.wall_material_id)}`,
    dressed.ceiling.material_id && `the ceiling is ${name(dressed.ceiling.material_id)}`,
  ].filter(Boolean);
  if (surfaces.length) {
    const t = surfaces.join(', ');
    out.push(`${t[0]!.toUpperCase()}${t.slice(1)}.`);
  }
  for (const s of inView.filter((i) => i.part.kind === 'piece').sort((a, b) => a.x - b.x)) {
    const o = dressed.objects.find((x) => x.id === s.part.id);
    if (!o) continue;
    const label = plainLabel(o.label);
    const finish = name(o.material_id);
    const made = MADE_OF.find(([id]) => o.catalog_id.startsWith(id))?.[1];
    out.push(`The ${label} ${side(s.x)} is ${made ?? (finish ? `in ${finish}` : 'as drawn')}.`);
  }
  const doors = inView.filter((i) => i.part.kind === 'door').length;
  const windows = inView.filter((i) => i.part.kind === 'window').length;
  const count = (n: number, w: string) =>
    n === 0
      ? `no ${w}`
      : n === 1
        ? `one ${w}`
        : `${['two', 'three', 'four', 'five'][n - 2] ?? 'several'} ${w}s`;
  out.push(
    `The picture shows ${count(doors, 'door')} and ${count(windows, 'window')}, and only the furniture named here.`,
  );
  out.push(LIGHT_WORDS[light]);
  return out.join(' ');
}

/** Plain lines for what is wrong, sent with the one correction. */
export function correctionWords(problems: readonly string[]): string {
  return problems.length
    ? `An earlier try went wrong: ${problems.join('; ')}. This time follow the drawing exactly on these points.`
    : '';
}
