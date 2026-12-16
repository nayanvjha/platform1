import { Body, Controller, Get, HttpCode, Patch, Post, Put } from '@nestjs/common';
import {
  CreateProfessional,
  SetCategories,
  SetLocalities,
  SetProfessionalLogo,
  SetQualifications,
  SetRates,
  SetServices,
  UpdateProfessional,
  type LocalitiesResult,
  type ProfessionalExtrasSelf,
  type ProfessionalSelf,
  type ProfessionalUpdateResult,
  type ServicesResult,
} from '@tatva/contracts';
import { Access } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { ProfessionalExtrasService } from './professional-extras.service';
import { ProfessionalsService } from './professionals.service';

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
  ) {}

  @Get()
  @Access(READ)
  get(@CurrentUser() actor: UserActor): Promise<ProfessionalSelf> {
    return this.professionals.get(actor.userId);
  }

  @Post()
  @HttpCode(201)
  @Access(WRITE)
  create(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(CreateProfessional)) body: CreateProfessional,
  ): Promise<ProfessionalSelf> {
    return this.professionals.create(actor, body);
  }

  @Patch()
  @Access(WRITE)
  update(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(UpdateProfessional)) body: UpdateProfessional,
  ): Promise<ProfessionalUpdateResult> {
    return this.professionals.update(actor, body);
  }

  @Post('categories')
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

  @Put('services')
  @Access(WRITE)
  services(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(SetServices)) body: SetServices,
  ): Promise<ServicesResult> {
    return this.professionals.setServices(actor, body.service_ids);
  }

  /** Logo, qualifications and typical prices (TATVA-DOCS/51, 08): never part of `GET me` (D-PM-06). */
  @Get('extras')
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
