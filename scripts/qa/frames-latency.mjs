#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
// QA-01: tap-to-first-response latency from a screen recording (15-MVP-ACCEPTANCE-CRITERIA:
// frames at 30 fps, latency = frame count / 30, median of 5 runs).
// usage: node scripts/qa/frames-latency.mjs <recording.mp4> --tap-frame N [--threshold 2.0]
//        node scripts/qa/frames-latency.mjs --median <a.mp4> <b.mp4> ... --tap-frames 30,28,31,...
// It prints the threshold and the frame numbers so a person can check the answer by hand.
import { execFileSync } from 'node:child_process';

export const FPS = 30;
export const W = 72;
export const H = 128;
export const DEFAULT_THRESHOLD = 2.0; // mean absolute grey-level difference, 0 to 255

/** Decode a video into 30 fps, 72x128 greyscale frames (one Buffer each). */
export function readFrames(file, run = execFileSync) {
  const raw = run(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      file,
      '-vf',
      `fps=${FPS},scale=${W}:${H},format=gray`,
      '-f',
      'rawvideo',
      '-',
    ],
    { maxBuffer: 1 << 30 },
  );
  const size = W * H;
  const frames = [];
  for (let o = 0; o + size <= raw.length; o += size) frames.push(raw.subarray(o, o + size));
  return frames;
}

export function meanDiff(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
}

/** First frame after the tap whose difference from the tap frame exceeds the threshold. */
export function firstResponse(frames, tapFrame, threshold = DEFAULT_THRESHOLD) {
  if (tapFrame < 0 || tapFrame >= frames.length)
    throw new Error(`tap frame ${tapFrame} is outside 0..${frames.length - 1}`);
  for (let f = tapFrame + 1; f < frames.length; f++) {
    const d = meanDiff(frames[tapFrame], frames[f]);
    if (d > threshold) return { frame: f, diff: d, ms: Math.round(((f - tapFrame) * 1000) / FPS) };
  }
  return null;
}

export function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function main(argv) {
  const val = (k) => {
    const i = argv.indexOf(k);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const threshold = Number(val('--threshold') ?? DEFAULT_THRESHOLD);
  const skip = new Set(['--threshold', '--tap-frame', '--tap-frames'].flatMap((k) => [k, val(k)]));
  const files = argv.filter((a) => !a.startsWith('--') && !skip.has(a));
  const taps = argv.includes('--median')
    ? String(val('--tap-frames') ?? '')
        .split(',')
        .map(Number)
    : [Number(val('--tap-frame'))];
  if (!files.length || taps.length !== files.length || taps.some((t) => !Number.isInteger(t))) {
    console.error(
      'usage: frames-latency.mjs <rec.mp4> --tap-frame N | --median <5 recs> --tap-frames a,b,c,d,e',
    );
    process.exit(2);
  }
  console.log(
    `threshold: mean grey difference above ${threshold} of 255, at ${FPS} fps, ${W}x${H}`,
  );
  const ms = [];
  files.forEach((f, i) => {
    const r = firstResponse(readFrames(f), taps[i], threshold);
    if (!r) console.log(`${f}: no response after tap frame ${taps[i]}`);
    else {
      console.log(
        `${f}: tap frame ${taps[i]}, first response frame ${r.frame} (diff ${r.diff.toFixed(2)}), ${r.ms} ms`,
      );
      ms.push(r.ms);
    }
  });
  if (argv.includes('--median')) console.log(`median of ${ms.length}: ${median(ms)} ms`);
  process.exit(ms.length === files.length ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main(process.argv.slice(2));
