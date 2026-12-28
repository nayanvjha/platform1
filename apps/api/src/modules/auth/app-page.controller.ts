import { Body, Controller, Get, HttpCode, Inject, Post, Query, Req, Res } from '@nestjs/common';
import { AppPageOpen, appPageNeeds, type AppPageAddress } from '@tatva/contracts';
import type { Response } from 'express';
import { Access } from '../../common/access/access.decorator';
import { bearerToken, type ActorRequest } from '../../common/access/access.guard';
import { ApiError } from '../../common/errors/api-error';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { ENV, type Env } from '../../config/env';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { setMemberCookies } from './web-auth.controller';

const MEMBER = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;

/**
 * Pages of the website inside the phone app. Neither route takes the web cookie: only a caller that
 * already sends the app's own session gets a page signed in, so a link or another site cannot sign
 * anybody in. The page gets the same session, never a second one. 404 while web sign-in or the
 * page's own switch is off.
 */
@Controller('auth/app-page')
export class AppPageController {
  constructor(
    private readonly flags: FeatureFlagsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private async assertOpen(page: string): Promise<string> {
    const needs = appPageNeeds(page);
    const origin = this.env.PUBLIC_WEB_URL && new URL(this.env.PUBLIC_WEB_URL).origin;
    if (!needs || !origin) throw new ApiError('NOT_FOUND');
    await this.flags.assertOn('web_sign_in');
    if (needs === 'lab_firms') await this.flags.assertFirms();
    else await this.flags.assertOn(needs);
    return origin;
  }

  /** The website's own address: a cookie write is accepted from there, whatever address the app uses. */
  @Post()
  @HttpCode(200)
  @Access(MEMBER)
  async address(@Body(new ZodPipe(AppPageOpen)) { page }: AppPageOpen): Promise<AppPageAddress> {
    const origin = await this.assertOpen(page);
    return { url: `${origin}/api/v1/auth/app-page?${new URLSearchParams({ page })}` };
  }

  @Get()
  @Access(MEMBER)
  async open(
    @Query('page') page: unknown,
    @Req() req: ActorRequest,
    @Res() res: Response,
  ): Promise<void> {
    const token = bearerToken(req);
    if (typeof page !== 'string' || !token) throw new ApiError('NOT_FOUND');
    await this.assertOpen(page);
    setMemberCookies(res, token, null);
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(303, page);
  }
}
