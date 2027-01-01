import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  EditPublishedBoard,
  PublicationsQuery,
  PublishedConceptsQuery,
  PublishRequest,
  type Publication,
  type PublicationList,
  type PublicPublication,
  type PublishedConceptList,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import type { ActorRequest } from '../../common/access/access.guard';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { PublicationsService } from './publications.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended'],
  role: 'any',
} as const;
const WRITE = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;
/** PT-08 FR: at most 10 publishes a day per member, apart from other writes (seed 340). */
const L_PUBLISH = {
  id: 'L-PUBLISH',
  limit: 10,
  windowS: 86_400,
  key: 'user',
  limitSetting: 'publications_per_day',
} as const;
const L_WRITE = { id: 'L-PUBLICATION', limit: 60, windowS: 60, key: 'user' } as const;
/** The public page read per address, to slow guessing and scraping. */
const L_PUBLIC = {
  id: 'L-PUBLICATION-PUBLIC',
  limit: 60,
  windowS: 60,
  key: 'ip',
} as const;

/**
 * PT-08 publishing with rights. 404 while `mvx_publish_v2` or `mvx_member_publish` is off. The
 * static `:id/public` read needs no sign-in and answers one 404 for every page that is not live.
 */
@Controller('publications')
@WebSession()
export class PublicationsController {
  constructor(private readonly publications: PublicationsService) {}

  @Post()
  @Access(WRITE)
  @RateLimit(L_PUBLISH)
  async publish(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(PublishRequest)) body: PublishRequest,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Publication> {
    const result = await this.publications.publish(actor, body, key);
    res.status(result.status);
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return result.body;
  }

  @Get()
  @Access(READ)
  list(
    @CurrentUser() actor: UserActor,
    @Query(new ZodPipe(PublicationsQuery)) query: PublicationsQuery,
  ): Promise<PublicationList> {
    return this.publications.list(actor, query.kind ?? 'board');
  }

  /** FR-5: the member half of the "Made with Tatva AI" collection. */
  @Get('concepts')
  @Access({ realm: 'app', auth: 'optional' })
  @RateLimit(L_PUBLIC)
  concepts(
    @Req() req: ActorRequest,
    @Query(new ZodPipe(PublishedConceptsQuery)) query: PublishedConceptsQuery,
  ): Promise<PublishedConceptList> {
    return this.publications.concepts(req.actor, query);
  }

  @Get(':id/public')
  @Access({ realm: 'app', auth: 'optional' })
  @RateLimit(L_PUBLIC)
  publicRead(@Param('id', uuid) id: string): Promise<PublicPublication> {
    return this.publications.publicRead(id);
  }

  @Get(':id')
  @Access(READ)
  get(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<Publication> {
    return this.publications.get(actor, id);
  }

  /** FR-8: the link stays the same; an edit is a new proof and counts as one of the day's publishes. */
  @Put(':id/items')
  @Access(WRITE)
  @RateLimit(L_PUBLISH)
  async edit(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(EditPublishedBoard)) body: EditPublishedBoard,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Publication> {
    const result = await this.publications.edit(actor, id, body, key);
    res.status(result.status);
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return result.body;
  }

  @Post(':id/withdraw')
  @HttpCode(200)
  @Access(WRITE)
  @RateLimit(L_WRITE)
  withdraw(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<Publication> {
    return this.publications.withdraw(actor, id);
  }
}
