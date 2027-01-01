import { Controller, Get, Inject, Logger, Query, Req, Res } from '@nestjs/common';
import {
  MEMBER_SESSION_COOKIE,
  type GoogleSignInOutcome,
  type GoogleSignInStatus,
} from '@tatva/contracts';
import type { Response } from 'express';
import { Access } from '../../common/access/access.decorator';
import { cookieValue, type ActorRequest } from '../../common/access/access.guard';
import { equalHex, sha256Hex } from '../../common/crypto';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ENV, type Env } from '../../config/env';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { AuthService } from './auth.service';
import {
  authorizeUrl,
  exchangeCode,
  newAttempt,
  packAttempt,
  safeNext,
  unpackAttempt,
} from './google-oauth';
import { SessionService } from './session.service';
import { L_WEB_VERIFY, setMemberCookies } from './web-auth.controller';

const ATTEMPT_COOKIE = '__Host-tatva_google';
const ATTEMPT_MS = 10 * 60_000;
const CALLBACK_PATH = '/api/v1/auth/google/callback';
/** `Lax`: Google's answer is a top-level GET from another site, which must carry this cookie. */
const ATTEMPT_OPTIONS = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' } as const;

interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  origin: string;
}

/**
 * Continue with Google on the web, beside the phone code. A Google account and a phone number are
 * separate ways in: they are never joined by guesswork, so nobody reaches an account by owning a
 * matching email address. While the switch or either variable is missing, both page loads are 404.
 */
@Controller('auth/google')
export class GoogleAuthController {
  private readonly logger = new Logger(GoogleAuthController.name);

  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly flags: FeatureFlagsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private async config(): Promise<GoogleConfig | null> {
    const {
      GOOGLE_SIGNIN_CLIENT_ID: clientId,
      GOOGLE_SIGNIN_CLIENT_SECRET: clientSecret,
      PUBLIC_WEB_URL: origin,
    } = this.env;
    if (!clientId || !clientSecret || !origin) return null;
    const on = (await this.flags.isOn('web_sign_in')) && (await this.flags.isOn('google_sign_in'));
    return on ? { clientId, clientSecret, origin } : null;
  }

  @Get('status')
  @Access({ realm: 'app', auth: 'none' })
  async status(): Promise<GoogleSignInStatus> {
    return { enabled: (await this.config()) !== null };
  }

  @Get('start')
  @Access({ realm: 'app', auth: 'none' })
  async start(@Query('next') next: unknown, @Res() res: Response): Promise<void> {
    const google = await this.config();
    if (!google) throw new ApiError('NOT_FOUND');
    const attempt = newAttempt(safeNext(next));
    res.cookie(ATTEMPT_COOKIE, packAttempt(attempt), { ...ATTEMPT_OPTIONS, maxAge: ATTEMPT_MS });
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, authorizeUrl(google.clientId, google.origin + CALLBACK_PATH, attempt));
  }

  @Get('callback')
  @Access({ realm: 'app', auth: 'none' })
  @RateLimit(L_WEB_VERIFY)
  async callback(
    @Query('state') state: unknown,
    @Query('code') code: unknown,
    @Query('error') error: unknown,
    @Req() req: ActorRequest,
    @Res() res: Response,
  ): Promise<void> {
    const google = await this.config();
    if (!google) throw new ApiError('NOT_FOUND');
    const attempt = unpackAttempt(cookieValue(req, ATTEMPT_COOKIE));
    // One attempt, one answer: a second load of this address finds no cookie.
    res.clearCookie(ATTEMPT_COOKIE, ATTEMPT_OPTIONS);
    res.setHeader('Cache-Control', 'no-store');
    const back = (outcome: GoogleSignInOutcome) =>
      res.redirect(
        302,
        `${google.origin}/sign-in?${new URLSearchParams({ google: outcome, next: attempt?.next ?? '/' })}`,
      );

    // The answer must belong to an attempt this browser began (sign-in CSRF).
    if (
      !attempt ||
      typeof state !== 'string' ||
      !equalHex(sha256Hex(state), sha256Hex(attempt.state))
    )
      return back('failed');
    if (error === 'access_denied') return back('cancelled');
    if (typeof code !== 'string' || code.length === 0 || code.length > 2_000) return back('failed');

    const answer = await exchangeCode({
      ...google,
      redirectUri: google.origin + CALLBACK_PATH,
      code,
      attempt,
    });
    if ('failed' in answer) {
      this.logger.warn({ reason: answer.failed }, 'Google sign-in was not completed');
      return back('failed');
    }
    const result = await this.auth.signInWithGoogle(answer.sub, {
      platform: 'web',
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });
    await this.sessions.endPlanted(cookieValue(req, MEMBER_SESSION_COOKIE));
    await this.sessions.noteGoogleProof(result.session.token);
    setMemberCookies(res, result.session.token, new Date(result.session.expires_at));
    back('done');
  }
}
