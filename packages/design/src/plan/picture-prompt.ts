import {
  PLAN_PICTURE_COMPILER_VERSION,
  type PlanCabinetRun,
  type PlanCamera,
  type PlanFurniture,
  type PlanScene,
} from '@tatva/contracts';
import { placeModules, runAxis } from '../modules/geometry';
import { analysePlan } from './analyse';
import { finishSchedule } from './finish-schedule';
import { CODE_FINISHES, finishById, type FinishInfo } from './finishes';
import { roomAt } from './furniture/clearance';
import { runHash, specHash } from './parts/spec-hash';
import { pictureLevel, type PictureFrame } from './picture-source';
import { sceneLineImage } from './scene-lines';

/**
 * AHS-P07.2: the picture prompt compiler. A pure, deterministic function that turns facts the code
 * holds about a saved plan version and a camera into the words of a picture request: the room
 * type, the finish names of its floor, walls and ceiling, and each modelled piece and cabinet or
 * wardrobe run in view with its finish names and its size as rounded words.
 *
 * - No model writes or edits any of it. Sizes are integer millimetres from the plan, rounded to the
 *   nearest 100 mm by `sizeWords` and written as words, so the text holds no digit at all.
 * - No member text: room names, piece labels and unresolved W3.01 code text are never used. Words
 *   come from enums (room type, furniture category, run family) and from finishes that resolve
 *   through `finishById` in Tatva's own finish list. A finish that does not resolve, or whose name
 *   holds a digit, is left out and listed in `warnings`.
 * - Every sentence lists the fact ids it was made from, and every fact names its source (room,
 *   finish, piece, part spec hash, run, size in mm, count), so a reviewer can trace each phrase.
 * - `compiler_version` is stored with each run; changing any rule here means a new version, so a
 *   later change never marks an older prompt as matching.
 *
 * The keep-the-geometry words are not compiled here: they are the fixed text of the pinned
 * `plan_render` prompt row (seed 158 `picture.p2`), which the worker puts first.
 */

export const PICTURE_PROMPT_COMPILER = PLAN_PICTURE_COMPILER_VERSION;
/** The compiled words stay under this many characters (the worker adds the row's fixed words). */
export const PICTURE_PROMPT_MAX_CHARS = 3_000;
/** A piece at least this tall (mm) also gets its height in words. */
export const PICTURE_TALL_MM = 1_500;
/** Sizes are rounded to the nearest this many millimetres before they become words. */
export const PICTURE_SIZE_STEP_MM = 100;

export type PictureFactKind = 'room' | 'finish' | 'piece' | 'spec' | 'run' | 'size' | 'count';

export interface PictureFact {
  /** Stable id, for example `piece:f1`, `finish:floor:kota-stone`, `size:f1:width`. */
  id: string;
  kind: PictureFactKind;
  /** The plan or finish id the fact comes from (room, piece, run or finish id, or a spec hash). */
  ref: string;
  /** Size facts: the plan's integer millimetres; count facts: the count. */
  value?: number;
  /** The words the fact became in the text (sizes and counts). */
  words?: string;
}

export interface PictureSentence {
  text: string;
  fact_ids: string[];
}

export interface PictureInstruction {
  text: string;
  compiler_version: typeof PICTURE_PROMPT_COMPILER;
  sentences: PictureSentence[];
  /** Only the facts some sentence of `text` uses, in first-use order. */
  facts: PictureFact[];
  /** True when trailing piece sentences were dropped to stay under the character cap. */
  trimmed: boolean;
  warnings: string[];
}

export interface PictureInstructionOptions {
  frame: PictureFrame;
  /** The finish source (the catalogue list); the code list when absent. */
  finishes?: readonly FinishInfo[];
  maxChars?: number;
}

// ---- words --------------------------------------------------------------------------------------

const ONES = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** A whole number from 0 to 999 in words ("forty two", "one hundred and five"). */
export function numberWords(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999) throw new Error(`numberWords: ${n} out of range`);
  if (n < 20) return ONES[n]!;
  if (n < 100) return n % 10 === 0 ? TENS[n / 10]! : `${TENS[Math.floor(n / 10)]} ${ONES[n % 10]}`;
  const rest = n % 100;
  const head = `${ONES[Math.floor(n / 100)]} hundred`;
  return rest === 0 ? head : `${head} and ${numberWords(rest)}`;
}

