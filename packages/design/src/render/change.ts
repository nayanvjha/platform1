import type {
  DesignSceneAny,
  Opening,
  RoomCameraId,
  RoomChangeStep,
  RoomLight,
  SceneObject,
  ValidationReport,
} from '@tatva/contracts';
import { applyCommand, CommandError } from '../commands';
import { footprint, normaliseDegrees, overlaps, rotatePoint, type Point } from '../geometry';
import { backsOnWall, libraryItem, libraryMaterial } from '../library';
import { polygonOnUsableFloor } from '../outline';
import type { RuleSet } from '../rules';
import { validateScene } from '../validate';
import { roomCameras } from './camera';
import { materialsFor, plainLabel } from './direction';

/**
 * A change in the member's words, already read into typed steps that name things and never give a
 * coordinate. This file works out where a piece goes, checks the whole room with the same rules as
 * the editor and either returns the new room or says why not. Pure and deterministic.
 */
export type ChangeOutcome =
  | {
      ok: true;
      scene: DesignSceneAny;
      /** False when only the light or the view changed. */
      changed: boolean;
      done: string[];
      light: RoomLight | null;
      camera_id: RoomCameraId | null;
      /** What the room's checks now say that they did not say before. */
      findings: string[];
    }
  | { ok: false; reason: string; findings: string[] };

const WALLS = ['north', 'east', 'south', 'west'] as const;
type Wall = (typeof WALLS)[number];
const WALL_WORDS: Record<Wall, string> = {
  north: 'top wall',
  east: 'right wall',
  south: 'bottom wall',
  west: 'left wall',
};
/** Turned so its back is on that wall (at 0 the front faces the bottom of the plan). */
const BACK_TO: Record<Wall, number> = { north: 0, east: 90, south: 180, west: 270 };
/** Pieces that stand with their back on a wall, so they stay on one when they move. */
const ON_WALL = new Set<SceneObject['category']>([
  'bed',
  'wardrobe',
  'desk',
  'dresser',
  'sofa',
  'tv_unit',
]);
const onWall = (o: Pick<SceneObject, 'category' | 'catalog_id'>) =>
  ON_WALL.has(o.category) || backsOnWall(o.catalog_id);
const STEP = 50;

interface Place {
  x: number;
  y: number;
  rotation_deg: number;
}
interface Aim {
  label: string;
  point: Point;
  wall: Wall | null;
}

const openingPoint = (scene: DesignSceneAny, o: Opening): Point => {
  const t = o.offset_mm + o.width.value_mm / 2;
  const W = scene.room.width.value_mm;
  const D = scene.room.depth.value_mm;
  return o.wall === 'north'
    ? { x: t, y: 0 }
    : o.wall === 'south'
      ? { x: t, y: D }
      : o.wall === 'west'
        ? { x: 0, y: t }
        : { x: W, y: t };
};

function aimAt(scene: DesignSceneAny, to: string, self: string): Aim | null {
  const W = scene.room.width.value_mm;
  const D = scene.room.depth.value_mm;
  const key = to.toLowerCase().trim();
  const o = scene.room.openings.find((x) => x.id === to);
  if (o) return { label: `the ${o.kind}`, point: openingPoint(scene, o), wall: o.wall };
  const piece = scene.objects.find((x) => x.id === to && x.id !== self);
  if (piece)
    return {
      label: `the ${plainLabel(piece.label)}`,
      point: { x: piece.x_mm, y: piece.y_mm },
      wall: null,
    };
  const word = key.replace(/[_ ]wall$/, '');
  const named: Wall | undefined =
    WALLS.find((w) => w === word) ??
    (Object.keys(WALL_WORDS) as Wall[]).find((w) => WALL_WORDS[w] === `${word} wall`);
  if (named)
    return {
      label: `the ${WALL_WORDS[named]}`,
      point: {
        x: named === 'west' ? 0 : named === 'east' ? W : W / 2,
        y: named === 'north' ? 0 : named === 'south' ? D : D / 2,
      },
      wall: named,
    };
  const corner = /^(top|bottom)_(left|right)(?:_corner)?$/.exec(key);
  if (corner)
    return {
      label: `the ${corner[1]} ${corner[2]} corner`,
      point: { x: corner[2] === 'left' ? 0 : W, y: corner[1] === 'top' ? 0 : D },
      wall: null,
    };
  if (['middle', 'centre', 'center', 'room'].includes(key))
    return { label: 'the middle of the room', point: { x: W / 2, y: D / 2 }, wall: null };
  return null;
}

