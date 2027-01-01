import { Module } from '@nestjs/common';
import { LibraryModule } from '../library/library.module';
import { VisualSearchController } from './visual-search.controller';
import { VisualSearchEngine, VisualSearchService } from './visual-search.service';

/** PT-07: Find this look (switch `mvx_visual_search`, off; gated on D-VD-02 and D-SMC-11). */
@Module({
  imports: [LibraryModule],
  controllers: [VisualSearchController],
  providers: [VisualSearchService, VisualSearchEngine],
})
export class VisualSearchModule {}
