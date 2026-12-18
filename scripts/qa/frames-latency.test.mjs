import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { firstResponse, median, readFrames } from './frames-latency.mjs';

let ffmpeg = true;
try {
  execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
} catch {
  ffmpeg = false;
}

test(
  'a change at frame 45 after a tap at frame 30 reads 500 ms within 34 ms',
  { skip: !ffmpeg && 'ffmpeg is not installed here' },
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'qa01-'));
    const clip = join(dir, 'clip.mp4');
    try {
      // 1.5 s of dark grey then 1.5 s of light grey at 30 fps: the first changed frame is 45.
      execFileSync('ffmpeg', [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=0x202020:s=180x320:r=30:d=1.5',
        '-f',
        'lavfi',
        '-i',
        'color=c=0xd0d0d0:s=180x320:r=30:d=1.5',
        '-filter_complex',
        '[0][1]concat=n=2:v=1',
        '-pix_fmt',
        'yuv420p',
        clip,
      ]);
      const frames = readFrames(clip);
      assert.ok(frames.length >= 89 && frames.length <= 91, `frames: ${frames.length}`);
      const r = firstResponse(frames, 30);
      assert.ok(r, 'a response is found');
      assert.ok(Math.abs(r.ms - 500) <= 34, `measured ${r.ms} ms at frame ${r.frame}`);
      assert.equal(firstResponse(frames, 50), null);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test('median of five and of an even count', () => {
  assert.equal(median([300, 100, 500, 200, 400]), 300);
  assert.equal(median([1, 3]), 2);
});

test('a tap frame outside the clip is refused', () => {
  assert.throws(() => firstResponse([Buffer.alloc(4)], 3), /outside/);
});
