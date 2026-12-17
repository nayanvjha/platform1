const COMMIT_RE = /^[0-9a-f]{7,40}$/;

interface CommitEnv {
  GIT_COMMIT_SHA?: string | undefined;
  RAILWAY_GIT_COMMIT_SHA?: string | undefined;
}

/**
 * MVP-T11: the commit a build runs. GIT_COMMIT_SHA (any deploy source) wins over the
 * RAILWAY_GIT_COMMIT_SHA Railway sets on GitHub deploys. Anything that is not a lowercase hex id of
 * 7 to 40 characters is null, so a stray value is never echoed back.
 */
export function commitOf(env: CommitEnv): string | null {
  const raw = (env.GIT_COMMIT_SHA || env.RAILWAY_GIT_COMMIT_SHA || '').trim().toLowerCase();
  return COMMIT_RE.test(raw) ? raw : null;
}

/**
 * What logs, error reports and stored checks call this build: the deployed commit when there is
 * one, else RELEASE. A hand-set RELEASE goes stale: production said `prod-20261125` until 17 Dec 2026.
 */
export function releaseName(
  env: CommitEnv & { RELEASE?: string | undefined },
  fallback = 'dev',
): string {
  return commitOf(env) ?? (env.RELEASE?.trim() || fallback);
}
