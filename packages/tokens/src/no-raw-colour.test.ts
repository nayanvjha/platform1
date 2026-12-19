import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { findRaw, isCheckedPath } from './no-raw-colour';

describe('findRaw', () => {
  it('flags a hex colour and a literal radius', () => {
    expect(findRaw("  backgroundColor: '#7D5D2E',")?.kind).toBe('colour');
    expect(findRaw('  color: #fff;')?.kind).toBe('colour');
    expect(findRaw('  borderRadius: 12,')?.kind).toBe('radius');
    expect(findRaw('  border-radius: 8px;')?.kind).toBe('radius');
  });
  it('accepts tokens, zero radius, links and a marked exception', () => {
    expect(findRaw('  backgroundColor: color.surfaceRaised,')).toBeNull();
    expect(findRaw('  borderRadius: radius.card,')).toBeNull();
    expect(findRaw('  borderRadius: 0,')).toBeNull();
    expect(findRaw('  border-radius: var(--tv-radius-card);')).toBeNull();
    expect(findRaw('  <a href="/help#top">Help</a>')).toBeNull();
    expect(findRaw("  color: '#123456', // ux-allow-raw: brand file")).toBeNull();
    // Issue and PR numbers are not colours.
    expect(findRaw('  // see PR #359 and #123456')).toBeNull();
    expect(findRaw("  label: 'Fixes #359 in the list',")).toBeNull();
    expect(findRaw(' * Closes #359')).toBeNull();
  });
  it('covers product UI files only', () => {
    expect(isCheckedPath('apps/mobile/src/components/states/StateKit.tsx')).toBe(true);
    expect(isCheckedPath('packages/ui-web/src/states/states.module.css')).toBe(true);
    expect(isCheckedPath('apps/mobile/src/theme/index.ts')).toBe(false);
    expect(isCheckedPath('apps/mobile/src/components/Button.test.tsx')).toBe(false);
    expect(isCheckedPath('packages/tokens/src/generated.ts')).toBe(false);
  });
});

/** Lines this branch adds to product UI files, against the base it will merge into. */
function addedLines(): { file: string; line: string }[] | null {
  const git = (...args: string[]) =>
    execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  // CI names the base (the PR merge commit's first parent); locally it is where this branch left main.
  let base = process.env.RAW_COLOUR_BASE ?? '';
  if (!base) {
    try {
      base = git('merge-base', 'HEAD', 'origin/main').trim();
    } catch {
      return null; // no origin/main here; the CI step always names a base
    }
  }
  const out = git('diff', '-U0', '--no-color', base);
  const found: { file: string; line: string }[] = [];
  let file = '';
  for (const l of out.split('\n')) {
    if (l.startsWith('+++ b/')) file = l.slice(6);
    else if (l.startsWith('+') && !l.startsWith('+++') && isCheckedPath(file)) {
      found.push({ file, line: l.slice(1) });
    }
  }
  return found;
}

describe('lines added by this branch', () => {
  it('use no raw hex colour and no off-token radius (OX-9)', () => {
    const added = addedLines();
    if (!added) {
      // Only without RAW_COLOUR_BASE (the shallow package-test run). The CI step "No raw colours or
      // radii in added lines" always names one, and a base git cannot read fails that step.
      process.stderr.write('no-raw-colour: origin/main not found, the diff check did not run\n');
      return;
    }
    const bad = added
      .map((a) => ({ ...a, hit: findRaw(a.line) }))
      .filter((a) => a.hit)
      .map((a) => `${a.file}: ${a.hit?.kind} ${a.hit?.text}`);
    expect(bad).toEqual([]);
  });
});
