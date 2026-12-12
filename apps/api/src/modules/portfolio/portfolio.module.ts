import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { ProfessionalsModule } from '../professionals/professionals.module';
import { FeedOrderRefresh } from '../../common/jobs/feed-order-refresh';
import {
  MyPortfolioConsentsController,
  PortfolioConsentRequestsController,
} from './consent.controller';
import { PortfolioConsentService } from './consent.service';
import { ImagesService } from './images.service';
import { PortfolioController } from './portfolio.controller';
import { PortfolioService } from './portfolio.service';

/**
 * A8 Portfolio (08 §2.8): the professional's own projects and photos. P2.6 adds portfolio consent:
 * the professional's requests and the homeowner's answers (behind `features.portfolio_consent`).
 */
@Module({
  imports: [ProfessionalsModule, NotificationsModule],
  controllers: [
    PortfolioController,
    PortfolioConsentRequestsController,
    MyPortfolioConsentsController,
  ],
  providers: [PortfolioService, ImagesService, FeedOrderRefresh, PortfolioConsentService],
  exports: [PortfolioService],
})
export class PortfolioModule {}
