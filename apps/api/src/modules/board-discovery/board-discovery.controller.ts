import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { BoardIdeasQuery, type BoardIdeas, type BoardProfessionals } from '@tatva/contracts';
import { Access } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { BoardDiscoveryService } from './board-discovery.service';

const boardUuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('BOARD_NOT_FOUND') });
const READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended'],
  role: 'any',
} as const;

/** SMC-01: 404 while `smc_board_discovery` is off. */
@Controller('boards/:id')
export class BoardDiscoveryController {
  constructor(private readonly discovery: BoardDiscoveryService) {}

  @Get('ideas')
  @Access(READ)
  ideas(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
    @Query(new ZodPipe(BoardIdeasQuery)) query: BoardIdeasQuery,
  ): Promise<BoardIdeas> {
    return this.discovery.ideas(actor, id, query);
  }

  @Get('professionals')
  @Access(READ)
  professionals(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
  ): Promise<BoardProfessionals> {
    return this.discovery.professionals(actor, id);
  }
}
