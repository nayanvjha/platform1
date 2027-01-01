import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { AdminMatchReviewRequest, type AdminMatchReviews } from '@tatva/contracts';
import { Access } from '../../common/access/access.decorator';
import { CurrentStaff, type StaffActor } from '../../common/access/current-user.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { AdminAiMatchReviewService } from './admin-ai-match-review.service';

/**
 * AI-09 (FR-10, AC-5) with AI-11: Ops and Super admin judge whether a suggested product is similar
 * in style or material to the concept. No member is named and no picture is sent.
 */
@Controller('admin/ai/match-reviews')
export class AdminAiMatchReviewController {
  constructor(private readonly matches: AdminAiMatchReviewService) {}

  @Get()
  @Access({ realm: 'admin', auth: 'staff', staffRoles: ['ops', 'super_admin'] })
  read(@CurrentStaff() staff: StaffActor): Promise<AdminMatchReviews> {
    return this.matches.read(staff);
  }

  @Post()
  @Access({ realm: 'admin', auth: 'staff', staffRoles: ['ops', 'super_admin'] })
  @HttpCode(201)
  review(
    @CurrentStaff() staff: StaffActor,
    @Body(new ZodPipe(AdminMatchReviewRequest)) body: AdminMatchReviewRequest,
  ): Promise<{ output_id: string }> {
    return this.matches.review(staff, body);
  }
}
