import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { ConsultationService } from './consultation.service';
import { PipelineController } from './pipeline.controller';
import { PipelineService } from './pipeline.service';
import { ConversationsController } from './conversations.controller';
import { ConversationsService } from './conversations.service';

/** A11 Conversations (08 §2.11): enquiries and messages (P9) and call links (P12). */
@Module({
  imports: [NotificationsModule],
  controllers: [ConversationsController, PipelineController],
  providers: [ConversationsService, ConsultationService, PipelineService],
  exports: [ConversationsService, ConsultationService],
})
export class ConversationsModule {}