/**
 * A length in integer mm as rounded words. Rule (fixed, tested): round to the nearest 100 mm (at
 * least 100 mm); under one metre it is centimetres ("about sixty centimetres"), a whole number of
 * metres has no point ("about one metre", "about two metres"), otherwise one decimal ("about one
 * point two metres").
 */
export function sizeWords(mm: number): string {
  const steps = Math.max(1, Math.round(mm / PICTURE_SIZE_STEP_MM));
  if (steps < 10) return `about ${numberWords(steps * 10)} centimetres`;
  const whole = Math.floor(steps / 10);
  const tenth = steps % 10;
  if (tenth === 0) return `about ${numberWords(whole)} metre${whole === 1 ? '' : 's'}`;
  return `about ${numberWords(whole)} point ${ONES[tenth]} metres`;
}

const words = (code: string) => code.replace(/_/g, ' ');

/** Room type enum values as words; a type not listed reads as its words. */
const ROOM_WORDS: Readonly<Record<string, string>> = {
  living: 'living room',
  dining: 'dining room',
  kids_bedroom: "children's bedroom",
  study: 'study',
  pooja: 'pooja room',
  utility: 'utility room',
  other: 'room',
};
const roomWords = (type: string) => ROOM_WORDS[type] ?? words(type);
const hasDigit = (s: string) => /\d/.test(s);
const article = (w: string) => (/^[aeiou]/i.test(w) ? 'an' : 'a');
const listWords = (xs: readonly string[]) =>
  xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;

// ---- facts --------------------------------------------------------------------------------------

class Facts {
  readonly all = new Map<string, PictureFact>();
  add(f: PictureFact): string {
    if (!this.all.has(f.id)) this.all.set(f.id, f);
    return f.id;
  }
  size(owner: string, what: string, mm: number): { id: string; words: string } {
    const w = sizeWords(mm);
    return {
      id: this.add({ id: `size:${owner}:${what}`, kind: 'size', ref: owner, value: mm, words: w }),
      words: w,
    };
  }
  count(owner: string, what: string, n: number): { id: string; words: string } {
    const w = numberWords(n);
    return {
      id: this.add({ id: `count:${owner}:${what}`, kind: 'count', ref: owner, value: n, words: w }),
      words: w,
    };
  }
}

/** A finish name the text may use: resolved in Tatva's list, no digit; else null with a warning. */
function finishName(
  id: string | null | undefined,
  list: readonly FinishInfo[],
  warnings: string[],
): string | null {
  if (!id) return null;
  const f = finishById(id, list) ?? finishById(id, CODE_FINISHES);
  if (!f) {
    warnings.push(`finish_unresolved:${id}`);
    return null;
  }
  if (hasDigit(f.label)) {
    warnings.push(`finish_name_has_digit:${id}`);
    return null;
  }
  return f.label;
}

/** Furniture category words; a category with a digit becomes "piece of furniture". */
const pieceWords = (f: PlanFurniture) =>
  hasDigit(f.category) ? 'piece of furniture' : words(f.category);

/** Left, middle or right third of the picture, from the mean x of the item's visible lines. */
function placeWords(xs: readonly number[], width: number): { side: string; x: number } {
  const x = xs.reduce((s, v) => s + v, 0) / xs.length;
  return {
    side: x < width / 3 ? 'On the left' : x > (2 * width) / 3 ? 'On the right' : 'In the middle',
    x,
  };
}

/**
 * Cabinet and wardrobe modules as stand-in furniture boxes, so the same `sceneLineImage` visible
 * pass decides what of a run is in view (runs are not drawn in the P07.1 line reference, which is
 * left unchanged). Each module keeps its run id as its element id.
 */
export function pictureRunStandIns(plan: PlanScene, levelId: string | null): PlanFurniture[] {
  const an = analysePlan(plan, levelId);
  return (plan.cabinet_runs ?? [])
    .filter((r) => levelId === null || r.level_id === levelId)
    .flatMap((run) => {
      const ax = runAxis(run, an);
      if (!ax) return [];
      const rot = ((((Math.atan2(ax.dir.y, ax.dir.x) * 180) / Math.PI) % 360) + 360) % 360;
      return placeModules(run, ax)
        .filter((m) => m.poly.length === 4 && m.depth_mm > 0 && m.height_mm > 0)
        .map((m) => {
          const cx = m.poly.reduce((s, p) => s + p.x, 0) / 4;
          const cy = m.poly.reduce((s, p) => s + p.y, 0) / 4;
          return {
            id: run.id,
            level_id: run.level_id,
            item: { kind: 'generic', ref: 'run', variant_ref: null, label: 'run' },
            category: 'cabinet_run',
            x_mm: cx,
            y_mm: cy,
            rotation_deg: rot >= 360 ? 0 : rot,
            size: {
              width_mm: m.module.width_mm,
              depth_mm: m.depth_mm,
              height_mm: m.height_mm,
              source: 'generic_standard',
              note: null,
            },
            elevation_mm: m.bottom_mm,
            front_access: 'none',
            floor_layer: false,
            layer_id: null,
            locked: false,
          } as unknown as PlanFurniture;
        });
    });
}

