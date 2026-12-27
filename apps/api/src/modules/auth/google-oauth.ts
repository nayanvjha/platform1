import { createHash } from 'node:crypto';
import { z } from 'zod';
import { randomToken } from '../../common/crypto';

/**
 * Continue with Google: the OpenID Connect code flow with PKCE, as page redirects. No Google script
 * runs on a Tatva page (the content security policy allows none), and only the `openid` scope is
 * asked for, so Google never sends an email address, a name or a picture.
 */
const AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const CLOCK_SKEW_S = 60;

/** One attempt, kept in the browser's own httpOnly cookie until Google sends the person back. */
export const GoogleAttempt = z
  .object({
    state: z.string().min(40).max(64),
    nonce: z.string().min(40).max(64),
    verifier: z.string().min(43).max(128),
    next: z.string().max(500),
  })
  .strict();
export type GoogleAttempt = z.infer<typeof GoogleAttempt>;

export const newAttempt = (next: string): GoogleAttempt => ({
  state: randomToken(),
  nonce: randomToken(),
  verifier: randomToken(),
  next,
});

export const packAttempt = (a: GoogleAttempt): string =>
  Buffer.from(JSON.stringify(a)).toString('base64url');

export function unpackAttempt(raw: string | null | undefined): GoogleAttempt | null {
  if (!raw || raw.length > 2_000) return null;
  try {
    const parsed = GoogleAttempt.safeParse(
      JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** A path on this site, or home. The sign-in page checks it again before it goes there. */
export function safeNext(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length > 500) return '/';
  return /^\/(?![/\\])[^\\\s]*$/.test(raw) && !raw.includes('://') ? raw : '/';
}

export function authorizeUrl(clientId: string, redirectUri: string, a: GoogleAttempt): string {
  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid',
    state: a.state,
    nonce: a.nonce,
    code_challenge: createHash('sha256').update(a.verifier).digest('base64url'),
    code_challenge_method: 'S256',
    // A shared computer must not sign the next person in as the last one.
    prompt: 'select_account',
  }).toString();
  return url.toString();
}

const Claims = z.object({
  iss: z.string(),
  aud: z.string(),
  sub: z.string().regex(/^[0-9A-Za-z_-]{1,255}$/),
  exp: z.number(),
  nonce: z.string(),
});

/**
 * Google's id for the person, from an ID token that came straight from Google's token endpoint over
 * TLS. OpenID Connect Core 3.1.3.7 rule 6 lets that connection stand in for the signature check;
 * a token that arrived any other way must never be read here.
 */
export function subjectOf(
  idToken: string,
  expected: { clientId: string; nonce: string; nowMs: number },
): string | null {
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const claims = Claims.safeParse(json);
  if (!claims.success) return null;
  const c = claims.data;
  if (!ISSUERS.includes(c.iss) || c.aud !== expected.clientId) return null;
  if (c.nonce !== expected.nonce) return null;
  if ((c.exp + CLOCK_SKEW_S) * 1_000 <= expected.nowMs) return null;
  return c.sub;
}

/** Swaps the one-time code for the person's Google id. Null for every refusal; it never throws. */
export async function exchangeCode(input: {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  code: string;
  attempt: GoogleAttempt;
}): Promise<{ sub: string } | { failed: string }> {
  try {
    const res = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: input.clientId,
        client_secret: input.clientSecret,
        redirect_uri: input.redirectUri,
        grant_type: 'authorization_code',
        code: input.code,
        code_verifier: input.attempt.verifier,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => null)) as {
      id_token?: unknown;
      error?: unknown;
    } | null;
    // Google's short error word (`invalid_client`, `redirect_uri_mismatch`), never its description.
    if (!res.ok)
      return {
        failed: /^[a-z_]{1,40}$/.test(String(body?.error))
          ? String(body?.error)
          : `http_${res.status}`,
      };
    const sub =
      typeof body?.id_token === 'string'
        ? subjectOf(body.id_token, {
            clientId: input.clientId,
            nonce: input.attempt.nonce,
            nowMs: Date.now(),
          })
        : null;
    return sub ? { sub } : { failed: 'token_refused' };
  } catch {
    return { failed: 'unreachable' };
  }
}
