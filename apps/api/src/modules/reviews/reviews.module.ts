import { Module } from '@nestjs/common';
import {
  AdminReviewsController,
  PublicReviewsController,
  ReviewsController,
} from './reviews.controller';
import { ReviewsService } from './reviews.service';

/** HZ-05: reviews tied to a real job (behind `features.mvx_reviews`). */
@Module({
  controllers: [ReviewsController, PublicReviewsController, AdminReviewsController],
  providers: [ReviewsService],
})
export class ReviewsModule {}