function runSentence(
  run: PlanCabinetRun,
  side: string,
  facts: Facts,
  list: readonly FinishInfo[],
  warnings: string[],
  hash: string,
): PictureSentence {
  const ids = [
    facts.add({ id: `run:${run.id}`, kind: 'run', ref: run.id }),
    facts.add({ id: `spec:${hash}`, kind: 'spec', ref: hash }),
  ];
  const built = run.modules.reduce((s, m) => s + m.width_mm, 0);
  const len = facts.size(run.id, 'length', built > 0 ? built : run.length_mm);
  ids.push(len.id);
  const placed = placeModules(run, null);
  const height = Math.max(0, ...placed.map((m) => m.bottom_mm + m.height_mm));
  const finish = finishName(run.shutter_finish, list, warnings);
  const finishId = finish
    ? facts.add({
        id: `finish:${run.id}:${run.shutter_finish}`,
        kind: 'finish',
        ref: run.shutter_finish!,
      })
    : null;
  let text: string;
  if (run.family === 'wardrobe') {
    const sections = run.modules.filter((m) => m.kind === 'wardrobe').length;
    const n = facts.count(run.id, 'sections', sections);
    const h = facts.size(run.id, 'height', height);
    ids.push(n.id, h.id);
    const doors =
      run.shutter === 'sliding'
        ? `${n.words} sliding door${sections === 1 ? '' : 's'}`
        : `${n.words} section${sections === 1 ? '' : 's'} with hinged doors`;
    text = `${side}, a built-in wardrobe with ${doors}, ${len.words} wide and ${h.words} tall`;
  } else {
    const units = run.modules.filter((m) => m.kind !== 'filler' && m.kind !== 'open').length;
    const n = facts.count(run.id, 'units', units);
    ids.push(n.id);
    const what = run.tier === 'wall' ? 'wall cabinet' : 'base cabinet';
    text = `${side}, a kitchen run of ${n.words} ${what}${units === 1 ? '' : 's'}, ${len.words} long`;
  }
  if (finish && finishId) {
    ids.push(finishId);
    text += `, with ${finish} shutters`;
  }
  return { text: `${text}.`, fact_ids: ids };
}

async function pieceSentence(
  f: PlanFurniture,
  side: string,
  facts: Facts,
  list: readonly FinishInfo[],
  warnings: string[],
): Promise<PictureSentence> {
  const ids = [facts.add({ id: `piece:${f.id}`, kind: 'piece', ref: f.id })];
  if (f.part_spec) {
    const h = await specHash(f.part_spec);
    ids.push(facts.add({ id: `spec:${h}`, kind: 'spec', ref: h }));
  }
  const name = pieceWords(f);
  const long = Math.max(f.size.width_mm, f.size.depth_mm);
  const len = facts.size(f.id, 'length', long);
  ids.push(len.id);
  let text = `${side}, ${article(name)} ${name} ${len.words} long`;
  if (f.size.height_mm >= PICTURE_TALL_MM) {
    const h = facts.size(f.id, 'height', f.size.height_mm);
    ids.push(h.id);
    text += ` and ${h.words} tall`;
  }
  const finishIds = [...new Set((f.part_spec?.parts ?? []).map((p) => p.finish_id))]
    .filter((x): x is string => !!x)
    .sort();
  const names: string[] = [];
  for (const id of finishIds) {
    const n = finishName(id, list, warnings);
    if (!n || names.includes(n)) continue;
    names.push(n);
    ids.push(facts.add({ id: `finish:${f.id}:${id}`, kind: 'finish', ref: id }));
    if (names.length === 3) break;
  }
  if (names.length > 0) text += `, finished in ${listWords(names)}`;
  return { text: `${text}.`, fact_ids: ids };
}

/**
 * The picture words for a saved plan version and camera. Deterministic: the same plan, camera,
 * frame and finish list give the same text, sentences and facts.
 */
