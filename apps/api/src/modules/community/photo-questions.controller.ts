import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  PhotoQuestionAnswer,
  PhotoQuestionCreate,
  PhotoQuestionDecline,
  PhotoQuestionsQuery,
  type MyPhotoQuestion,
  type MyPhotoQuestionPage,
  type ProPhotoQuestion,
  type ProPhotoQuestionPage,
  type PublicPhotoAnswers,
} from '@tatva/contracts';
import type { Response } from 'express';
import { Access, WebSession } from '../../common/access/access.decorator';
import type { ActorRequest } from '../../common/access/access.guard';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { PhotoQuestionsService } from './photo-questions.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const states = ['active', 'suspended'] as const;
const READ = { realm: 'app', auth: 'session', states, role: 'any' } as const;
const WRITE = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;
const PRO_READ = { realm: 'app', auth: 'session', states, role: 'professional' } as const;
const PRO_WRITE = {
  realm: 'app',
  auth: 'session',
  states: ['active'],
  role: 'professional',
} as const;
const L_READ = { id: 'L-QUESTIONS', limit: 120, windowS: 60, key: 'user' } as const;
const L_WRITE = { id: 'L-QUESTION-WRITE', limit: 30, windowS: 60, key: 'user' } as const;
const L_PUBLIC = { id: 'L-QUESTIONS-PUBLIC', limit: 120, windowS: 60, key: 'ip' } as const;

/**
 * PT-09: private questions on a photo. 404 while `mvx_photo_questions` is off; the public read also
 * while `mvx_photo_answers_public` (legal gate) is off.
 */
@Controller()
@WebSession()
export class PhotoQuestionsController {
  constructor(private readonly questions: PhotoQuestionsService) {}

  @Post('photos/:id/questions')
  @Access(WRITE)
  @RateLimit(L_WRITE)
  async ask(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(PhotoQuestionCreate)) body: PhotoQuestionCreate,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<MyPhotoQuestion> {
    const result = await this.questions.ask(actor, id, body, key);
    res.status(result.status);
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return result.body;
  }

  @Get('me/questions')
  @Access(READ)
  @RateLimit(L_READ)
  mine(
    @CurrentUser() actor: UserActor,
    @Query(new ZodPipe(PhotoQuestionsQuery)) query: PhotoQuestionsQuery,
  ): Promise<MyPhotoQuestionPage> {
    return this.questions.mine(actor, query);
  }

  @Get('professionals/me/questions')
  @Access(PRO_READ)
  @RateLimit(L_READ)
  forProfessional(
    @CurrentUser() actor: UserActor,
    @Query(new ZodPipe(PhotoQuestionsQuery)) query: PhotoQuestionsQuery,
  ): Promise<ProPhotoQuestionPage> {
    return this.questions.forProfessional(actor, query);
  }

  @Post('questions/:id/answer')
  @HttpCode(200)
  @Access(PRO_WRITE)
  @RateLimit(L_WRITE)
  answer(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(PhotoQuestionAnswer)) body: PhotoQuestionAnswer,
  ): Promise<ProPhotoQuestion> {
    return this.questions.answer(actor, id, body);
  }

  @Post('questions/:id/decline')
  @HttpCode(200)
  @Access(PRO_WRITE)
  @RateLimit(L_WRITE)
  decline(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(PhotoQuestionDecline)) body: PhotoQuestionDecline,
  ): Promise<ProPhotoQuestion> {
    return this.questions.decline(actor, id, body);
  }

  @Get('portfolio-images/:id/questions')
  @Access({ realm: 'app', auth: 'optional' })
  @RateLimit(L_PUBLIC)
  published(
    @Req() req: ActorRequest,
    @Param('id', uuid) id: string,
  ): Promise<PublicPhotoAnswers> {
    return this.questions.published(req.actor, id);
  }
}
