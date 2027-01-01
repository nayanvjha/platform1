import { Controller, Get, Header, Param } from '@nestjs/common';
import type { BoardLinkView } from '@tatva/contracts';
import { Access } from '../../common/access/access.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { BoardLinkViewService } from './link-view.service';

/** PT-05 FR-6: a board opened from its view-only link. 404 while `mvx_board_link_view` is off. */
@Controller('shared/board')
export class BoardLinkViewController {
  constructor(private readonly links: BoardLinkViewService) {}

  @Get(':token')
  @Header('Cache-Control', 'private, no-store')
  @Access({ realm: 'app', auth: 'optional' })
  @RateLimit({ id: 'boards.link.read', limit: 120, windowS: 60, key: 'ip' })
  view(@Param('token') token: string): Promise<BoardLinkView> {
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) throw new ApiError('BOARD_NOT_FOUND');
    return this.links.view(token);
  }
}
