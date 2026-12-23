import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { BoardsModule } from '../boards/boards.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { BoardAssistController } from './board-assist.controller';
import { BoardAssistService } from './board-assist.service';
import { BoardConvertService } from './board-convert.service';
import { BoardBriefController } from './board-brief.controller';
import { BoardBriefService } from './board-brief.service';
import { BoardCheckController } from './board-check.controller';
import { BoardCheckService } from './board-check.service';
import { BoardRoomImageService } from './board-room-image.service';
import { BoardToPlanService } from './board-to-plan.service';
import { PlansModule } from '../plans/plans.module';
import { CanvasCollabController } from './canvas-collab.controller';
import { CanvasCollabService } from './canvas-collab.service';
import { CanvasCutoutController } from './canvas-cutout.controller';
import { CanvasCutoutService } from './canvas-cutout.service';
import { CanvasDocumentsController } from './canvas-documents.controller';
import { CanvasDocumentsService } from './canvas-documents.service';
import { CanvasExportsService } from './canvas-exports.service';
import { CanvasNotesService } from './canvas-notes.service';
import { CanvasPaletteService } from './canvas-palette.service';
import { CanvasPeopleController } from './canvas-people.controller';
import { CanvasPeopleService } from './canvas-people.service';
import { CanvasProductsService } from './canvas-products.service';
import { CanvasPasteService } from './canvas-paste.service';
import { CanvasTemplatesAdminController } from './canvas-templates-admin.controller';
import { CanvasTemplatesAdminService } from './canvas-templates-admin.service';
import { CanvasTemplatesController } from './canvas-templates.controller';
import { CanvasTemplatesService } from './canvas-templates.service';
import { RealtimeController } from './realtime.controller';
import { RealtimeService } from './realtime.service';

/**
 * G-13: Creative Canvas documents (09_CANVAS). Separate from `CanvasModule` (`GET /canvas/feed`).
 * G-15: versions, comments, exports and share links. G-16: realtime tickets and the service's routes.
 * SMC-02: board templates, filling one from a board, and the staff routes that prepare them.
 * Scenario 2 W2.02: Make a brief (the Tatva AI gateway from `AiModule`). SMC-09: Check this board.
 */
@Module({
  imports: [NotificationsModule, AiModule, PlansModule, BoardsModule],
  controllers: [
    CanvasDocumentsController,
    CanvasCollabController,
    CanvasCutoutController,
    CanvasPeopleController,
    RealtimeController,
    BoardBriefController,
    BoardAssistController,
    BoardCheckController,
    CanvasTemplatesController,
    CanvasTemplatesAdminController,
  ],
  providers: [
    BoardBriefService,
    BoardCheckService,
    BoardConvertService,
    BoardRoomImageService,
    BoardToPlanService,
    CanvasDocumentsService,
    CanvasCollabService,
    CanvasCutoutService,
    CanvasExportsService,
    CanvasPaletteService,
    CanvasPasteService,
    CanvasNotesService,
    CanvasPeopleService,
    BoardAssistService,
    CanvasProductsService,
    CanvasTemplatesService,
    CanvasTemplatesAdminService,
    RealtimeService,
  ],
})
export class CanvasDocumentsModule {}
