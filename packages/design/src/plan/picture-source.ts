import type { PlanCamera, PlanScene } from '@tatva/contracts';
import { canonicalJson } from './generate-v2/rng';
import { runHash, specHash } from './parts/spec-hash';
import { sceneLineImage, type LineImage } from './scene-lines';

/**
 * AHS-P07.1: the source hashes of a Tatva AI visual idea made from a 3D view (doc 26 section 2).
 * Pure and deterministic; the API works them out from the stored plan version, never from the
 * request, and AHS-P07.3 compares them with the current plan to mark a picture stale.
 */

async function sha256Hex(text: string): Promise<string> {
  const d = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** sha256 of the canonical JSON of a (parsed) camera: key order and spacing never change it. */
export function cameraHash(camera: PlanCamera): Promise<string> {
  return sha256Hex(canonicalJson(camera));
}

/** The level a camera looks at: its own, else the plan's first. */
export function pictureLevel(plan: PlanScene, camera: PlanCamera): string | null {
  return camera.level_id ?? plan.levels[0]?.id ?? null;
}

/**
 * The spec hashes of every modelled piece on a level: each furniture piece with a part spec
 * (`specHash`) and each cabinet or wardrobe run (`runHash`), sorted and without repeats.
 */
export async function pictureSpecHashes(
  plan: PlanScene,
  levelId: string | null,
): Promise<string[]> {
  const on = (l: string) => levelId === null || l === levelId;
  const hashes = await Promise.all([
    ...plan.furniture
      .filter((f) => f.part_spec && on(f.level_id))
      .map((f) => specHash(f.part_spec!)),
    ...(plan.cabinet_runs ?? []).filter((r) => on(r.level_id)).map((r) => runHash(r)),
  ]);
  return [...new Set(hashes)].sort();
}

export interface PictureLineReference {
  lines: LineImage;
  /** sha256 of the canonical JSON of `lines`. */
  sha256: string;
}

export interface PictureFrame {
  width_px: number;
  height_px: number;
  fov_deg: number;
}

/**
 * The deterministic line drawing of the same camera at the render's size and field of view, in
 * `visible` mode (what a photo could show): the drift reference for AHS-P07.3.
 */
export async function pictureLineReference(
  plan: PlanScene,
  camera: PlanCamera,
  frame: PictureFrame,
): Promise<PictureLineReference> {
  const lines = sceneLineImage(plan, camera, {
    mode: 'visible',
    width_px: frame.width_px,
    height_px: frame.height_px,
    fov_deg: frame.fov_deg,
    level_id: pictureLevel(plan, camera),
  });
  return { lines, sha256: await sha256Hex(canonicalJson(lines)) };
}

/**
 * A small least-recently-used cache of line references, keyed by plan id, version, camera hash and
 * frame. A plan version never changes once stored, so the same key always holds the same drawing;
 * the second request for the same camera and version reuses it.
 */
export class PictureLineCache {
  private readonly map = new Map<string, Promise<PictureLineReference>>();
  constructor(private readonly max = 64) {}

  static key(planId: string, version: number, camHash: string, f: PictureFrame): string {
    return `${planId}:${version}:${camHash}:${f.width_px}x${f.height_px}@${f.fov_deg}`;
  }

  get size(): number {
    return this.map.size;
  }

  get(key: string, make: () => Promise<PictureLineReference>): Promise<PictureLineReference> {
    const hit = this.map.get(key);
    if (hit) {
      this.map.delete(key);
      this.map.set(key, hit);
      return hit;
    }
    const made = make();
    this.map.set(key, made);
    made.catch(() => this.map.delete(key));
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value!);
    return made;
  }
}
