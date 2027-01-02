import {
  COMMUNITY_LIMITS_KEY,
  CommunityLimitsSetting,
  HomeBlocksSetting,
  JobFailuresSetting,
  NoticeChannelsSetting,
  ProjectJobBackfillSetting,
  AiFxSetting,
  CreditsSetting,
  PlanInputSetting,
  CatalogueImportLimitsSetting,
  PlanCommentLimitsSetting,
  PlanReviewLimitsSetting,
  PlanSiteVisitLimitsSetting,
  ReviewEligibilitySetting,
  ProductionApproversSetting,
  SiteVisitEligibilitySetting,
  PlanShareLimitsSetting,
  PlanQuoteLimitsSetting,
  PlanLimitsSetting,
  PlanSheetsSetting,
  BoardExportSetting,
  AiConcurrencySetting,
  AiEnvelopeSetting,
  AiEnvelopeAlertPctSetting,
  AiRunCeilingSetting,
  AiStylesTestedSetting,
  SurfaceMaxDeltaESetting,
  AiIntakeSetting,
  AiKillSwitchSetting,
  AiLimitsInForce,
  AiPausedCapabilitiesSetting,
  AiProvidersSetting,
  AiRetentionSetting,
  AiRoutesSetting,
  AiRunHistorySetting,
  AiTaggingSetting,
  AiCapabilitiesSetting,
  AiChecksSetting,
  AiMaxActiveRunsSetting,
  AiReaperSetting,
  AiCreditsSetting,
  AiModelsSetting,
  RoomPictureLimits,
  AiWorkflowsContextSetting,
  AiWorkspaceSettings,
  AiTimeoutsSetting,
  AppVersionsSetting,
  BoardsLimitsSetting,
  CallLinkHostsSetting,
  DesignLimitsSetting,
  DiscoveryLaunchSetting,
  DiscoverySearchSetting,
  DiscoveryTimeoutsSetting,
  FeatureSwitchSetting,
  GeometryEvalSetting,
  GeometryExecutorEnabledSetting,
  CollectionsSettings,
  ExpiryWarningDaysSetting,
  TrendingSetting,
  HomeMinimumsSetting,
  HomeProjectLimitsSetting,
  ProjectMembersSetting,
  AiEditSetting,
  CanvasLimitsSetting,
  BoardCheckEssentialsSetting,
  CanvasTemplateAuthorSetting,
  CanvasCollabSetting,
  RealtimeSetting,
  CanvasExportFeatureSetting,
  InterestsLimitsSetting,
  LibraryImportSetting,
  LibraryMinLongEdgeSetting,
  ModerationSlaHoursSetting,
  IdeasFeedSetting,
  StudioFacetsSetting,
  StudioFeedSetting,
  StudioRightsLineSetting,
  StudioSearchPopularSetting,
  StudioSearchSetting,
  IdeasRelatedSetting,
  IdeasSearchSetting,
  LegacyVerificationRequirementsSetting,
  MandatoryClaimsSetting,
  MaintenanceSetting,
  MediaFeaturesSetting,
  MessagingLimitsSetting,
  PortfolioFeaturesSetting,
  PortfolioLimitsSetting,
  PhashHammingSetting,
  PublicDeliverySetting,
  RightsClockSetting,
  SafetyLimitsSetting,
  VerificationRequirementsSetting,
  VerificationSlaHoursSetting,
  FEATURE_FLAGS_KEY,
  FeatureFlagsSetting,
  IdeasTrendingSetting,
  RoomPhotoSetsSetting,
  SpatialWeightsSetting,
  SpatialCalibrationSetting,
  SearchBudgetAmountBandsSetting,
  SearchBudgetWordsSetting,
} from '@tatva/contracts';
import { z } from 'zod';

