import { Module } from '@nestjs/common';
import { AdminProfessionalActions } from './admin-professional-actions.service';
import { AdminProfessionalReads } from './admin-professional-reads.service';
import { AdminProfessionalsController } from './admin-professionals.controller';

/** The staff register of professionals (TATVA-DOCS/51-PROFESSIONAL-MARKETPLACE, build spec C). */
@Module({
  controllers: [AdminProfessionalsController],
  providers: [AdminProfessionalReads, AdminProfessionalActions],
})
export class AdminProfessionalsModule {}
