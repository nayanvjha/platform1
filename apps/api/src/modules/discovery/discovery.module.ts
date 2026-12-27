import { Module } from '@nestjs/common';
import { BoardAccess } from '../boards/board-access';
import { DirectoryService } from './directory.service';
import { ForLookService } from './for-look.service';
import { AdminLookRequestsController, LookRequestsController } from './look-requests.controller';
import { LookRequestsService } from './look-requests.service';
import { DiscoveryController } from './discovery.controller';
import { DiscoveryService } from './discovery.service';
import {
  HomeController,
  PublicImagesController,
  PublicProjectsController,
} from './public-reads.controller';
import { PublicService } from './public.service';
import { SavedSearchesController } from './saved-searches.controller';
import { SavedSearchesService } from './saved-searches.service';
import { DiscoveryRevisionController } from './revision.controller';
import { DiscoveryRevisionService } from './revision.service';

/** P8 Discovery (08 §2.5): list and search (3.2); profile, project, home and public images (3.3). */
@Module({
  controllers: [
    DiscoveryController,
    DiscoveryRevisionController,
    PublicProjectsController,
    HomeController,
    PublicImagesController,
    SavedSearchesController,
    LookRequestsController,
    AdminLookRequestsController,
  ],
  providers: [
    DiscoveryService,
    DiscoveryRevisionService,
    PublicService,
    DirectoryService,
    SavedSearchesService,
    ForLookService,
    LookRequestsService,
    BoardAccess,
  ],
  exports: [DiscoveryService, PublicService],
})
export class DiscoveryModule {}
