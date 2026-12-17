import { Module } from '@nestjs/common';
import { HomeownerModule } from '../homeowner/homeowner.module';
import { PlansModule } from '../plans/plans.module';
import { TaxonomyModule } from '../taxonomy/taxonomy.module';
import { IdeasController } from './ideas.controller';
import { IdeasSearchService } from './ideas-search.service';
import { IdeasService } from './ideas.service';
import { SearchParseController } from './search-parse.controller';
import { SearchParseService } from './search-parse.service';

/** Ideas feed, detail, search and related (roadmap A2, MB-4 and MB-5). Reads the `ideas` view only. */
@Module({
  // SMC-10 asks Tatva AI through the one inline gateway (`PlanAiService`).
  imports: [HomeownerModule, TaxonomyModule, PlansModule],
  controllers: [IdeasController, SearchParseController],
  providers: [IdeasService, IdeasSearchService, SearchParseService],
  // The Studio maps its source photos with `IdeasService.toIdea` (28-DESIGN-STUDIO, DS-02).
  exports: [IdeasService, IdeasSearchService],
})
export class IdeasModule {}
