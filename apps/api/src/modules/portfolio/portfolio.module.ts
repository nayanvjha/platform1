import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { ProfessionalsModule } from '../professionals/professionals.module';
import { FeedOrderRefresh } from '../../common/jobs/feed-order-refresh';
import {
  MyPortfolioConsentsController,
  PortfolioConsentRequestsController,
  PortfolioConsentsWaitingController,
} from './consent.controller';
import { PortfolioConsentService } from './consent.service';
import { ImagesService } from './images.service';
import {
  ImportableJobsController,
  PortfolioImportController,
  PortfolioProofController,
} from './portfolio-import.controller';
import { PortfolioImportService } from './portfolio-import.service';
import { PortfolioController } from './portfolio.controller';
import { PortfolioService } from './portfolio.service';

/**
 * A8 Portfolio (08 §2.8): the professional's own projects and photos. P2.6 adds portfolio consent:
 * the professional's requests and the homeowner's answers (behind `features.portfolio_consent`).
 */
@Module({
  imports: [ProfessionalsModule, NotificationsModule],
  controllers: [
    // HZ-04: `POST .../portfolio-projects/import` has its own controller; no `:id` POST collides.
    PortfolioImportController,
    ImportableJobsController,
    PortfolioProofController,
    PortfolioController,
    PortfolioConsentRequestsController,
    PortfolioConsentsWaitingController,
    MyPortfolioConsentsController,
  ],
  providers: [
    PortfolioService,
    ImagesService,
    FeedOrderRefresh,
    PortfolioConsentService,
    PortfolioImportService,
  ],
  exports: [PortfolioService],
})
export class PortfolioModule {}
