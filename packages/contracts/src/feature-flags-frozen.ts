/**
 * The switches installed app 0.4.0 knows: TestFlight build 15 and the Android APK of 14 Dec 2026, both
 * made from commit d0418726, and build 14 (d92409a1), whose list is the same. It is what a new install
 * runs until its first update arrives. It reads `GET /app/features` with a closed list, so one name
 * outside this one makes it refuse the whole answer and keep only the four `GET /app/flags` areas. It
 * sends no `x-tatva-client-features` header, which is how the server knows it.
 *
 * FROZEN: copied from `FeatureFlagId` at that commit. Never add a name; `app-features.test.ts` keeps
 * the count and the hash.
 */
export const FLAGS_BUILD_0_4_0_READS: ReadonlySet<string> = new Set([
  'room_upload',
  'photo_analysis',
  'ai_redesign',
  'redesign_variations',
  'catalogue',
  'product_search',
  'product_matching',
  'inspiration_feed',
  'collections',
  'design_canvas',
  'editor_2d',
  'editor_3d',
  'furniture_placement',
  'material_editing',
  'vastu',
  'cost_estimation',
  'plan_generation',
  'design_exports',
  'sharing',
  'supplier_onboarding',
  'professional_workflows',
  'project_management',
  'web_sign_in',
  'ai',
  'design_brief',
  'moodboard',
  'design_assistant',
  'plan_ai',
  'plan_generator_v2',
  'canvas_prefs',
  'licensed_content',
  'studio',
  'studio_foryou',
  'studio_web',
  'studio_facets',
  'community',
  'portfolio_pairing',
  'plan_app_viewer',
  'spatial_index',
  'spatial_capture',
  'spatial_findings',
  'spatial_recommendations',
  'spatial_report',
  'spatial_simulation',
  'spatial_ai',
  'ai_workspace',
  'ai_workspace_references',
  'ai_workspace_edits',
  'ai_workspace_chat',
  'ai_workspace_segmentation',
  'ai_workspace_scene',
  'ai_project_chat',
  'design_spec',
  'furniture_spec',
  'validation_records',
  'spatial_plan',
  'dataset_signals',
  'studio_ux',
  'dark_theme',
  'web_member_shell',
  'site_editorial',
  'design_collections',
  'design_collections_admin',
  'design_collections_app',
  'project_spine',
  'image_edit',
  'image_generate',
  'image_outpaint',
  'image_enhance',
  'image_upscale',
  'studio_workspace_v2',
  'canvas_web',
  'canvas_interior_tools',
  'canvas_export',
  'canvas_comments',
  'canvas_sharing',
  'canvas_realtime',
  'canvas_phone',
  'plan_input',
  'plan_tape_measure',
  'plan_ceilings',
  'plan_specification',
  'plan_modules',
  'plan_panels',
  'estimate_fill_from_plan',
  'plan_saved_cameras',
  'plan_export_ifc',
  'plan_export_boq_xlsx',
  'credits',
  'admin_job_failures',
  'board_brief',
  'part_model',
  'part_model_ai',
  'enquiry_project_share',
  'portfolio_consent',
  'ahs_photo_tools',
  'plan_app_furniture',
  'plan_picture_from_view',
  'phone_plan_edit',
  'phone_3d',
  'plan_app_review',
  'plan_site_visit',
]);

/**
 * The switches `GET /app/features` names to a client that sends `x-tatva-client-features` without
 * `open_flags`: the updates and websites from 17 Dec 2026 until release B, later the same day. They
 * read that answer with a closed list too: one name they do not know makes them refuse the whole
 * list, and every feature then counts as off.
 *
 * FROZEN: never add a name here. A new switch is left out for those builds, which cannot use it
 * anyway, and a missing name already counts as off. `app-features.test.ts` keeps the count.
 */
export const FLAGS_OLD_BUILDS_READ: ReadonlySet<string> = new Set([
  ...FLAGS_BUILD_0_4_0_READS,
  'smc_canvas_edit',
  'smc_board_sections',
  'smc_board_discovery',
  'smc_design_layer',
  'smc_nav_v3',
  'smc_board_check',
  'smc_accessibility_settings',
  'room_visualise',
  'quotation_studio',
]);

/** The same freeze for what a switch may be missing: an unknown need fails those builds too. */
export const NEEDS_OLD_BUILDS_READ: ReadonlySet<string> = new Set([
  'ai_key',
  'rate_source',
  'vastu_source',
]);
