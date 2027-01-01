import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import {
  CreateProfessional,
  SetCategories,
  SetLocalities,
  SetProfessionalLogo,
  SetAreas,
  PutClaim,
  SetPreferences,
  SetQualifications,
  SetRates,
  SetServices,
  SetWaitingPhoto,
  UpdateProfessional,
  WaitingPhotoKind,
  type LocalitiesResult,
  type ProfessionalExtrasSelf,
  type ProfessionalClaimList,
  type ProfileCompleteness,
  type ProfessionalPhotoChecks,
  type ProfessionalSelf,
  type ProfessionalUpdateResult,
  type RegistrationState,
  type ServicesResult,
  type MyBadges,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { PhotoChecksService } from './photo-checks.service';
import { ProfessionalExtrasService } from './professional-extras.service';
import { ProfessionalRegistrationService } from './professional-registration.service';
import { ProfessionalClaimsService } from './professional-claims.service';
import { ProfessionalsService } from './professionals.service';
import { TrustBadgesService } from '../trust-badges/trust-badges.service';

const READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended', 'deletion_pending'],
  role: 'professional',
} as const;
const WRITE = { realm: 'app', auth: 'session', states: ['active'], role: 'professional' } as const;

/** A6 Professional self-service (08 §2.6): active role `professional`, own row only. */
@Controller('professionals/me')
export class ProfessionalsController {
  constructor(
    private readonly professionals: ProfessionalsService,
    private readonly extras: ProfessionalExtrasService,
    private readonly photoChecks: PhotoChecksService,
    private readonly registration: ProfessionalRegistrationService,
    private readonly claims: ProfessionalClaimsService,
    private readonly badges: TrustBadgesService,
  ) {}

  @Get()
  // HZ-01 (FR-9): the web registration shows the saved business name and numbers.
  @WebSession()
  @Access(READ)
  get(@CurrentUser() actor: UserActor): Promise<ProfessionalSelf> {
    return this.professionals.get(actor.userId);
  }

