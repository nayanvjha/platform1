import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import { workspaceSampleList } from '@tatva/contracts';
import type {
  ApproximateSceneResult,
  ConceptDesignReport,
  ConceptSimilarProducts,
  WorkspaceLocks,
  WorkspaceRoomOptions,
  WorkspaceProject,
  WorkspaceReading,
  WorkspaceProjectList,
  WorkspaceRoomTypeList,
  WorkspacePresets,
  WorkspaceSampleList,
  WorkspaceRun,
  PromptAssistResponse,
  StartEditResponse,
  SurfaceEditsResponse,
  StartSegmentsResponse,
  WorkspaceStyleList,
  CreateTurnResponse,
  TurnDecisionResponse,
  TurnPlanPreview,
  ShopPreferences,
  ShopTheLook,
  ProjectMemoryItem,
  ProjectMemoryList,
  WorkspaceTurnList,
} from '@tatva/contracts';
import type { Response } from 'express';
import { Access, Public, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { WorkspaceService } from './workspace.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });

/** Homeowners only, as every redesign route (`redesign.controller.ts`). */
const HOMEOWNER = { realm: 'app', auth: 'session', states: ['active'], role: 'homeowner' } as const;
/** The `ai.read` and `ai.write` limits (L-40, L-41), as the redesign routes. */
const AI_READ = {
  id: 'L-40',
  limit: 120,
  windowS: 60,
  key: 'user',
  limitSetting: 'ai_read_per_min',
} as const;
const AI_WRITE = {
  id: 'L-41',
  limit: 20,
  windowS: 60,
  key: 'user',
  limitSetting: 'ai_write_per_min',
} as const;
/** TD-10 (G-26 gap): a route that starts a paid AI run fails closed (503) when the rate store is down. */
const AI_SPEND = { ...AI_WRITE, strict: true } as const;
/** Public data reads per IP, as `GET /rooms/shared/:token` (D-ARD-14 guest preview). */
const L_WORKSPACE_PUBLIC = {
  id: 'L-WORKSPACE-PUBLIC',
  limit: 30,
  windowS: 60,
  key: 'ip',
  limitSetting: 'plan_share_read_per_ip_min',
} as const;

/**
 * ARD 03C: the AI Redesign workspace (D-ARD-01). Every member route is HOMEOWNER, accepts the web
 * member cookie (CSRF on writes) and answers 404 while `ai_workspace` is off. Bodies are checked in
 * the service after the flag and the owner, so a switched-off or foreign project is always 404.
 * The room reading routes are ARD 05; references are ARD 08; edits and segments are ARD 09. Turns are
 * ARD 10. The approximate room (scene) is ARD 11.
 */
@Controller('workspace')
export class WorkspaceController {
  constructor(private readonly workspace: WorkspaceService) {}

  @Get('projects')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_READ)
  list(@CurrentUser() actor: UserActor, @Query() query: unknown): Promise<WorkspaceProjectList> {
    return this.workspace.list(actor, query);
  }

  @Post('projects')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_WRITE)
  async create(
    @CurrentUser() actor: UserActor,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<WorkspaceProject> {
    const { status, project } = await this.workspace.create(actor, body, key);
    res.status(status);
    res.setHeader('Location', `/api/v1/workspace/projects/${project.id}`);
    return project;
  }

  @Get('projects/:id')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_READ)
  get(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<WorkspaceProject> {
    return this.workspace.get(actor, id);
  }

  @Patch('projects/:id')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_WRITE)
  update(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ): Promise<WorkspaceProject> {
    return this.workspace.update(actor, id, body);
  }

  @Delete('projects/:id')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_WRITE)
  @HttpCode(204)
  async remove(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<void> {
    await this.workspace.remove(actor, id);
  }

  @Post('projects/:id/generations')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_SPEND)
  @HttpCode(202)
  async generate(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<WorkspaceRun> {
    const { run, replayed } = await this.workspace.generate(actor, id, body, { key });
    res.setHeader('Location', `/api/v1/workspace/projects/${id}`);
    if (replayed) res.setHeader('Idempotent-Replayed', 'true');
    return run;
  }

  /**
   * ARD 06 (21b): "Improve". 200 with the rewritten words; an inline `design_spec` step, not a use.
   * 403 `AI_CONSENT_REQUIRED`, 422 `AI_POLICY_BLOCKED`, 503 `AI_DISABLED`, 429 `AI_LIMIT_REACHED`.
   */
  @Post('projects/:id/prompt-assist')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_SPEND)
  @HttpCode(200)
  promptAssist(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ): Promise<PromptAssistResponse> {
    return this.workspace.promptAssist(actor, id, body);
  }

  @Post('projects/:id/versions/:versionId/keep')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_WRITE)
  @HttpCode(200)
  keep(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('versionId', uuid) versionId: string,
  ): Promise<WorkspaceProject> {
    return this.workspace.keep(actor, id, versionId);
  }

  /**
   * ARD 08: add an own inspiration picture (`ai_reference`) with a role. 201 with the project; the
   * picture is read by `reference_analysis`. 404 while `ai_workspace_references` is off or for a
   * foreign project or file; 422 `reference_limit`, `duplicate`, `too_small`; 503 `AI_DISABLED`.
   */
  @Post('projects/:id/references')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_SPEND)
  @HttpCode(201)
  addReference(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ): Promise<WorkspaceProject> {
    return this.workspace.addReference(actor, id, body);
  }

  /**
   * AI-07 (`mvx_ai_references`): up to three pictures of an own moodboard as references. 201 with
   * the project; one press starts one reading and adds nothing that is already there.
   */
  @Post('projects/:id/references/from-moodboard')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_SPEND)
  @HttpCode(201)
  addMoodboardReferences(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ): Promise<WorkspaceProject> {
    return this.workspace.addMoodboardReferences(actor, id, body);
  }

  /** ARD 08: change a reference's role, or read a failed one again (`retry`). 200 with the project. */
  @Patch('projects/:id/references/:refId')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_WRITE)
  patchReference(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('refId', uuid) refId: string,
    @Body() body: unknown,
  ): Promise<WorkspaceProject> {
    return this.workspace.patchReference(actor, id, refId, body);
  }

  /** ARD 08: remove a reference; its picture is deleted in the same request. */
  @Delete('projects/:id/references/:refId')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_WRITE)
  @HttpCode(204)
  async removeReference(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('refId', uuid) refId: string,
  ): Promise<void> {
    await this.workspace.removeReference(actor, id, refId);
  }

  /**
   * ARD 09: change one part. 202 `{ edit_id, run_id }` (`Idempotent-Replayed` on the same nonce).
   * 404 while `ai_workspace_edits` is off or for a foreign project, version, segment run or mask;
   * 503 `AI_DISABLED`; 403 `AI_CONSENT_REQUIRED`; 429 `AI_LIMIT_REACHED`; 409 `AI_RUN_IN_PROGRESS`;
   * 400 `VALIDATION_FAILED` (`selection_required`, `mask_empty`, `mask_too_large_for_local`,
   * `mask_size_mismatch`).
   */
  @Post('projects/:id/edits')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_SPEND)
  @HttpCode(202)
  async startEdit(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StartEditResponse> {
    const { edit_id, run_id, replayed } = await this.workspace.startEdit(actor, id, body);
    res.setHeader('Location', `/api/v1/workspace/projects/${id}`);
    if (replayed) res.setHeader('Idempotent-Replayed', 'true');
    return { edit_id, run_id };
  }

  /**
   * AI-06: "Surfaces and light": up to three changes as one run and one new picture. 202
   * `{ edit_id, run_id, uses }`. 404 while `mvx_ai_surfaces` is off; 400 `uses_not_confirmed` when
   * the count shown to the member is not the count of the changes, `surface_not_found` when a
   * surface was neither found nor marked; 429 when the allowance does not cover every change.
   */
  @Post('projects/:id/surface-edits')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_SPEND)
  @HttpCode(202)
  async startSurfaceEdits(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SurfaceEditsResponse> {
    const { edit_id, run_id, uses, replayed } = await this.workspace.startSurfaceEdits(
      actor,
      id,
      body,
    );
    res.setHeader('Location', `/api/v1/workspace/projects/${id}`);
    if (replayed) res.setHeader('Idempotent-Replayed', 'true');
    return { edit_id, run_id, uses };
  }

  /**
   * ARD 09: find objects for tap-to-select on a version. 202 `{ run_id }`; a done run for the same
   * version and labels is answered again. 404 while `ai_workspace_segmentation` is off; 503 not set up.
   */
  @Post('projects/:id/segments')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_SPEND)
  @HttpCode(202)
  async startSegments(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StartSegmentsResponse> {
    const { run_id, replayed } = await this.workspace.startSegments(actor, id, body);
    res.setHeader('Location', `/api/v1/workspace/projects/${id}`);
    if (replayed) res.setHeader('Idempotent-Replayed', 'true');
    return { run_id };
  }

  /**
   * ARD 10: one chat message. 200 `{ member_turn, assistant_turn }` (`Idempotent-Replayed` on the
   * same nonce). 404 while `ai_workspace_chat` is off or for a foreign project or version; 400
   * `VALIDATION_FAILED`; 503 `AI_DISABLED`; 403 `AI_CONSENT_REQUIRED`; 429 `AI_LIMIT_REACHED`. A
   * busy image step or a provider failure is a 200 whose assistant turn says so.
   */
  @Post('projects/:id/turns')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_WRITE)
  @HttpCode(200)
  async createTurn(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CreateTurnResponse> {
    const { response, replayed } = await this.workspace.createTurn(actor, id, body);
    if (replayed) res.setHeader('Idempotent-Replayed', 'true');
    return response;
  }

  /**
   * AIA-5: "Design details" of one concept: summary, palette with hex codes, materials, lighting
   * layers, what stays as it is and what is proposed. Built from stored data only (no AI call, no
   * price). 404 for a concept outside this member's project or while the workspace is off.
   */
  @Get('projects/:id/concepts/:outputId/report')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_READ)
  conceptReport(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('outputId', uuid) outputId: string,
  ): Promise<ConceptDesignReport> {
    return this.workspace.conceptReport(actor, id, outputId);
  }

  /**
   * RR-7: "Similar products" for one concept: approved, listed catalogue products that share its
   * style or a material (never the demo templates; no price). Empty when none match.
   */
  @Get('projects/:id/concepts/:outputId/products')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_READ)
  conceptProducts(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('outputId', uuid) outputId: string,
  ): Promise<ConceptSimilarProducts> {
    return this.workspace.conceptSimilarProducts(actor, id, outputId);
  }

  /**
   * AI-09: "Shop the look". The items the concept names, each with similar listed products (no
   * price). 200 `ShopTheLook`; `?category=` narrows to one item. 404 while `mvx_ai_shop_look` is
   * off or for a concept that is not the caller's; 400 for an unknown category.
   */
  @Get('projects/:id/concepts/:outputId/shop-the-look')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_READ)
  shopTheLook(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('outputId', uuid) outputId: string,
    @Query('category') category?: string,
  ): Promise<ShopTheLook> {
    return this.workspace.shopTheLook(actor, id, outputId, category);
  }

  /** AI-09: "Tell me when makers list more" (kept only; nothing is sent today). */
  @Get('shop-preferences')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_READ)
  shopPreferences(@CurrentUser() actor: UserActor): Promise<ShopPreferences> {
    return this.workspace.shopPreferences(actor);
  }

  @Put('shop-preferences')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_WRITE)
  saveShopPreferences(
    @CurrentUser() actor: UserActor,
    @Body() body: unknown,
  ): Promise<ShopPreferences> {
    return this.workspace.shopPreferences(actor, body ?? null);
  }

  /** RR-8: the budget band, the wall direction the member gave, and Vastu guidance for that wall. */
  @Get('projects/:id/room-options')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_READ)
  roomOptions(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
  ): Promise<WorkspaceRoomOptions> {
    return this.workspace.roomOptions(actor, id);
  }

  @Patch('projects/:id/room-options')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_WRITE)
  updateRoomOptions(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ): Promise<WorkspaceRoomOptions> {
    return this.workspace.updateRoomOptions(actor, id, body);
  }

  /** T2 lock elements: the elements locked from one generated version (owner only, 404 others). */
  @Get('projects/:id/locks')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_READ)
  locks(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<WorkspaceLocks> {
    return this.workspace.locks(actor, id);
  }

  /** T2: replaces the lock list; every lock names the same generated version (empty clears). */
  @Put('projects/:id/locks')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_WRITE)
  updateLocks(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ): Promise<WorkspaceLocks> {
    return this.workspace.updateLocks(actor, id, body);
  }

  /**
   * T2: regenerate keeping the locks. The locked version's picture is the base; compiler 12 states
   * the locks. 503 `AI_DISABLED` while `room_redesign c12` is off; otherwise as `generations`.
   */
  @Post('projects/:id/locks/generations')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_SPEND)
  @HttpCode(202)
  async generateWithLocks(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<WorkspaceRun> {
    const { run, replayed } = await this.workspace.generateWithLocks(actor, id, body, key);
    res.setHeader('Location', `/api/v1/workspace/projects/${id}`);
    if (replayed) res.setHeader('Idempotent-Replayed', 'true');
    return run;
  }

  /**
   * AI3-06: "What Tatva remembers" for this project, newest first. 404 while `ai_project_chat` is
   * off or for a foreign project.
   */
  @Get('projects/:id/memory')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_READ)
  listMemory(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
  ): Promise<ProjectMemoryList> {
    return this.workspace.listMemory(actor, id);
  }

  /** AI3-06: the member adds a line. 201; 400 `VALIDATION_FAILED`; 409 `LIMIT_REACHED`; 404. */
  @Post('projects/:id/memory')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_WRITE)
  @HttpCode(201)
  addMemory(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ): Promise<ProjectMemoryItem> {
    return this.workspace.addMemory(actor, id, body);
  }

  /** AI3-06: remove one remembered line. 204; 404 for a line that is not this project's. */
  @Delete('projects/:id/memory/:memoryId')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_WRITE)
  @HttpCode(204)
  async removeMemory(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('memoryId', uuid) memoryId: string,
  ): Promise<void> {
    await this.workspace.removeMemory(actor, id, memoryId);
  }

  /**
   * AI-08: "Make it" on a proposal (a turn sent with `hold_spend`). 200 `{ assistant_turn }`, the
   * turn now queued (`Idempotent-Replayed` when it was already confirmed: nothing queued twice). 404
   * for a foreign project or turn, or one that is not a proposal; 409 `INVALID_STATE` once declined;
   * 403 `AI_CONSENT_REQUIRED`, 429 `AI_LIMIT_REACHED`, 409 `AI_RUN_IN_PROGRESS`, 503 `AI_DISABLED`
   * leave the proposal waiting.
   */
  @Post('projects/:id/turns/:turnId/confirm')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_WRITE)
  @HttpCode(200)
  async confirmTurn(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('turnId', uuid) turnId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TurnDecisionResponse> {
    const { response, replayed } = await this.workspace.confirmTurn(actor, id, turnId, body);
    if (replayed) res.setHeader('Idempotent-Replayed', 'true');
    return response;
  }

  /** AI-08: "Not now" on a proposal. 200 `{ assistant_turn }`; 409 once it was confirmed. */
  @Post('projects/:id/turns/:turnId/cancel')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_WRITE)
  @HttpCode(200)
  cancelTurn(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('turnId', uuid) turnId: string,
  ): Promise<TurnDecisionResponse> {
    return this.workspace.cancelTurn(actor, id, turnId);
  }

  /**
   * AI-08: the plan of a refinement, shown before it runs. 200 `TurnPlanPreview`. Worked out in
   * code: no model call, nothing queued, nothing used up. 404 while `ai_workspace_chat` is off, for
   * a foreign project or version, or on a server older than this route.
   */
  @Post('projects/:id/turns/preview')
  @Access(HOMEOWNER)
  @WebSession()
  // A POST, so the write bucket (ARD 13: L-41 for every workspace write), though it calls no model.
  @RateLimit(AI_WRITE)
  @HttpCode(200)
  previewTurn(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ): Promise<TurnPlanPreview> {
    return this.workspace.previewTurn(actor, id, body);
  }

  /** ARD 10: earlier chat turns, newest first (`before` cursor, `limit` up to 50). */
  @Get('projects/:id/turns')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_READ)
  listTurns(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Query() query: unknown,
  ): Promise<WorkspaceTurnList> {
    return this.workspace.listTurns(actor, id, query);
  }

  /**
   * ARD 11: "Make an approximate room". 201 `ApproximateSceneResult`. 404 while `ai_workspace_scene`
   * or `design_canvas` is off, or for a foreign project or version; 422 `WORKSPACE_SCENE_INVALID`
   * with `details.reason` (`analysis_required`, `dimensions_required`, `dimensions_out_of_range`,
   * `wall_assignment_invalid`, `could_not_build`); 400 for a malformed body; 429 (L-41).
   */
  @Post('projects/:id/scene')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_WRITE)
  @HttpCode(201)
  createScene(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ): Promise<ApproximateSceneResult> {
    return this.workspace.createScene(actor, id, body);
  }

  /**
   * ARD 05: start the room reading, or read again (a new `nonce`). 202 with the reading; a repeat with
   * the same nonce answers the same run with `Idempotent-Replayed`. 409 `AI_RUN_IN_PROGRESS` while one
   * is reading; 409 `INVALID_STATE` when the current reading cannot be read again.
   */
  @Post('projects/:id/reading')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_WRITE)
  @HttpCode(202)
  async startReading(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ): Promise<WorkspaceReading> {
    const { reading, replayed } = await this.workspace.startReading(actor, id, body);
    res.setHeader('Location', `/api/v1/workspace/projects/${id}`);
    if (replayed) res.setHeader('Idempotent-Replayed', 'true');
    return reading;
  }

  /** ARD 05: the person's corrections to the reading (`room_findings.user_edits.v3` only). */
  @Patch('projects/:id/reading')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_WRITE)
  editReading(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ): Promise<WorkspaceReading> {
    return this.workspace.editReading(actor, id, body);
  }

  /** Public (D-ARD-14: the signed-out web preview shows every setting). ARD 07: the style specs. */
  @Get('styles')
  @Public()
  @RateLimit(L_WORKSPACE_PUBLIC)
  @Header('Cache-Control', 'public, max-age=60')
  async styles(): Promise<WorkspaceStyleList> {
    await this.workspace.assertWorkspaceOn();
    return this.workspace.styles();
  }

  /** AI-03, public: the room presets and the styles tested so far (pure data, no member data). */
  @Get('presets')
  @Public()
  @RateLimit(L_WORKSPACE_PUBLIC)
  @Header('Cache-Control', 'public, max-age=300')
  async presets(): Promise<WorkspacePresets> {
    await this.workspace.assertWorkspaceOn();
    return this.workspace.presets();
  }

  /** AI-01, public: the four sample rooms a signed-out person can try (pure data). */
  @Get('samples')
  @Public()
  @RateLimit(L_WORKSPACE_PUBLIC)
  @Header('Cache-Control', 'public, max-age=300')
  async samples(): Promise<WorkspaceSampleList> {
    await this.workspace.assertSamplesOn();
    return workspaceSampleList();
  }

  /** Public: the fixed room type list, Indian rooms first (D-ARD-19). */
  @Get('room-types')
  @Public()
  @RateLimit(L_WORKSPACE_PUBLIC)
  @Header('Cache-Control', 'public, max-age=60')
  async roomTypes(): Promise<WorkspaceRoomTypeList> {
    await this.workspace.assertWorkspaceOn();
    return this.workspace.roomTypes();
  }
}
