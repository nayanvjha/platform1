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
  Res,
} from '@nestjs/common';
import {
  ConsultationCreate,
  ConsultationRespond,
  ConversationsQuery,
  CreateConversation,
  DeclineEnquiry,
  MarkRead,
  MessagesQuery,
  SendMessage,
  type ConsultationCreated,
  type ConsultationRequest,
  type ConversationCreated,
  type ConversationDetail,
  type EnquiryLook,
  type ConversationList,
  type EnquiryProjectShare,
  type Message,
  type MessageList,
} from '@tatva/contracts';
import type { Response } from 'express';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { ConsultationService } from './consultation.service';
import { ConversationsService } from './conversations.service';

/** A malformed id answers 404 like another member's conversation (10 §3, D-P9-24). */
const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });

/** Reads: active and suspended (MVP-D-080: suspended members keep read-only messages). */
const READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended'],
  role: 'any',
} as const;

/** L-19 (08 §1.13): message reads, 120 per minute per member from `limits.rate`. */
const L19 = {
  id: 'L-19',
  limit: 120,
  windowS: 60,
  key: 'user',
  limitSetting: 'messages_read_per_min',
} as const;

/** Writes need an active account (08 §2.11). */
const WRITE = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;

/**
 * A11 Conversations (08 §2.11, P9-PLAN §5): start an enquiry, read, send (text or a P12 call
 * link) and decline. L-20 is counted from the messages table in the service; other routes keep
 * the default bucket (L-29). The routes the web's consultation form and thread call also read the
 * web session cookie (a cookie write needs the CSRF header); the others stay bearer only.
 */
@Controller('conversations')
export class ConversationsController {
  constructor(
    private readonly conversations: ConversationsService,
    private readonly consultations: ConsultationService,
  ) {}

  /** HZ-09: a structured consultation request on the first message. 404 while `mvx_consultation` is off. */
  @Post('consultation')
  @Access({ realm: 'app', auth: 'session', states: ['active'], role: 'homeowner' })
  @WebSession()
  async createConsultation(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(ConsultationCreate)) body: ConsultationCreate,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ConsultationCreated> {
    const result = await this.consultations.create(actor, body, idempotencyKey);
    res.status(result.status);
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return result.body;
  }

  @Get(':id/consultation')
  @Access(READ)
  @WebSession()
  consultation(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
  ): Promise<ConsultationRequest> {
    return this.consultations.get(actor, id);
  }

  @Post(':id/consultation/respond')
  @HttpCode(200)
  @Access({ realm: 'app', auth: 'session', states: ['active'], role: 'professional' })
  @WebSession()
  respondConsultation(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(ConsultationRespond)) body: ConsultationRespond,
  ): Promise<ConsultationRequest> {
    return this.consultations.respond(actor, id, body);
  }

  @Post()
  @Access({ realm: 'app', auth: 'session', states: ['active'], role: 'homeowner' })
  async create(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(CreateConversation)) body: CreateConversation,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ConversationCreated> {
    const result = await this.conversations.create(actor, body, idempotencyKey);
    res.status(result.status);
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return result.body;
  }

  /** BF-140 (DS-061): also read by the Plan Studio's send dialog with the web session cookie. */
  @Get()
  @Access(READ)
  @WebSession()
  list(
    @CurrentUser() actor: UserActor,
    @Query(new ZodPipe(ConversationsQuery)) query: ConversationsQuery,
  ): Promise<ConversationList> {
    return this.conversations.list(actor, query);
  }

  @Get(':id')
  @Access(READ)
  @WebSession()
  get(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<ConversationDetail> {
    return this.conversations.get(actor, id);
  }

  /** INT-03 FR-6: the look sent with this enquiry, for either participant. */
  @Get(':id/look')
  @Access(READ)
  @WebSession()
  look(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<EnquiryLook> {
    return this.conversations.look(actor, id);
  }

  /**
   * P2.5 (087): what the homeowner shared from a project with this enquiry, for either participant;
   * anyone else, or the switch off, is 404. Boards and plans open through their own share routes.
   */
  @Get(':id/project-shares/:shareId')
  @Access(READ)
  projectShare(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('shareId', uuid) shareId: string,
  ): Promise<EnquiryProjectShare> {
    return this.conversations.projectShare(actor, id, shareId);
  }

  @Get(':id/messages')
  @Access(READ)
  @WebSession()
  @RateLimit(L19)
  @WebSession()
  messages(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Query(new ZodPipe(MessagesQuery)) query: MessagesQuery,
  ): Promise<MessageList> {
    return this.conversations.messages(actor, id, query);
  }

  @Post(':id/read')
  @HttpCode(204)
  @Access(READ)
  @WebSession()
  markRead(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(MarkRead)) body: MarkRead,
  ): Promise<void> {
    return this.conversations.markRead(actor, id, body);
  }

  @Post(':id/messages')
  @HttpCode(201)
  @Access(WRITE)
  @WebSession()
  async send(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(SendMessage)) body: SendMessage,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Message> {
    const result = await this.conversations.send(actor, id, body);
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return result.message;
  }

  @Post(':id/decline')
  @HttpCode(200)
  @Access({ realm: 'app', auth: 'session', states: ['active'], role: 'professional' })
  @WebSession()
  decline(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(DeclineEnquiry)) body: DeclineEnquiry,
  ): Promise<ConversationDetail> {
    return this.conversations.decline(actor, id, body);
  }
}
