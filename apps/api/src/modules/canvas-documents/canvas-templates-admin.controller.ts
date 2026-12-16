import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  AdminCanvasTemplateImport,
  AdminCanvasTemplatePatch,
  CanvasFileVariant,
  type AdminCanvasTemplate,
  type AdminCanvasTemplateFull,
  type AdminCanvasTemplateList,
} from '@tatva/contracts';
import type { Response } from 'express';
import { Access } from '../../common/access/access.decorator';
import { CurrentStaff, type StaffActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { ActionReason } from '../../common/http/action-reason';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { CanvasTemplatesAdminService } from './canvas-templates-admin.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const ALL = ['ops', 'support', 'super_admin'] as const;
const OPS = ['ops', 'super_admin'] as const;

/** SMC-02: staff prepare and publish board templates. Every role reads; Operations write. */
@Controller('admin/canvas/templates')
export class CanvasTemplatesAdminController {
  constructor(private readonly templates: CanvasTemplatesAdminService) {}

  @Get()
  @Access({ realm: 'admin', auth: 'staff', staffRoles: ALL })
  list(): Promise<AdminCanvasTemplateList> {
    return this.templates.list();
  }

  @Post('import')
  @HttpCode(201)
  @Access({ realm: 'admin', auth: 'staff', staffRoles: OPS })
  import(
    @CurrentStaff() staff: StaffActor,
    @ActionReason('R') reason: string,
    @Body(new ZodPipe(AdminCanvasTemplateImport)) body: AdminCanvasTemplateImport,
  ): Promise<AdminCanvasTemplate> {
    return this.templates.import(staff, body, reason);
  }

  @Get(':id')
  @Access({ realm: 'admin', auth: 'staff', staffRoles: ALL })
  get(@Param('id', uuid) id: string): Promise<AdminCanvasTemplateFull> {
    return this.templates.get(id);
  }

  @Get(':id/files/:fileId')
  @Access({ realm: 'admin', auth: 'staff', staffRoles: ALL })
  async file(
    @Param('id', uuid) id: string,
    @Param('fileId', uuid) fileId: string,
    @Query('variant', new ZodPipe(CanvasFileVariant)) variant: CanvasFileVariant,
    @Res() res: Response,
  ): Promise<void> {
    const url = await this.templates.fileUrl(id, fileId, variant);
    res.setHeader('Cache-Control', 'private, no-store');
    res.redirect(302, url);
  }

  @Patch(':id')
  @Access({ realm: 'admin', auth: 'staff', staffRoles: OPS })
  patch(
    @CurrentStaff() staff: StaffActor,
    @Param('id', uuid) id: string,
    @ActionReason('R') reason: string,
    @Body(new ZodPipe(AdminCanvasTemplatePatch)) body: AdminCanvasTemplatePatch,
  ): Promise<AdminCanvasTemplate> {
    return this.templates.patch(staff, id, body, reason);
  }

  @Post(':id/publish')
  @HttpCode(200)
  @Access({ realm: 'admin', auth: 'staff', staffRoles: OPS })
  publish(
    @CurrentStaff() staff: StaffActor,
    @Param('id', uuid) id: string,
    @ActionReason('C1') reason: string,
  ): Promise<AdminCanvasTemplate> {
    return this.templates.publish(staff, id, reason);
  }

  @Post(':id/unpublish')
  @HttpCode(200)
  @Access({ realm: 'admin', auth: 'staff', staffRoles: OPS })
  unpublish(
    @CurrentStaff() staff: StaffActor,
    @Param('id', uuid) id: string,
    @ActionReason('C2') reason: string,
  ): Promise<AdminCanvasTemplate> {
    return this.templates.unpublish(staff, id, reason);
  }
}
