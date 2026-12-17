import { describe, expect, it } from 'vitest';
import { commitOf, releaseName } from './release-name';

const sha = '2322b0a1c0ffee2322b0a1c0ffee2322b0a1c0ff';

describe('releaseName', () => {
  it('is the deployed commit, even when an old RELEASE is still set', () => {
    expect(releaseName({ RAILWAY_GIT_COMMIT_SHA: sha, RELEASE: 'prod-20261125' })).toBe(sha);
    expect(releaseName({ GIT_COMMIT_SHA: 'abcdef1', RAILWAY_GIT_COMMIT_SHA: sha })).toBe('abcdef1');
  });

  it('falls back to RELEASE, then to the name given, when there is no real commit', () => {
    expect(releaseName({ RAILWAY_GIT_COMMIT_SHA: 'main', RELEASE: 'ci' })).toBe('ci');
    expect(releaseName({ RELEASE: ' ' })).toBe('dev');
    expect(releaseName({}, 'local')).toBe('local');
  });

  it('reads an empty first value as not set', () => {
    expect(commitOf({ GIT_COMMIT_SHA: '', RAILWAY_GIT_COMMIT_SHA: ` ${sha.toUpperCase()} ` })).toBe(
      sha,
    );
    expect(commitOf({})).toBeNull();
  });
});
