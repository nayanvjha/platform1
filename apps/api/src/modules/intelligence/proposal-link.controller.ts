import { Body, Controller, Get, Header, HttpCode, Param, Post } from '@nestjs/common';
import { ProposalAnswerBody, type ProposalView } from '@tatva/contracts';
import { Access } from '../../common/access/access.decorator';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { ProposalService } from './proposal.service';

/** The address is the key: whoever holds it reads one version and may answer it. */
const PUBLIC = { realm: 'app', auth: 'optional', states: ['active'], role: 'any' } as const;
const L_READ = { id: 'L-PROPOSAL-LINK', limit: 30, windowS: 60, key: 'ip' } as const;
const L_ANSWER = { id: 'L-PROPOSAL-ANSWER', limit: 10, windowS: 60, key: 'ip' } as const;

/** A firm's proposal opened from its private link, with no account. */
@Controller('quote-links/:token')
export class ProposalLinkController {
  constructor(private readonly proposals: ProposalService) {}

  @Get('proposal')
  @Access(PUBLIC)
  @RateLimit(L_READ)
  @Header('Cache-Control', 'private, no-store')
  open(@Param('token') token: string): Promise<ProposalView> {
    return this.proposals.open(token);
  }

  @Post('answer')
  @Access(PUBLIC)
  @RateLimit(L_ANSWER)
  @HttpCode(200)
  answer(
    @Param('token') token: string,
    @Body(new ZodPipe(ProposalAnswerBody)) body: ProposalAnswerBody,
  ): Promise<ProposalView> {
    return this.proposals.answer(token, body);
  }
}
