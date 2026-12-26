import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  DisputeReview,
  EditReview,
  ReplyReview,
  ReviewDecision,
  WriteReview,
  type AdminJobReview,
  type AdminJobReviewList,
  type JobReview,
  type JobReviewState,
  type ProfessionalReviewPage,
  type ReviewRequestCreated,
  type ReviewRequestView,
} from '@tatva/contracts';
import type { ActorRequest } from '../../common/access/access.guard';
import { Access, WebSession } from '../../common/access/access.decorator';
import {
  CurrentStaff,
  CurrentUser,
  type StaffActor,
  type UserActor,
} from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { ActionReason } from '../../common/http/action-reason';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { L14 } from '../discovery/discovery.controller';
import { ReviewsService } from './reviews.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended'],
  role: 'any',
} as const;
const WRITE = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;
const STAFF = { realm: 'admin', auth: 'staff', staffRoles: ['ops', 'super_admin'] } as const;

/**
 * HZ-05: a job's review, written, read, replied to and disputed by the job's two people. The routes
 * the review link page uses (`/reviews/{token}`) also take the web session cookie.
 */
@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get('projects/:id/review')
  @WebSession()
  @Access(READ)
  state(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<JobReviewState> {
    return this.reviews.jobState(actor, id);
  }

  @Post('projects/:id/review')
  @WebSession()
  @HttpCode(201)
  @Access(WRITE)
  write(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(WriteReview)) body: WriteReview,
  ): Promise<JobReview> {
    return this.reviews.write(actor, id, body);
  }

  @Post('projects/:id/review-request')
  @HttpCode(201)
  @Access(WRITE)
  request(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
  ): Promise<ReviewRequestCreated> {
    return this.reviews.request(actor, id);
  }

  @Get('review-requests/:token')
  @WebSession()
  @Access(READ)
  open(@CurrentUser() actor: UserActor, @Param('token') token: string): Promise<ReviewRequestView> {
    return this.reviews.openRequest(actor, token);
  }

  @Patch('reviews/:id')
  @WebSession()
  @Access(WRITE)
  edit(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(EditReview)) body: EditReview,
  ): Promise<JobReview> {
    return this.reviews.edit(actor, id, body);
  }

  @Post('reviews/:id/reply')
  @HttpCode(200)
  @Access(WRITE)
  reply(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(ReplyReview)) body: ReplyReview,
  ): Promise<JobReview> {
    return this.reviews.reply(actor, id, body);
  }

  @Post('reviews/:id/dispute')
  @HttpCode(200)
  @Access(WRITE)
  dispute(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(DisputeReview)) body: DisputeReview,
  ): Promise<JobReview> {
    return this.reviews.dispute(actor, id, body);
  }
}

/** HZ-05 (public): a professional's published reviews and the numbers, else the profile's 404. */
@Controller('professionals')
export class PublicReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get(':slug/reviews')
  @WebSession()
  @Access({ realm: 'app', auth: 'optional' })
  @RateLimit(L14)
  page(
    @Param('slug') slug: string,
    @Query('cursor') cursor: string | undefined,
    @Req() req: ActorRequest,
  ): Promise<ProfessionalReviewPage> {
    return this.reviews.publicPage(slug, cursor, req.actor);
  }
}

/** HZ-05 (staff): held and disputed reviews, and the decision (publish, hold, remove). */
@Controller('admin/reviews')
export class AdminReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  @Access(STAFF)
  queue(): Promise<AdminJobReviewList> {
    return this.reviews.adminQueue();
  }

  @Post(':id/decision')
  @HttpCode(200)
  @Access(STAFF)
  decide(
    @CurrentStaff() staff: StaffActor,
    @Param('id', uuid) id: string,
    @ActionReason('R') reason: string,
    @Body(new ZodPipe(ReviewDecision)) body: ReviewDecision,
  ): Promise<AdminJobReview> {
    return this.reviews.decide(staff, id, body, reason);
  }
}
