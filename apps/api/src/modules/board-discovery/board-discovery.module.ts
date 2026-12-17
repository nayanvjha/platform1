import { Module } from '@nestjs/common';
import { BoardsModule } from '../boards/boards.module';
import { IdeasModule } from '../ideas/ideas.module';
import { LibraryModule } from '../library/library.module';
import { StudioModule } from '../studio/studio.module';
import { BoardDiscoveryController } from './board-discovery.controller';
import { BoardDiscoveryService } from './board-discovery.service';

/**
 * SMC-01: what else on Tatva shares a board's styles and rooms. Its own module because Ideas and
 * Studio are read here, and other modules already depend on boards.
 */
@Module({
  imports: [BoardsModule, IdeasModule, LibraryModule, StudioModule],
  controllers: [BoardDiscoveryController],
  providers: [BoardDiscoveryService],
})
export class BoardDiscoveryModule {}
