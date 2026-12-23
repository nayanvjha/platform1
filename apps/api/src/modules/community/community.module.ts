import { Module } from '@nestjs/common';
import { CommunityController } from './community.controller';
import { IdeasModule } from '../ideas/ideas.module';
import { StudioModule } from '../studio/studio.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CommunityLimitsService } from './community-limits.service';
import { CommunityService } from './community.service';
import { FollowsController, HomesController } from './follows.controller';
import { FollowsService } from './follows.service';
import { IdeaHideController, StudioHideController } from './hide.controller';
import { HideService } from './hide.service';
import { PhotoQuestionsController } from './photo-questions.controller';
import { PhotoQuestionsService } from './photo-questions.service';

/**
 * Design Studio community: posts, engagement, follows and member profiles (D-TC-32: one community
 * module; the content library is its own module). Phase 1 holds the status route; TC-6a adds
 * "Not for me" (hide and undo) on designs and ideas (D-TC-93). PT-09 adds homes, private follows and
 * private questions on a photo, each behind its own switch.
 */
@Module({
  imports: [IdeasModule, StudioModule, NotificationsModule],
  controllers: [
    CommunityController,
    StudioHideController,
    IdeaHideController,
    HomesController,
    FollowsController,
    PhotoQuestionsController,
  ],
  providers: [
    CommunityService,
    HideService,
    CommunityLimitsService,
    FollowsService,
    PhotoQuestionsService,
  ],
  exports: [CommunityService],
})
export class CommunityModule {}
