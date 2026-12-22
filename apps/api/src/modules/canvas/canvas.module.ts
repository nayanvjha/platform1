import { Module } from '@nestjs/common';
import { IdeasModule } from '../ideas/ideas.module';
import { StudioModule } from '../studio/studio.module';
import { CanvasController } from './canvas.controller';
import { CanvasService } from './canvas.service';
import { PersonalFeedController } from './personal-feed.controller';
import { PersonalFeedService } from './personal-feed.service';

/** The one Canvas feed (Track C Part 2): Ideas and curated Studio designs in one scroll. */
@Module({
  imports: [IdeasModule, StudioModule],
  controllers: [CanvasController, PersonalFeedController],
  providers: [CanvasService, PersonalFeedService],
})
export class CanvasModule {}