/** Places to try: along each wall with its back to it, or anywhere on the floor as it is turned. */
function places(scene: DesignSceneAny, o: SceneObject, wall: Wall | null, flush: boolean): Place[] {
  const W = scene.room.width.value_mm;
  const D = scene.room.depth.value_mm;
  const out: Place[] = [];
  if (flush) {
    for (const w of wall ? [wall] : WALLS) {
      const rotation_deg = BACK_TO[w];
      const along = w === 'north' || w === 'south' ? W : D;
      const half = o.width_mm / 2;
      const off = o.depth_mm / 2;
      const stops: number[] = [];
      for (let t = half; t <= along - half + 0.5; t += STEP) stops.push(Math.round(t));
      if (along - half > half) stops.push(Math.round(along - half));
      for (const t of stops)
        out.push(
          w === 'north'
            ? { x: t, y: off, rotation_deg }
            : w === 'south'
              ? { x: t, y: D - off, rotation_deg }
              : w === 'west'
                ? { x: off, y: t, rotation_deg }
                : { x: W - off, y: t, rotation_deg },
        );
    }
    return out;
  }
  for (let x = STEP * 2; x < W; x += STEP * 2)
    for (let y = STEP * 2; y < D; y += STEP * 2) out.push({ x, y, rotation_deg: o.rotation_deg });
  return out;
}

/** Tall and closed-in pieces go to a corner first, so they leave the wall and its window free. */
const IN_CORNER = /^(shower|fridge|wardrobe)-/;
const fromCorner = (scene: DesignSceneAny, p: Point): number => {
  const { width, depth } = scene.room;
  return Math.hypot(Math.min(p.x, width.value_mm - p.x), Math.min(p.y, depth.value_mm - p.y));
};

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const problemKey = (f: ValidationReport['findings'][number]) =>
  `${f.rule_id}:${[...f.object_ids].sort().join(',')}`;

/** The checks that are worse in `after` than in `before`: new errors, then new warnings. */
function worse(before: ValidationReport, after: ValidationReport) {
  const had = new Set(before.findings.map(problemKey));
  const fresh = after.findings.filter((f) => f.severity !== 'info' && !had.has(problemKey(f)));
  return {
    errors: fresh.filter((f) => f.severity === 'error'),
    warnings: fresh.filter((f) => f.severity === 'warning'),
  };
}

const withPlace = (scene: DesignSceneAny, id: string, p: Place): DesignSceneAny => ({
  ...scene,
  objects: scene.objects.map((o) =>
    o.id === id
      ? {
          ...o,
          x_mm: Math.round(p.x),
          y_mm: Math.round(p.y),
          rotation_deg: normaliseDegrees(p.rotation_deg),
        }
      : o,
  ),
});

/**
 * The best place by `score` (lower is better) that breaks no rule the room did not already break.
 * Cheap checks first (on the floor, clear of other pieces), then the full rules on the best few.
 */
function settle(
  scene: DesignSceneAny,
  id: string,
  options: Place[],
  score: (p: Place) => number,
  rules: RuleSet | undefined,
): { scene: DesignSceneAny | null; blocked: string[] } {
  const opts = rules ? { rules } : {};
  const before = validateScene(
    { ...scene, objects: scene.objects.filter((o) => o.id !== id) },
    opts,
  );
  const o = scene.objects.find((x) => x.id === id)!;
  const others = scene.objects
    .filter(
      (x) =>
        x.id !== id &&
        !x.floor_layer &&
        x.elevation_mm < o.elevation_mm + o.height_mm &&
        o.elevation_mm < x.elevation_mm + x.height_mm,
    )
    .map((x) => footprint(x));
  const blocked: string[] = [];
  let soft: DesignSceneAny | null = null;
  let tried = 0;
  for (const p of options
    .map((p) => ({ p, s: score(p) }))
    .sort((a, b) => a.s - b.s)
    .map((x) => x.p)) {
    const poly = footprint({ ...o, x_mm: p.x, y_mm: p.y, rotation_deg: p.rotation_deg });
    if (!polygonOnUsableFloor(poly, scene)) continue;
    if (!o.floor_layer && others.some((q) => overlaps(poly, q))) continue;
    if (++tried > 60) break;
    const next = withPlace(scene, id, p);
    const w = worse(before, validateScene(next, opts));
    if (w.errors.length === 0 && w.warnings.length === 0) return { scene: next, blocked };
    if (w.errors.length === 0 && !soft) soft = next;
    if (blocked.length < 2) blocked.push(...(w.errors[0] ? [w.errors[0].message] : []));
  }
  return { scene: soft, blocked };
}

