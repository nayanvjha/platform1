import { ApprovalsModule } from '../projects/approvals.module';
import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PlansModule } from '../plans/plans.module';
import {
  ReviewerApprovalController,
  SiteVisitsController,
  SiteVisitsOwnerController,
} from './site-visits.controller';
import { SiteCaptureController } from './site-capture.controller';
import { SiteCaptureService } from './site-capture.service';
import { SiteCorrectionsService } from './site-corrections.service';
import { SiteVisitsService } from './site-visits.service';

/**
 * BF-141 running DS-055: site visits and two-party execution approval. `SiteVisitsService` is the
 * only writer of `site_visits`, `site_measurements`, `site_measurement_photos` and
 * `execution_approvals`. Off with `features.plan_site_visit` and `features.plan_execution_approval`
 * until counsel reads the wording. P2.10 design parity: `SiteCaptureService` is the only writer of
 * `site_capture_measurements`, `site_capture_photos` and `site_capture_notes`, behind the same
 * `features.plan_site_visit`.
 */
@Module({
  imports: [PlansModule, NotificationsModule, ApprovalsModule, FilesModule],
  controllers: [
    SiteVisitsOwnerController,
    SiteVisitsController,
    ReviewerApprovalController,
    SiteCaptureController,
  ],
  providers: [SiteVisitsService, SiteCaptureService, SiteCorrectionsService],
})
export class SiteVisitsModule {}
