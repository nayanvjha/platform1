import { ApprovalsModule } from '../projects/approvals.module';
import { Module } from '@nestjs/common';
import { ApprovalInboxController } from './approval-inbox.controller';
import { ApprovalInboxService } from './approval-inbox.service';
import { FilesModule } from '../files/files.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { JobStartController } from './job-start.controller';
import { JobStartService } from './job-start.service';
import { ProjectActivityService } from './project-activity.service';
import { ProjectCloseService } from './project-close.service';
import { ProjectHandoverService } from './project-handover.service';
import { ProjectIssuesService } from './project-issues.service';
import { ProjectMilestonesService } from './project-milestones.service';
import { ProjectRecordAdminController } from './project-record-admin.controller';
import { ProjectHomeLinksAdminService } from './project-home-links-admin.service';
import { ProjectRecordAdminService } from './project-record-admin.service';
import { ProjectRecordController } from './project-record.controller';
import { ProjectRecordService } from './project-record.service';
import { QuoteLibraryService } from '../quotation-studio/library.service';
import { QuoteService } from '../quotation-studio/quote.service';
import { QuotationStudioController } from '../quotation-studio/quotation-studio.controller';

/** Project record, Part 1 (Track A PR-1, PR1.2): projects and their versioned estimates (D-PR1-17);
 * the staff read-only view ADM-PR-01 joined in PR1.4 (D-PR1-52). */
@Module({
  imports: [NotificationsModule, ApprovalsModule, FilesModule],
  controllers: [
    ProjectRecordController,
    ProjectRecordAdminController,
    ApprovalInboxController,
    QuotationStudioController,
    JobStartController,
  ],
  providers: [
    ProjectRecordService,
    QuoteLibraryService,
    QuoteService,
    ProjectMilestonesService,
    ProjectIssuesService,
    ProjectHandoverService,
    ProjectCloseService,
    ProjectActivityService,
    JobStartService,
    ProjectRecordAdminService,
    ProjectHomeLinksAdminService,
    ApprovalInboxService,
  ],
  // A firm's outside jobs use the same estimates and quotes.
  exports: [ApprovalInboxService, ProjectRecordService, QuoteLibraryService, QuoteService],
})
export class ProjectRecordModule {}
