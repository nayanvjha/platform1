import { Module } from '@nestjs/common';
import { DiscoveryModule } from '../discovery/discovery.module';
import { IdeasModule } from '../ideas/ideas.module';
import { LibraryModule } from '../library/library.module';
import { TaxonomyModule } from '../taxonomy/taxonomy.module';
import { StudioController } from './studio.controller';
import { FacetsService } from './facets.service';
import { SearchAidsService } from './search-aids.service';
import { StudioService } from './studio.service';
import { TasteController } from './taste.controller';
import { TasteService } from './taste.service';

/** Design Studio Phase 1 Discovery (28-DESIGN-STUDIO). Reads `studio_designs` over the `ideas` view. */
@Module({
  // DiscoveryModule: read-only use of the exported DiscoveryService for the people scope (D-TC-64).
  imports: [IdeasModule, LibraryModule, DiscoveryModule, TaxonomyModule],
  controllers: [StudioController, TasteController],
  providers: [StudioService, SearchAidsService, FacetsService, TasteService],
  // The one Canvas feed maps designs with it (TC-2, D-TC-10).
  exports: [StudioService, TasteService],
})
export class StudioModule {}