class Refused extends Error {
  constructor(
    message: string,
    readonly findings: string[] = [],
  ) {
    super(message);
  }
}

/** A chair before the first desk with nobody's chair at it, facing the desk. */
function atDesk(scene: DesignSceneAny, catalogId: string): SceneObject | null {
  const added = applyCommand(scene, { type: 'add_item', catalog_id: catalogId });
  const chair = added.objects.at(-1)!;
  const before = validateScene(scene);
  for (const desk of scene.objects.filter((o) => o.category === 'desk')) {
    const p = rotatePoint(
      { x: 0, y: desk.depth_mm / 2 + chair.depth_mm / 2 + 30 },
      desk.rotation_deg,
    );
    const seat = { x: Math.round(desk.x_mm + p.x), y: Math.round(desk.y_mm + p.y) };
    if (scene.objects.some((o) => distance(seat, { x: o.x_mm, y: o.y_mm }) < 350)) continue;
    const next = withPlace(added, chair.id, {
      ...seat,
      rotation_deg: normaliseDegrees(desk.rotation_deg + 180),
    });
    if (!worse(before, validateScene(next)).errors.length) return next.objects.at(-1)!;
  }
  return null;
}

/**
 * A new piece where it belongs: with its back to a wall, clear of doors, windows and the other
 * pieces, or a desk chair at a desk that has none. Null for a piece that stands free, or when there
 * is no room for it.
 */
export function pieceOnWall(scene: DesignSceneAny, catalogId: string): SceneObject | null {
  const item = libraryItem(catalogId);
  if (!item) return null;
  if (item.id === 'chair-desk') return atDesk(scene, item.id);
  if (!onWall({ category: item.category, catalog_id: item.id })) return null;
  const out = applyChange(scene, [{ do: 'add', catalog_id: catalogId }]);
  return out.ok ? (out.scene.objects.at(-1) ?? null) : null;
}