export async function pictureInstruction(
  plan: PlanScene,
  camera: PlanCamera,
  opts: PictureInstructionOptions,
): Promise<PictureInstruction> {
  const list = opts.finishes ?? CODE_FINISHES;
  const max = opts.maxChars ?? PICTURE_PROMPT_MAX_CHARS;
  const warnings: string[] = [];
  const facts = new Facts();
  const levelId = pictureLevel(plan, camera);
  const an = analysePlan(plan, levelId);
  const at =
    camera.kind === 'walk' && camera.eye
      ? { x: camera.eye.x_mm, y: camera.eye.y_mm }
      : { x: camera.target.x_mm, y: camera.target.y_mm };
  const room = roomAt(an, at)?.room ?? null;

  const head: PictureSentence[] = [];
  if (room) {
    const id = facts.add({ id: `room:${room.id}`, kind: 'room', ref: room.id });
    const type = roomWords(room.type);
    head.push({ text: `This is ${article(type)} ${type} in an Indian home.`, fact_ids: [id] });
    const sched = finishSchedule(plan, { generated_at: '', finishes: list }).rooms.find(
      (r) => r.room_id === room.id,
    );
    const parts: string[] = [];
    const ids: string[] = [];
    const surface = (kind: 'floor' | 'wall' | 'ceiling', phrase: string) => {
      const ofKind = (sched?.surfaces ?? []).filter(
        (s) => s.surface === kind && s.band !== 'dado' && s.finish_id,
      );
      const tally = new Map<string, number>();
      for (const s of ofKind) tally.set(s.finish_id!, (tally.get(s.finish_id!) ?? 0) + 1);
      const best = [...tally.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
      if (!best) return;
      const name = finishName(best[0], list, warnings);
      if (!name) return;
      ids.push(facts.add({ id: `finish:${kind}:${best[0]}`, kind: 'finish', ref: best[0] }));
      parts.push(`${phrase} ${name}`);
    };
    surface('floor', 'the floor is');
    surface('wall', 'the walls are');
    surface('ceiling', 'the ceiling is');
    if (parts.length > 0) {
      const t = listWords(parts);
      head.push({ text: `${t[0]!.toUpperCase()}${t.slice(1)}.`, fact_ids: ids });
    }
  } else {
    warnings.push('room_not_found');
  }

  // What is in view: one visible-mode pass over the pieces and the runs' stand-in boxes.
  const standIns = pictureRunStandIns(plan, levelId);
  const seen = sceneLineImage({ ...plan, furniture: [...plan.furniture, ...standIns] }, camera, {
    mode: 'visible',
    width_px: opts.frame.width_px,
    height_px: opts.frame.height_px,
    fov_deg: opts.frame.fov_deg,
    level_id: levelId,
  });
  const xs = new Map<string, number[]>();
  for (const l of seen.lines) {
    if (l.kind !== 'furniture') continue;
    const a = xs.get(l.element_id) ?? [];
    a.push((l.x1 + l.x2) / 2);
    xs.set(l.element_id, a);
  }
  const runIds = new Set(standIns.map((s) => s.id));
  type Item = { x: number; id: string; make: () => Promise<PictureSentence> };
  const items: Item[] = [];
  for (const f of plan.furniture) {
    const at = xs.get(f.id);
    if (!at || runIds.has(f.id)) continue;
    const p = placeWords(at, opts.frame.width_px);
    items.push({ x: p.x, id: f.id, make: () => pieceSentence(f, p.side, facts, list, warnings) });
  }
  for (const run of plan.cabinet_runs ?? []) {
    const at = xs.get(run.id);
    if (!at) continue;
    const p = placeWords(at, opts.frame.width_px);
    items.push({
      x: p.x,
      id: run.id,
      make: async () => runSentence(run, p.side, facts, list, warnings, await runHash(run)),
    });
  }
  items.sort((a, b) => a.x - b.x || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const body: PictureSentence[] = [];
  for (const it of items) body.push(await it.make());

  // Cap: drop whole trailing piece sentences, never cut one.
  const sentences = [...head, ...body];
  const join = (s: readonly PictureSentence[]) => s.map((x) => x.text).join(' ');
  let trimmed = false;
  while (sentences.length > head.length && join(sentences).length > max) {
    sentences.pop();
    trimmed = true;
  }
  const used = new Set(sentences.flatMap((s) => s.fact_ids));
  return {
    text: join(sentences),
    compiler_version: PICTURE_PROMPT_COMPILER,
    sentences,
    facts: [...facts.all.values()].filter((f) => used.has(f.id)),
    trimmed,
    warnings,
  };
}
