import { fill, SIX, smooth, type Lights } from './light';
import type { Ask } from './light.worker';
import type { LitScene } from './make';

/** The sun's colour. The page draws the sun itself; here it only counts for what it hands on. */
export const SUN = [1, 0.89, 0.72] as const;
/** Rays a point sends out in each round, and with it how many times light is handed on. */
const ROUNDS = [40, 64, 192];

interface Answer {
  mine?: Uint32Array;
  lit: Float32Array;
  sun?: Float32Array;
}

/**
 * Works the light out in workers and shows it as it gets better: `show` gets six numbers a point
 * of the atlas, day and evening. Rejects when the device cannot do it. `stop` ends it early.
 */
export function solve(
  scene: LitScene,
  lights: Lights,
  show: (all: Float32Array, share: number) => void,
  make: () => Worker = () => new Worker(new URL('./light.worker.ts', import.meta.url)),
): { done: Promise<void>; stop: () => void } {
  const of = Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
  const team: Worker[] = [];
  let stopped = false;
  const stop = () => {
    stopped = true;
    for (const w of team) w.terminate();
  };
  const ask = (w: Worker, m: Ask) =>
    new Promise<Answer>((yes, no) => {
      w.onmessage = (e: MessageEvent<Answer>) => yes(e.data);
      w.onerror = (e) => no(new Error(e.message || 'The light could not be worked out'));
      w.postMessage(m);
    });
  const run = async () => {
    for (let i = 0; i < of; i++) team.push(make());
    const first = await Promise.all(
      team.map((w, start) => ask(w, { do: 'start', scene, lights, start, of })),
    );
    const n = scene.used.length;
    const direct = new Float32Array(n * SIX);
    const sunny = new Float32Array(n);
    for (const a of first)
      a.mine!.forEach((q, m) => {
        for (let k = 0; k < SIX; k++) direct[q * SIX + k] = a.lit[m * SIX + k]!;
        sunny[q] = a.sun![m]!;
      });
    fill(scene, direct, SIX);
    fill(scene, sunny, 1);
    const clean = smooth(scene, direct, 1);
    let handed: Float32Array = new Float32Array(n * SIX);
    for (const [round, many] of ROUNDS.entries()) {
      if (stopped) return;
      // What each point gives back: everything that reaches it, the sun as well.
      const all = clean.slice();
      for (let q = 0; q < n; q++)
        for (let k = 0; k < SIX; k++)
          all[q * SIX + k]! += handed[q * SIX + k]! + (k < 3 ? sunny[q]! * SUN[k]! : 0);
      const got = await Promise.all(team.map((w) => ask(w, { do: 'gather', all, round, many })));
      const next = new Float32Array(n * SIX);
      got.forEach((a, i) =>
        first[i]!.mine!.forEach((q, m) => {
          for (let k = 0; k < SIX; k++) next[q * SIX + k] = a.lit[m * SIX + k]!;
        }),
      );
      fill(scene, next, SIX);
      const rough = round < ROUNDS.length - 1;
      handed = smooth(scene, smooth(scene, next, 1, rough), 2, rough);
      handed = smooth(scene, handed, 3, rough);
      const sum = handed.slice();
      for (let i = 0; i < sum.length; i++) sum[i]! += clean[i]!;
      show(sum, (round + 1) / ROUNDS.length);
    }
  };
  return { done: run().finally(stop), stop };
}
