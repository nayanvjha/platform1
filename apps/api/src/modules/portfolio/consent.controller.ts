import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  PortfolioConsentDecision,
  PortfolioConsentRequestInput,
  type PortfolioConsentDetail,
  type PortfolioConsentList,
  type PortfolioConsentOwn,
  type PortfolioConsentOwnList,
  type PortfolioConsentWaitingList,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { PortfolioConsentService } from './consent.service';

/** A malformed id answers 404 with the same body as another member's id (10 §3). */
const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });

const PRO_READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended', 'deletion_pending'],
  role: 'professional',
} as const;
const PRO_WRITE = {
  realm: 'app',
  auth: 'session',
  states: ['active'],
  role: 'professional',
} as const;
/** The homeowner of the job answers, whatever their active role; the service checks the row. */
const MEMBER_READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended', 'deletion_pending'],
  role: 'any',
} as const;
/** Withdrawing must never wait on standing, so a suspended member may decide; agreeing needs active. */
const MEMBER_DECIDE = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended'],
  role: 'any',
} as const;

/**
 * P2.6 design parity (screens 092 and 093): the professional's consent requests on one of their
 * portfolio projects. NOT_FOUND while `features.portfolio_consent` is off.
 */
@Controller('professionals/me/portfolio-projects')
export class PortfolioConsentRequestsController {
  constructor(private readonly consents: PortfolioConsentService) {}

  @Get(':id/consent-requests')
  @Access(PRO_READ)
  list(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
  ): Promise<PortfolioConsentOwnList> {
    return this.consents.listOwn(actor, id);
  }

  @Post(':id/consent-requests')
  // HZ-04: the web import page asks with the web session cookie.
  @WebSession()
  @Access(PRO_WRITE)
  @HttpCode(201)
  request(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(PortfolioConsentRequestInput)) body: PortfolioConsentRequestInput,
  ): Promise<PortfolioConsentOwn> {
    return this.consents.request(actor, id, body);
  }

  @Post(':id/consent-requests/:requestId/cancel')
  @Access(PRO_WRITE)
  @HttpCode(200)
  cancel(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('requestId', uuid) requestId: string,
  ): Promise<PortfolioConsentOwn> {
    return this.consents.cancel(actor, id, requestId);
  }
}

/** HZ-04 section 6: "Waiting for client" on the portfolio list (phone and web). */
@Controller('professionals/me/portfolio-consents')
export class PortfolioConsentsWaitingController {
  constructor(private readonly consents: PortfolioConsentService) {}

  @Get()
  @WebSession()
  @Access(PRO_READ)
  waiting(@CurrentUser() actor: UserActor): Promise<PortfolioConsentWaitingList> {
    return this.consents.waiting(actor);
  }
}

/** P2.6: the homeowner's portfolio requests (Privacy, "Portfolio requests"; phone and web). */
@WebSession()
@Controller('me/portfolio-consents')
export class MyPortfolioConsentsController {
  constructor(private readonly consents: PortfolioConsentService) {}

  @Get()
  @Access(MEMBER_READ)
  list(@CurrentUser() actor: UserActor): Promise<PortfolioConsentList> {
    return this.consents.listMine(actor);
  }

  @Get(':id')
  @Access(MEMBER_READ)
  get(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
  ): Promise<PortfolioConsentDetail> {
    return this.consents.getMine(actor, id);
  }

  @Post(':id/decision')
  @Access(MEMBER_DECIDE)
  @HttpCode(200)
  decide(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(PortfolioConsentDecision)) body: PortfolioConsentDecision,
  ): Promise<PortfolioConsentDetail> {
    return this.consents.decide(actor, id, body);
  }
}
