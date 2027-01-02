import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { ConversationsModule } from '../conversations/conversations.module';
import { PlansModule } from '../plans/plans.module';
import { HomeRoomsController } from './home-rooms.controller';
import { HomeRoomsService } from './home-rooms.service';
import { RoomEngineController } from './room-engine.controller';
import { RoomEngineService } from './room-engine.service';
import { RoomIdeasService } from './room-ideas.service';
import { RoomPictureService } from './room-picture.service';
import { RoomTalkService } from './room-talk.service';
import { RoomSharesController } from './room-shares.controller';
import { RoomSharesService } from './room-shares.service';

/**
 * One bedroom, a step at a time (`lab_room_page`); a member's kept rooms (`lab_room_save`); one kept
 * room sent to a professional (`lab_send_room`), and a quotation read beside it (`lab_quote_check`);
 * Tatva AI on what a tester says about their room (`lab_room_talk`), and a picture of it for the look (`lab_room_picture`).
 */
@Module({
  imports: [AiModule, PlansModule, ConversationsModule],
  controllers: [RoomEngineController, HomeRoomsController, RoomSharesController],
  providers: [
    RoomEngineService,
    RoomTalkService,
    RoomIdeasService,
    RoomPictureService,
    HomeRoomsService,
    RoomSharesService,
  ],
  exports: [RoomEngineService],
})
export class RoomEngineModule {}
