import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CatalogueModule } from '../catalogue/catalogue.module';
import { ConversationsModule } from '../conversations/conversations.module';
import { LibraryModule } from '../library/library.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { BoardAccess } from './board-access';
import { BoardsSearchController } from './boards-search.controller';
import { BoardsSearchService } from './boards-search.service';
import { BoardsController, SharedBoardsController } from './boards.controller';
import { BoardsService } from './boards.service';
import { CanvasService } from './canvas.service';
import { BoardCommentsController } from './comments.controller';
import { BoardCommentsService } from './comments.service';
import { ExportsService } from './exports.service';
import { BoardLinkViewController } from './link-view.controller';
import { BoardLinkViewService } from './link-view.service';
import { BoardMembersController } from './members.controller';
import { BoardMembersService } from './members.service';
import { BoardSectionsController } from './sections.controller';
import { BoardSectionsService } from './sections.service';
import { SharesService } from './shares.service';

/**
 * MB-3 boards (roadmap A3 subset): private boards, items, palette and shares into one
 * conversation. Depends on conversations, never the reverse (prompt 04 section 7).
 */
@Module({
  imports: [AuthModule, ConversationsModule, LibraryModule, CatalogueModule, NotificationsModule],
  // PT-05: members first, so `boards/invitations` and `boards/shared-with-me` beat `boards/:id`.
  controllers: [
    BoardsSearchController,
    BoardMembersController,
    BoardCommentsController,
    BoardSectionsController,
    BoardsController,
    SharedBoardsController,
    BoardLinkViewController,
  ],
  providers: [
    BoardAccess,
    BoardMembersService,
    BoardLinkViewService,
    BoardCommentsService,
    BoardSectionsService,
    BoardsSearchService,
    BoardsService,
    SharesService,
    CanvasService,
    ExportsService,
  ],
  exports: [BoardSectionsService, BoardsService, SharesService],
})
export class BoardsModule {}
