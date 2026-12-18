import { Module } from '@nestjs/common';
import { PortfolioViews } from '../portfolio/portfolio-views';
import { TaxonomyModule } from '../taxonomy/taxonomy.module';
import { PhotoChecksService } from './photo-checks.service';
import { ProfessionalExtrasService } from './professional-extras.service';
import { ProfessionalRegistrationService } from './professional-registration.service';
import { ProfessionalClaimsService } from './professional-claims.service';
import { ProfessionalsController } from './professionals.controller';
import { ProfessionalsService } from './professionals.service';
import { RequirementsController } from './requirements.controller';

@Module({
  imports: [TaxonomyModule],
  controllers: [ProfessionalsController, RequirementsController],
  // PortfolioViews is the portfolio read model; provided here so GET /professionals/me can list
  // projects and the portfolio module can import this one without a cycle.
  providers: [
    ProfessionalsService,
    ProfessionalExtrasService,
    ProfessionalRegistrationService,
    ProfessionalClaimsService,
    PhotoChecksService,
    PortfolioViews,
  ],
  exports: [ProfessionalsService, PortfolioViews, ProfessionalClaimsService],
})
export class ProfessionalsModule {}