/** Schemas for the settings keys the API reads. One entry per key, named as in 07 §8.5. */
export const SETTING = {
  maintenance: { key: 'maintenance', schema: MaintenanceSetting },
  appVersions: { key: 'app.versions', schema: AppVersionsSetting },
  essentialPurposes: { key: 'consent.essential_purposes', schema: z.array(z.string()) },
  /**
   * The verification standard (D-P7-05, D-P7-08): version `fd1-default-1` onward, or the old
   * `placeholder-1` shape. Read through `requirementsStandard()` in the verification module,
   * which turns either into slots.
   */
  verificationRequirements: {
    key: 'verification.requirements',
    schema: z.union([VerificationRequirementsSetting, LegacyVerificationRequirementsSetting]),
  },
  /** The J-08 clock in calendar hours (FND-VER-5, D-P7-38). */
  verificationSlaHours: { key: 'verification.sla_hours', schema: VerificationSlaHoursSetting },
  /** Reports older than this are past SLA on ADM-02 and ADM-21 (12 §8.4, seed 015, D-P14-11). */
  moderationSlaHours: { key: 'moderation.sla_hours', schema: ModerationSlaHoursSetting },
  professionalLimits: {
    key: 'limits.professional',
    schema: z
      .object({
        min_onboarding_images: z.number().int().min(0),
        /** "Usually replies in" shows only from this many first replies (DISCOVERY-007, J-19). */
        first_reply_min_sample: z.number().int().min(1),
      })
      .passthrough(),
  },
  /** Images per project (L-17, 409 LIMIT_REACHED), upload size and description length (P6). */
  portfolioLimits: { key: 'limits.portfolio', schema: PortfolioLimitsSetting },
  /** Portfolio switches; `pairing` false refuses pair input (D-P6-03, D-P6-13). */
  portfolioFeatures: { key: 'features.portfolio', schema: PortfolioFeaturesSetting },
  /** pg_trgm thresholds for `POST /professionals/search` (DISCOVERY-002, seed 001). */
  discoverySearch: { key: 'discovery.search', schema: DiscoverySearchSetting },
  /** Categories listed from this many public professionals (MVP-D-085, D-P8-07, seed 006). */
  discoveryLaunch: { key: 'discovery.launch', schema: DiscoveryLaunchSetting },
  /** Statement timeout for discovery reads (DISCOVERY-017, D-P8-13, seed 006). */
  discoveryTimeouts: { key: 'discovery.timeouts', schema: DiscoveryTimeoutsSetting },
  /** Enquiry, message and re-enquiry limits (ENQUIRY-002, 004, 007; L-18, L-20; seed 001). */
  messagingLimits: { key: 'limits.messaging', schema: MessagingLimitsSetting },
  /** Block and report limits and the auto-hide threshold (L-23, L-24, SAFETY-006; seed 001, P10). */
  safetyLimits: { key: 'limits.safety', schema: SafetyLimitsSetting },
  /** Hosts a call link may use (CONSULT-006, P12, D-P12-04; seed 001). */
  callLinkHosts: { key: 'consult.call_link_hosts', schema: CallLinkHostsSetting },
  /** Amendment A switches (MB-2, AM-013, seed 008): exposed by GET /app/flags (D-MB2-03). */
  canvasFeatures: { key: 'features.canvas', schema: FeatureSwitchSetting },
  boardsFeatures: { key: 'features.boards', schema: FeatureSwitchSetting },
  /** Boards, items, notes, note length and palette (MB-3, seed 009; OD-12 PROPOSED values). */
  boardsLimits: { key: 'limits.boards', schema: BoardsLimitsSetting },
  /** A4 board PDF export switch, signed URL life and sweep age (seed 017, D-A4-13, D-A4-14). */
  boardExport: { key: 'features.board_export', schema: BoardExportSetting },
  /** MB-4 Ideas feed (prompt 05 section 8.2, seed 010). */
  ideasFeed: { key: 'ideas.feed', schema: IdeasFeedSetting },
  /** MB-5 Ideas search and related (prompt 06 section 8.2, seed 011). */
  ideasSearch: { key: 'ideas.search', schema: IdeasSearchSetting },
  ideasRelated: { key: 'ideas.related', schema: IdeasRelatedSetting },
  /** The J-12 feature steps and the J-33 pace (MB-2, seed 008); read by the worker too. */
  mediaFeatures: { key: 'media.features', schema: MediaFeaturesSetting },
  /** OD-04 option A (MB-2, D-MB2-08, seed 008): stream or redirect public derivatives. */
  publicDelivery: { key: 'media.public_delivery', schema: PublicDeliverySetting },
  /** Near-duplicate threshold in bits (MB-2, D-MB2-06, seed 008); MB-6 reuses it. */
  phashHammingMax: { key: 'media.phash_hamming_max', schema: PhashHammingSetting },
  /** MB-6 removal clocks for rights-holder notices (PROPOSED 24 and 72, counsel to confirm). */
  rightsAckHours: { key: 'moderation.rights_ack_hours', schema: RightsClockSetting },
  rightsResolveHours: { key: 'moderation.rights_resolve_hours', schema: RightsClockSetting },
  /** MB-6 OD-01 option B switch; off, nothing external is loaded and J-34 exits at once. */
  licensedContent: { key: 'features.licensed_content', schema: FeatureSwitchSetting },
  /** MB-7 preferences picker and soft filter (seed 013); off until the TestFlight walk passes. */
  canvasPrefsFeatures: { key: 'features.canvas_prefs', schema: FeatureSwitchSetting },
  /** Design Studio Phase 1 (28-DESIGN-STUDIO, seed 018): off until the founder turns it on (DS-05). */
  studioFeatures: { key: 'features.studio', schema: FeatureSwitchSetting },
  studioFeed: { key: 'studio.feed', schema: StudioFeedSetting },
  // Design Studio community (community Phase 1, seed 022, D-TC-30). Read by GET /community/status.
  communityFeatures: { key: 'features.community', schema: FeatureSwitchSetting },
  studioForYouFeatures: { key: 'features.studio_foryou', schema: FeatureSwitchSetting },
  studioWebFeatures: { key: 'features.studio_web', schema: FeatureSwitchSetting },
  // Content library (Track C Part 3, seed 023; D-TC-45, D-TC-51, D-TC-54). Values PROPOSED.
  libraryMinLongEdge: { key: 'library.min_long_edge', schema: LibraryMinLongEdgeSetting },
  libraryImport: { key: 'library.import', schema: LibraryImportSetting },
  libraryTwoPerson: { key: 'library.two_person', schema: FeatureSwitchSetting },
  // Search and discovery (Track C Part 4, TC-4b, seed 024; D-TC-65 to D-TC-69, D-TC-73). Values PROPOSED.
  studioFacetsFeature: { key: 'features.studio_facets', schema: FeatureSwitchSetting },
  studioSearch: { key: 'studio.search', schema: StudioSearchSetting },
  studioSearchPopular: { key: 'studio.search.popular', schema: StudioSearchPopularSetting },
  studioFacets: { key: 'studio.facets', schema: StudioFacetsSetting },
  // The detail page (Track C Part 5, TC-5b, seed 025; D-TC-80). Strings PROPOSED; off until counsel.
  studioRightsLine: { key: 'studio.rights_line', schema: StudioRightsLineSetting },
  /** TC-6a (seed 026, D-TC-96): ST-05 limits for materials and colour families. PROPOSED. */
  interestsLimits: { key: 'limits.interests', schema: InterestsLimitsSetting },
  // MB-8 AI platform (prompt 09 section 8.3). `ai.limits` and `ai.envelope_paise_month` may be
  // absent (a staff clear); read them with `getOptional`. EC-020 seeds the envelope (seed 052).
  aiFeatures: { key: 'features.ai', schema: FeatureSwitchSetting },
  /** AI design slice (26-AI-DESIGN-PLATFORM, seed 019): room projects and the scene editor. */
  designFeatures: { key: 'features.design_studio', schema: FeatureSwitchSetting },
  /** EC-012 stage 3 (seed 048): editing a room on the phone; off opens it to look at only. */
  editor2dFeatures: { key: 'features.editor_2d', schema: FeatureSwitchSetting },
  designLimits: { key: 'limits.design', schema: DesignLimitsSetting },
  planFeatures: { key: 'features.plan_studio', schema: FeatureSwitchSetting },
  planLimits: { key: 'limits.plans', schema: PlanLimitsSetting },
  /** DS-008 (seed 042, SD-01 option B): Plan Studio web sign-in; off until the founder asks. */
  webMemberSignin: { key: 'features.web_member_signin', schema: FeatureSwitchSetting },
  /** DS-009 (seed 043, PROPOSED): projects per member and plans per project. */
  homeProjectLimits: { key: 'limits.home_projects', schema: HomeProjectLimitsSetting },
  /** DS-032 (seed 044, BF-092): the catalogue reads; off until the founder asks. */
  planCatalogue: { key: 'features.plan_catalogue', schema: FeatureSwitchSetting },
  /** DS-032 (seed 044, PROPOSED): staff import rows, bytes and the accepted city slugs. */
  catalogueImport: { key: 'limits.catalogue_import', schema: CatalogueImportLimitsSetting },
  /** BF-140 / DS-059 (seed 045, PROPOSED): people and links per plan, invitations a day. */
  planShareLimits: { key: 'limits.plan_shares', schema: PlanShareLimitsSetting },
  /** BF-140 / DS-060 (seed 046, PROPOSED): threads per plan, comments per thread and per hour. */
  planCommentLimits: { key: 'limits.plan_comments', schema: PlanCommentLimitsSetting },
  /** DS-058 (seed 047, BF-131): estimate reads, member rupee display, vendor quotes; all off. */
  planEstimates: { key: 'features.plan_estimates', schema: FeatureSwitchSetting },
  planEstimatesDisplay: { key: 'features.plan_estimates_display', schema: FeatureSwitchSetting },
  planQuotes: { key: 'features.plan_quotes', schema: FeatureSwitchSetting },
  /** BF-151 / DS-041 (seed 051): the phone app's read-only plan viewer (flag `plan_app_viewer`). */
  planAppViewer: { key: 'features.plan_app_viewer', schema: FeatureSwitchSetting },
  /** DS-058 (seed 047, PROPOSED): quotes in one compare, live links per plan. */
  planQuoteLimits: { key: 'limits.plan_quotes', schema: PlanQuoteLimitsSetting },
  /** BF-141 / DS-054 (seed 049): professional review; off until counsel reads the wording. */
  planReview: { key: 'features.plan_review', schema: FeatureSwitchSetting },
  /** BF-141 / DS-054 (seed 049, SD-09 option C): who may review. */
  planReviewEligibility: { key: 'plan_review.eligibility', schema: ReviewEligibilitySetting },
  /** BF-141 / DS-054 (seed 049, PROPOSED): requests, comments and expiry. */
  planReviewLimits: { key: 'limits.plan_review', schema: PlanReviewLimitsSetting },
  /** BF-141 / DS-055 (seed 050): site visits; off until counsel reads the wording. */
  planSiteVisit: { key: 'features.plan_site_visit', schema: FeatureSwitchSetting },
  /** BF-141 / DS-055 (seed 050, SD-11 option B): execution approval; off until counsel reads it. */
  planExecutionApproval: { key: 'features.plan_execution_approval', schema: FeatureSwitchSetting },
  /** BF-141 / DS-055 (seed 050, SD-10 option A): who may record a site visit. */
  planSiteVisitEligibility: {
    key: 'plan_site_visit.eligibility',
    schema: SiteVisitEligibilitySetting,
  },
  /** BF-141 / DS-055 (seed 050, PROPOSED): tolerance, photos per wall, expiry. */
  planSiteVisitLimits: { key: 'limits.plan_site_visit', schema: PlanSiteVisitLimitsSetting },
  /** DS-019 (seed 033): generator v2 by default when no engine is asked for; off (v1). */
  planGeneratorV2: { key: 'features.plan_generator_v2', schema: FeatureSwitchSetting },
  /** DS-063 drawing sheets switch, signed URL life and sweep age (seed 036, D-DS-253). */
  planSheets: { key: 'features.plan_sheets', schema: PlanSheetsSetting },
  aiRoutes: { key: 'ai.routes', schema: AiRoutesSetting },
  aiLimits: { key: 'ai.limits', schema: AiLimitsInForce },
  /**
   * Scenario 2 W2.02 (gate D-RW-01): member photos may go to a Tatva AI provider outside India only
   * when this is true. False (or missing) until the founder records D-RW-01; member pictures then go
   * as words only.
   */
  aiPhotosAbroad: { key: 'ai.photos_abroad_allowed', schema: FeatureSwitchSetting },
  aiEnvelope: { key: 'ai.envelope_paise_month', schema: AiEnvelopeSetting },
  /** AI-10 (FR-5): per-picture cost ceiling; absent means no ceiling. */
  aiRunCeiling: { key: 'ai.run_ceiling_paise', schema: AiRunCeilingSetting },
  /** AI-10 (FR-6): staff spend alert threshold; absent means 80. */
  aiEnvelopeAlertPct: { key: 'ai.envelope_alert_pct', schema: AiEnvelopeAlertPctSetting },
  /** AI-06: how far a painted surface may come out from the chosen colour; absent means 12. */
  aiSurfaceMaxDeltaE: { key: 'ai.surface.max_delta_e', schema: SurfaceMaxDeltaESetting },
  /** AI-03: styles that passed the quality check (written by AI-11); absent means none yet. */
  aiStylesTested: { key: 'ai.styles_tested', schema: AiStylesTestedSetting },
  aiKillSwitch: { key: 'ai.kill_switch', schema: AiKillSwitchSetting },
  aiPaused: { key: 'ai.paused_capabilities', schema: AiPausedCapabilitiesSetting },
  aiProviders: { key: 'ai.providers', schema: AiProvidersSetting },
  aiRetention: { key: 'ai.retention_days', schema: AiRetentionSetting },
  aiRunHistory: { key: 'ai.run_history_days', schema: AiRunHistorySetting },
  aiTimeouts: { key: 'ai.timeouts_ms', schema: AiTimeoutsSetting },
  aiConcurrency: { key: 'ai.concurrency', schema: AiConcurrencySetting },
  aiIntake: { key: 'ai.intake', schema: AiIntakeSetting },
  aiTagging: { key: 'ai.tagging', schema: AiTaggingSetting },
  /** TB-2 (D-TB-10, seed 020): per-capability switches, all false. */
  aiCapabilities: { key: 'ai.capabilities', schema: AiCapabilitiesSetting },
  /** ARD 03A (seed 053, D-ARD-06): active runs a member may hold across capabilities. */
  aiMaxActiveRuns: { key: 'ai.max_active_runs_per_user', schema: AiMaxActiveRunsSetting },
  /** ARD 03A (seed 053, D-ARD-05): J-42 stale-run window (read by the worker). */
  aiReaper: { key: 'ai.reaper', schema: AiReaperSetting },
  /** ARD 03A (seed 053): AI Redesign workspace limits (read by P03C and later). */
  aiWorkspace: { key: 'ai.workspace', schema: AiWorkspaceSettings },
  /** ARD 03A (seed 053, R-11): J-43 output quality checks, off until P12. */
  aiChecks: { key: 'ai.checks', schema: AiChecksSetting },
  /** AI3-05 (seed 095): rules and knowledge in the listed Claude capabilities; off. */
  aiWorkflowsContext: { key: 'ai.workflows.context', schema: AiWorkflowsContextSetting },
  /** MB-7: a filtered first page below this widens to the whole feed (seed 013, D-MB7-04). */
  ideasPrefsMinFirstPage: {
    key: 'ideas.prefs_min_first_page',
    schema: z.number().int().min(0).max(50),
  },
  /**
   * TC14.3 J-23 (D-TC-106, seed 027): page the Ideas and Canvas feeds from `ideas_feed_order` (0035);
   * eligibility, blocks and hides stay live. Off until the founder decides (TC14-Q6).
   */
  ideasFeedOrder: {
    key: 'ideas.feed_order',
    schema: z
      .object({
        enabled: z.boolean(),
        refresh_seconds: z.number().int().min(30).max(3600),
      })
      .strict(),
  },
  /** P15 retention (ANALYTICS-013, seed 016): read by the worker's retention job. */
  analyticsRetention: {
    key: 'analytics.retention',
    schema: z
      .object({
        months: z.number().int().min(1).max(120),
        guest_days: z.number().int().min(1).max(365),
      })
      .strict(),
  },
  /** Days between a deletion request and J-10 (REQ-DEL-001); read by DeletionService. */
  deletionGraceDays: { key: 'deletion.grace_days', schema: z.number().int().positive() },
  rateLimits: {
    key: 'limits.rate',
    schema: z
      .object({
        public_default_per_ip_min: z.number().int().positive(),
        authenticated_default_per_min: z.number().int().positive(),
        /** L-19 message reads per minute (08 §1.13). */
        messages_read_per_min: z.number().int().positive(),
      })
      .passthrough(),
  },
  /** Project record PR-1 (D-PR1-21, seed 032): projects and estimates in a conversation; off. */
  projectRecordFeatures: { key: 'features.project_record', schema: FeatureSwitchSetting },
  /**
   * EC-003 (seed 039, D-EC-01): staff overrides of the central flag registry. The switches above
   * that a flag owns are read through `SettingsService`, which answers the registry's state.
   */
  featureFlags: { key: FEATURE_FLAGS_KEY, schema: FeatureFlagsSetting },
  /** EC-007 (seed 040): Trending window, people floor and size. PROPOSED. */
  ideasTrending: { key: 'ideas.trending', schema: IdeasTrendingSetting },
  /** EC-008 (seed 041): most photos per room and the low-resolution long edge. PROPOSED. */
  roomPhotoSets: { key: 'rooms.photo_sets', schema: RoomPhotoSetsSetting },
  /** SI-002 (seed 056): the read-only Spatial Intelligence index switch; off until the founder asks. */
  spatialIndexFeatures: { key: 'features.spatial_index', schema: FeatureSwitchSetting },
  /** SI-004/005/006 (seed 058): the read-only findings, recommendations and Snapshot report switches. */
  spatialFindingsFeatures: { key: 'features.spatial_findings', schema: FeatureSwitchSetting },
  spatialRecommendationsFeatures: {
    key: 'features.spatial_recommendations',
    schema: FeatureSwitchSetting,
  },
  spatialReportFeatures: { key: 'features.spatial_report', schema: FeatureSwitchSetting },
  /** SI-007 (seed 059): the sun-path / heatmap / ventilation overlays on the plan. */
  spatialSimulationFeatures: { key: 'features.spatial_simulation', schema: FeatureSwitchSetting },
  /** SI-003 (seed 060): the confirm-geometry gate for an uploaded plan. */
  spatialCaptureFeatures: { key: 'features.spatial_capture', schema: FeatureSwitchSetting },
  /** G-01 (seed 065): the web dark theme (D-G-09); built, shipped off in every environment. */
  darkThemeFeatures: { key: 'features.dark_theme', schema: FeatureSwitchSetting },
  /** G-03 (seed 066): the signed-in web member shell; built, shipped off in every environment. */
  webMemberShellFeatures: { key: 'features.web_member_shell', schema: FeatureSwitchSetting },
  /** G-04 (seed 067): the editorial public website; off in production, on in local and staging. */
  siteEditorialFeatures: { key: 'features.site_editorial', schema: FeatureSwitchSetting },
  /** G-05 (seed 068): the collections read routes; off in production, on in local and staging. */
  designCollectionsFeatures: { key: 'features.design_collections', schema: FeatureSwitchSetting },
  /** G-05 (seed 068): live items a node or collection needs before it is linked; a target. */
  collectionsMinLiveItems: { key: 'collections.min_live_items', schema: CollectionsSettings },
  /** G-05 (seed 068): items per page on the collections reads; a target. */
  collectionsPageSize: { key: 'collections.page_size', schema: CollectionsSettings },
  /** G-06 (seed 069): the console Collections group and admin routes. */
  designCollectionsAdminFeatures: {
    key: 'features.design_collections_admin',
    schema: FeatureSwitchSetting,
  },
  /** G-06 (seed 069): days ahead the Expiry view warns; a target. */
  collectionsExpiryWarningDays: {
    key: 'collections.expiry_warning_days',
    schema: ExpiryWarningDaysSetting,
  },
  /** G-07 (seed 070): Trending window, activity threshold and fewest items; targets. */
  collectionsTrending: { key: 'collections.trending', schema: TrendingSetting },
  /** G-07 (seed 070): fewest items per collections home section (07 section 4 targets). */
  collectionsHomeMinimums: { key: 'collections.home_minimums', schema: HomeMinimumsSetting },
  /** G-08 (seed 071): Collections on the phone. */
  designCollectionsAppFeatures: {
    key: 'features.design_collections_app',
    schema: FeatureSwitchSetting,
  },
  /**
   * R-05-home (015, 016, 017): the block order of the signed-in Home per face. No seed row: a
   * missing or invalid row uses `HOME_BLOCKS_DEFAULT` from the contract (D-NS-01 stays open).
   */
  homeBlocks: { key: 'home.blocks', schema: HomeBlocksSetting },
  /** G-10 (seed 072): the project spine; off in production, on in local and staging. */
  projectSpineFeatures: { key: 'features.project_spine', schema: FeatureSwitchSetting },
  /** G-10 (seed 072): people on one project besides the owner; a target. */
  projectsMaxMembers: { key: 'projects.max_members', schema: ProjectMembersSetting },
  /** G-11 (seed 073): the image engine switches (each also behind its ai.capabilities switch). */
  imageEditFeatures: { key: 'features.image_edit', schema: FeatureSwitchSetting },
  imageGenerateFeatures: { key: 'features.image_generate', schema: FeatureSwitchSetting },
  imageOutpaintFeatures: { key: 'features.image_outpaint', schema: FeatureSwitchSetting },
  imageEnhanceFeatures: { key: 'features.image_enhance', schema: FeatureSwitchSetting },
  imageUpscaleFeatures: { key: 'features.image_upscale', schema: FeatureSwitchSetting },
  /** G-11 (seed 073): composite feather and aspect tolerance; estimates. */
  aiEdit: { key: 'ai.edit', schema: AiEditSetting },
  /** G-13 (seed 075): the Creative Canvas on the web, and its limits (targets). */
  // G-12 (seed 074): the Studio workspace tools.
  studioWorkspaceV2Features: { key: 'features.studio_workspace_v2', schema: FeatureSwitchSetting },
  canvasWebFeatures: { key: 'features.canvas_web', schema: FeatureSwitchSetting },
  canvasInteriorFeatures: { key: 'features.canvas_interior_tools', schema: FeatureSwitchSetting },
  canvasLimits: { key: 'canvas.limits', schema: CanvasLimitsSetting },
  // G-15 (seed 077): export (with link life and sweep age), comments, sharing; the collab numbers.
  canvasExportFeatures: { key: 'features.canvas_export', schema: CanvasExportFeatureSetting },
  canvasCommentsFeatures: { key: 'features.canvas_comments', schema: FeatureSwitchSetting },
  canvasSharingFeatures: { key: 'features.canvas_sharing', schema: FeatureSwitchSetting },
  canvasCollab: { key: 'canvas.collab', schema: CanvasCollabSetting },
  // G-16 (seed 078): live canvas editing.
  canvasRealtimeFeatures: { key: 'features.canvas_realtime', schema: FeatureSwitchSetting },
  // G-17: the phone canvas editor (read by the app through /app/features).
  canvasPhoneFeatures: { key: 'features.canvas_phone', schema: FeatureSwitchSetting },
  // G-21 (seed 083): plan input from drawings; band cut-offs and reading caps.
  planInputFeatures: { key: 'features.plan_input', schema: FeatureSwitchSetting },
  plansInput: { key: 'plans.input', schema: PlanInputSetting },
  // G-22 (seed 085): Plan Studio tools (the web reads its own variables; these are the console record).
  planTapeMeasureFeatures: { key: 'features.plan_tape_measure', schema: FeatureSwitchSetting },
  planCeilingsFeatures: { key: 'features.plan_ceilings', schema: FeatureSwitchSetting },
  // Scenario 2 W3.01: exact product specification lines.
  planSpecificationFeatures: { key: 'features.plan_specification', schema: FeatureSwitchSetting },
  // Scenario 2 W3.03: modular kitchen cabinets.
  planModulesFeatures: { key: 'features.plan_modules', schema: FeatureSwitchSetting },
  // AHS-P02.5 (seed 117): the furniture part model routes.
  partModelFeatures: { key: 'features.part_model', schema: FeatureSwitchSetting },
  // AHS-P05.1 (seed 140): the web 3D editor (C9 option A); the web reads its own `EDITOR_3D`.
  editor3dFeatures: { key: 'features.editor_3d', schema: FeatureSwitchSetting },
  // AHS-P07.1 (seed 155): a Tatva AI visual idea from a 3D view; off until D-AHS-06 is recorded.
  planPictureFeatures: { key: 'features.plan_picture_from_view', schema: FeatureSwitchSetting },
  // P2.5 design parity (seed 141): share parts of a home project with an enquiry; off until
  // counsel reads the sharing words (a legal gate, as `planSiteVisit`).
  enquiryProjectShareFeatures: {
    key: 'features.enquiry_project_share',
    schema: FeatureSwitchSetting,
  },
  // AHS-P08.2 (seed 153, C9): the phone 3D plan viewer; the web embed page reads it too.
  phone3dFeatures: { key: 'features.phone_3d', schema: FeatureSwitchSetting },
  // P2.6 design parity (seed 143): a homeowner's permission for a portfolio project; off until
  // counsel reads the consent words (a legal gate, as `planSiteVisit`).
  portfolioConsentFeatures: {
    key: 'features.portfolio_consent',
    schema: FeatureSwitchSetting,
  },
  // AHS-P06.1 (seed 156): the Tatva AI photo tools (room state first); off until counsel (D-AHS-06),
  // a legal gate like `enquiryProjectShareFeatures`.
  ahsPhotoToolsFeatures: { key: 'features.ahs_photo_tools', schema: FeatureSwitchSetting },
  // P2.13 design parity (seed 145): furniture in the phone plan editor; off until staff turn it on.
  planAppFurnitureFeatures: { key: 'features.plan_app_furniture', schema: FeatureSwitchSetting },
  // AHS-P08.2 (seed 165, D-AHS-17): plan editing on the phone, read only by the app through
  // GET /app/features. No server gate: PUT /plans/{id} is shared with the web (write access decides).
  phonePlanEditFeatures: { key: 'features.phone_plan_edit', schema: FeatureSwitchSetting },
  // P2.18 design parity (seed 146): plan review with pin comments on the phone; off until staff turn it on.
  planAppReviewFeatures: { key: 'features.plan_app_review', schema: FeatureSwitchSetting },
  // SMC-04 (seed 193): crop, flip, opacity and paste between canvases.
  smcCanvasEditFeatures: { key: 'features.smc_canvas_edit', schema: FeatureSwitchSetting },
  // SMC-01 (seed 194): board sections, and ideas and professionals for a board.
  smcBoardSectionsFeatures: { key: 'features.smc_board_sections', schema: FeatureSwitchSetting },
  // SMC-02 (seed 220): board templates and page sizes.
  canvasTemplateAuthor: { key: 'canvas.template_author', schema: CanvasTemplateAuthorSetting },
  smcTemplatesFeatures: { key: 'features.smc_templates', schema: FeatureSwitchSetting },
  /** SMC-15 (seed 224): the polished canvas chrome on web and phone. */
  smcCanvasPolishFeatures: { key: 'features.smc_canvas_polish', schema: FeatureSwitchSetting },
  /** SMC-26 (seed 225): the home journey card and the links between tools. */
  smcJourneyFeatures: { key: 'features.smc_journey', schema: FeatureSwitchSetting },
  smcPhoneBoardsFeatures: { key: 'features.smc_phone_boards', schema: FeatureSwitchSetting },
  smcBoardDiscoveryFeatures: { key: 'features.smc_board_discovery', schema: FeatureSwitchSetting },
  // SMC-17 (seed 168): the shared Studio and community design layer; read by screens, no route.
  smcDesignLayerFeatures: { key: 'features.smc_design_layer', schema: FeatureSwitchSetting },
  // SMC-16 (seed 190): navigation V3 (web header, /community, member rail; phone tab bars later).
  smcNavV3Features: { key: 'features.smc_nav_v3', schema: FeatureSwitchSetting },
  // SMC-09 (seed 192): Check this board. The essentials table is not seeded: the code default
  // (`BOARD_ESSENTIALS_DEFAULT`, PROPOSED) applies until staff store their own.
  smcBoardCheckFeatures: { key: 'features.smc_board_check', schema: FeatureSwitchSetting },
  boardCheckEssentials: {
    key: 'canvas.board_check_essentials',
    schema: BoardCheckEssentialsSetting,
  },
  // SMC-29 (seed 195): accessibility settings; off hides the screens and both routes.
  smcAccessibilityFeatures: {
    key: 'features.smc_accessibility_settings',
    schema: FeatureSwitchSetting,
  },
  // Room to real (seed 210): a Tatva AI visual idea of a designed room, and changes in words.
  roomVisualiseFeatures: { key: 'features.room_visualise', schema: FeatureSwitchSetting },
  // DQ-2 (seed 142): the professional quotation studio; off until the founder switches it on.
  quotationStudioFeatures: { key: 'features.quotation_studio', schema: FeatureSwitchSetting },
  smcSearchSuggestFeatures: {
    key: 'features.smc_search_suggest',
    schema: FeatureSwitchSetting,
  },
  // SMC-07 C (seed 226): what a picture's own file says about AI.
  smcProvenanceLabelsFeatures: {
    key: 'features.smc_provenance_labels',
    schema: FeatureSwitchSetting,
  },
  // SMC-10 (seed 223): search by sentence, and staff's words for each budget band.
  smcNlSearchFeatures: { key: 'features.smc_nl_search', schema: FeatureSwitchSetting },
  /** PT-06: one search box with a scope (ideas, professionals, boards) (seed 252). */
  mvxSearchV2Features: { key: 'features.mvx_search_v2', schema: FeatureSwitchSetting },
  // HZ-01 (seed 227): professional registration v2 steps, and the web registration route.
  mvxProRegistrationV2Features: {
    key: 'features.mvx_pro_registration_v2',
    schema: FeatureSwitchSetting,
  },
  mvxProRegistrationWebFeatures: {
    key: 'features.mvx_pro_registration_web',
    schema: FeatureSwitchSetting,
  },
  /** AI-10: the phone allowance counter and cost line (seed 228); display only. */
  mvxAiAllowanceFeatures: { key: 'features.mvx_ai_allowance', schema: FeatureSwitchSetting },
  /** AI-03: room presets and tested looks on the phone (seed 229). */
  mvxAiLooksFeatures: { key: 'features.mvx_ai_looks', schema: FeatureSwitchSetting },
  /** HZ-03: which claims are shown as required (seed 401; D-MVX-04 not decided). */
  mandatoryClaims: { key: 'verification.mandatory_claims', schema: MandatoryClaimsSetting },
  /** HZ-03: claims with evidence states and staff decisions (seed 232). */
  mvxProClaimsFeatures: { key: 'features.mvx_pro_claims', schema: FeatureSwitchSetting },
  /** HZ-07: the profile page v2 facts route (seed 260). */
  mvxProfileV2Features: { key: 'features.mvx_profile_v2', schema: FeatureSwitchSetting },
  /** PT-01: the taste step and Your taste (seed 250). */
  mvxTasteOnboardingFeatures: {
    key: 'features.mvx_taste_onboarding',
    schema: FeatureSwitchSetting,
  },
  /** MB-08: Suggest with Tatva AI on a moodboard (seed 323). */
  mvxMoodboardAssistFeatures: {
    key: 'features.mvx_moodboard_assist',
    schema: FeatureSwitchSetting,
  },
  /** MB-09: export footer and item list page (seed 322). */
  mvxMoodboardShareFeatures: { key: 'features.mvx_moodboard_share', schema: FeatureSwitchSetting },
  /** HZ-05: reviews tied to a real job (seed 239). */
  mvxReviewsFeatures: { key: 'features.mvx_reviews', schema: FeatureSwitchSetting },
  /** HZ-08: shortlist and compare professionals on a project (seed 360). */
  mvxShortlistFeatures: { key: 'features.mvx_shortlist', schema: FeatureSwitchSetting },
  /** MB-07: notes for the professional (seed 321). */
  mvxMoodboardNotesFeatures: { key: 'features.mvx_moodboard_notes', schema: FeatureSwitchSetting },
  /** HZ-04: portfolio job facts and import from a Tatva job (seed 400). */
  mvxPortfolioImportFeatures: {
    key: 'features.mvx_portfolio_import',
    schema: FeatureSwitchSetting,
  },
  /** PS-06: upload a plan into a home project (seed 233). */
  mvxPlanUploadInProjectFeatures: {
    key: 'features.mvx_plan_upload_in_project',
    schema: FeatureSwitchSetting,
  },
  /** MB-01: one Moodboard entry (seed 271). */
  mvxMoodboardEntryFeatures: {
    key: 'features.mvx_moodboard_entry',
    schema: FeatureSwitchSetting,
  },
  /** AI-08: Look labels and the refine line on the phone (seed 238). */
  mvxAiResultsFeatures: { key: 'features.mvx_ai_results', schema: FeatureSwitchSetting },
  /** AI-01: the guided room designer entry on the phone (seed 236). */
  mvxAiDesignerEntryFeatures: {
    key: 'features.mvx_ai_designer_entry',
    schema: FeatureSwitchSetting,
  },
  /** MB-06: real products inside a moodboard (seed 320). */
  mvxMoodboardProductsFeatures: {
    key: 'features.mvx_moodboard_products',
    schema: FeatureSwitchSetting,
  },
  /** PT-07: Find this look, search by photo (seed 375); gated on D-VD-02 and D-SMC-11. */
  mvxVisualSearchFeatures: { key: 'features.mvx_visual_search', schema: FeatureSwitchSetting },
  /** UX-04: the Home next-step card (seed 300). */
  mvxHomeNextStepFeatures: { key: 'features.mvx_home_next_step', schema: FeatureSwitchSetting },
  /** UX-07: Project, Job, Room design, Portfolio work, and the link resolver (seed 379). */
  mvxProjectWordsFeatures: { key: 'features.mvx_project_words', schema: FeatureSwitchSetting },
  /** INT-01: the project chip and prefill in the tools (seed 381). */
  mvxProjectContextFeatures: { key: 'features.mvx_project_context', schema: FeatureSwitchSetting },
  /** PT-02: the personalised Ideas order, Why and See fewer (seed 251). */
  mvxFeedPersonaliseFeatures: {
    key: 'features.mvx_feed_personalise',
    schema: FeatureSwitchSetting,
  },
  /** HZ-09: the structured consultation request (seed 361). */
  mvxConsultationFeatures: { key: 'features.mvx_consultation', schema: FeatureSwitchSetting },
  /** HZ-10: the professional's leads pipeline and metrics (seed 362). */
  mvxProPipelineFeatures: { key: 'features.mvx_pro_pipeline', schema: FeatureSwitchSetting },
  /** PT-09: homes and follows, photo questions, their published answers, and the limits (489 to 492). */
  mvxCommunityFollowsFeatures: {
    key: 'features.mvx_community_follows',
    schema: FeatureSwitchSetting,
  },
  mvxPhotoQuestionsFeatures: { key: 'features.mvx_photo_questions', schema: FeatureSwitchSetting },
  mvxPhotoAnswersPublicFeatures: {
    key: 'features.mvx_photo_answers_public',
    schema: FeatureSwitchSetting,
  },
  /** INT-08: quiet hours and the notices of a job's stages (seed 493). */
  mvxJourneyNoticesFeatures: { key: 'features.mvx_journey_notices', schema: FeatureSwitchSetting },
  communityLimits: { key: COMMUNITY_LIMITS_KEY, schema: CommunityLimitsSetting },
  /** HZ-11: system-granted trust badges (seed 392). */
  mvxTrustBadgesFeatures: { key: 'features.mvx_trust_badges', schema: FeatureSwitchSetting },
  /** UX-05: the homeowner's intent step and first project (seed 440). */
  mvxOnboardingIntentFeatures: {
    key: 'features.mvx_onboarding_intent',
    schema: FeatureSwitchSetting,
  },
  /** PS-02: scale set only from a typed length (seed 230). */
  mvxPlanScaleGateFeatures: { key: 'features.mvx_plan_scale_gate', schema: FeatureSwitchSetting },
  /** PT-05: collaborative boards (seed 242). */
  mvxBoardCollabFeatures: { key: 'features.mvx_board_collab', schema: FeatureSwitchSetting },
  /** PT-05 FR-6: a board's link opens on the web (seed 538). */
  mvxBoardLinkViewFeatures: { key: 'features.mvx_board_link_view', schema: FeatureSwitchSetting },
  /** PT-10: moderation v2, the privacy report reason (seed 377). */
  mvxModerationV2Features: { key: 'features.mvx_moderation_v2', schema: FeatureSwitchSetting },
  /** PT-10 part 2: public rights notices and counter-notices (seed 378). */
  mvxRightsNoticeFeatures: { key: 'features.mvx_rights_notice', schema: FeatureSwitchSetting },
  /** PT-10 part 3: moderation appeals and the one staff queue (seed 380). */
  mvxModerationAppealsFeatures: {
    key: 'features.mvx_moderation_appeals',
    schema: FeatureSwitchSetting,
  },
  /** PT-04: save into the room section (seed 241). */
  mvxSaveV2Features: { key: 'features.mvx_save_v2', schema: FeatureSwitchSetting },
  /** PT-03: source labels on ideas (seed 240). */
  mvxIdeaSourceLabelsFeatures: {
    key: 'features.mvx_idea_source_labels',
    schema: FeatureSwitchSetting,
  },
  /** HZ-02: the profile completeness checklist (seed 231). */
  mvxProCompletenessFeatures: {
    key: 'features.mvx_pro_completeness',
    schema: FeatureSwitchSetting,
  },
  /** HZ-02 part 3: the directory lists only complete profiles (seed 245). */
  mvxProGateFeatures: { key: 'features.mvx_pro_gate', schema: FeatureSwitchSetting },
  /** PT-08: publishing with rights, the master switch (seed 340) and member boards (seed 341). */
  mvxPublishV2Features: { key: 'features.mvx_publish_v2', schema: FeatureSwitchSetting },
  mvxMemberPublishFeatures: { key: 'features.mvx_member_publish', schema: FeatureSwitchSetting },
  /** HZ-06: directory v2 filters and explained results (seed 420). */
  mvxDirectoryV2Features: { key: 'features.mvx_directory_v2', schema: FeatureSwitchSetting },
  /** HZ-06: saved directory searches (seed 421). */
  mvxSavedSearchesFeatures: { key: 'features.mvx_saved_searches', schema: FeatureSwitchSetting },
  mvxLookSearchFeatures: { key: 'features.mvx_look_search', schema: FeatureSwitchSetting },
  /** SMC-10 (D-SMC-12): no row until the founder picks the windows; read with `getOptional`. */
  searchBudgetAmountBands: {
    key: 'search.budget_amount_bands',
    schema: SearchBudgetAmountBandsSetting,
  },
  searchBudgetWords: { key: 'search.budget_words', schema: SearchBudgetWordsSetting },
  // AHS-P02.4 (seed 119): geometry previews running at once across the workers.
  geometryEval: { key: 'geometry.eval', schema: GeometryEvalSetting },
  // AHS-P02.9 (seed 129): Manifold builds previews only while true; off builds them with ts-box.
  geometryExecutorEnabled: {
    key: 'geometry.executor_enabled',
    schema: GeometryExecutorEnabledSetting,
  },
  // Scenario 2 W3.05: wall panels.
  planPanelsFeatures: { key: 'features.plan_panels', schema: FeatureSwitchSetting },
  // Scenario 2 W3.06: estimate fill from plan.
  estimateFillFromPlanFeatures: {
    key: 'features.estimate_fill_from_plan',
    schema: FeatureSwitchSetting,
  },
  planSavedCamerasFeatures: { key: 'features.plan_saved_cameras', schema: FeatureSwitchSetting },
  // G-23 (seed 087): professional exports (the web reads its own variables; these are the console record).
  planExportIfcFeatures: { key: 'features.plan_export_ifc', schema: FeatureSwitchSetting },
  planExportBoqXlsxFeatures: { key: 'features.plan_export_boq_xlsx', schema: FeatureSwitchSetting },
  // G-24 (seed 088): credits, the starter grant, and the INR per USD rate for every estimate (TD-22).
  creditsFeatures: { key: 'features.credits', schema: FeatureSwitchSetting },
  credits: { key: 'credits', schema: CreditsSetting },
  aiFx: { key: 'ai.fx.inr_per_usd', schema: AiFxSetting },
  // G-26 (seed 089): console retry and discard of failed jobs; dead-letter retention.
  adminJobFailuresFeatures: { key: 'features.admin_job_failures', schema: FeatureSwitchSetting },
  // Scenario 2 W2.02: Make a brief from a board.
  boardBriefFeatures: { key: 'features.board_brief', schema: FeatureSwitchSetting },
  // AI3-06 (seed 104): the project-aware chat (engine tools, cited figures, project memory).
  aiProjectChatFeatures: { key: 'features.ai_project_chat', schema: FeatureSwitchSetting },
  // AI3-08 (seed 105): the dimensioned design specification (Spec tab and its PDF).
  designSpecFeatures: { key: 'features.design_spec', schema: FeatureSwitchSetting },
  // AI3-09 (seed 106): furniture specs.
  furnitureSpecFeatures: { key: 'features.furniture_spec', schema: FeatureSwitchSetting },
  // AI3-10 (seed 107): engineering checks and scoped approvals; who may approve for production.
  validationRecordsFeatures: { key: 'features.validation_records', schema: FeatureSwitchSetting },
  // AI3-11: the dimensions-first spatial flow (POST /workspace/spatial-plans).
  spatialPlanFeatures: { key: 'features.spatial_plan', schema: FeatureSwitchSetting },
  // AI3-12 (seed 109): revision reason picker and preference pairs, kept only with consent.
  datasetSignalsFeatures: { key: 'features.dataset_signals', schema: FeatureSwitchSetting },
  // AI3-14: the Studio layout (web three panels, phone sheet tabs); no route of its own.
  studioUxFeatures: { key: 'features.studio_ux', schema: FeatureSwitchSetting },
  productionApprovers: {
    key: 'validation.production_approvers',
    schema: ProductionApproversSetting,
  },
  jobFailures: { key: 'ops.job_failures', schema: JobFailuresSetting },
  /** W4.05 (seed 115): email notice codes (only narrows EMAIL_CODES), send delay, code life. */
  noticeChannels: { key: 'notifications.channels', schema: NoticeChannelsSetting },
  // W0.03 (seed 096): new jobs must name the homeowner's home project (on after the job backfill).
  jobHomeProject: { key: 'projects.job_home_project', schema: FeatureSwitchSetting },
  projectJobBackfill: { key: 'ops.project_job_backfill', schema: ProjectJobBackfillSetting },
  // W0.04 (seed 097): the approvals backfill's mode (the same off, dry_run, live shape).
  approvalsBackfill: { key: 'ops.approvals_backfill', schema: ProjectJobBackfillSetting },
  realtime: { key: 'realtime', schema: RealtimeSetting },
  /** SI-002 (seed 056, Report 4; PROPOSED): the configurable index pillar weights (D-SI-04). */
  spatialWeights: { key: 'spatial.weights', schema: SpatialWeightsSetting },
  /** SI-008 (seed 057): architect calibration state and founder sign-off for the index. */
  spatialAiFeatures: { key: 'features.spatial_ai', schema: FeatureSwitchSetting },
  spatialCalibration: { key: 'spatial.calibration', schema: SpatialCalibrationSetting },
  /** MB-02: moodboard starting brief (seed 272). */
  mvxMoodboardBriefFeatures: {
    key: 'features.mvx_moodboard_brief',
    schema: FeatureSwitchSetting,
  },
  /** MB-04: phone editing aids (seed 273). */
  mvxMoodboardEditingFeatures: {
    key: 'features.mvx_moodboard_editing',
    schema: FeatureSwitchSetting,
  },
  /** MB-03: phone Add sheet (seed 274). */
  mvxMoodboardImportsFeatures: {
    key: 'features.mvx_moodboard_imports',
    schema: FeatureSwitchSetting,
  },
  /** MB-05: palette from a photo (seed 275). */
  mvxMoodboardPaletteFeatures: {
    key: 'features.mvx_moodboard_palette',
    schema: FeatureSwitchSetting,
  },
  /** AI-04: the job cards of the room designer (seed 237). */
  mvxAiModesFeatures: { key: 'features.mvx_ai_modes', schema: FeatureSwitchSetting },
  /** AI-06: walls, floor and light in the room designer (seed 239). */
  mvxAiSurfacesFeatures: { key: 'features.mvx_ai_surfaces', schema: FeatureSwitchSetting },
  /** AI-09: Shop the look, similar products per item (seed 310). */
  mvxAiShopLookFeatures: { key: 'features.mvx_ai_shop_look', schema: FeatureSwitchSetting },
  /** MB-03: cut a picture out of its background (seed 450). */
  mvxMoodboardCutoutFeatures: {
    key: 'features.mvx_moodboard_cutout',
    schema: FeatureSwitchSetting,
  },
  /** PS-05: the plan approval gate (seed 256). */
  mvxPlanApprovalGateFeatures: {
    key: 'features.mvx_plan_approval_gate',
    schema: FeatureSwitchSetting,
  },
  /** PS-04: exports name the geometry hash of the plan they were made from (seed 330). */
  mvxPlanExportHashFeatures: { key: 'features.mvx_plan_export_hash', schema: FeatureSwitchSetting },
  /** PS-03: inside-face site readings and owner corrections (seed 280; needs planSiteVisit). */
  mvxPlanSiteInsideFaceFeatures: {
    key: 'features.mvx_plan_site_inside_face',
    schema: FeatureSwitchSetting,
  },
  /** INT-05: compare quotes (seed 475). */
  mvxQuoteCompareFeatures: { key: 'features.mvx_quote_compare', schema: FeatureSwitchSetting },
  /** INT-06: the start of a job (seed 476). */
  mvxJobStartFeatures: { key: 'features.mvx_job_start', schema: FeatureSwitchSetting },
  /** INT-07: the project journey and Brain panel (seed 477). */
  mvxBrainPanelFeatures: { key: 'features.mvx_brain_panel', schema: FeatureSwitchSetting },
  /** AI-12: the Save and share step on the phone (seed 311). */
  mvxAiSaveShareFeatures: { key: 'features.mvx_ai_save_share', schema: FeatureSwitchSetting },
  /** Tatva AI results as project records (seed 485). */
  mvxAiProjectRecordsFeatures: {
    key: 'features.mvx_ai_project_records',
    schema: FeatureSwitchSetting,
  },
  /** Tatva AI: Edit one object (seed 486). */
  mvxAiObjectEditFeatures: {
    key: 'features.mvx_ai_object_edit',
    schema: FeatureSwitchSetting,
  },
  /** Tatva AI: References and moodboards (seed 487). */
  mvxAiReferencesFeatures: {
    key: 'features.mvx_ai_references',
    schema: FeatureSwitchSetting,
  },
  /** AI-02: hold back a design that changed the room (seed 539); a founder gate, D-AIB-08. */
  mvxAiGateBlockingFeatures: {
    key: 'features.mvx_ai_gate_blocking',
    schema: FeatureSwitchSetting,
  },
  /** One bedroom, and what can be done with it (seed 530). */
  labRoomPageFeatures: { key: 'features.lab_room_page', schema: FeatureSwitchSetting },
  labRoomSaveFeatures: { key: 'features.lab_room_save', schema: FeatureSwitchSetting },
  labRoomLooksFeatures: { key: 'features.lab_room_looks', schema: FeatureSwitchSetting },
  labRoomWalkFeatures: { key: 'features.lab_room_walk', schema: FeatureSwitchSetting },
  labSendRoomFeatures: { key: 'features.lab_send_room', schema: FeatureSwitchSetting },
  labQuoteCheckFeatures: { key: 'features.lab_quote_check', schema: FeatureSwitchSetting },
  /** A firm, its people, clients and jobs (seed 531, all off). */
  labFirmsFeatures: { key: 'features.lab_firms', schema: FeatureSwitchSetting },
  labFirmSupportFeatures: { key: 'features.lab_firm_support', schema: FeatureSwitchSetting },
  labFirmRatesFeatures: { key: 'features.lab_firm_rates', schema: FeatureSwitchSetting },
  labClientRoomsFeatures: { key: 'features.lab_client_rooms', schema: FeatureSwitchSetting },
  labFirmTodayFeatures: { key: 'features.lab_firm_today', schema: FeatureSwitchSetting },
  labFirmSiteFeatures: { key: 'features.lab_firm_site', schema: FeatureSwitchSetting },
  labFirmPrivacyFeatures: { key: 'features.lab_firm_privacy', schema: FeatureSwitchSetting },
  labFirmExportsFeatures: { key: 'features.lab_firm_exports', schema: FeatureSwitchSetting },
  labCostSheetFeatures: { key: 'features.lab_cost_sheet', schema: FeatureSwitchSetting },
  labProposalFeatures: { key: 'features.lab_proposal', schema: FeatureSwitchSetting },
  labPilotMeasureFeatures: { key: 'features.lab_pilot_measure', schema: FeatureSwitchSetting },
  labActualsFeatures: { key: 'features.lab_actuals', schema: FeatureSwitchSetting },
  /** Days after which the words of a firm's AI requests are emptied. */
  aiFirmTextDays: { key: 'ai.firm_text_days', schema: z.number().int().min(1).max(365) },
  /** No row until someone decides how long backups are kept; the page then says so. */
  backupDays: { key: 'deletion.backup_days', schema: z.number().int().min(0).max(3650) },
  /** Continue with Google on the web sign-in page (seed 533). */
  googleSignin: { key: 'features.google_signin', schema: FeatureSwitchSetting },
  /** Tatva AI on a person's own room, for named testers (seed 534). */
  labRoomTalkFeatures: { key: 'features.lab_room_talk', schema: FeatureSwitchSetting },
  /** A realistic picture of a planned bedroom, for named testers (seed 537). */
  labRoomPictureFeatures: { key: 'features.lab_room_picture', schema: FeatureSwitchSetting },
  /** Three designs for the look of a planned bedroom (seed 540). */
  labRoomDesignsFeatures: { key: 'features.lab_room_designs', schema: FeatureSwitchSetting },
  /** Furniture, walls and ceiling designed for a planned bedroom (seed 541). */
  labRoomFurnishFeatures: { key: 'features.lab_room_furnish', schema: FeatureSwitchSetting },
  /** Ideas for its look, written by Tatva AI (seed 543). */
  labRoomIdeasFeatures: { key: 'features.lab_room_ideas', schema: FeatureSwitchSetting },
  /** Seed 535: the credit of each provider account, and the results a model is chosen by. */
  aiCredits: { key: 'ai.credits', schema: AiCreditsSetting },
  aiModels: { key: 'ai.models', schema: AiModelsSetting },
  /** Seed 542: who may have pictures of a planned room, and how many are made in all. */
  aiRoomPictures: { key: 'ai.room_pictures', schema: RoomPictureLimits },
} as const;