export function applyChange(
  input: DesignSceneAny,
  steps: readonly RoomChangeStep[],
  rules?: RuleSet,
): ChangeOutcome {
  let scene = input;
  let light: RoomLight | null = null;
  let camera_id: RoomCameraId | null = null;
  const done: string[] = [];
  const piece = (id: string): SceneObject => {
    const o = scene.objects.find((x) => x.id === id);
    if (!o) throw new Refused('That piece is not in this room.');
    return o;
  };
  const free = (o: SceneObject) => {
    if (o.locked) throw new Refused(`${o.label} is locked. Unlock it in the editor to move it.`);
  };
  try {
    for (const step of steps) {
      switch (step.do) {
        case 'material': {
          const m = libraryMaterial(step.material_id);
          if (!m || !materialsFor(scene, step.target).some((x) => x.id === m.id))
            throw new Refused('That finish does not suit that part of the room.');
          if (step.target === 'floor' || step.target === 'wall') {
            scene = applyCommand(scene, {
              type: 'set_surface_material',
              surface: step.target,
              material_id: m.id,
            });
            done.push(`${step.target === 'floor' ? 'Floor' : 'Walls'}: ${m.label}`);
          } else if (step.target === 'ceiling') {
            scene = applyCommand(scene, { type: 'set_ceiling', ceiling: { material_id: m.id } });
            done.push(`Ceiling: ${m.label}`);
          } else {
            const o = piece(step.target);
            // Set directly: a member may choose a finish beyond the piece's usual list.
            scene = {
              ...scene,
              objects: scene.objects.map((x) => (x.id === o.id ? { ...x, material_id: m.id } : x)),
            };
            done.push(`${o.label}: ${m.label}`);
          }
          break;
        }
        case 'move': {
          const o = piece(step.piece);
          free(o);
          const aim = aimAt(scene, step.to, o.id);
          if (!aim) throw new Refused('Tatva could not tell where to move it.');
          const flush = step.how === 'against' || (onWall(o) && step.how !== 'middle');
          const onto = step.how === 'against' ? aim.wall : null;
          const here = { x: o.x_mm, y: o.y_mm };
          const was = distance(here, aim.point);
          const sign = step.how === 'away' ? -1 : 1;
          const score = (p: Place) =>
            sign * distance(p, aim.point) +
            // Between equal places, the one nearest to where it stands and turned as it is now.
            distance(p, here) * 0.02 +
            (normaliseDegrees(p.rotation_deg - o.rotation_deg) === 0 ? 0 : 60);
          const options = places(scene, o, onto, flush).filter((p) =>
            step.how === 'closer'
              ? distance(p, aim.point) < was - 80
              : step.how === 'away'
                ? distance(p, aim.point) > was + 80
                : true,
          );
          const r = settle(scene, o.id, options, score, rules);
          if (!r.scene)
            throw new Refused(
              options.length === 0
                ? `${o.label} is already as ${step.how === 'away' ? 'far from' : 'close to'} ${aim.label} as the room allows.`
                : `There is no place for the ${plainLabel(o.label)} there that keeps the room's clear spaces.`,
              r.blocked,
            );
          scene = r.scene;
          const now = piece(o.id);
          done.push(
            `${o.label}: moved ${Math.round(distance(here, { x: now.x_mm, y: now.y_mm })).toLocaleString('en-IN')} mm, ${
              step.how === 'away'
                ? `away from ${aim.label}`
                : step.how === 'against'
                  ? `against ${aim.label}`
                  : step.how === 'middle'
                    ? `to ${aim.label}`
                    : `closer to ${aim.label}`
            }`,
          );
          break;
        }
        case 'turn': {
          const o = piece(step.piece);
          free(o);
          const before = validateScene(scene, rules ? { rules } : {});
          const next = withPlace(scene, o.id, {
            x: o.x_mm,
            y: o.y_mm,
            rotation_deg: o.rotation_deg + Number(step.by),
          });
          const w = worse(before, validateScene(next, rules ? { rules } : {}));
          if (w.errors.length)
            throw new Refused(
              `${o.label} cannot turn where it stands.`,
              w.errors.map((f) => f.message),
            );
          scene = next;
          done.push(`${o.label}: turned`);
          break;
        }
        case 'swap':
        case 'add': {
          const item = libraryItem(step.catalog_id);
          if (!item) throw new Refused('That piece is not in the Tatva library.');
          const old = step.do === 'swap' ? piece(step.piece) : null;
          if (old) free(old);
          const ids = new Set(scene.objects.map((x) => x.id));
          let next = applyCommand(
            scene,
            old
              ? { type: 'replace_item', id: old.id, catalog_id: item.id }
              : { type: 'add_item', catalog_id: item.id },
          );
          const id = old?.id ?? next.objects.find((x) => !ids.has(x.id))?.id;
          if (!id) throw new Refused('That piece could not be added.');
          const before = validateScene(scene, rules ? { rules } : {});
          const w = worse(before, validateScene(next, rules ? { rules } : {}));
          if (!old || w.errors.length) {
            const o = next.objects.find((x) => x.id === id)!;
            const from = old
              ? { x: old.x_mm, y: old.y_mm }
              : { x: scene.room.width.value_mm / 2, y: scene.room.depth.value_mm / 2 };
            const r = settle(
              next,
              id,
              places(next, o, null, onWall(o)),
              (p) => (!old && IN_CORNER.test(item.id) ? fromCorner(scene, p) : distance(p, from)),
              rules,
            );
            if (!r.scene)
              throw new Refused(
                `${item.label} does not fit in this room with its clear spaces.`,
                r.blocked,
              );
            next = r.scene;
          }
          scene = next;
          done.push(old ? `${old.label}: replaced with ${item.label}` : `Added: ${item.label}`);
          break;
        }
        case 'remove': {
          const o = piece(step.piece);
          free(o);
          scene = applyCommand(scene, { type: 'remove', id: o.id });
          done.push(`Removed: ${o.label}`);
          break;
        }
        case 'light':
          light = step.light;
          break;
        case 'view': {
          const c = roomCameras(scene).find((x) => x.id === step.camera_id);
          if (!c) throw new Refused('That view is blocked in this room.');
          camera_id = c.id;
          break;
        }
      }
    }
  } catch (err) {
    if (err instanceof Refused) return { ok: false, reason: err.message, findings: err.findings };
    if (err instanceof CommandError) return { ok: false, reason: err.message, findings: [] };
    throw err;
  }
  const opts = rules ? { rules } : {};
  const w = worse(validateScene(input, opts), validateScene(scene, opts));
  return {
    ok: true,
    scene,
    changed: scene !== input,
    done,
    light,
    camera_id,
    findings: [...w.errors, ...w.warnings].map((f) => f.message).slice(0, 8),
  };
}