  @Post()
  // HZ-01 (FR-9): the web registration route calls this with the web session cookie.
  @WebSession()
  @HttpCode(201)
  @Access(WRITE)
  create(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(CreateProfessional)) body: CreateProfessional,
  ): Promise<ProfessionalSelf> {
    return this.professionals.create(actor, body);
  }

  @Patch()
  // HZ-02: the web checklist saves the headline and the about text.
  @WebSession()
  @Access(WRITE)
  update(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(UpdateProfessional)) body: UpdateProfessional,
  ): Promise<ProfessionalUpdateResult> {
    return this.professionals.update(actor, body);
  }

  @Post('categories')
  // HZ-01 (FR-9): the web registration route calls this with the web session cookie.
  @WebSession()
  @HttpCode(200)
  @Access(WRITE)
  categories(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(SetCategories)) body: SetCategories,
  ): Promise<ProfessionalUpdateResult> {
    return this.professionals.setCategories(actor, body);
  }

  @Put('localities')
  @Access(WRITE)
  localities(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(SetLocalities)) body: SetLocalities,
  ): Promise<LocalitiesResult> {
    return this.professionals.setLocalities(actor, body);
  }

  /** HZ-01: the registration v2 draft, its next step and what is missing (404 while off). */
  @Get('registration')
  // HZ-01 (FR-9): the web registration route calls this with the web session cookie.
  @WebSession()
  @Access(READ)
  getRegistration(@CurrentUser() actor: UserActor): Promise<RegistrationState> {
    return this.registration.get(actor.userId);
  }

  /** HZ-02: what the profile still needs before the directory lists it (404 while off). */
  @Get('completeness')
  @WebSession()
  @Access(READ)
  getCompleteness(@CurrentUser() actor: UserActor): Promise<ProfileCompleteness> {
    return this.registration.completeness(actor.userId);
  }

  /** HZ-11: the badges held and how to earn the rest (404 while off). */
  @Get('badges')
  @WebSession()
  @Access(READ)
  getBadges(@CurrentUser() actor: UserActor): Promise<MyBadges> {
    return this.badges.mine(actor);
  }

  /** HZ-03: the professional's claims with their evidence state (404 while off). */
  @Get('claims')
  @WebSession()
  @Access(READ)
  getClaims(@CurrentUser() actor: UserActor): Promise<ProfessionalClaimList> {
    return this.claims.list(actor.userId);
  }

  /** HZ-03: declare or submit one claim; never verified here (staff decide). */
  @RateLimit({ id: 'L-PRO-REG', limit: 30, windowS: 60, key: 'user' })
  @Put('claims')
  @WebSession()
  @Access(WRITE)
  putClaim(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(PutClaim)) body: PutClaim,
  ): Promise<ProfessionalClaimList> {
    return this.claims.put(actor.userId, body);
  }

  /** HZ-01: service areas by locality or pincode, travel limit, remote consultation. */
  // HZ-01: 30 registration writes a minute per user (shared bucket for both routes).
  @RateLimit({ id: 'L-PRO-REG', limit: 30, windowS: 60, key: 'user' })
  @Put('areas')
  // HZ-01 (FR-9): the web registration route calls this with the web session cookie.
  @WebSession()
  @Access(WRITE)
  areas(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(SetAreas)) body: SetAreas,
  ): Promise<RegistrationState> {
    return this.registration.setAreas(actor.userId, body);
  }

  /** HZ-01: budget bands, working languages and up to five styles. */
  @RateLimit({ id: 'L-PRO-REG', limit: 30, windowS: 60, key: 'user' })
  @Put('preferences')
  // HZ-01 (FR-9): the web registration route calls this with the web session cookie.
  @WebSession()
  @Access(WRITE)
  preferences(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(SetPreferences)) body: SetPreferences,
  ): Promise<RegistrationState> {
    return this.registration.setPreferences(actor.userId, body);
  }

  @Put('services')
  @Access(WRITE)
  services(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(SetServices)) body: SetServices,
  ): Promise<ServicesResult> {
    return this.professionals.setServices(actor, body.service_ids);
  }

  /** Logo, qualifications and typical prices (TATVA-DOCS/51, 08): never part of `GET me` (D-PM-06). */
  // INT-05: the web business details page shows the logo printed on a quote.
  @Get('extras')
  @WebSession()
  @Access(READ)
  getExtras(@CurrentUser() actor: UserActor): Promise<ProfessionalExtrasSelf> {
    return this.extras.get(actor.userId);
  }

  @Put('logo')
  @Access(WRITE)
  logo(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(SetProfessionalLogo)) body: SetProfessionalLogo,
  ): Promise<ProfessionalExtrasSelf> {
    return this.extras.setLogo(actor.userId, body.file_id);
  }

  /** Pictures still being checked, and the ones to use as soon as they are approved (0202). */
  @Get('photo-checks')
  // HZ-02: the web checklist sends a profile picture and says while it is being checked.
  @WebSession()
  @Access(READ)
  getPhotoChecks(@CurrentUser() actor: UserActor): Promise<ProfessionalPhotoChecks> {
    return this.photoChecks.get(actor.userId);
  }

  @Put('photo-checks/:kind')
  @WebSession()
  @Access(WRITE)
  setWaitingPhoto(
    @CurrentUser() actor: UserActor,
    @Param('kind', new ZodPipe(WaitingPhotoKind)) kind: WaitingPhotoKind,
    @Body(new ZodPipe(SetWaitingPhoto)) body: SetWaitingPhoto,
  ): Promise<ProfessionalPhotoChecks> {
    return this.photoChecks.set(actor.userId, kind, body.file_id);
  }

  @Put('qualifications')
  @Access(WRITE)
  qualifications(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(SetQualifications)) body: SetQualifications,
  ): Promise<ProfessionalExtrasSelf> {
    return this.extras.setQualifications(actor.userId, body.items);
  }

  @Put('rates')
  @Access(WRITE)
  rates(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(SetRates)) body: SetRates,
  ): Promise<ProfessionalExtrasSelf> {
    return this.extras.setRates(actor.userId, body.items);
  }
}
