import { z } from 'zod';

/**
 * EC-003 central feature flag registry (TATVA-DOCS/36-HOME-DESIGN-ECOSYSTEM, Part 4, D-EC-01,
 * D-EC-02). One typed list of every user-facing feature, the existing switch each one owns (a
 * `features.*` value or an `ai.capabilities` key), and one resolver every surface uses:
 *
 * 1. A feature that is not built is off everywhere and has no entry point (spec section 7.7).
 * 2. A feature that follows another has that one's state (no second switch for the same code).
 * 3. A staff override in `features.flags` wins (changed with a reason and an audit row).
 * 4. A feature with its own switch is ON in `local` and `staging` (D-EC-01) unless the registry
 *    marks it a legal or consent gate; in `production` and `test` the stored switch decides
 *    (seeded off), so production stays off until the founder signs off.
 * 5. A sub-switch with no stored switch of its own is on; its area's switch carries the default.
 * 6. A feature whose `requires` are off is off.
 *
 * ON never bypasses consent, limits, payments or security. A feature that is ON but needs
 * something outside the code (an AI provider key, a rate source) answers `not_set_up` and the
 * screen says so; it never shows a made-up result (D-EC-02).
 */

export const FeatureFlagId = z.enum([
  // The 22 flags of Part 4, in its order.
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
  // Added by 001 (prerequisite 003a, D-EC-07).
  'web_sign_in',
  // Switches that existed before 003 and are not one of the 22: each feature has a named flag.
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
  // BF-151 (0.104.0, D-BF-1512): the phone app's read-only plan viewer and conversation sheet.
  'plan_app_viewer',
  // SI-002 (0.119.0): the read-only, uncalibrated Spatial Intelligence index.
  'spatial_index',
  // SI-003 (0.120.0): uploaded-plan confirm-geometry gate (engine + confirm checklist done).
  'spatial_capture',
  // SI-004 (0.121.0): findings drawn on the plan (selector engine done; list UI done, overlay not built).
  'spatial_findings',
  // SI-005 (0.122.0): recommendations and the Canvas rescore loop (engine + list UI done; loop not built).
  'spatial_recommendations',
  // SI-006 (0.123.0): the Snapshot report (data assembly + on-screen view done; PDF render not built).
  'spatial_report',
  // SI-007 (0.124.0): sun-path / heatmap / ventilation overlays on the plan (engine + overlays done).
  'spatial_simulation',
  // SI-008 (0.125.0; wired 0.132.0): AI explanations through the gateway (spatial_explain).
  'spatial_ai',
  // ARD 03C (canonical names): the AI Redesign workspace and its five sub-flags.
  'ai_workspace',
  'ai_workspace_references',
  'ai_workspace_edits',
  'ai_workspace_chat',
  'ai_workspace_segmentation',
  'ai_workspace_scene',
  // AI3-06: the project-aware chat (engine tools, cited figures, "What Tatva remembers").
  'ai_project_chat',
  // AI3-08: the dimensioned design specification ("Spec" tab and its PDF).
  'design_spec',
  // AI3-09: furniture specs with a "missing before it can be made" list.
  'furniture_spec',
  // AI3-10: engineering validation records ("Checks" in the Spec tab) and scoped approvals.
  'validation_records',
  // AI3-11: the dimensions-first spatial flow (typed sizes, room, clearances, layout words, concept).
  'spatial_plan',
  // AI3-12: dataset signals (revision reasons from professionals, preference pairs with consent).
  'dataset_signals',
  // AI3-14: the Studio layout (project and versions left, Tatva AI and inspector right, phone sheet tabs).
  'studio_ux',
  // G-01 (0.136.0): web dark theme tokens, built and shipped off (D-G-09).
  'dark_theme',
  // G-03 (0.137.0): the signed-in web member shell (rail, /home, /projects, /library, /account).
  'web_member_shell',
  // G-04 (0.138.0): the editorial website (home, product, Studio, AI, pricing, search, welcome).
  'site_editorial',
  // G-05 (0.139.0): collections read routes (not `collections`, which means Boards, TD-06).
  'design_collections',
  // G-06 (0.140.0): the console Collections group and its admin routes.
  'design_collections_admin',
  // G-08 (0.142.0): Collections on the phone (Ideas tab segment and screens).
  'design_collections_app',
  // G-10 (0.143.0): the project spine (members, assets, library).
  'project_spine',
  // G-11 (0.144.0): the image engine routes, each also behind its ai.capabilities switch.
  'image_edit',
  'image_generate',
  'image_outpaint',
  'image_enhance',
  'image_upscale',
  // G-12 (0.145.0): the Studio workspace tools (mask layer, version tools).
  'studio_workspace_v2',
  // G-13 (0.146.0): the Creative Canvas on the web (not `design_canvas`, the phone room designer).
  'canvas_web',
  // G-14 (0.147.0): the canvas interior tools (import panel sources, product cards, palettes, presets, Present).
  'canvas_interior_tools',
  // G-15 (0.148.0): canvas export, comments, and sharing (links and named versions).
  'canvas_export',
  'canvas_comments',
  'canvas_sharing',
  // G-16 (0.149.0): live canvas editing through the realtime service (D-G-06: local only).
  'canvas_realtime',
  // G-17 (0.150.0): the canvas editor in the app (off keeps the A4 board editor).
  'canvas_phone',
  // G-21 (0.153.0): plan input from PDF lines, images, sketches and DXF, with confidence bands.
  'plan_input',
  // G-22 (0.154.0): Plan Studio tools: running dimensions, 3D ceilings with door leaves and sun, saved views.
  'plan_tape_measure',
  'plan_ceilings',
  // Scenario 2 W3.01: exact product specification lines (maker, code, finish, sheen, source).
  'plan_specification',
  // Scenario 2 W3.03: modular kitchen cabinets on plan walls.
  'plan_modules',
  // Scenario 2 W3.05: wall panel designs.
  'plan_panels',
  // Scenario 2 W3.06: fill a project estimate from the plan BOQ.
  'estimate_fill_from_plan',
  'plan_saved_cameras',
  // G-23 (0.155.0): professional exports from Plan Studio.
  'plan_export_ifc',
  'plan_export_boq_xlsx',
  // G-24 (0.156.0): credit balances, charging and staff grants (no payments: MVP-D-002).
  'credits',
  // G-26 (0.158.0): console retry and discard of failed background jobs.
  'admin_job_failures',
  // Scenario 2 W2.02: a Creative Canvas board turned into a design brief.
  'board_brief',
  // AHS-P02.2: typed furniture part specs on Plan Studio pieces (built; off in production, seed 117).
  'part_model',
  // AHS-P11.1: Tatva AI part proposals, the registry entry for `ai.capabilities.part_model`.
  'part_model_ai',
  // P2.5 design parity (083 to 087): share parts of a home project with an enquiry.
  'enquiry_project_share',
  // P2.6 design parity (092, 093): a homeowner's permission for a portfolio project.
  'portfolio_consent',
  // AHS-P06.1: the AI Houses photo tool set (room state first); off everywhere until counsel.
  'ahs_photo_tools',
  // P2.13 design parity (066): furniture on the phone plan editor (draw, select, replace).
  'plan_app_furniture',
  // AHS-P07.1: a Tatva AI visual idea made from a view of a saved plan version.
  'plan_picture_from_view',
  // AHS-P08.2 (D-AHS-17): plan editing on the phone, its own switch; off everywhere (seed 165).
  'phone_plan_edit',
  // AHS-P08.2 (C9): the phone 3D viewer of a home plan (WebView over the web 3D view, D-AHS-08).
  'phone_3d',
  // P2.18 design parity (076, 077): plan review with pin comments on the phone; off (seed 146).
  'plan_app_review',
  // BF-141 / DS-055 site visits and P2.10 design parity site capture (106 to 111): one legal gate.
  'plan_site_visit',
  // SMC-04: crop, flip, opacity and paste between canvases; off everywhere (seed 193).
  'smc_canvas_edit',
  // SMC-01: board sections and discovery from a board; off everywhere (seed 194).
  'smc_board_sections',
  'smc_board_discovery',
  // SMC-02: board templates and page sizes; off everywhere (seed 220).
  'smc_templates',
  // SMC-06: boards and canvases on the phone and tablet; off everywhere (seed 221).
  'smc_phone_boards',
  // SMC-15: the Creative Canvas polish on web and phone; off everywhere (seed 224).
  'smc_canvas_polish',
  // SMC-26: the home journey card and the links between tools; off everywhere (seed 225).
  'smc_journey',
  // SMC-17: the shared Studio, moodboard and community design layer; off everywhere (seed 168).
  'smc_design_layer',
  // SMC-16 (Revision V4): navigation V3 shell (doc 19 section 3a); off everywhere (seed 190).
  'smc_nav_v3',
  // SMC-09: Check this board on the canvas, read only; off everywhere (seed 192).
  'smc_board_check',
  // SMC-29: accessibility settings on web and phone (S-26); off everywhere (seed 195).
  'smc_accessibility_settings',
  'room_visualise',
  // DQ-2: the professional quotation studio (rate library, priced lines, fees, share links).
  'quotation_studio',
  // SMC-07 A and B: suggestions in the web search box and the city filter for Ideas.
  'smc_search_suggest',
  // SMC-07 C: what a picture's own file says about AI.
  'smc_provenance_labels',
  // SMC-10: search by sentence.
  'smc_nl_search',
  // HZ-01 (TATVA-MVP-EXPERIENCE).
  'mvx_pro_registration_v2',
  'mvx_pro_registration_web',
  // AI-10 (TATVA-MVP-EXPERIENCE).
  'mvx_ai_allowance',
  // AI-03 (TATVA-MVP-EXPERIENCE).
  'mvx_ai_looks',
  // PS-02 (TATVA-MVP-EXPERIENCE).
  'mvx_plan_scale_gate',
  // HZ-02 (TATVA-MVP-EXPERIENCE).
  'mvx_pro_completeness',
  // HZ-03 (TATVA-MVP-EXPERIENCE).
  'mvx_pro_claims',
  // PS-05 (TATVA-MVP-EXPERIENCE).
  'mvx_plan_approval_gate',
  // HZ-07 (TATVA-MVP-EXPERIENCE).
  'mvx_profile_v2',
  // PT-06 (TATVA-MVP-EXPERIENCE).
  'mvx_search_v2',
  // PT-01 (TATVA-MVP-EXPERIENCE).
  'mvx_taste_onboarding',
  // PT-02 (TATVA-MVP-EXPERIENCE).
  'mvx_feed_personalise',
  // HZ-05 (TATVA-MVP-EXPERIENCE).
  'mvx_reviews',
  // HZ-08 (TATVA-MVP-EXPERIENCE).
  'mvx_shortlist',
  // HZ-04 (TATVA-MVP-EXPERIENCE).
  'mvx_portfolio_import',
  // PT-03 (TATVA-MVP-EXPERIENCE).
  'mvx_idea_source_labels',
  // PT-04 (TATVA-MVP-EXPERIENCE).
  'mvx_save_v2',
  // PT-05 (TATVA-MVP-EXPERIENCE).
  'mvx_board_collab',
  // PT-05 FR-6: the link opens the board on the web.
  'mvx_board_link_view',
  // PS-06 (TATVA-MVP-EXPERIENCE).
  'mvx_plan_upload_in_project',
  // MB-01 (TATVA-MVP-EXPERIENCE).
  'mvx_moodboard_entry',
  // AI-08 (TATVA-MVP-EXPERIENCE).
  'mvx_ai_results',
  // AI-01 (TATVA-MVP-EXPERIENCE).
  'mvx_ai_designer_entry',
  // HZ-02 part 3 (TATVA-MVP-EXPERIENCE).
  'mvx_pro_gate',
  // PT-08 (TATVA-MVP-EXPERIENCE).
  'mvx_publish_v2',
  'mvx_member_publish',
  // MB-08 (TATVA-MVP-EXPERIENCE).
  'mvx_moodboard_assist',
  // MB-09 (TATVA-MVP-EXPERIENCE).
  'mvx_moodboard_share',
  // MB-06 (TATVA-MVP-EXPERIENCE).
  'mvx_moodboard_products',
  // MB-07 (TATVA-MVP-EXPERIENCE).
  'mvx_moodboard_notes',
  // PT-07 (TATVA-MVP-EXPERIENCE).
  'mvx_visual_search',
  'mvx_moderation_v2',
  'mvx_rights_notice',
  'mvx_moderation_appeals',
  // UX-04 (TATVA-MVP-EXPERIENCE).
  'mvx_home_next_step',
  // UX-07 (TATVA-MVP-EXPERIENCE).
  'mvx_project_words',
  // HZ-06 (TATVA-MVP-EXPERIENCE).
  'mvx_directory_v2',
  // HZ-06 saved searches (TATVA-MVP-EXPERIENCE).
  'mvx_saved_searches',
  'mvx_look_search',
  // INT-01 (TATVA-MVP-EXPERIENCE).
  'mvx_project_context',
  // HZ-09 (TATVA-MVP-EXPERIENCE).
  'mvx_consultation',
  // HZ-10 (TATVA-MVP-EXPERIENCE).
  'mvx_pro_pipeline',
  // PT-09: homes and follows, private photo questions, and their published answers.
  'mvx_community_follows',
  'mvx_photo_questions',
  'mvx_photo_answers_public',
  'mvx_trust_badges',
  'mvx_onboarding_intent',
  // MB-02 (TATVA-MVP-EXPERIENCE).
  'mvx_moodboard_brief',
  // MB-04 (TATVA-MVP-EXPERIENCE).
  'mvx_moodboard_editing',
  // MB-03 (TATVA-MVP-EXPERIENCE).
  'mvx_moodboard_imports',
  // MB-05 (TATVA-MVP-EXPERIENCE).
  'mvx_moodboard_palette',
  // AI-04 (TATVA-MVP-EXPERIENCE).
  'mvx_ai_modes',
  // AI-06 (TATVA-MVP-EXPERIENCE).
  'mvx_ai_surfaces',
  // AI-09 (TATVA-MVP-EXPERIENCE).
  'mvx_ai_shop_look',
  // MB-03 cut out (TATVA-MVP-EXPERIENCE).
  'mvx_moodboard_cutout',
  // PS-04 (TATVA-MVP-EXPERIENCE).
  'mvx_plan_export_hash',
  // PS-03 (TATVA-MVP-EXPERIENCE).
  'mvx_plan_site_inside_face',
  // INT-05, INT-06, INT-07 (TATVA-MVP-EXPERIENCE).
  'mvx_quote_compare',
  'mvx_job_start',
  'mvx_brain_panel',
  // INT-08 (TATVA-MVP-EXPERIENCE).
  'mvx_journey_notices',
  // AI-12 (TATVA-MVP-EXPERIENCE).
  'mvx_ai_save_share',
  'mvx_ai_project_records',
  'mvx_ai_object_edit',
  'mvx_ai_references',
  // AI-02 (TATVA-MVP-EXPERIENCE).
  'mvx_ai_gate_blocking',
  // One bedroom as a plan, in 3D and with an example price, and what can be done with it.
  'lab_room_page',
  'lab_room_save',
  'lab_room_looks',
  'lab_send_room',
  'lab_quote_check',
  // A firm, its people, clients and jobs, and what is worked out for them.
  'lab_firms',
  'lab_firm_support',
  'lab_firm_rates',
  'lab_client_rooms',
  'lab_firm_today',
  'lab_firm_site',
  'lab_firm_privacy',
  'lab_firm_exports',
  'lab_cost_sheet',
  'lab_proposal',
  'lab_pilot_measure',
  'lab_actuals',
  'lab_room_walk',
  // Tatva AI on a person's own room, for named testers.
  'lab_room_talk',
  // A realistic picture of a planned bedroom, for named testers.
  'lab_room_picture',
  // Three designs of the look of a planned bedroom, with their reasons.
  'lab_room_designs',
  'lab_room_furnish',
  // Three ideas for its look, written by Tatva AI, for named testers.
  'lab_room_ideas',
  // Continue with Google, beside the phone code.
  'google_sign_in',
]);
export type FeatureFlagId = z.infer<typeof FeatureFlagId>;

/** Things outside the code a feature can be waiting for (spec section 7.5). */
export const FeatureNeed = z.enum(['ai_key', 'rate_source', 'vastu_source', 'row_rules']);
export type FeatureNeed = z.infer<typeof FeatureNeed>;

export const FlagEnv = z.enum(['local', 'test', 'staging', 'production']);
export type FlagEnv = z.infer<typeof FlagEnv>;

export const FeatureState = z.enum(['on', 'off', 'not_set_up']);
export type FeatureState = z.infer<typeof FeatureState>;

/** Why a flag has its state, shown on the console's Feature status page (EC-A-01). */
export const FeatureSource = z.enum([
  'not_built',
  'follows',
  'override',
  'environment',
  'switch',
  'sub_switch',
  'requires',
]);
export type FeatureSource = z.infer<typeof FeatureSource>;

export type FeatureArea =
  | 'Room photo and Tatva AI'
  | 'Products'
  | 'Ideas and boards'
  | 'Room design'
  | 'House plans'
  | 'People and projects'
  | 'Web'
  | 'Tatva AI helpers'
  | 'Design Studio';

/** A stored switch a flag owns: the boolean `field` of the settings row `key`. */
export interface FlagBacking {
  key: string;
  field: string;
}

export interface FeatureFlagDef {
  id: FeatureFlagId;
  /** Plain words for staff (EC-A-01). */
  title: string;
  area: FeatureArea;
  /** One of the 22 flags of Part 4. */
  brief: boolean;
  built: boolean;
  backing: readonly FlagBacking[];
  follows?: FeatureFlagId;
  requires?: readonly FeatureFlagId[];
  needs?: readonly FeatureNeed[];
  /**
   * The Tatva AI capabilities the feature runs on when it does not own their switches (`backing`):
   * its `ai_key` need is met when these can run here. Named as in `ai.capabilities`.
   */
  uses?: readonly string[];
  /**
   * False for a legal or consent gate that ON must not bypass (Part 4), or a scope gate the founder
   * has not opened yet (AHS-P05.1 `editor_3d`): local and staging keep the stored switch.
   */
  testingDefault?: false;
  /** What staff read on EC-A-01: where it lives, what is missing, which prompt finishes it. */
  note: string;
}

const feature = (name: string): FlagBacking => ({ key: `features.${name}`, field: 'enabled' });
const capability = (name: string): FlagBacking => ({ key: 'ai.capabilities', field: name });

export const FEATURE_FLAGS: readonly FeatureFlagDef[] = [
  {
    id: 'room_upload',
    title: 'Room photo upload',
    area: 'Room photo and Tatva AI',
    brief: true,
    built: true,
    backing: [],
    requires: ['ai'],
    note: 'Sub-switch for Tatva AI photo uploads (POST /files purpose ai_input). Needs Tatva AI area on.',
  },
  {
    id: 'photo_analysis',
    title: 'Room photo reading',
    area: 'Room photo and Tatva AI',
    brief: true,
    built: true,
    backing: [capability('room_analysis')],
    requires: ['ai', 'room_upload'],
    needs: ['ai_key'],
    note: 'Reads a room photo (ai.capabilities.room_analysis). Needs a real AI provider key.',
  },
  {
    id: 'ai_redesign',
    title: 'Tatva AI room redesign',
    area: 'Room photo and Tatva AI',
    brief: true,
    built: true,
    backing: [capability('room_redesign')],
    requires: ['ai', 'room_upload'],
    needs: ['ai_key'],
    note: 'Redesigns a saved room photo (ai.capabilities.room_redesign), tied to a design project. Needs a real AI provider key.',
  },
  {
    id: 'redesign_variations',
    title: 'Several redesign versions',
    area: 'Room photo and Tatva AI',
    brief: true,
    built: true,
    backing: [],
    requires: ['ai_redesign'],
    needs: ['ai_key'],
    note: 'Up to 4 variations per redesign, compared side by side (Prompt 009). Version history is Prompt 011.',
  },
  {
    id: 'catalogue',
    title: 'Product catalogue',
    area: 'Products',
    brief: true,
    built: true,
    backing: [{ key: 'features.plan_catalogue', field: 'enabled' }],
    note: 'BF-092 catalogue extended by Prompt 004: brands, staff-onboarded suppliers, sources with written permission (D-EC-05), review, merge and history. Members see approved products only. The console catalogue is always on for staff.',
  },
  {
    id: 'product_search',
    title: 'Product search',
    area: 'Products',
    brief: true,
    built: true,
    backing: [],
    requires: ['catalogue'],
    note: 'Text search, filters, sort, product pages and the similar and related rails (Prompt 006, web /products). Sub-switch of the catalogue. Search by photo is not set up (needs D-VD-01 vector store and D-VD-02 image model). No prices to homeowners yet (D-EC-0601).',
  },
  {
    id: 'product_matching',
    title: 'Products matched to a design',
    area: 'Products',
    brief: true,
    built: true,
    backing: [],
    requires: ['catalogue', 'ai_redesign'],
    note: 'Real catalogue products picked for a room redesign before it is made (shortlist with keep, swap and remove), their photos sent as references when the permission allows changes, and the four labels on every item after (Prompt 010). Works without a key up to "Make designs"; the design itself needs an image AI key (ai_redesign). No prices (D-EC-0601).',
  },
  {
    id: 'inspiration_feed',
    title: 'Ideas feed',
    area: 'Ideas and boards',
    brief: true,
    built: true,
    backing: [feature('canvas')],
    note: 'The Ideas feed in the Canvas tab (features.canvas).',
  },
  {
    id: 'collections',
    title: 'Boards',
    area: 'Ideas and boards',
    brief: true,
    built: true,
    backing: [feature('boards')],
    note: 'Boards and the board canvas (features.boards).',
  },
  {
    id: 'design_canvas',
    title: 'Room designer',
    area: 'Room design',
    brief: true,
    built: true,
    backing: [feature('design_studio')],
    note: 'Room projects and the scene editor on the phone (features.design_studio).',
  },
  {
    id: 'editor_2d',
    title: '2D room editor',
    area: 'Room design',
    brief: true,
    built: true,
    backing: [feature('editor_2d')],
    requires: ['design_canvas'],
    note: 'Editing a room on the phone (features.editor_2d, seed 048, EC-012 stage 3). Off: the room opens to look at, with no editing tools. Needs the room designer (design_canvas).',
  },
  {
    id: 'editor_3d',
    title: 'Web 3D editor',
    area: 'House plans',
    brief: true,
    built: true,
    backing: [feature('editor_3d')],
    requires: ['plan_generation'],
    // Kept by its stored switch in local and staging too, so seed 140's false keeps it off
    // everywhere until the founder's gates pass (the same rule as a legal gate, used here for scope).
    testingDefault: false,
    note: "AHS-P05.1 (conflict C9, option A, 12 Dec 2026): the web 3D editor workspace around Plan Studio's 3D view (toolbar, scene, inspector, dock and Tatva AI column; Simple and Professional modes). Web `EDITOR_3D`. Seeded off (seed 140); on in staging and production since its walk.2 to P05.5) land; whole-house 3D viewing in Plan Studio does not use this switch. Phone 3D gets its own switch in AHS-P08.2.",
  },
  {
    id: 'furniture_placement',
    title: 'Placing furniture',
    area: 'Room design',
    brief: true,
    built: true,
    backing: [],
    follows: 'design_canvas',
    note: 'A tool of the room designer; follows its switch. Furniture on house plans: Prompt 012.',
  },
  {
    id: 'material_editing',
    title: 'Changing materials',
    area: 'Room design',
    brief: true,
    built: true,
    backing: [],
    follows: 'design_canvas',
    note: 'A tool of the room designer; follows its switch.',
  },
  {
    id: 'vastu',
    title: 'Vastu checks',
    area: 'House plans',
    brief: true,
    built: true,
    backing: [],
    follows: 'plan_generation',
    needs: ['vastu_source'],
    note: 'Plan Studio checks rooms against the SD-13 option A rules (popular practice from dated guides); staff can read them on the Vastu rules page. Prompt 015.',
  },
  {
    id: 'cost_estimation',
    title: 'Cost estimate',
    area: 'House plans',
    brief: true,
    built: true,
    backing: [],
    follows: 'plan_generation',
    needs: ['rate_source'],
    note: 'Quantities from the plan for every line; rupee ranges only from a published rate card with its source, city and date, once members may see them (SD-12 B); other lines say "No rate yet". Quotations are shown apart. Prompt 016.',
  },
  {
    id: 'plan_generation',
    title: 'House plans',
    area: 'House plans',
    brief: true,
    built: true,
    backing: [feature('plan_studio')],
    note: 'Plans API (features.plan_studio) and web Plan Studio (PLAN_STUDIO, same default).',
  },
  {
    id: 'design_exports',
    title: 'Exports',
    area: 'Room design',
    brief: true,
    built: true,
    backing: [feature('board_export'), feature('plan_sheets')],
    note: 'Board PDF (features.board_export) and plan drawing sheets (features.plan_sheets).',
  },
  {
    id: 'sharing',
    title: 'Sharing',
    area: 'Ideas and boards',
    brief: true,
    built: true,
    backing: [],
    note: 'Sub-switch for sharing boards into a conversation and room design links. Prompt 018 first stage: a room redesign version as a view-only link that always ends (7 or 30 days) or sent to a professional in a conversation, with the same "private or has expired" words for every failed open; named approval of a version by its owner (never Tatva AI). Room redesign sharing also needs ai_redesign.',
  },
  {
    id: 'supplier_onboarding',
    title: 'Supplier accounts',
    area: 'Products',
    brief: true,
    built: true,
    backing: [],
    requires: ['catalogue', 'web_sign_in'],
    note: 'Prompt 017 first stage (D-EC-06 decided): staff add members to a supplier organisation by phone number; members sign in on the web at /supplier, upload sheets into review (005 pipeline), propose profile changes staff publish, and answer "Ask the supplier" enquiries. Public supplier page at /suppliers. No reviews (D-EC-10), no prices (D-EC-0601), no supplier screens in the phone app (D-EC-14). Sub-switch of the catalogue and web sign-in.',
  },
  {
    id: 'professional_workflows',
    title: 'Professional Tatva AI drafts',
    area: 'People and projects',
    brief: true,
    built: true,
    backing: [capability('pro_brief'), capability('boq_draft'), capability('client_update')],
    requires: ['ai'],
    needs: ['ai_key'],
    note: 'Brief, quantities and client update drafts for professionals. Needs a real AI key.',
  },
  {
    id: 'project_management',
    title: 'Project record',
    area: 'People and projects',
    brief: true,
    built: true,
    backing: [feature('project_record')],
    note: 'Projects and estimates in a conversation (features.project_record).',
  },
  {
    id: 'web_sign_in',
    title: 'Web sign-in',
    area: 'Web',
    brief: false,
    built: true,
    backing: [{ key: 'features.web_member_signin', field: 'enabled' }],
    testingDefault: false,
    note: 'Built by the BF series (DS-008): phone-code sign-in on the web, checked by 003a (D-EC-07). The stored switch decides in every environment; on in staging since 20 Nov 2026.',
  },
  {
    id: 'ai',
    title: 'Tatva AI area',
    area: 'Tatva AI helpers',
    brief: false,
    built: true,
    backing: [feature('ai')],
    note: 'Consent, Tatva AI history and every Tatva AI route (features.ai).',
  },
  {
    id: 'design_brief',
    title: 'Brief from words',
    area: 'Tatva AI helpers',
    brief: false,
    built: true,
    backing: [capability('design_brief')],
    requires: ['ai'],
    needs: ['ai_key'],
    note: 'ai.capabilities.design_brief.',
  },
  {
    id: 'moodboard',
    title: 'Tatva AI moodboard',
    area: 'Tatva AI helpers',
    brief: false,
    built: true,
    backing: [capability('moodboard')],
    requires: ['ai'],
    needs: ['ai_key'],
    note: 'ai.capabilities.moodboard.',
  },
  {
    id: 'design_assistant',
    title: 'Design assistant',
    area: 'Tatva AI helpers',
    brief: false,
    built: true,
    backing: [capability('design_assistant')],
    requires: ['ai', 'design_canvas'],
    needs: ['ai_key'],
    note: 'Conversation in the room designer (ai.capabilities.design_assistant).',
  },
  {
    id: 'plan_ai',
    title: 'Plan Tatva AI helpers',
    area: 'Tatva AI helpers',
    brief: false,
    built: true,
    backing: [
      capability('plan_brief'),
      capability('plan_edit'),
      capability('plan_explain'),
      capability('plan_render'),
    ],
    requires: ['ai', 'plan_generation'],
    needs: ['ai_key'],
    note: 'Brief, edit, explain and render for plans (ai.capabilities.plan_*).',
  },
  {
    id: 'plan_generator_v2',
    title: 'Plan generator version 2',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('plan_generator_v2')],
    requires: ['plan_generation'],
    note: 'Default layout engine v2 (features.plan_generator_v2, web PLAN_GENERATOR_V2).',
  },
  {
    id: 'canvas_prefs',
    title: 'Ideas preferences',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('canvas_prefs')],
    note: 'Preference picker and soft filter on Ideas (features.canvas_prefs).',
  },
  {
    id: 'licensed_content',
    title: 'Licensed outside content',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('licensed_content')],
    testingDefault: false,
    note: 'A legal gate (OD-01), not a test switch: stays as stored on staging too.',
  },
  {
    id: 'studio',
    title: 'Design Studio browse',
    area: 'Design Studio',
    brief: false,
    built: true,
    backing: [feature('studio')],
    note: 'Design Studio feed and detail (features.studio).',
  },
  {
    id: 'studio_foryou',
    title: 'For you feed',
    area: 'Design Studio',
    brief: false,
    built: true,
    backing: [feature('studio_foryou')],
    requires: ['studio'],
    note: 'features.studio_foryou.',
  },
  {
    id: 'studio_web',
    title: 'Design Studio on the web',
    area: 'Design Studio',
    brief: false,
    built: true,
    backing: [feature('studio_web')],
    requires: ['studio'],
    note: 'features.studio_web.',
  },
  {
    id: 'studio_facets',
    title: 'Design Studio filters',
    area: 'Design Studio',
    brief: false,
    built: true,
    backing: [feature('studio_facets')],
    requires: ['studio'],
    note: 'features.studio_facets.',
  },
  {
    id: 'community',
    title: 'Community member controls',
    area: 'Design Studio',
    brief: false,
    built: true,
    backing: [feature('community')],
    note: 'features.community. Member posts are not built (MVP-T2-4): this switch carries only Interests and "Not for me". Off hides both, and the Interests screen sends a direct link back to Account.',
  },
  {
    id: 'portfolio_pairing',
    title: 'Before and after pairs in portfolios',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [{ key: 'features.portfolio', field: 'pairing' }],
    note: 'features.portfolio.pairing.',
  },
  {
    // BF-151 (D-BF-1512, REVIEW): SD-27 addendum of 16 Nov 2026, "behind a switch that is off".
    // Off in staging too (not the D-EC-01 default) until the founder asks for the phone walk.
    id: 'plan_app_viewer',
    title: 'Home plans in the phone app',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('plan_app_viewer')],
    requires: ['plan_generation'],
    testingDefault: false,
    note: 'Read-only plan viewer and the "Ask about this plan" sheet in the phone app (features.plan_app_viewer, seed 051). Editing stays on the web. Stays off in staging until the founder asks for the phone walk.',
  },
  {
    id: 'spatial_index',
    title: 'Spatial Intelligence index',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('spatial_index')],
    note: 'SI-002: the read-only, uncalibrated 0 to 10 Spatial Intelligence index with per-pillar reasons, confidence and method (TATVA-DOCS/39-SPATIAL-INTELLIGENCE). On in local and staging, off in production (seed 056) until the founder signs. Never shown as a professional assessment until architect calibration (SI-008).',
  },
  {
    id: 'spatial_capture',
    title: 'Plan upload and confirm',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('spatial_capture')],
    note: 'SI-003: an uploaded plan (read by the wall finder) is confirmed before scoring: scale, boundaries, room types and the entrance (captureRequirements / isConfirmedForScoring in @tatva/design, the checklist in SpatialCaptureConfirm). On in local and staging, off in production (seed 060). The server upload pipeline is a separate step.',
  },
  {
    id: 'spatial_findings',
    title: 'Findings on the plan',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('spatial_findings')],
    note: 'SI-004: the read-only findings list from the index, each with colour, icon, a severity word and reasoning (selectFindings in @tatva/design, rendered by SpatialFindingsPanel). On in local and staging, off in production (seed 058) until the founder turns it on. The drawn on-plan overlay (highlighting the room on the drawing) is a later step.',
  },
  {
    id: 'spatial_recommendations',
    title: 'Recommendations and rescore',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('spatial_recommendations')],
    note: 'SI-005: the read-only recommendations list, non-structural first, with estimated gains (recommendationsForIndex in @tatva/design, rendered by SpatialRecommendationsPanel). On in local and staging, off in production (seed 058). The Canvas deep-link and the before/after rescore on save are a later step.',
  },
  {
    id: 'spatial_report',
    title: 'Spatial Snapshot report',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('spatial_report')],
    note: 'SI-006: the on-screen one-page Snapshot of the index, findings and one correction with the honest limitations note (assembleSnapshotReport in @tatva/design, rendered by SpatialReportView). On in local and staging, off in production (seed 058). The downloadable PDF reuses the export pipeline and is a later step.',
  },
  {
    id: 'spatial_simulation',
    title: 'Sun-path and heatmaps',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('spatial_simulation')],
    note: 'SI-007: the 24-hour sun-path shading, the circulation heatmap and the cross-ventilation overlay on the plan (sunPathSeries, roomSunByHour, circulationHeatmap, ventilationEstimate in @tatva/design, drawn by the Plan Studio canvas). On in local and staging, off in production (seed 059) until the founder turns it on.',
  },
  {
    id: 'spatial_ai',
    title: 'Spatial Tatva AI explanations',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [capability('spatial_explain')],
    requires: ['ai', 'spatial_findings'],
    needs: ['ai_key'],
    note: 'SI-008: a model rewords the engine explanation of a Spatial finding in plain words (ai.capabilities.spatial_explain, POST /plans/:id/spatial-explain). The model never sets a number, score, severity or verdict; without the capability, consent or a key the engine template answers. Calibration and the "professional assessment" wording stay a separate founder sign-off (/admin/spatial/calibration).',
  },
  // ARD 03C: the AI Redesign workspace (D-ARD-01). Projects, settings and versions work without a
  // key; Generate reads the room_redesign state (ai_redesign) and answers "not set up" without one.
  {
    id: 'ai_workspace',
    title: 'Tatva AI Redesign workspace',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [],
    requires: ['ai', 'room_upload'],
    note: 'Workspace projects, settings draft, generate, keep and versions (ARD 03C API; web screens 04A, phone 04B). Generate uses ai.capabilities.room_redesign and needs an image AI key.',
  },
  {
    id: 'ai_workspace_references',
    title: 'Workspace reference pictures',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [],
    requires: ['ai_workspace'],
    note: 'Up to 3 own inspiration pictures with a role each (style, colour, material, furniture, lighting, layout), read by ai.capabilities.reference_analysis (ARD 08). Generation uses the readings as words and sends the pictures only to an image service that takes references and never trains on inputs.',
  },
  {
    id: 'ai_workspace_edits',
    title: 'Workspace change one part',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [],
    requires: ['ai_workspace'],
    note: 'Change a part: brush, eraser, box and lasso (lasso on the web) over a version, then an edit type and words. Everything outside the marked area is composited back from the previous version (ARD 09). Needs ai.capabilities.room_edit and an image AI key; answers not set up without one.',
  },
  {
    id: 'ai_workspace_chat',
    title: 'Workspace chat',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [],
    requires: ['ai_workspace'],
    note: 'Ask for a change in your own words (ARD 10). Claude plans one structured intent inline (ai.capabilities.design_turn); code checks it and runs at most one image step through the same generation or edit flow as the buttons, and the reply lists what will change before anything changes. Image steps need an image AI key.',
  },
  {
    id: 'ai_workspace_segmentation',
    title: 'Workspace tap to select',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [],
    requires: ['ai_workspace_edits'],
    needs: ['ai_key'],
    uses: ['room_segment'],
    note: 'Tap an object to select it (room_segment, ARD 09). Needs a segmentation service that never trains on inputs: fal (FAL_KEY) allows training, so the registry refuses it for member photos and tap-to-select answers not set up; drawing still works.',
  },
  {
    id: 'ai_workspace_scene',
    title: 'Workspace approximate room',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [],
    requires: ['ai_workspace', 'design_canvas'],
    note: 'Make an approximate room in the room designer from the photo reading and sizes the member types (ARD 11). No Tatva AI call; labelled "Approximate layout from a photo" until the sizes are confirmed on site.',
  },
  {
    id: 'ai_project_chat',
    title: 'Project-aware chat',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('ai_project_chat')],
    requires: ['ai_workspace_chat'],
    note: 'AI3-06: the workspace chat may name engine tools (size_pieces, check_clearances, compute_quantities, lookup_knowledge, get_project_memory) from a closed list; code runs them, at most four a turn, and every figure in the reply cites a tool result or is removed. "What Tatva remembers" lists the lines the member asked Tatva AI to keep. The tool loop also needs the design_turn t3 prompt row active (seed 104 stores it inactive), so switching this on alone leaves the planner as it is.',
  },
  {
    id: 'design_spec',
    title: 'Design specification',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('design_spec')],
    requires: ['ai_workspace'],
    note: 'AI3-08: the "Spec" tab and its PDF. Pieces with a size and where it comes from (measured, catalogue size or template estimate), materials by surface, switch boards, the concept\'s lighting ideas, open items for every missing or estimated size, and the design status. Built from the concept, the room made from it, catalogue matches and knowledge notes; no Tatva AI call, no price.',
  },
  {
    id: 'furniture_spec',
    title: 'Furniture spec',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('furniture_spec')],
    requires: ['ai_workspace'],
    note: 'AI3-09: "Design a dining chair" in the Spec tab. One Tatva AI call (furniture_spec, ai.capabilities switch and the active p1 prompt row) proposes values; code keeps the member\'s own values, keeps a proposal only inside a Tatva range rule (FUR-*, warnings only), lists every other required parameter as missing, and takes materials only from knowledge items and manufacturer-confirmed catalogue finishes. Structure always "needs test data"; status stays Early design. The concept picture uses the AI3-07 route (features.image_generate).',
  },
  {
    id: 'validation_records',
    title: 'Engineering checks',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('validation_records')],
    requires: ['design_spec'],
    note: 'AI3-10: "Checks" in the Spec tab. Code runs the room rules, the furniture parameter check and three closed-form indicators (shelf and seat sag beam.ss.udl@1, storage tipping storage.tip.ratio@1, chair base overhang chair.base.overhang@1) and writes one append-only validation record per check with every input and its source. Methods are draft until an engineer approves them, so results read "indicator" and never lift the design status. Also lets a verified professional name the scope of a design approval (aesthetic, dimensional; structural and construction stay closed while validation.production_approvers is nobody).',
  },

  {
    id: 'spatial_plan',
    title: 'Plan a room from its sizes',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('spatial_plan')],
    requires: ['ai_workspace_scene'],
    note: "AI3-11: POST /workspace/spatial-plans (no screen yet). The member types the room sizes and names the furniture; code makes a room designer room from the sizes (the ARD 11 typed-room path, no photo needed), places the named pieces from demo templates, measures up to three clearance lines, and writes the layout in words from the scene positions. The explanation is the engine's template, reworded by Tatva AI only when spatial_explain is switched on (it may not add a number). A concept picture whose words carry the layout starts only when features.image_generate, its capability switch, a route and the spatial_plan.p1 prompt row exist. Every size is an estimate; the status stays Early design.",
  },

  // AI3-12: kept only with consent, so ON in testing must not bypass the stored switch.
  {
    id: 'dataset_signals',
    title: 'Revision reasons and preference pairs',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('dataset_signals')],
    testingDefault: false,
    note: 'AI3-12: after a professional saves a new version of a room designer design (phone) or a canvas (web), a one-tap picker asks why it changed (client asked, space or clearance, budget, look and style, fixing a mistake, a Tatva check). The tap is the consent for that one answer; only the code is kept (design_revisions), never free text. When a member keeps a Tatva AI concept, the kept output and the others of that run are kept as preference pairs (ai_preference_pairs) only while the member has an ai_evaluation consent; no screen asks for it yet (notice text waits for counsel), so no pair is written. A withdrawal of that consent marks every row of the person withdrawn.',
  },
  {
    id: 'studio_ux',
    title: 'Studio layout',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('studio_ux')],
    requires: ['ai_workspace'],
    note: "AI3-14: the Studio layout over the same workspace data, no new route. Web: project steps and versions on the left, the picture and its actions in the centre, Tatva AI, Inspector, Spec and Checks tabs on the right. Phone: the sheet tabs Design, Tatva AI, Spec and Checks with the project steps on top. Studio home lists only the starts that exist (photo, idea, floor plan, your designs, moodboards on the phone). Every action shows only when its own switch and route are on. Off: today's layout.",
  },

  // G-01: the dark token set (D-G-09). Built and shipped off: the stored switch decides in every
  // environment (testingDefault false) so staging never renders dark before the founder says so.
  {
    id: 'dark_theme',
    title: 'Dark theme on the web',
    area: 'Web',
    brief: false,
    built: true,
    backing: [feature('dark_theme')],
    testingDefault: false,
    note: 'G-01: the dark colour tokens (@tatva/tokens css/tatva-dark.css) apply on the web only when this switch is on and the founder records D-G-09 as on. Off means the web sets data-theme="light" on every page, so nothing renders dark. Photos are never inverted or dimmed. Off in every environment (seed 065). The phone has no dark theme yet.',
  },
  // G-03: the web member shell. Built and shipped off in every environment (seed 066): it also
  // needs WEB_MEMBER_SIGNIN=on on the web host, so the stored switch decides even on staging.
  {
    id: 'web_member_shell',
    title: 'Member area on the web',
    area: 'Web',
    brief: false,
    built: true,
    backing: [feature('web_member_shell')],
    testingDefault: false,
    note: 'G-03: the signed-in web shell (left rail, /home, /projects, /library, /notifications, /account). Shown only when this switch is on and the web host has WEB_MEMBER_SIGNIN=on. Off in every environment (seed 066) until the founder turns it on. Full-screen tools keep their own layouts.',
  },
  // G-04: the editorial public website. Seeded off (seed 067); like every new feature it reads on in
  // local and staging (no testingDefault false), so staging shows the new site and production keeps
  // the G-03 interim home until the founder turns it on.
  {
    id: 'site_editorial',
    title: 'Editorial website',
    area: 'Web',
    brief: false,
    built: true,
    backing: [feature('site_editorial')],
    note: 'G-04: the editorial homepage and the /product, /studio, /ai, /pricing, /search and /welcome pages on the public web host. Off: the G-03 interim home stays and those pages answer 404. Sections without real data (stored captures, consented Tatva AI demonstrations) are absent, never mocked. Off in production (seed 067), on in local and staging.',
  }, // G-05: the public collections read routes. Seeded off (seed 068); on in local and staging.
  {
    id: 'design_collections',
    title: 'Design collections',
    area: 'Web',
    brief: false,
    built: true,
    backing: [feature('design_collections')],
    note: 'G-05: GET /taxonomy/nodes, /collections, /collections/{slug}, /collections/{slug}/items and /collections/items/{id}. Off answers 404 FEATURE_OFF. Not the `collections` flag, which means Boards (TD-06). Pages come in G-07 (web) and G-08 (phone). Off in production (seed 068).',
  }, // G-06: the staff Collections workspace. Seeded off (seed 069); on in local and staging.
  {
    id: 'design_collections_admin',
    title: 'Collections console',
    area: 'Web',
    brief: false,
    built: true,
    backing: [feature('design_collections_admin')],
    note: 'G-06: the console Collections group (Taxonomy, Collections, Ingestion, Tagging, Expiry) and the /admin/collections and /admin/taxonomy/nodes routes. Off answers 404 FEATURE_OFF. Public reads stay behind design_collections. Off in production (seed 069).',
  }, // G-08: Collections on the phone. Seeded off (seed 071); on in local and staging. Also needs
  // design_collections for the data.
  {
    id: 'design_collections_app',
    title: 'Collections in the app',
    area: 'Web',
    brief: false,
    built: true,
    backing: [feature('design_collections_app')],
    requires: ['design_collections'],
    note: 'G-08: the Collections segment in the Ideas tab and the phone collections and design screens. Shown only with design_collections on too. Off in production (seed 071).',
  },
  // G-10: the project spine. Seeded off (seed 072); on in local and staging.
  {
    id: 'project_spine',
    title: 'Projects and library',
    area: 'Web',
    brief: false,
    built: true,
    backing: [feature('project_spine')],
    note: 'G-10: project members and assets (/home-projects/{id}/assets and /members, /me/project-invites, /me/projects, /me/library, save to project from collections), the web /projects and /library pages and the phone Projects and Library rows. While on, the worker links existing designs and boards into each owner\'s "My designs" project (J-55). Off answers 404 FEATURE_OFF. Off in production (seed 072).',
  },
  // G-11: seeded off (seed 073); the stored switch decides (no testingDefault would turn on spend).
  // The route also checks ai.capabilities.<capability> through the gateway (a backing would OR them).
  {
    id: 'image_edit',
    title: 'Change one part of a picture',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('image_edit')],
    requires: ['ai'],
    needs: ['ai_key'],
    uses: ['room_edit'],
    testingDefault: false,
    note: 'G-11: masked edits (POST /workspace/projects/{id}/masked-edits): only the painted part changes; the composite keeps every pixel outside the mask (outside_changed_px 0) and makes a new ai_edit version. Also needs ai.capabilities.room_edit and the image key; without the key it answers not set up yet.',
  },
  // G-11: seeded off (seed 073); the stored switch decides (no testingDefault would turn on spend).
  // The route also checks ai.capabilities.<capability> through the gateway (a backing would OR them).
  {
    id: 'image_generate',
    title: 'New picture from words',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('image_generate')],
    requires: ['ai'],
    needs: ['ai_key'],
    uses: ['image_generate'],
    testingDefault: false,
    note: 'G-11 and AI3-07: text to image (POST /ai/images/generate) and Start from an idea (POST /ai/images/concepts: furniture, ceiling, wall and exterior concepts). No route is seeded: seed 102 records why (Gemini text to image not yet confirmed from vendor docs); staff add the route (gemini, fallback openai-image) after a staging check. It also needs ai.capabilities.image_generate and an image key, and stays off by seed until the founder switches it on.',
  },
  // G-11: seeded off (seed 073); the stored switch decides (no testingDefault would turn on spend).
  // The route also checks ai.capabilities.<capability> through the gateway (a backing would OR them).
  {
    id: 'image_outpaint',
    title: 'Extend a picture',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('image_outpaint')],
    requires: ['ai'],
    needs: ['ai_key'],
    uses: ['image_outpaint'],
    testingDefault: false,
    note: 'G-11: widen a picture (POST /ai/images/{outputId}/outpaint): pad, a generated mask for the new area, the edit call and the composite. Needs ai.capabilities.image_outpaint and the image key.',
  },
  // G-11: seeded off (seed 073); the stored switch decides (no testingDefault would turn on spend).
  // The route also checks ai.capabilities.<capability> through the gateway (a backing would OR them).
  {
    id: 'image_enhance',
    title: 'Improve a picture',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('image_enhance')],
    requires: ['ai'],
    needs: ['ai_key'],
    uses: ['image_enhance'],
    testingDefault: false,
    note: 'G-11: enhance (POST /ai/images/{outputId}/enhance). The basic tier is a fixed adjustment with no Tatva AI (labelled Adjusted, no Tatva AI); the ai tier is an edit call. Needs ai.capabilities.image_enhance; the ai tier also needs the image key.',
  },
  // G-11: seeded off (seed 073); the stored switch decides (no testingDefault would turn on spend).
  // The route also checks ai.capabilities.<capability> through the gateway (a backing would OR them).
  {
    id: 'image_upscale',
    title: 'Enlarge a picture',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('image_upscale')],
    requires: ['ai'],
    // The server starts an enlargement only with its capability on and a route that can run here.
    needs: ['ai_key'],
    uses: ['image_upscale'],
    testingDefault: false,
    note: 'G-11: upscale (POST /ai/images/{outputId}/upscale). Only the fixed Lanczos tier runs (labelled Enlarged, no detail added) until an upscale adapter is chosen by a written bake-off. Needs ai.capabilities.image_upscale.',
  },
  // G-12: the Studio tools in the AI workspace. Seeded off (seed 074); on in local and staging.
  {
    id: 'studio_workspace_v2',
    title: 'Studio workspace tools',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('studio_workspace_v2')],
    requires: ['ai_workspace'],
    note: 'G-12: the mask layer (brush, eraser, lasso, box, undo, keyboard), masked Edit and Remove, and the version tools (variations, extend frame, enhance, upscale) under the stage. Each tool also needs its G-11 flag and capability; without the image key the route answers not set up yet. Off in production (seed 074).',
  },
  // G-13: the Creative Canvas on the web. Seeded off (seed 075); on in local and staging.
  {
    id: 'canvas_web',
    title: 'Creative Canvas',
    area: 'Web',
    brief: false,
    built: true,
    backing: [feature('canvas_web')],
    note: 'G-13: /canvas and /canvas/{id} on the web (Konva), the /canvas/documents routes (documents, op batches with field merge, imports), and A4 boards as documents with one frame (J-56, only while on). Not design_canvas (the phone room designer). Off answers 404 FEATURE_OFF. Off in production (seed 075).',
  },
  // G-14: the canvas interior tools. Seeded off (seed 076); on in local and staging.
  {
    id: 'canvas_interior_tools',
    title: 'Canvas interior tools',
    area: 'Web',
    brief: false,
    built: true,
    backing: [feature('canvas_interior_tools')],
    requires: ['canvas_web'],
    note: 'G-14: the canvas import panel sources beyond uploads and project assets (collections, Studio versions, catalogue products and finishes, plans, boards), product cards with match labels and no price, palettes from a picture, arrangement presets and Present mode, and Send to Canvas from Studio. Off answers 404 FEATURE_OFF on the new sources. Off in production (seed 076).',
  },
  // G-15: canvas export, comments and sharing. Seeded off (seed 077); on in local and staging.
  {
    id: 'canvas_export',
    title: 'Canvas export',
    area: 'Web',
    brief: false,
    built: true,
    backing: [feature('canvas_export')],
    requires: ['canvas_web'],
    note: 'G-15: PNG, JPG and PDF of a selection, frames or the whole canvas on the canvas-export queue, keeping Made with Tatva AI marks, match labels and credits; optional project asset. Off answers 404 FEATURE_OFF. Off in production (seed 077).',
  },
  {
    id: 'canvas_comments',
    title: 'Canvas comments',
    area: 'Web',
    brief: false,
    built: true,
    backing: [feature('canvas_comments')],
    requires: ['canvas_web'],
    note: 'G-15: comment threads pinned to an element or a point, replies, mentions of project people, resolve and reopen, read markers. Off answers 404 FEATURE_OFF. Off in production (seed 077).',
  },
  {
    id: 'canvas_sharing',
    title: 'Canvas sharing and versions',
    area: 'Web',
    brief: false,
    built: true,
    backing: [feature('canvas_sharing')],
    requires: ['canvas_web'],
    note: 'G-15: view-only and comment-only links (hashed tokens, expiry, revoke), the shared viewer page, and named versions with restore as a new version. Off answers 404 FEATURE_OFF. Off in production (seed 077).',
  },
  // G-16: live canvas editing. Seeded off (seed 078); on in local; no service is deployed (D-G-06).
  {
    id: 'canvas_realtime',
    title: 'Canvas live editing',
    area: 'Web',
    brief: false,
    built: true,
    backing: [feature('canvas_realtime')],
    requires: ['canvas_web'],
    note: 'G-16: live edits, cursors and selections through the realtime service (Yjs over Hocuspocus), persisted through the canvas write path. D-G-06: built and tested locally; no Railway service exists, so staging answers 503 on the ticket route and the canvas stays on the save path. Off in production (seed 078).',
  },
  // G-17: the canvas on the phone. Seeded off (seed 081); on in local and staging.
  {
    id: 'canvas_phone',
    title: 'Canvas on the phone',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('canvas_phone')],
    requires: ['canvas_web'],
    note: 'G-17: the app opens canvases (and A4 boards that J-56 moved into canvases) in the canvas editor: pan, zoom, select, move, resize, rotate, layers, align, comments, versions, present, offline saving. Off keeps the A4 board editor exactly as before. Off in production (seed 081).',
  },
  // G-21: a web flag (PLAN_INPUT); on in local and staging by the registry default, off in production.
  {
    id: 'plan_input',
    title: 'Plans from drawings',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('plan_input')],
    requires: ['spatial_capture'],
    note: 'G-21: Plan Studio reads a DXF (walls from line pairs, doors and windows from cuts and blocks, room names from words), the drawn lines of a PDF page (page picker), and photos of hand sketches (sketch mode); every element shows a band (Read clearly, Check this, Not sure) and a review list. DWG answers not available yet (D-AE-07). The drawing stays in the browser. Off in production.',
  },
  // G-22: web flags (PLAN_TAPE_MEASURE, PLAN_CEILINGS, PLAN_SAVED_CAMERAS); on in local and staging by
  // the registry default, off in production.
  {
    id: 'plan_tape_measure',
    title: 'Plan wall lengths',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('plan_tape_measure')],
    requires: ['plan_generation'],
    note: 'G-22: the "Wall lengths" switch draws a running dimension along every wall and the overall width and depth of the floor (runningDimensions in @tatva/design), on top of the DS-029 tape measure and room sizes, which already existed. Off in production.',
  },
  {
    id: 'plan_ceilings',
    title: 'Plan ceilings and sun in 3D',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('plan_ceilings')],
    requires: ['plan_generation'],
    note: 'G-22: 3D ceilings per room (optional ceiling_height_mm on PlanRoom; hidden in orbit, shown in walk; a switch changes it), hinged doors standing open at 60 degrees, and the sun at an hour of today for the plan (central India when no city is known, said in words). Off in production.',
  },
  {
    id: 'plan_specification',
    title: 'Plan exact product specification',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('plan_specification')],
    requires: ['plan_generation'],
    note: 'Scenario 2 W3.01: a Specification panel per room surface and element names the exact product (maker, the maker code or SKU, finish, sheen, coats and the code source) instead of a colour name, with a schedule download. A RAL or NCS code is never stored or shown without a source. Off in production.',
  },
  {
    id: 'plan_modules',
    title: 'Plan modular kitchen cabinets',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('plan_modules')],
    requires: ['plan_generation'],
    note: 'Scenario 2 W3.03: cabinet runs on kitchen walls filled with library modules and fillers, checked against windows, doors, furniture and the work aisle, with a cabinet schedule (PDF), parts, hardware and cut list (CSV). No machine code. Off in production.',
  },
  {
    id: 'plan_panels',
    title: 'Plan wall panels',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('plan_panels')],
    requires: ['plan_generation'],
    note: 'Scenario 2 W3.05: feature and TV wall panels (fluted, slatted, shaker, wainscot, stone-look, PU or WPC, acoustic, metal or glass) on a wall face, cut round openings, with a panel schedule, BOQ lines that reduce the wall paint area, and a DXF profile (geometry only). Off in production.',
  },
  {
    id: 'estimate_fill_from_plan',
    title: 'Estimate fill from plan',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('estimate_fill_from_plan')],
    requires: ['plan_generation'],
    note: 'Scenario 2 W3.06: the professional fills a project estimate draft from the linked plan\'s BOQ quantities (room, quantity, unit, a "From plan vN" source per line, the specification code where one exists, and a rate card band when chosen). Needs the project record. Off in production.',
  },
  {
    id: 'plan_saved_cameras',
    title: 'Plan saved 3D views',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('plan_saved_cameras')],
    requires: ['plan_generation'],
    note: 'G-22: "Save this view" in 3D keeps named views with the plan (optional cameras on PlanScene, still plan-2), to go back to or remove; an undoable plan change. Off in production.',
  },
  // G-23: web flags (PLAN_EXPORT_IFC, PLAN_EXPORT_BOQ_XLSX); on in local and staging, off in production.
  {
    id: 'plan_export_ifc',
    title: 'Plan IFC4 export',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('plan_export_ifc')],
    requires: ['plan_generation'],
    note: 'G-23 (D-G-08 decided under 8.1): IFC4 written in the browser from the plan (planIfc in @tatva/design, no runtime dependency): storeys, walls with openings and hosted doors and windows (W1.06: walls are the joined outlines the drawings use, with path connections at corners), stairs as IfcStair, spaces with net floor area, floor slabs, furniture boxes, Pset_TatvaProvenance, the precision sentence in the header. Read back with an IFC reader (version 0.0.79) in the worker tests. Off in production.',
  },
  {
    id: 'plan_export_boq_xlsx',
    title: 'Plan BOQ spreadsheet',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('plan_export_boq_xlsx')],
    requires: ['plan_generation'],
    note: 'G-23: the BOQ as an XLSX workbook (a summary and one sheet per floor; quantities as numbers; no prices), written in the browser by a dependency-free writer; the precision sentence in row 1. Off in production.',
  },
  // G-24: seeded off (seed 088); the stored switch decides everywhere (testingDefault false), so staging
  // testers are not blocked from AI runs until staff give them credits.
  {
    id: 'credits',
    title: 'Credits for Tatva AI runs',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('credits')],
    requires: ['ai'],
    testingDefault: false,
    note: 'G-24 (D-G-10 default): a credit balance per member; Tatva AI runs with a price are refused when the available balance is short (409 INSUFFICIENT_CREDITS) and charged once when they finish with something stored; failed or empty runs are not charged; staff grant and revoke with a reason (super admin, audited). Prices per capability are provisional until live runs. No payments (MVP-D-002): the plans page says payments are not set up yet.',
  },
  // G-26: seeded off (seed 089); on in local and staging by the registry default.
  {
    id: 'admin_job_failures',
    title: 'Failed background jobs in the console',
    area: 'Web',
    brief: false,
    built: true,
    backing: [feature('admin_job_failures')],
    note: 'G-26 (TD-13, TD-14): every worker queue writes its final failures to job_failures (ids only) and Sentry; the console Queues page lists them, and Ops retry or discard with a reason (audited job_failure.retry and job_failure.discard). The list reads with the switch off; retry and discard need it on.',
  },
  // Scenario 2 W2.02: Make a brief from a board. Seeded off (seed 101).
  {
    id: 'board_brief',
    title: 'Board to brief',
    area: 'Web',
    brief: false,
    built: true,
    backing: [feature('board_brief')],
    requires: ['canvas_web'],
    note: 'Scenario 2 W2.02: POST /canvas/documents/{id}/interpret and the brief panel. Runs on the design_brief capability with prompt board-1 (D-S2-2201); every field cites visible board items, sizes are removed, colours and styles are set by code. Off answers AI_DISABLED capability_off. Off in production (seed 100).',
  },
  // AHS-P02.2 contract; AHS-P02.5 part B serves the read and a person's own part edit.
  {
    id: 'part_model',
    title: 'Furniture part model',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('part_model')],
    requires: ['plan_generation'],
    note: "AHS-P02.2 and AHS-P02.5: an optional typed part spec (named parts, frames, cuts, bevels) on a Plan Studio furniture piece, made only by a family generator from params. GET /plans/{id}/parts and POST /plans/{id}/parts/apply (set_part_spec, edit_part_params, set_part_finish, clear_part_spec); 404 while off. AHS-P02.7: POST /plans/{id}/parts/proposals asks Tatva AI for a proposal (also needs ai.capabilities.part_model, seed 120, off everywhere); code builds the parts and nothing is applied. AHS-P03.3: GET /plans/{id}/parts carries each piece's checks, and the web Plan Studio inspector shows a read-only Checks section for a modelled piece (web PART_MODEL). Off in production (seed 117). AHS-P11.1: the same switch carries the piece exports (AHS-P03.5), hardware placement (AHS-P04.5), material links, quantity estimate and draft cut list (AHS-P09.1 to P09.3) and the web 3D editor's part tools; Tatva AI proposals have their own entry, part_model_ai.",
  },
  // AHS-P11.1: the existing `ai.capabilities.part_model` switch (seed 120, false everywhere) gets its
  // registry entry. Kept by its stored switch in local and staging too (a scope and spend gate, as
  // `editor_3d`), so registering it changes no environment's state: without `testingDefault: false`
  // the settings overlay would read it ON in local and staging.
  {
    id: 'part_model_ai',
    title: 'Tatva AI furniture part proposals',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [capability('part_model')],
    requires: ['ai', 'part_model'],
    needs: ['ai_key'],
    testingDefault: false,
    note: 'AHS-P02.7, AHS-P02.8, AHS-P02.6 and AHS-P05.9: POST /plans/{id}/parts/proposals asks Tatva AI to propose a family and params for one piece; code builds the parts, previews and checks them, and nothing changes until the member presses Accept change (one undo step, never a sign-off, D-AHS-13). Repairs at most 2 per turn (ai.limits.part_model.repairs). Off answers 503 AI_DISABLED capability_off; ai.kill_switch, a part_model pause in ai.paused_capabilities or the month envelope refuse a new run. Limit 60 per member per 7 days (seed 120, an estimate). Off everywhere (seed 120) until staff set a real route and switch it on with a reason; spend stays inside the Rs 15,000 monthly Tatva AI envelope (D-AHS-05, 07 and 14 undecided).',
  },
  // P2.5 design parity: new data-sharing words ("Meera will see", "No contact details are shared")
  // that counsel has not read, so the stored switch decides in every environment (seed 141, off).
  {
    id: 'enquiry_project_share',
    title: 'Share a project with an enquiry',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('enquiry_project_share')],
    requires: ['project_spine'],
    testingDefault: false,
    note: 'P2.5 design parity (screens 083 to 087): on the phone enquiry screen a homeowner picks one of their home projects and ticks its brief, boards and plans; the professional sees exactly those (a project_share card and the Shared project screen). Grants reuse the board and plan conversation shares; the brief is a snapshot. POST /conversations with project_share and GET /conversations/{id}/project-shares/{shareId} answer 404 while off. A legal gate: the sharing words wait for counsel, so local and staging keep the stored switch too. Off everywhere (seed 141).',
  },
  // P2.6 design parity: new consent words ("I agree that ... may show these photos and words in
  // their Tatva portfolio") that counsel has not read, so the stored switch decides in every
  // environment (seed 143, off).
  {
    id: 'portfolio_consent',
    title: 'Portfolio permission from a client',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('portfolio_consent')],
    requires: ['project_management'],
    testingDefault: false,
    note: 'P2.6 design parity (screens 092 and 093): a professional asks the homeowner of one of their jobs whether a portfolio project may be shown (POST /professionals/me/portfolio-projects/{id}/consent-requests); the homeowner reads the photos and words and agrees, declines or later withdraws (GET /me/portfolio-consents, GET and POST /me/portfolio-consents/{id}). Withdrawing hides the project; a project with an unanswered, declined or withdrawn request cannot be published. Proof is append-only (portfolio_consent_events). Every route answers 404 while off. A legal gate: the consent words wait for counsel, so local and staging keep the stored switch too. Off everywhere (seed 143).',
  },
  // AHS-P06.1: one switch for every AHS-P06 photo tool screen, setting, prompt fragment and
  // worker check (and AHS-P08.5). A legal gate (D-AHS-06, counsel on member photos leaving India),
  // so the stored switch decides in local and staging too (seed 156, off everywhere).
  {
    id: 'ahs_photo_tools',
    title: 'Tatva AI photo tools',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('ahs_photo_tools')],
    requires: ['ai_workspace'],
    testingDefault: false,
    note: 'AHS-P06.1: the photo tool map (PHOTO_TOOLS in @tatva/ai) and the "What is this room now?" step (WorkspaceSettings.room_state: bare shell, finished empty, furnished, old). While off the API neither stores nor forwards room_state and the web hides the step. Compiler v13 (room_redesign c13, seed 156, inactive) states the room state; with none it sends exactly what c12 sends. Waits on D-AHS-06 (counsel); never on in production before D-SB-07 is reopened. Off everywhere (seed 156).',
  },
  // P2.13 design parity (066): the web shows plan furniture only with its own server switch
  // (PLAN_STUDIO_FURNITURE, a web environment value the phone cannot read), so the phone gets its
  // own stored switch, kept in every environment (seed 145, off) until staff turn it on.
  {
    id: 'plan_app_furniture',
    title: 'Furniture in the phone plan editor',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('plan_app_furniture')],
    requires: ['plan_app_viewer'],
    testingDefault: false,
    note: 'P2.13 design parity (screen 066): the phone plan editor draws the furniture on each floor and lists the pieces of the selected room; "Replace" offers pieces of the same kind (generic pieces, and verified catalogue products while the catalogue is on), with "Fits here" and "Check fit" from the plan engine, and swaps the piece in place (remove_furniture then add_furniture, one undo step) through the same applyPlanCommand path and the one PUT /plans/{id} save. No new route. The web shows furniture only with PLAN_STUDIO_FURNITURE on (SD-28 decided A). Seeded off (seed 145); on in staging and production since its walk.',
  },
  // AHS-P07.1: the render leaves India as the base image of a plan_render edit, so the switch waits
  // for D-AHS-06 (counsel on images abroad) and the stored switch decides everywhere (seed 155, off).
  {
    id: 'plan_picture_from_view',
    title: 'Picture from a 3D view',
    area: 'Tatva AI helpers',
    brief: false,
    built: true,
    backing: [feature('plan_picture_from_view')],
    requires: ['plan_ai', 'ai'],
    needs: ['ai_key'],
    uses: ['plan_render'],
    testingDefault: false,
    note: "AHS-P07.1: in the web 3D view of a plan saved to the account, 'Picture from this view' captures the view at a saved camera and asks Tatva AI for a visual idea made from it (one plan_render run through J-30, the render as the base image of an edit, fixed keep-the-geometry words, no member text). POST /plans/{id}/pictures answers 404 while off. Every output carries checks.source (plan version, spec hashes, camera hash, render sha256, line reference sha256). A gate: D-AHS-06 (counsel on images leaving India) is not recorded, so local and staging keep the stored switch too. Off everywhere (seed 155).",
  },
  // AHS-P08.2 (D-AHS-17): phone plan editing gets its own switch, so staff can turn it off with no
  // store release or app update. A scope gate the founder opens after the phone walk, so the stored
  // switch decides in local and staging too (seed 165, off everywhere). Client-side only: the save
  // route PUT /plans/{id} is shared with the web and keeps its own write-access check.
  {
    id: 'phone_plan_edit',
    title: 'Plan editing on the phone',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('phone_plan_edit')],
    requires: ['plan_app_viewer'],
    testingDefault: false,
    note: "AHS-P08.2 (D-AHS-17): plan editing in the phone app. It covers the plan editor's entry on the project rooms screen and the drawing-issues entry, the /plans/edit/[id] and /plans/drawings/[id] routes (an old deep link goes back to the viewer), and the editor's 3D tab. The phone reads it from GET /app/features at launch and on every return to the foreground; before the first answer, and when the first answer cannot be read, it is off (usePhonePlanEdit). No server gate: PUT /plans/{id} is shared with the web and is a write-access check, not a product switch. Requires the phone plan viewer. Off everywhere (seed 165) until the founder's phone walk; open item O-1 (whether it also gates Add a room) waits for the founder.",
  },
  {
    // AHS-P08.2 (checkpoint 11 C9): the phone gets its own 3D switch, separate from `editor_3d`.
    id: 'phone_3d',
    title: 'Phone 3D plan viewer',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('phone_3d')],
    requires: ['plan_app_viewer'],
    // Kept by its stored switch in local and staging too (a scope gate): the founder's phone walk
    // (AHS-P08.1 numbers) decides D-AHS-08 before anyone sees it.
    testingDefault: false,
    note: "AHS-P08.2 (D-AHS-08, D-AHS-16): the phone plan viewer's 3D tab, the web 3D view of Plan Studio running in a WebView at /studio/plan/phone-3d (PHONE_3D_PATH); the app hands it the plan it already holds, so no sign-in token reaches the page. The WebView is primary; the phone's own drawn 3D view (PlanIso, design parity P4.2) is the fallback on a low-end phone (choose3dStart), a WebGL failure or lost context, a WebView process that ends, a memory warning, a slow first frame, offline or an older app build. Needs the phone plan viewer (plan_app_viewer). The web page answers 404 while off. Off everywhere (seed 153) until the founder's phone walk. Needs a new TestFlight and Play build (app 0.4.0, react-native-webview, D-AHS-20).",
  },
  // P2.18 design parity (076, 077): the phone review screen reads and writes plan comment threads
  // and records project approvals, not the plan scene, so it is not behind phone_plan_edit; it has
  // its own stored switch so staff can hide it with no store release (seed 146, off everywhere).
  {
    id: 'plan_app_review',
    title: 'Plan review on the phone',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('plan_app_review')],
    requires: ['plan_app_viewer'],
    testingDefault: false,
    note: 'P2.18 design parity (screens 076, 077): "Review and comment" in the phone plan viewer opens /plans/review/[id]: the current version with numbered pin comments (the existing plan comment threads, point and plan anchors), reply, resolve and reopen, and for the project owner or professional Approve or Ask for changes through the existing project approvals (design-approve-v1 wording, only while project_spine is on). No new route or table. Off everywhere (seed 146) until staff switch it on; an old deep link shows Not available.',
  },
  // BF-141 / DS-055 (seed 050): `features.plan_site_visit` already gated the professional's site
  // visit on the API; P2.10 design parity puts it in the registry so the phone can hide site
  // capture behind the same switch. A legal gate: off until counsel reads the wording, so local
  // and staging keep the stored switch too.
  {
    id: 'plan_site_visit',
    title: 'Site visits and site capture',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('plan_site_visit')],
    testingDefault: false,
    note: "BF-141 / DS-055 site visits (a plan's reviewing professional measures walls on site; only the visit submit writes site_verified lengths) and P2.10 design parity site capture (screens 106 to 111: each plan room's photos, measured sizes with their method and on-site confirmation, and a note, in site_capture_measurements, site_capture_photos and site_capture_notes). Capture never changes the plan. Every /site-visits and /plans/{id}/site-capture route answers 404 while off. A legal gate: the wording waits for counsel, so local and staging keep the stored switch too. Off everywhere (seed 050).",
  },
  {
    id: 'smc_canvas_edit',
    title: 'Crop, flip and paste on the canvas',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('smc_canvas_edit')],
    requires: ['canvas_web'],
    testingDefault: false,
    note: 'SMC-04 (TATVA-DOCS/50): crop, flip and opacity on canvas items, a suggested crop worked out by code and applied only on a tap, and paste between canvases with every picture checked again by the server. The phone also needs canvas_phone. Off: the paste and focus routes answer 404, no control shows and no focus box is worked out; values already stored are still drawn. Seeded off (seed 193); on in staging and production since its walk.',
  },
  // SMC-01: sections in a board, and what else on Tatva shares the board's styles and rooms.
  {
    id: 'smc_board_sections',
    title: 'Sections in a board',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('smc_board_sections')],
    requires: ['collections'],
    testingDefault: false,
    note: 'SMC-01 (TATVA-DOCS/50): named sections, one per room on a tap, search inside one board, the collage and board PDF sources grouped by section. Off: the section, move, search and facet routes answer 404 and the PDF is as before; sections already made are kept. Seeded off (seed 194); on in staging and production since its walk.',
  },
  {
    id: 'smc_board_discovery',
    title: 'Ideas and professionals for a board',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('smc_board_discovery')],
    requires: ['smc_board_sections'],
    testingDefault: false,
    note: "SMC-01 (TATVA-DOCS/50): ideas, Studio designs and verified professionals that share the board's styles or rooms, worked out by code from the board's own items and never from what a person saved or viewed (OD-07). Off: both routes answer 404. Off everywhere (seed 194) until the founder walk.",
  },
  {
    id: 'smc_templates',
    title: 'Board templates and page sizes',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('smc_templates')],
    requires: ['canvas_web'],
    testingDefault: false,
    note: 'SMC-02 (TATVA-DOCS/50): published templates by category, style and room or closest to a board, an independent copy of one in a home project, named page sizes for a frame, and a board poured into the empty places, all by code. Off: every template and fill route answers 404 and a canvas keeps no page size or slot. The staff routes stay open so a first set can be prepared. Seeded off (seed 220); on in staging and production since its walk.',
  },
  {
    id: 'smc_phone_boards',
    title: 'Boards and canvases on the phone',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('smc_phone_boards')],
    requires: ['canvas_phone'],
    testingDefault: false,
    note: 'SMC-06 (TATVA-DOCS/50): on the phone canvas, "Plan this" from an approved brief, the template gallery with "Fill from board" (that part also needs smc_templates), and a question before unsaved changes from earlier go back. Phone only; the server routes are the web\'s own. Off: the phone canvas is as it was. Off everywhere (seed 221) until the founder walk.',
  },
  {
    id: 'smc_canvas_polish',
    title: 'Creative Canvas polish',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('smc_canvas_polish')],
    requires: ['canvas_web'],
    testingDefault: false,
    note: 'SMC-15 (TATVA-DOCS/50): chrome only, no new tool. Web: named tools, the save state beside the title, Layers, Comments and Versions as one panel that also opens on a narrow window, a first step on an empty canvas, a skeleton while it loads, and the share dialog says when other people see a change. Phone (also needs canvas_phone): named tools, larger targets and the save state under the title. Off: both editors are as they were. Off everywhere (seed 224) until the founder walk.',
  },
  {
    id: 'smc_journey',
    title: 'Home journey',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('smc_journey')],
    requires: ['project_spine'],
    testingDefault: false,
    note: 'SMC-26 (TATVA-DOCS/50): five steps (Discover, Create, Design, Specify and estimate, Execute) on a home project, each with how many records it holds and a link to them, counted by the server. No percentage, no stage and no price. Off: the progress route answers 404 and the project pages are as they were. Off everywhere (seed 225) until the founder walk.',
  },
  // SMC-17: the shared design layer (labels, price and band chips, suggestion card, state blocks,
  // skeletons, motion). Inert until a screen uses it; a screen uses it when its own flag is on AND
  // this one is on.
  {
    id: 'smc_design_layer',
    title: 'Studio and community design layer',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('smc_design_layer')],
    testingDefault: false,
    note: 'SMC-17 (TATVA-DOCS/50): the shared components the Studio, moodboard and community screens use (label chips in words, verified price chip, estimate band chip, Tatva AI suggestion card, state blocks, skeletons, named motions with reduced motion). No route, table or API of its own; a screen switches to the layer only when its own flag and this flag are both on. Seeded off (seed 168); on in staging and production since its walk.',
  },
  // SMC-16 Revision V4: the navigation V3 shell (TATVA-DOCS/50 doc 19 section 3a). With it off, the
  // web header, member rail and phone tab bars are exactly today's.
  {
    id: 'smc_nav_v3',
    title: 'Navigation with Community and Create',
    area: 'Web',
    brief: false,
    built: true,
    backing: [feature('smc_nav_v3')],
    testingDefault: false,
    note: 'SMC-16 (TATVA-DOCS/50, doc 19 section 3a): the regrouped navigation. Web header Ideas, Studio, Plan, Products, Community with a Create menu for members and Help as a "?" icon; a public /community page (verified professionals and their projects from live data); member rail Home, Projects, Ideas, Community, Products, Plans, Library. Phone tab bars per role with a centre Create sheet and a Community tab follow in their own change. Seeded off (seed 190); on in staging and production since its walk.',
  },
  {
    id: 'smc_board_check',
    title: 'Check this board',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('smc_board_check')],
    requires: ['canvas_web'],
    testingDefault: false,
    note: 'SMC-09 (TATVA-DOCS/50): a panel on the web canvas and a sheet on the phone canvas that list named findings from code (colours, duplicate pictures, room essentials, credits, labels, catalogue). It reads the canvas and never changes it. The phone also needs canvas_phone. Off: POST /canvas/documents/{id}/check answers 404 and no control shows. Seeded off (seed 192); on in staging and production since its walk.',
  },
  {
    id: 'smc_accessibility_settings',
    title: 'Accessibility settings',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('smc_accessibility_settings')],
    testingDefault: false,
    note: "SMC-29 (TATVA-DOCS/50, S-26): a member's own text size, motion, contrast and vibration choices, one record per account. The web account page has the screen and the phone app applies the choices; the phone screen is built but not linked until its route lands. Off: the screens hide, `GET` and `PUT /me/accessibility-preferences` answer 404, the device's own settings apply and saved choices are kept. Seeded off (seed 195); on in staging and production since its walk.",
  },
  {
    id: 'room_visualise',
    title: 'See the room for real',
    area: 'Tatva AI helpers',
    brief: false,
    built: true,
    backing: [feature('room_visualise')],
    requires: ['ai', 'design_canvas'],
    needs: ['ai_key'],
    uses: ['plan_render', 'design_spec', 'room_check', 'design_assistant'],
    testingDefault: false,
    note: 'Room to real: a Tatva AI visual idea made from the exact drawing of a room designed in Tatva (one plan_render run through J-30: code draws the stored room, Claude chooses finishes from closed lists, the image model makes the drawing look real, code and Claude check it against the room, one correction at most), and changes to the room in words. The room stays the source of sizes; a picture is never called exact. The drawing leaves India as the base image, so it stays a stored switch everywhere. Off: the three routes under /design/projects/{id} answer 404 and no control shows. Off everywhere (seed 210) until switched on in staging.',
  },
  // DQ-2 (Decorics parity run): the schema and pricing engine exist; routes and screens follow.
  {
    id: 'quotation_studio',
    title: 'Quotation studio',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('quotation_studio')],
    requires: ['project_management'],
    testingDefault: false,
    note: 'DQ-1 and DQ-2: a professional quotation on the project estimate: own rate library (project type, room, item), area, unit and lump-sum lines, line and document discounts, per-line GST with CGST + SGST or IGST by place of supply, design-fee alternatives, percentage milestones, financial-year numbers, expiring share links (a link never accepts). Server routes built (INT-04, without the PDF); screens are INT-05. Seeded off (seed 142); on in staging and production since its walk.',
  },
  // SMC-07 A and B.
  {
    id: 'smc_search_suggest',
    title: 'Search suggestions and the city filter',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('smc_search_suggest')],
    requires: ['inspiration_feed'],
    testingDefault: false,
    note: 'SMC-07 (TATVA-DOCS/50): suggestions under the search box on the website (the existing word-list route, nothing typed is stored) and a city filter for Ideas on the website and the phone. While off, GET /taxonomy/cities answers an empty list, a city filter is refused and GET /locations refuses any city but Gurugram. The city group hides itself below two cities with Ideas. The letters being typed travel in the address of /studio/search/suggest: our own log leaves them out, and before this is switched on someone must check that the log of the service in front of it does too. Seeded off (seed 222); on in staging and production since its walk.',
  },
  // SMC-07 C.
  {
    id: 'smc_provenance_labels',
    title: 'Labels on pictures made with other tools',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('smc_provenance_labels')],
    requires: ['inspiration_feed'],
    testingDefault: false,
    note: 'SMC-07 (TATVA-DOCS/50): when a picture file says AI was used, its own page, the canvas and the staff image list say "Made with AI by another tool". The upload worker records what the file said whether this is on or off; nothing is checked or verified, and pictures uploaded before migration 0211 have no record. Off everywhere (seed 226). Production waits for counsel to agree the words (OD-15).',
  },
  // SMC-10.
  {
    id: 'smc_nl_search',
    title: 'Search by sentence',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('smc_nl_search')],
    requires: ['inspiration_feed'],
    testingDefault: false,
    note: 'SMC-10 (TATVA-DOCS/50): "Describe it" in Ideas and Studio search. POST /search/parse turns a sentence into filters the person can remove before anything is searched; it answers 404 while off, and POST /ideas/search refuses the budget, colour and material filters and a search without words. Works from the word lists alone. Tatva AI reads the words left over only for a signed-in member who agreed to Tatva AI, while ai.capabilities.search_parse is on (its own switch on the Tatva AI page, seed 223, off everywhere; needs D-EC-03). The sentence is never stored. An amount of money never becomes a budget band. Off everywhere (seed 223).',
  },
  // HZ-01 (TATVA-MVP-EXPERIENCE).
  {
    id: 'mvx_pro_registration_v2',
    title: 'Professional registration v2',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_pro_registration_v2')],
    testingDefault: false,
    note: 'HZ-01: registration steps for service areas by locality or pincode with a travel limit and remote consultation, budget bands, working languages and up to five styles (GET /professionals/me/registration, PUT /professionals/me/areas, PUT /professionals/me/preferences; 404 while off). Everything is self-declared and owner-only. GET /professionals/me and profile_missing_items are unchanged, so installed apps read the same answers. Seeded off (seed 227); on in staging and production since the phone walk.',
  },
  {
    id: 'mvx_pro_registration_web',
    title: 'Professional registration on the web',
    area: 'Web',
    brief: false,
    built: true,
    backing: [feature('mvx_pro_registration_web')],
    requires: ['mvx_pro_registration_v2'],
    testingDefault: false,
    note: 'HZ-01: the web registration route /professionals/register (PR 263), six saving screens over the registration v2 API; needs web sign-in and registration v2. Seeded off (seed 227); on in staging and production since its walk.',
  },
  {
    id: 'mvx_ai_allowance',
    title: 'Tatva AI allowance counter',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('mvx_ai_allowance')],
    testingDefault: false,
    note: 'AI-10: the counter "X of N designs left" with its reset date (GET /ai/allowance), the cost line before Go, the usual time and Cancel while a design is made, a plain line for each kind of failure, and the page of recent runs with what each used or gave back (GET /ai/usage, 404 while off), on the phone and the web. Display only: the limits in ai.limits and the per-picture ceiling ai.run_ceiling_paise are enforced by the server whether this is on or off. Seeded off (seed 228); on in staging and production since the phone walk.',
  },
  {
    id: 'mvx_ai_looks',
    title: 'Tatva AI looks and room presets',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('mvx_ai_looks')],
    requires: ['ai_workspace'],
    testingDefault: false,
    note: 'AI-03: choosing a room fills its preset (colour mood, furnishing, Vastu, a first style; never loosens Strict) and says so; a pooja room says the mandir and idols stay as they are; tested looks first, the rest marked Early (GET /workspace/presets). The looks gallery (/ai/looks in the app, /studio/ai/looks on the web) and the detail sheet work with no connection. While on, the picture editor refuses a mask over a religious item it can see, and a pooja room keeps its mandir, idols and sacred symbols. Seeded off (seed 229); on in staging and production since the phone walk.',
  },
  {
    id: 'mvx_plan_scale_gate',
    title: 'Plan scale only from a typed length',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('mvx_plan_scale_gate')],
    requires: ['spatial_capture'],
    testingDefault: false,
    note: 'PS-02: a plan counts as scaled only when every image underlay was calibrated from a typed length (scaleKnown); GET and PUT /plans/{id}/spatial-capture answer the derived scaleSet and ignore a ticked box (installed apps still get 200). Off: the stored answer decides, as before. Off everywhere (seed 230) until the editor part and its phone walk pass.',
  },
  {
    id: 'mvx_pro_completeness',
    title: 'Profile completeness checklist',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_pro_completeness')],
    requires: ['mvx_pro_registration_v2'],
    testingDefault: false,
    note: 'HZ-02: GET /professionals/me/completeness lists what the profile still needs before the directory lists it (headline, bio, service area, budget band, language, a cover or logo, one published project with 3 photos), each with a reason and where to fix it, and whether it would be visible (verified and complete). Worked out on the fly: profile_missing_items and the directory are unchanged. Seeded off (seed 231); on in staging and production since its walk.',
  },
  {
    id: 'mvx_pro_claims',
    title: 'Professional claims with evidence states',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_pro_claims')],
    requires: ['mvx_pro_registration_v2'],
    testingDefault: false,
    note: 'HZ-03: a professional declares or submits claims (COA registration, GSTIN, qualification, years of experience, award) with evidence (GET and PUT /professionals/me/claims); staff decide each one in the console (POST /admin/verifications/{id}/claims/{claimId}/decision: verified, needs more, rejected with a reason). Verified only by staff (the worker cannot write the table; a verified row names the staff member). A changed verified value goes back to submitted. Off everywhere (seed 232) until the console and phone walks pass; D-MVX-04 (mandatory claims) not decided.',
  },
  {
    id: 'mvx_plan_approval_gate',
    title: 'Plan approval gate',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('mvx_plan_approval_gate')],
    requires: [],
    testingDefault: false,
    note: 'PS-05: a plan version with an error finding (recomputed on the server, never the stored count) cannot be sent for review or to a professional, marked professionally reviewed (a no or minor concerns review), issued for construction, approved (version or drawings) or given execution approval; the call answers 409 PLAN_APPROVAL_NOT_READY with reason plan_has_errors, the first blockers and the member words, and writes plan.transition_refused (rule ids only). Saving, withdrawing, declining and concerns reviews are never gated. No legal gate. Seeded off (seed 256); on in staging and production since its walk.',
  },
  {
    id: 'mvx_profile_v2',
    title: 'Professional profile page v2',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_profile_v2')],
    requires: ['mvx_pro_registration_v2'],
    testingDefault: false,
    note: 'HZ-07: GET /professionals/{slug}/page adds the self-declared registration facts (budget bands, languages, styles, pincodes, travel limit, remote consultation) to the public profile, on its own route so the strict profile is unchanged for installed apps; the phone and web draw one ordered page from it plus the profile, extras, HZ-03 claims and HZ-05 reviews routes (each section hidden when its route answers 404). 404 while off, so both surfaces fall back to the old page. No legal gate of its own: reviews keep the mvx_reviews gate and claims the mvx_pro_claims switch. Seeded off (seed 260); on in staging and production since its walk.',
  },
  {
    id: 'mvx_search_v2',
    title: 'One search box with a scope',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('mvx_search_v2')],
    requires: ['smc_nl_search'],
    testingDefault: false,
    note: "PT-06: POST /search/parse takes an optional scope (ideas, professionals, boards) and then also answers scope_chips in that scope's vocabulary (for professionals the HZ-06 keys trade, budget_band, language, city, style; a budget band keeps the words it came from, Hindi amount phrases included) and scope_not_used. Code over word lists only; Tatva AI never adds these; the sentence is never stored or logged. Also shows the scope switch, grouped suggestions and looser searches with their counts on the phone and the website, and opens POST /boards/search, /ideas/search/counts and /studio/find/counts. No legal gate. Off everywhere (seed 252) until the phone search screen and its walk pass.",
  },
  {
    id: 'mvx_taste_onboarding',
    title: 'Taste step and Your taste',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('mvx_taste_onboarding')],
    testingDefault: false,
    note: 'PT-01: a first-run step where a member picks 3 to 8 rooms and styles (or trades, as a professional), a city and a budget feel, and a Your taste screen to see, change or reset them (GET, PUT and DELETE /studio/preferences/taste). Picks are user_interests rows (source chosen); the rest is member_discovery_prefs (0216). Private to the member, never shown to others, never used to train anything; reset is a hard delete. No legal gate: explicit choices only (implicit signals wait on OD-07). Seeded off (seed 250); on in staging and production since its walk.',
  },
  {
    id: 'mvx_feed_personalise',
    title: 'Personalised Ideas order with Why and See fewer',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('mvx_feed_personalise')],
    requires: ['mvx_taste_onboarding'],
    testingDefault: false,
    note: 'PT-02: for a signed-in member with picks (PT-01), the plain Canvas feed is ordered by deterministic rules over explicit choices only (room 3, style 2, city 1; follows inert until PT-09), with every 5th tile from outside the picks; a filtered feed, guests and members with no picks keep the published order. GET /canvas/feed/why/{ideaId} gives at most two reasons and the rule; POST and DELETE /ideas/{id}/see-fewer record or undo a See fewer (a style or room the member sees fewer of is left out of the feed; every answer hides the tile). No legal gate: saves, views and dwell time are never read (OD-07, counsel, stays open). Seeded off (seed 251); on in staging and production since its walk.',
  },
  {
    id: 'mvx_reviews',
    title: 'Reviews from a real job',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_reviews')],
    testingDefault: false,
    note: 'HZ-05: only the homeowner of a handed-over or closed job writes a review, one per job (POST /projects/{id}/review; GET for the job state); the professional sends a one-time link (POST /projects/{id}/review-request, 30 days, hashed, single use; GET /review-requests/{token}), replies once and disputes (POST /reviews/{id}/reply and /dispute; private data or abuse holds it at once); the author edits for 30 days with every version kept (PATCH /reviews/{id}); public GET /professionals/{slug}/reviews with numbers computed from stored reviews and no average below 3 reviews ("New on Tatva", an estimate to confirm); staff decide (GET /admin/reviews, POST /admin/reviews/{id}/decision). A legal gate: the review wording and the dispute policy wait for counsel, so it stays off for customers in production. Off everywhere (seed 239).',
  },
  {
    id: 'mvx_shortlist',
    title: 'Shortlist and compare professionals',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_shortlist')],
    requires: ['project_spine'],
    testingDefault: false,
    note: 'HZ-08: a project keeps up to 10 professionals on a shortlist with a private note for project members (GET /home-projects/{id}/shortlist, PUT and DELETE .../{professionalId}), and compares 2 or 3 side by side on stored facts only (GET .../shortlist/compare?ids=): trade, areas, budget bands, languages, experience, reply time, what Tatva staff checked, published projects, the note. No score and no winner. The professional is never told who shortlisted them; nothing here is returned to a professional. Seeded off (seed 360); on in staging and production since the phone walk. No legal gate.',
  },
  {
    id: 'mvx_portfolio_import',
    title: 'Portfolio import from a Tatva job',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_portfolio_import')],
    testingDefault: false,
    note: 'HZ-04: a professional imports a handed-over or closed job as a draft portfolio project (GET /professionals/me/importable-jobs, GET .../{jobId}/photos, POST /professionals/me/portfolio-projects/import); only camera photos of the job with no sign of AI are offered, and each chosen photo is copied into a new portfolio file that goes through the usual checks. Job facts on any project: area in sq ft, budget band (HZ-01 codes), scope tags (GET and PATCH .../{id}/job-facts); public "Done on Tatva" proof (GET /portfolio-projects/{id}/proof). An imported project is published only with a granted, current consent from that job\'s homeowner, whatever this switch says; a database trigger (0310) backs it. Asking for consent is portfolio_consent, which has a legal gate (counsel wording): while it is off, an imported draft cannot be published. This switch has no legal gate of its own. Off everywhere (seed 400) until the phone walk passes.',
  },
  {
    id: 'mvx_idea_source_labels',
    title: 'Source labels on ideas',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('mvx_idea_source_labels')],
    requires: ['inspiration_feed'],
    testingDefault: false,
    note: 'PT-03: every idea tile and detail says where its picture came from (Real project, Licensed photograph, Made with Tatva AI, the SMC-07 other-tool words, Edited with AI, Source not stated), worked out by ideaSourceLabel from stored provenance only, with the project area in the caption; the related rail says when it widened past the same room. Only for clients listing idea_source. No legal gate of its own: the other-tool words still need smc_provenance_labels (counsel wording OD-15). Seeded off (seed 240); on in staging and production since the phone walk.',
  },
  {
    id: 'mvx_save_v2',
    title: 'Save into the room section',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('mvx_save_v2')],
    requires: ['smc_board_sections'],
    testingDefault: false,
    note: "PT-04: the save sheet proposes the section for the idea's room on the chosen board (GET /boards/{id}/sections/suggest) and, when kept ticked, files the saved item there on close, making the room section first if the board has none (POST /boards/{id}/sections/file-item). The likes chips and note are the existing ones. Board detail (SCR-15) then groups items under section headers with counts and shows the liked aspects on each item. Web (FR-8): 'Save to a board' on /ideas/{id} with the same fields, behind web sign-in. Off: both routes 404, the sheet and board are as before and the web has no save. Needs smc_board_sections. No legal gate. Seeded off (seed 241); on in staging and production since the phone walk.",
  },
  {
    id: 'mvx_board_collab',
    title: 'Collaborative boards',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('mvx_board_collab')],
    requires: ['collections'],
    testingDefault: false,
    note: 'PT-05: the owner invites family by phone number and a chosen professional by id as viewer, commenter or editor (board_members, migration 0220); invited members accept, may leave, and see the board, its members and its activity (GET /boards/{id}/as-member, /members, /activity; /boards/invitations, /boards/shared-with-me). Collaborators never invite; at most 8 people; a stranger reads 404, a lower role 403; an invitation never says whether a number has an account. Part 2: editors add and remove their own items (POST /boards/{id}/member-items, Added by), 7-day view-only invite links (migration 0228), privacy in words with public refused until PT-08 (migration 0227), the invitations screen and Add your designer on the phone. Part 3: an invitation pushes NTF-65 to every ready Android and iPhone device (fixed text, no names), the contents screen of a shared board with Recent and People, Added by, editor notes and Leave, and the privacy control on the Share screen. Off: owner-only, member rows kept. No legal gate. Seeded off (seed 242); on in staging and, since 25 Dec 2026, in production after the phone walk.',
  },
  {
    id: 'mvx_board_link_view',
    title: 'A shared board opens on the web',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('mvx_board_link_view')],
    requires: ['mvx_board_collab'],
    testingDefault: false,
    note: 'PT-05 FR-6 (D-EC-15, "Anyone with the link"): the 7-day view-only link shows the board on the web without signing in (GET /shared/board/{token}): its name, public pictures with their labels and credits, notes and colours. Never the owner\'s name, notes about single items, private Tatva AI pictures or comments. Stopped, expired or held boards read 404; never indexed. [COUNSEL GATE] stays off in production until the wording OD-12 asks for is approved. Off: the link page only offers to open the app. Seeded off (seed 538).',
  },
  {
    id: 'mvx_plan_upload_in_project',
    title: 'Upload a plan into a home project',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('mvx_plan_upload_in_project')],
    requires: ['plan_input'],
    testingDefault: false,
    note: 'PS-06: an uploaded plan (PNG, JPEG, PDF, DXF) is saved into the member\'s chosen home project or a new one; POST /plans takes an optional source "upload" (version 1 is an import); the web shows "Not scaled yet" until a typed length and lists the project\'s plans with an upload entry; the phone viewer shows a project chip, versions and "Open on a computer". No legal gate. Off everywhere (seed 233) until the web and phone walks pass.',
  },
  {
    id: 'mvx_moodboard_entry',
    title: 'One Moodboard entry',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('mvx_moodboard_entry')],
    requires: ['canvas_web'],
    testingDefault: false,
    note: "MB-01: one Moodboard list and start sheet on phone and web. GET /canvas/documents?include=boards adds board_stubs (old boards not yet moodboards; the plain list is unchanged), POST /canvas/documents/from-board turns the caller's board into its board_a4 moodboard once (idempotent; the board is only read) and names what could not be carried over. A member with no home project names one in the start sheet. An old link to a board's page says it is now a moodboard and opens it. Off: the separate Boards and Canvas entries as before; converted moodboards stay editable. No legal gate. Seeded off (seed 271); on in staging and production since the phone walk.",
  },
  {
    id: 'mvx_ai_results',
    title: 'Tatva AI results: looks and the refine line',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('mvx_ai_results')],
    requires: ['ai_workspace'],
    testingDefault: false,
    note: 'AI-08, phone and web: the pictures of a run are named Look A, Look B, Look C (with the concept name when it has one), and a Refine with Tatva AI line sits under the picture where the chat is on (the same chat, consent, limits and turn route). With redesign_variations also on, Another look asks POST /workspace/projects/{id}/variations for two more takes on the version shown, and the server ties that run to the design project (room_redesigns) so its pictures join the strip; off, the route behaves as before. The version list pins kept looks and says what each picture was made from; the idea start says how many days an unkept picture stays (GET /ai/status retention_days, only for an app that names ai_results). Paid like any room redesign (the existing allowance and ceiling apply). No legal gate. Off everywhere (seed 238) until the phone walk passes.',
  },
  {
    id: 'mvx_ai_designer_entry',
    title: 'Redesign my room, the guided Tatva AI flow',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('mvx_ai_designer_entry')],
    requires: ['ai_workspace'],
    testingDefault: false,
    note: 'AI-01: one door "Redesign my room" (Tatva AI hub, Home, the old room photo and new redesign routes) into five steps on the phone and the web (/studio/ai/designer): photo, room, job, look, go, with a draft kept on the device for 24 hours ("Resume your redesign"). Signed out the steps work with a sample room and send nothing; making the picture needs sign-in. An idea can start one with its look (its picture is never sent to a provider). While on, a member can start at most 20 designs in 24 hours. Entry and order only: generation, consent, limits and the per-picture ceiling are the existing ai_workspace path and are enforced by the server whether this is on or off. No legal gate (the consent sheet and its wording are unchanged). Off everywhere (seed 236) until the phone walk passes.',
  },
  {
    id: 'mvx_pro_gate',
    title: 'Directory lists only complete profiles',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_pro_gate')],
    testingDefault: false,
    note: 'HZ-02 part 3: while on, GET /professionals, search, the counts, the home rail and a profile page (404) list only professionals who are verified and meet the published profile minimum (the same rule as the completeness checklist). Existing conversations, enquiries and project teams are unaffected. No legal gate. Hides live profiles: stays off in production until the count of listed profiles it would hide is reported to the founder (HZ-02 section 12; count query in EVIDENCE/HZ-02/hidden-count.sql). Seeded off (seed 245); on in staging and production since its walk.',
  },
  {
    id: 'mvx_publish_v2',
    title: 'Publishing with rights',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('mvx_publish_v2')],
    requires: ['collections'],
    testingDefault: false,
    note: "PT-08 (the master switch): publishing is an explicit act per item with a stored rights statement, a content hash and an append-only event list (publications, publication_items, publication_events, migration 0260); the public page GET /publications/{id}/public and the web page /p/{id} answer one 404 for anything private, held, withdrawn or off. Member boards publish only with mvx_member_publish too. Professional publishing keeps today's behaviour. LEGAL GATE: member publishing needs counsel to record the takedown clocks (CQ-05) and the moderation duty staffed (CQ-07), and counsel to confirm the statement wording (PROPOSED). Keep off in production until then. Off everywhere (seed 340).",
  },
  {
    id: 'mvx_member_publish',
    title: 'Members publish boards and Tatva AI pictures',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('mvx_member_publish')],
    requires: ['mvx_publish_v2'],
    testingDefault: false,
    note: "PT-08: a member publishes a board by ticking items (none ticked by default; at least 3, at most 50), confirming the rights statement and choosing a display name; a board publishes notes, colours and labels only (photos, other professionals' ideas and products are refused item by item). One of the member's own Tatva AI pictures, once its check has passed, is published by itself (migration 0407): it always carries its label, shows on its own page and in the 'Made with Tatva AI' collection only (GET /publications/concepts), and never in the Ideas feed. Withdrawing hides the page within 60 seconds and keeps the proof; at most 10 publishes a day. LEGAL GATE: never on in production until counsel records the takedown clocks (CQ-05), the moderation duty is staffed (CQ-07) and the statement is confirmed; the tracker marks it. Search engines never list member pages (noindex). Off everywhere (seed 341).",
  },
  {
    id: 'mvx_moodboard_assist',
    title: 'Suggest with Tatva AI on a moodboard',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('mvx_moodboard_assist')],
    requires: ['moodboard', 'canvas_web'],
    testingDefault: false,
    note: "MB-08: POST /canvas/documents/{id}/assist starts one run of the existing moodboard capability (colours, material and furniture words only, from a short brief and up to 12 of the person's saves); GET returns the direction (name and why written by code, up to 6 of their saves nearest the palette, up to 4 catalogue products, no price) and POST .../apply lays it out in one change. Owner of the moodboard only; the usage limits, consent and refund are the gateway's. A live run spends model money (about Rs 1.34 a request, an estimate), so this stays OFF everywhere until the founder approves the spend (D-EC-03, D-MVX-01); the fake adapter covers tests. Off everywhere (seed 323).",
  },
  {
    id: 'mvx_moodboard_share',
    title: 'Moodboard export footer and item list',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('mvx_moodboard_share')],
    requires: ['canvas_export'],
    testingDefault: false,
    note: 'MB-09: a PDF export may carry a footer band under the content (moodboard title, date as DD MMM YYYY, "Made on Tatva", and "Tatva AI concept, not measured" when the moodboard holds a Tatva AI item) and a last page "What is on this moodboard" listing the products with maker, material, colour and the size chip, never a price. Two optional request fields (footer, item_list) on POST /canvas/documents/{id}/exports; ignored while off. PNG and JPG footers, the 4:3 and 9:16 sizes, the phone Share sheet and present mode are later parts. No legal gate. Seeded off (seed 322); on in staging and production since its walk.',
  },
  {
    id: 'mvx_moodboard_products',
    title: 'Real products inside a moodboard',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('mvx_moodboard_products')],
    requires: ['canvas_web'],
    testingDefault: false,
    note: 'MB-06: GET /canvas/documents/{id}/products lists every product on a moodboard against the catalogue (maker, materials, colours, size variants, a status of active, retired or removed) with the words "Sample size, not confirmed by the maker" or "Size confirmed by the maker" by the size provenance, and the fixed note "Price not shown on Tatva yet"; no price is ever sent. POST /canvas/documents/{id}/elements/{elementId}/variant picks another size variant of the product as one undoable change. A retired product keeps its picture. Nothing is ordered. No legal gate. Seeded off (seed 320); on in staging and production since the phone walk.',
  },
  {
    id: 'mvx_moodboard_notes',
    title: 'Notes for the professional from a moodboard',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('mvx_moodboard_notes')],
    requires: ['canvas_comments'],
    testingDefault: false,
    note: 'MB-07: GET /canvas/documents/{id}/notes-summary lists the sticky notes and the open comment threads of a moodboard as one line each (item name, then the text), top to bottom then left to right, written by code from what people typed, never by Tatva AI; a reader of the moodboard may ask; nothing is written. Used later as the enquiry body draft. On the phone and the web: a note of up to 140 letters with a line to an item, made and undone as one step; on the phone also comment pins, their panel with unread and resolved, and who can open the moodboard (GET /canvas/documents/{id}/access), where the owner changes or removes a person with five seconds to take it back, makes a family link of up to 30 days, or asks a professional from the shortlist of the project to this one moodboard (POST /canvas/documents/{id}/invites, 10 a day; a notice inside Tatva, no SMS or email). A professional asked this way sees no other moodboard, project fact or hidden layer. No legal gate. Seeded off (seed 321); on in staging and production since the phone walk.',
  },
  {
    id: 'mvx_visual_search',
    title: 'Find this look (search by photo)',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('mvx_visual_search')],
    testingDefault: false,
    note: 'PT-07: POST /ideas/visual-search takes one photo (JPEG, PNG or WebP, at most 1 MiB after the phone downsizes it) and an optional crop, reads it in memory only, and answers look-alike ideas by rank. Signed-in members only, 6 a minute and 40 a day. LEGAL AND DECISION GATES: no image model is wired until the founder records D-VD-02 (model and weights licence), no image is indexed until counsel records D-SMC-11 (Tatva AI reading portfolio or licensed library photos), and pgvector is not enabled (production unverified). Until then every environment answers 503 index_not_ready even with the switch on. Only library pictures licensed for Tatva AI features can ever be indexed or returned (view visual_search_eligible, 0481), never the portfolio of a professional. With the switch on only our own accounts (analytics.internal_user_ids) can use it; members see nothing until the switch row also says members: true (FR-9). The index is filled by hand only. Never on in production before those are recorded; the tracker marks it. Off everywhere (seed 375).',
  },
  {
    id: 'mvx_moderation_v2',
    title: 'Moderation v2 (privacy reports)',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_moderation_v2')],
    testingDefault: false,
    note: 'PT-10 part 1: POST /reports accepts the reason privacy ("Shows my home or my details", migration 0284), which holds a holdable item (message, portfolio project or photo, plan comment) for staff review at once instead of waiting for the distinct-reporter threshold; a person, board, Tatva AI output, library design or job only has its reports raised to high. While off the API refuses privacy with 400 and reporting is unchanged. Appeals and the unified console queue build on this switch; the public notice form has its own switch, mvx_rights_notice. Seeded off (seed 377); on in staging and production since the phone walk.',
  },
  {
    id: 'mvx_rights_notice',
    title: 'Rights notices from the public',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_rights_notice')],
    testingDefault: false,
    note: 'PT-10 part 2: the public page /rights/notice and POST /public/rights-notices (no sign-in, 5 an hour per IP, hashed IP, honeypot) record a rights-holder case with its clocks from settings (moderation.rights_ack_hours, moderation.rights_resolve_hours, migration 0285). The reply is the same whether or not the content exists. A notice never holds content on arrival; staff validate it first. The acknowledgement email is a queued row only while the email channel is cut (MVP-D-119, D-RM-10). POST /me/removals/{id}/counter-notice lets the publisher answer once; the case returns to staff. While off both routes answer 404. LEGAL GATE: the form wording, clock lengths, counter-notice process and any strike policy wait for counsel (CQ-05, CQ-07); never on in production before counsel signs. Off everywhere (seed 378).',
  },
  {
    id: 'mvx_moderation_appeals',
    title: 'Moderation appeals and one staff queue',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_moderation_appeals')],
    testingDefault: false,
    note: "PT-10 part 3, server only: GET /me/removals lists decisions against the member's own content in plain words (never who reported or claimed), POST /me/removals/{id}/appeal asks once for a second look, GET /admin/appeals lists appeals without the words of the member, GET /admin/appeals/{id} shows them for an audited access reason, POST /admin/appeals/{id}/decision lets a different staff member uphold or overturn, and GET /admin/moderation-queue lists reports and removal requests together on their stored or settings clocks, with a count of earlier rights notices. While on, a removal records what it changes so an overturned appeal can put it back (the worker makes the public copies again), and a staff hide on a report keeps fingerprints so a re-upload is held. A removal made while the switch was off cannot be overturned. While off every route answers 404 and nothing is recorded. LEGAL GATE: the appeal process, its wording and the clocks wait for counsel (CQ-05, CQ-07); never on in production before counsel signs. Off everywhere (seed 380).",
  },
  {
    id: 'mvx_home_next_step',
    title: 'Home next step',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_home_next_step')],
    requires: ['smc_nav_v3'],
    testingDefault: false,
    note: 'UX-04: Home shows one next step for the member\'s project, computed from records with no model call (GET /home-projects/{id}/next-step; POST .../next-step/dismiss hides a step for that member for 24 hours). Labelled "Suggested by your project". Gates only the card: the intent tiles and Home work without it. The phone card sits in the navigation V3 Home, so it shows only while smc_nav_v3 is also on (a founder gate in production); the server answer links to the V3 Community. No legal gate, no new spend. Seeded off (seed 300); on in staging and production since the phone walk.',
  },
  {
    id: 'mvx_project_words',
    title: 'One word for each project',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_project_words')],
    requires: ['project_spine'],
    testingDefault: false,
    note: "UX-07: Project is the home, Job is work with a professional, Room design is one room, Portfolio work is a professional's past work. Part A is the server only: GET /resolve/project/{id} says which one an id is for the member asking, and answers 404 for anything they may not open. Parts B and C add the phone, web and console words. Copy only: no legal gate, no new spend. The founder confirmed the four words on 22 Dec 2026. Part C adds the web and console words. Off by default (seed 379); goes on in production only after the staging phone walk passes.",
  },
  {
    id: 'mvx_directory_v2',
    title: 'Directory filters and explained results',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_directory_v2')],
    testingDefault: false,
    note: 'HZ-06: POST /professionals/directory (a new route; GET /professionals and search are unchanged) adds hard filters for budget band, working languages, styles, measured reply time (10 or more replies) and pincode, and each card says why it is shown, its lowest typical price, its reply time and the claims Tatva staff checked. Filters exclude, never rank; the published ordering text is unchanged and nobody pays to rank. Public read, no personal data, no legal gate. Seeded off (seed 420); on in staging and production since its walk.',
  },
  {
    id: 'mvx_saved_searches',
    title: 'Saved directory searches',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_saved_searches')],
    testingDefault: false,
    note: 'HZ-06: a signed-in member keeps up to 10 named directory searches (GET, POST, DELETE /me/saved-searches) holding the directory v2 filters, to run the same search again. Private to the member, never used to rank anyone, deleted with the account. Needs the directory v2 switch to be useful. Seeded off (seed 421); on in staging and production since the phone walk. No legal gate.',
  },
  {
    id: 'mvx_look_search',
    title: 'Find professionals for this look',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_look_search')],
    testingDefault: false,
    note: 'INT-03: POST /professionals/for-look turns a board or a public photo into plain filters (trade, city, styles, budget band) and lists public professionals with counted reasons. City and trade filter; style and budget only order; nobody pays to rank. With fewer than 3 people in the chosen city, people in nearby cities follow them and the answer names those cities. Nothing is sent to any professional. With no match a homeowner may send Tatva staff what they need (POST /discovery/look-requests, FR-8), kept in look_requests until the account is deleted; nothing else is stored. Seeded off (seed 422); on in staging and production since the phone walk. No legal gate.',
  },
  {
    id: 'mvx_project_context',
    title: 'Tools know the project',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_project_context')],
    requires: ['project_spine', 'plan_generation'],
    testingDefault: false,
    note: 'INT-01: a tool opened for a project names it in a chip under the header and saves into it; with no project it offers "Choose a project". Gates only the chip and the prefill: GET /home-projects/{id}/context is there regardless and no older app calls it. Reads records only, no model call. No legal gate, no new spend. Seeded off (seed 381); on in staging and production since the phone walk.',
  },
  {
    id: 'mvx_consultation',
    title: 'Consultation request that carries the project',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_consultation')],
    testingDefault: false,
    note: "HZ-09: a homeowner sends a structured consultation request (room, size, budget band, timeline, area, mode, up to three time windows, a message of up to 500 characters) as the first message of the one conversation with a professional (POST /conversations/consultation, Idempotency-Key required; GET /conversations/{id}/consultation; POST /conversations/{id}/consultation/respond for the professional: accept a window or propose another). The message is plain text for older apps; the professional never sees the homeowner's project id. Sharing a board, plan or concept stays the existing enquiry_project_share grants (its own legal gate). Five new requests per member per day. Off everywhere (seed 361) until the phone walk passes. No legal gate of its own. In the MVP by founder decision of 22 Dec 2026, which updates MVP-D-119: the free structured enquiry only, no payment, no calendar and no meeting link made by Tatva.",
  },
  {
    id: 'mvx_pro_pipeline',
    title: 'Professional leads pipeline and response metrics',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_pro_pipeline')],
    testingDefault: false,
    note: 'HZ-10: a professional sees their enquiries and consultation requests in seven stages (New, Contacted, Site visit, Quote sent, Negotiating, Won, Lost) with Reply due after 24 hours (GET /professionals/me/pipeline), moves a lead by hand (PATCH /professionals/me/conversations/{id}/stage), keeps a private note of up to 500 characters (PUT .../note), and reads their own response numbers (GET /professionals/me/metrics): median first reply and reply rate in 90 and 30 day windows, hidden below 10 requests. The stage follows the facts (a reply, a sent estimate, an accepted job, a decline) unless moved by hand, and a newer fact moves it on; an accepted job is always Won. While on, the public card median covers 90 days, recomputed nightly (off restores the all-time figure at once), and the professional gets one reminder (NTF-28, copy PROPOSED) for a client waiting 48 hours. Only the owner reads it; the homeowner never sees notes. Seeded off (seed 362); on in staging and production since the phone walk. No legal gate. Whether the reply time shows to homeowners before 10 requests exist is a founder question (default hidden, as the directory card already does).',
  },
  {
    id: 'mvx_community_follows',
    title: 'Homes, follow and Following',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('mvx_community_follows')],
    testingDefault: false,
    note: "PT-09: Homes lists published projects of verified professionals, newest first, by city, room and style (GET /community/homes); a member follows up to 200 professionals (PUT and DELETE /follows/{kind}/{id}) and reads their new homes in Following. A follow is private: no route returns a follower list or count to anyone and the professional is never told. A followed professional's new home gives at most one in-app notice a day (NTF-44, no push) and counts as the follow signal in the personalised Ideas order. Boards can be followed only while mvx_member_publish is on. Seeded off (seed 489); on in staging and production since the phone walk. No legal gate. The limit is a proposal in settings community.limits.",
  },
  {
    id: 'mvx_photo_questions',
    title: 'Ask about this photo',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_photo_questions')],
    testingDefault: false,
    note: 'PT-09: a member asks the professional a private question about one published photo (at most 3 a day, no phone numbers, links or email addresses). Only the asker, the professional and staff can read it. The professional answers, answers with a wish to publish, or declines within 72 hours, after which it expires and the asker is offered a consultation. Ask is hidden for a professional who answered under half of at least 5 questions in 90 days. All figures are proposals in settings community.limits. Off everywhere (seed 490) until the phone walk passes. The words rest on the same messaging purpose as consultation requests, whose privacy notice is still placeholder text (MVP-D-032): the prompt asks for a notice update with the release.',
  },
  {
    id: 'mvx_photo_answers_public',
    title: 'Published answers under a photo',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_photo_answers_public')],
    requires: ['mvx_photo_questions'],
    testingDefault: false,
    note: 'PT-09: a question and answer the professional published can be read by anyone under the photo, without the asker named. Legal gate: counsel CQ-05 and CQ-07; never on in production before counsel signs. While off, publish is stored only as the wish of the professional, the public read answers 404, and only the asker, the professional and staff can read the words. Answers given while it was off are not published when it is switched on. Off everywhere (seed 491).',
  },
  {
    id: 'mvx_trust_badges',
    title: 'System-granted trust badges',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_trust_badges')],
    testingDefault: false,
    note: 'HZ-11: badges granted and removed by the system from recorded facts (verified, COA checked, rating, reply time, accepted jobs, complete profile), each with its basis; staff may only revoke, with a 30 day hold. Off everywhere (seed 392): the thresholds (4 hours, 4.5, 10 reviews, 90 days) are estimates, not measured on Tatva data, and need the founder to confirm them.',
  },
  {
    id: 'mvx_onboarding_intent',
    title: 'Ask a new homeowner what they want to do',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_onboarding_intent')],
    requires: ['plan_generation'],
    testingDefault: false,
    note: 'UX-05: after sign-up a homeowner picks what they want to do (one tap; room, city, pincode and budget band optional), picks interests in the existing taste step, and gets a first project "My home" holding the answers in home_projects.request_brief (GET and POST /me/onboarding/homeowner; sending twice makes one project). Phone and web; Account can change the answers on the same project. A member with a project is never asked. While off the routes answer 404 and sign-up is unchanged. LEGAL FLAG: the wording of the interests step wants counsel review. Off everywhere (seed 440) until the phone walk passes.',
  },
  {
    id: 'mvx_moodboard_brief',
    title: 'Moodboard starting brief and starter templates',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('mvx_moodboard_brief')],
    requires: ['mvx_moodboard_entry'],
    testingDefault: false,
    note: 'MB-02: POST /canvas/documents takes an optional brief (room, style, colour story); the server writes a removable label and a row of swatches into the new moodboard, so web and phone agree. Ignored while off. Seed 272 adds 12 Tatva-authored starter templates as drafts (no pictures, so no rights rows); staff publish them under smc_templates. No legal gate; the founder signs off template content before publish.',
  },
  {
    id: 'mvx_moodboard_editing',
    title: 'Moodboard editing aids on the phone',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('mvx_moodboard_editing')],
    requires: ['canvas_phone'],
    testingDefault: false,
    note: 'MB-04: on the phone editor, items being moved snap to the edges and centres of the items beside them and of their page within 6 screen points, with thin guide lines (Snap on or off in the item menu); two fingers tapped together fit everything to the screen; a tap on a locked item says how to unlock it. Add, Arrange, Layers and Colour are sheets the page stays visible above; Undo names what it takes back; edits made without a connection are kept on the phone and sent later. With it on, the server refuses to move or delete a locked item. Phone only, no server change. No legal gate. Seeded off (seed 273); on in staging and production since the phone walk.',
  },
  {
    id: 'mvx_moodboard_imports',
    title: 'Moodboard Add sheet on the phone',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('mvx_moodboard_imports')],
    requires: ['canvas_phone'],
    testingDefault: false,
    note: 'MB-03: one Add sheet in the phone editor over the existing import routes (GET /canvas/documents/{id}/import-candidates, POST /canvas/documents/{id}/import): Saved and Products (with canvas_interior_tools), My photos, Project, and Camera through the existing canvas photo upload. Tap adds one at the middle of the view; press and hold picks up to 12, added as a three-column cluster. Rights re-checked by the server on each import. Search on Saved and Products. What was added is chosen, is one undo step and has an Undo in its message; every item keeps where it came from and its title, and Layers says "Source removed" when that is deleted. Phone only. Cut out has its own switch (mvx_moodboard_cutout). No legal gate. Off everywhere (seed 274) until the phone walk passes.',
  },
  {
    id: 'mvx_moodboard_palette',
    title: 'Moodboard palette from a photo',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('mvx_moodboard_palette')],
    requires: ['canvas_phone'],
    testingDefault: false,
    note: 'MB-05: POST /canvas/documents/{id}/elements/{elementId}/palette answers up to five colours of one picture on the moodboard, heaviest first, near colours merged under delta E 8, each named after its colour family; from the stored measured colours, else a 64 px copy read now. Code only, never Tatva AI; nothing written. Editors only, 60 an hour, the picture rights checked as for showing it. The phone adds the colours as a row of swatches under the picture in one change. No legal gate. Seeded off (seed 275); on in staging and production since the phone walk.',
  },
  {
    id: 'mvx_ai_modes',
    title: 'Furnish an empty room or redesign what is there',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('mvx_ai_modes')],
    requires: ['mvx_ai_designer_entry'],
    testingDefault: false,
    note: 'AI-04 part 1: the job step of "Redesign my room" as two cards (Furnish an empty room, Redesign what is there) with the suggestion from the room reading and a furnished-room warning, a furnishing choice for Furnish, and "More ways" (renovate a bare room, renew an old room, soft furnishings only) while ahs_photo_tools is on. Existing settings only; generation, consent and limits are the existing ai_workspace path. No legal gate. Off everywhere (seed 237) until the phone walk passes.',
  },
  {
    id: 'mvx_ai_surfaces',
    title: 'Walls, floor and light in Redesign my room',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('mvx_ai_surfaces')],
    requires: ['mvx_ai_designer_entry'],
    testingDefault: false,
    note: 'AI-06 part 1: the Look step of "Redesign my room" offers walls, floor, colour palette, time of day and lamp warmth (light marked Early), stored as the existing generation settings and named on the summary. On a finished picture, "Surfaces and light" changes up to three surfaces in one paid edit run: the cost line and a confirm come first, each surface is one edit, a failure returns them all, and applying or going back is free. No legal gate. Off everywhere (seed 239) until the phone walk passes.',
  },
  {
    id: 'mvx_ai_shop_look',
    title: 'Tatva AI: Shop the look',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('mvx_ai_shop_look')],
    requires: ['ai_workspace'],
    testingDefault: false,
    note: 'AI-09: GET /workspace/projects/{id}/concepts/{outputId}/shop-the-look lists the items a concept names (from its own furniture words, in code) each with up to 3 similar listed catalogue products (same style or material; never a price, never the demo templates). A new route, so the older products route and older apps are unchanged. A product can be saved to a moodboard or a project, or asked about; the picture goes to the maker only when the member ticks it, for 7 days, on its own route. Matching needs catalogue and product_matching on, else an empty list. No model call and no spend. No legal gate. Off everywhere (seed 310) until the phone walk passes.',
  },
  {
    id: 'mvx_moodboard_cutout',
    title: 'Cut a picture out of its background',
    area: 'Ideas and boards',
    brief: false,
    built: true,
    backing: [feature('mvx_moodboard_cutout')],
    requires: ['mvx_moodboard_editing', 'mvx_moodboard_imports'],
    testingDefault: false,
    note: 'MB-03: Cut out on one chosen picture in the phone moodboard editor: a copy without its background is placed above the original, which stays. Only the member\'s own pictures, or a catalogue picture whose permission allows changes; 8 MB and 4096 px at most; 20 an hour. The only background remover built is the test one, loaded only in local and test, so on a real server every ask ends "could not cut this one out" at no cost. Stays off until D-EC-03 and D-MVX-01 are recorded and a remover is chosen (it would spend money). Migration 0360, seed 450 (off).',
  },
  {
    id: 'mvx_plan_export_hash',
    title: 'Exports name the plan they were made from',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('mvx_plan_export_hash')],
    requires: ['plan_generation'],
    testingDefault: false,
    note: 'PS-04: each export (GLB, IFC, DXF) carries the geometry hash of the plan version it was made from (GLB asset.extras, IFC header description, DXF group-999 comment) and the 3D model download answers it in the X-Tatva-Geometry-Hash header; the export dialog says "Matches the plan on screen" or "Made from an earlier version". Metadata only: no geometry changes. No legal gate. Seeded off (seed 330); on in staging and production since its walk.',
  },
  {
    id: 'mvx_plan_site_inside_face',
    title: 'Inside-face site readings and owner corrections',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('mvx_plan_site_inside_face')],
    requires: ['plan_site_visit'],
    testingDefault: false,
    note: 'PS-03: a site visit reading carries its basis (inside face or centre to centre) and, for inside face, the room it was read from (site_measurements.basis and room_id, 0230); an inside-face reading is compared with the inside-face length of that wall in that room, so a correct tape reading is no longer marked wrong by half the end walls; submit still stamps only in-tolerance walls site_verified. POST /site-visits/{id}/corrections/preview (visitor or owner, read only) lists one proposal per out-of-tolerance reading (move one side of a rectangular room, redraw, or measure again); POST /plans/{id}/site-corrections/apply (plan owner only, confirm required, 409 PLAN_SITE_VERSION_STALE when the plan moved on) writes one new version, never stamping a wall site_verified. New response keys go only to clients that list site_basis in x-tatva-client-features. A legal gate applies through plan_site_visit (counsel reads the wording), so it is never switched on for customers before that. Off everywhere (seed 280).',
  },
  {
    id: 'mvx_quote_compare',
    title: 'Compare quotes',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_quote_compare')],
    requires: ['quotation_studio'],
    testingDefault: false,
    note: 'INT-05: a homeowner sets up to three quotes of their own jobs in one project side by side: total, GST, discount, validity, fee options and room totals, with the difference worked out by the server ("Rs 41,000 lower"). Never names a best one. Seeded off (seed 475); on in staging and production since the phone walk. No legal gate of its own.',
  },
  {
    id: 'mvx_job_start',
    title: 'Your job has started',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_job_start')],
    requires: ['project_management'],
    testingDefault: false,
    note: 'INT-06: after a homeowner accepts, the Job started screen with four first actions read from records (GET /projects/{id}/start-checklist, POST .../dismiss), the web job hub, and one line of activity per running job every Monday 09:00 IST counted from milestones and issues. No model, no payment. Seeded off (seed 476); on in staging and production since the phone walk. No legal gate.',
  },
  {
    id: 'mvx_brain_panel',
    title: 'Project journey and what the project knows',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_brain_panel')],
    requires: ['project_spine'],
    testingDefault: false,
    note: 'INT-07: the seven-step journey (GET /home-projects/{id}/journey, skip and unskip) and the panel of project facts, each with its source and evidence (GET /home-projects/{id}/brain-panel). A quote more than 20% above the budget band asks the owner to decide; nothing decides for them. Off, the hub keeps its present journey card and Brain sheet. Seeded off (seed 477); on in staging and production since the phone walk. No legal gate.',
  },
  {
    id: 'mvx_journey_notices',
    title: 'Job notices and quiet hours',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_journey_notices')],
    requires: ['project_management'],
    testingDefault: false,
    note: 'INT-08: pushes about a job wait from 21:00 to 08:00 in India (messages, enquiries, account and safety still go at once); the professional is told in the app once per estimate version that it was opened (NTF-26); both sides hear at 09:00 IST that a milestone is due in two days (NTF-27); a home project invitation also pushes (NTF-86); the homeowner is told in the app that the job they accepted has started (NTF-56); a finished Tatva AI run is announced, with a push, only to a member who made no request for 15 seconds (NTF-67). Off: every notice behaves as before and nothing new is written. No model, no payment. Off everywhere (seed 493) until the phone walk passes. No legal gate.',
  },
  {
    id: 'mvx_ai_save_share',
    title: 'Tatva AI: Save and share step',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('mvx_ai_save_share')],
    requires: ['ai_workspace'],
    testingDefault: false,
    note: 'AI-12 part 1: one Save and share sheet on the phone results screen (Keep, Add to a project, Share a link or send, Download), each row saying what happens and what the receiver sees, under the one label "Tatva AI concept, not measured. Not to scale." from packages/contracts/src/ai-label.ts. Each row calls the existing action (keep, project attach, redesign_share, redesign_export), so those switches still decide what is offered. POST /rooms/versions/{versionId}/shares/revoke-all (stop every link of a version) is an additive route and needs no switch. No model call, no spend, no legal gate. The same sheet on the web. Saving to a project makes a record (INT-02, POST /home-projects/{id}/ai-selections, role concept) while mvx_ai_project_records is on, and the member then picks a link of 1, 7 or 14 days. The label line under a downloaded picture is drawn by the export job. Off everywhere (seed 311) until the phone walk passes.',
  },
  {
    id: 'mvx_ai_project_records',
    title: 'Tatva AI results as project records',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('mvx_ai_project_records')],
    requires: ['project_spine'],
    testingDefault: false,
    note: 'INT-02: "Use in my project" on a kept Tatva AI picture, on the phone and the web, makes a record on the home project for a room (project_ai_selections), the hub section "From Tatva AI" lists them, and the Project Brain names the chosen one per room as a generated fact. One chosen picture per room; the one before stays as a concept. A choice is never an approval. Household only, never the professional role. A picture being checked or held is refused. AI-12 saves to a project through the same records while this is on. No model call, no spend, no legal gate. Migration 0395, seed 485 (off) until the phone walk passes.',
  },
  {
    id: 'mvx_ai_object_edit',
    title: 'Tatva AI: Edit one object',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('mvx_ai_object_edit')],
    // Discard deletes the preview through the versions route, which `mvx_ai_save_share` opens.
    requires: ['ai_workspace', 'ai_workspace_edits', 'mvx_ai_save_share'],
    testingDefault: false,
    note: 'AI-05: tap one thing in a picture, then Remove, Replace, Change its material or Change its colour. The result is a preview that the member applies or discards; a locked part is refused before anything is used; twenty edits in a row ask for a new start. Runs only on the existing room_edit capability, so its own switch and caps still decide whether any model is called: this switch opens no spend by itself. A preview is a normal version that is not current; Undo and Redo move the current version and delete nothing. Seed 486 (off) until the phone walk passes and D-MVX-01 is recorded.',
  },
  {
    id: 'mvx_ai_references',
    title: 'Tatva AI: References and moodboards',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('mvx_ai_references')],
    requires: ['ai_workspace', 'ai_workspace_references'],
    testingDefault: false,
    note: "AI-07: a reference picture chosen from the member's own photos, their moodboards or a saved idea they may use, with a plain line saying what will be taken from it that they can edit, one picture per part and two for style, and a design started from a moodboard. An idea whose owner has not allowed it is refused. Reading a picture stays the existing reference_analysis capability with its own switch and caps: this switch opens no spend by itself. Seed 487 (off) until the phone walk passes and D-MVX-01 is recorded.",
  },
  {
    id: 'mvx_ai_gate_blocking',
    title: 'Tatva AI: Hold back a design that changed the room',
    area: 'Room photo and Tatva AI',
    brief: false,
    built: true,
    backing: [feature('mvx_ai_gate_blocking')],
    requires: ['ai_workspace', 'ahs_photo_tools'],
    testingDefault: false,
    note: 'AI-02: with this switch on AND ai.checks.preservation.mode set to block, a new design made from a photo that changed the room is not shown. It is drawn once more when the run stays within ai.run_ceiling_paise; if it drifts again it is held (kept privately for staff) and a run with nothing to show gives its use back. While this switch is off, block behaves as report: every design is shown, with a note. Founder gate D-AIB-08: keep off for everyone until that decision is recorded. The thresholds are placeholders, not calibrated, until AI-11 sets them from a baseline. The second drawing is a paid call when a paid service is set. Off everywhere (seed 539).',
  },
  {
    id: 'lab_room_page',
    title: 'One bedroom as a plan, in 3D and with an example price',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('lab_room_page')],
    requires: [],
    testingDefault: false,
    note: "/studio/room and the phone app: a bedroom from two sizes, what it needs and a budget; every change is shown with what it does to the room and the price before it is made. Worked out by Tatva's room service behind POST /room/step and /room/drawing; nothing is stored on the server. Off: the page and both routes answer 404. Off everywhere (seed 530).",
  },
  {
    id: 'lab_room_save',
    title: 'A designed room kept in the member’s project',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('lab_room_save')],
    requires: ['lab_room_page'],
    testingDefault: false,
    note: 'A signed-in person keeps the room in a project of their own; its plan is an ordinary plan there. A kept design never changes. Off: /home-rooms answers 404 and the room stays in the browser. Off everywhere (seed 530).',
  },
  {
    id: 'lab_room_looks',
    title: 'A look chosen from pictures, seen on the room',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('lab_room_looks')],
    requires: ['lab_room_page'],
    testingDefault: false,
    note: 'A Look view beside Plan and 3D with twelve labelled bedroom pictures in four looks. Choosing one proposes its finishes through the usual change sheet. The pictures are plain files: no picture service. Off: no Look view. Off everywhere (seed 530).',
  },
  {
    id: 'lab_send_room',
    title: 'A designed room sent to a professional',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('lab_send_room')],
    requires: ['lab_room_save', 'mvx_consultation', 'mvx_directory_v2'],
    testingDefault: false,
    note: 'One kept room goes with a consultation request. The homeowner reads exactly what will be shared before the yes; the price and the budget only when ticked. Taking it back removes the content at once. Off: its routes answer 404. Off everywhere (seed 530).',
  },
  {
    id: 'lab_quote_check',
    title: 'A quotation beside the planned room',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('lab_quote_check')],
    requires: ['lab_room_save'],
    testingDefault: false,
    note: 'The person says what each line of a quotation is for, and sees what matches the plan, differs, is missing or extra. No verdict on a price; the quotation is not kept. Off: 404. Off everywhere (seed 530).',
  },
  {
    id: 'lab_firms',
    title: 'Firm accounts and outside clients',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('lab_firms')],
    requires: ['quotation_studio'],
    needs: ['row_rules'],
    testingDefault: false,
    note: '/firms and everything under it. A firm with staff roles, private clients, jobs for clients who do not use Tatva, firm-owned plans and quotes, and approvals that say "Recorded by the firm". Nothing is sent to a client and no client detail reaches a model. Off: 404. Off everywhere (seed 531). On staging and production it also needs a database login that the row rules of migration 0464 hold, so it stays off for a superuser.',
  },
  {
    id: 'lab_firm_support',
    title: 'Support access to a firm',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('lab_firm_support')],
    requires: ['lab_firms'],
    testingDefault: false,
    note: '/admin/firms/{firmId}/support-access. Support or a super admin may look into one firm with a written reason, for at most one hour, read only; each opening, look and ending is audited. Never its clients, rate book or AI projects. There is no console screen yet. Off: 404. Off everywhere (seed 531).',
  },
  {
    id: 'lab_firm_rates',
    title: "A firm's own rate file",
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('lab_firm_rates')],
    requires: ['lab_firms'],
    testingDefault: false,
    note: '/firms/{firmId}/rate-books and the page /firm/{firmId}/rates. A CSV or Excel file is read on the server and never stored; no formula is run and no model reads it. Every row is shown as ready, a question or left out, and nothing is saved before a person confirms the same numbers they saw. Each file makes a new dated version that is never changed; a quote keeps the rates it was made with. A missing or ended rate is "Rate needed". Off: 404. Off everywhere (seed 531). No real rate before a person other than the builder has reviewed how firms are kept apart.',
  },
  {
    id: 'lab_client_rooms',
    title: "A client's room, from their message to a priced design",
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('lab_client_rooms')],
    requires: ['lab_firms'],
    testingDefault: false,
    note: "a job of a firm gets rooms, on /firm/{firmId}/jobs/{jobId}/rooms. Staff paste what the client wrote; every fact read from it is shown with the client's own words and can be corrected, what is missing is asked once, and the room is designed, changed and priced on the plan. Kept in the firm's intelligence projects with the job they belong to; every version is priced again on the server and never changes after that. Nothing is sent to the client. When a client is removed, their words are erased from these rooms. No AI model. Off: the pages, the list by job and saving for a job answer 404. Off everywhere (seed 531).",
  },
  {
    id: 'lab_firm_today',
    title: 'What waits on a person of a firm today',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('lab_firm_today')],
    requires: ['lab_firms', 'lab_client_rooms'],
    testingDefault: false,
    note: 'the first tab of a firm lists the client rooms that wait on this person, each with one action: a change the client asked for, a proposal whose last day has passed, a design that moved on after its proposal, a brief to check, a design to propose. Read from the rooms, proposals and answers that are already kept; it stores nothing and sends nothing. A role that may not act on a room sees none. Off: 404 and no tab. Off everywhere (seed 531).',
  },
  {
    id: 'lab_firm_site',
    title: "A job's site work, after its client agreed",
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('lab_firm_site')],
    requires: ['lab_firms'],
    testingDefault: false,
    note: "once a client has agreed to a quote, the job and its room show five stages (site measured, boards cut, made, delivered, fitted) with the day the firm gave, photos, and open questions, against exactly that version. Before that there is only one line that says what it waits for. Kept as milestones, issues and photos of the job's own record; a day is never made up. Everyone in the firm reads it, without prices; a role that changes jobs writes it. Nothing is sent to the client. Off: 404 and no links. Off everywhere (seed 531).",
  },
  {
    id: 'lab_firm_privacy',
    title: "A firm's data and what it allows",
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('lab_firm_privacy')],
    requires: ['lab_firms'],
    testingDefault: false,
    note: '/firms/{firmId}/privacy, /access-history, /data-exports and /deletion, and the page /firm/{firmId}/privacy, for an owner only. AI and support access are separate choices, both off until an owner allows them; training is not a choice and cannot be stored. The rules themselves hold whatever this switch says: without it no firm can allow AI, so none is used for a firm. The words are a draft until a lawyer has read them. Off: 404. Off everywhere (seed 531).',
  },
  {
    id: 'lab_firm_exports',
    title: "Client and internal files of a firm's quote",
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('lab_firm_exports')],
    requires: ['lab_firms'],
    testingDefault: false,
    note: 'client-copy, internal-copy, files and the draft scope under /firms/{firmId}/jobs/{jobId}/estimates, and the files page of a quote. The preview, the PDF and the Excel file are drawn from one server document and work out no figure. Internal facts are in the internal copy only, for staff who may write prices. A draft is marked; one with a missing rate is marked incomplete and cannot be made final. Off: 404, and the plain PDF stays. Off everywhere (seed 531).',
  },
  {
    id: 'lab_cost_sheet',
    title: "A design's cost at the firm's own rates",
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('lab_cost_sheet')],
    requires: ['lab_firms'],
    testingDefault: false,
    note: '/firms/{firmId}/intelligence/projects/{projectId}/cost and the page /firm/{firmId}/projects/{projectId}/cost. Every line shows its quantity, rate, amount and where the rate came from. Staff who may write prices set a rate for one project or for all work of the firm; an earlier design version keeps the rates it had. Made-up example rates are marked until replaced. Nothing here reaches a homeowner or another firm. Off: 404. Off everywhere (seed 531).',
  },
  {
    id: 'lab_proposal',
    title: "A proposal and the client's yes",
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('lab_proposal')],
    requires: ['lab_firms', 'lab_cost_sheet'],
    testingDefault: false,
    note: '/firms/{firmId}/intelligence/projects/{projectId}/proposal with its page, and /quote-links/{token}/proposal. A proposal is a final version of the quote made from one design version, with one fingerprint over plan, scope and price; example rates stop it. Whoever holds the private link can say yes to exactly that version or ask for a change. A later design or price makes the yes out of date. Tatva sends nothing. Needs quotation_studio. Off: 404. Off everywhere (seed 531).',
  },
  {
    id: 'lab_pilot_measure',
    title: 'Timing a task for the test',
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('lab_pilot_measure')],
    requires: ['lab_firms', 'lab_firm_privacy'],
    testingDefault: false,
    note: '/firms/{firmId}/jobs/{jobId}/timings, /firms/{firmId}/timing-export and the page /firm/{firmId}/jobs/{jobId}/time. A person taps start, pause and finish; times come from those taps only and hold no client content. A long stretch without a tap is unknown, never work. Help by Tatva people is counted as theirs. Nothing is kept until an owner allows timing on the privacy page. No page works out a saving. Off: 404. Off everywhere (seed 531).',
  },
  {
    id: 'lab_actuals',
    title: "A person's check of a quote, and what a job cost",
    area: 'People and projects',
    brief: false,
    built: true,
    backing: [feature('lab_actuals')],
    requires: ['lab_firms'],
    testingDefault: false,
    note: "checks under /firms/{firmId}/jobs/{jobId}/estimates/{version} and /firms/{firmId}/jobs/{jobId}/actuals with its page. While on, no file or link of a firm's quote can be made for a client before a named owner or manager has checked that final version. Actual costs are the firm's own, need a paper and a date, and are corrected with a new row. Off: 404 and no check is asked for. Off everywhere (seed 531).",
  },
  {
    id: 'lab_room_walk',
    title: 'Walking through the planned room',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('lab_room_walk')],
    requires: ['lab_room_page'],
    testingDefault: false,
    note: '"Stand inside" in the 3D view of /studio/room opens the planned room full screen, with daylight and evening light worked out on the person\'s own device. A device that cannot show it gets the plain 3D view. No server work and no picture service. Off: the plain 3D view, and nothing more is downloaded. Off everywhere (seed 532).',
  },
  {
    id: 'lab_room_talk',
    title: 'Tatva AI reads what a person says about their room',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('lab_room_talk')],
    requires: ['lab_room_page', 'ai'],
    testingDefault: false,
    note: 'On /studio/room a signed-in tester who agreed to Tatva AI writes in their own words, Hindi and English mixed too. Tatva’s room service checks and prices every change, and a change still waits for a yes. It also needs the capability room_talk and its route, and a credit in ai.credits for the account that the route names (none in the seed): one sum in all, until a date, for the people named there as testers; each call is held against it before it is made. At a limit, without an answer or without consent, the built-in reader answers and the page says so. Never for a room in a firm’s job or a guest. Off: the built-in reader, as before. Seeded off everywhere (seed 534).',
  },
  {
    id: 'lab_room_picture',
    title: 'A realistic picture of the planned bedroom',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('lab_room_picture')],
    requires: ['lab_room_page', 'ai'],
    needs: ['ai_key'],
    uses: ['plan_render'],
    testingDefault: false,
    note: '"See it as a real picture" on each design of a planned bedroom (lab_room_designs), or a "Picture" tab where designs are off, for signed-in people who agreed to Tatva AI. ai.room_pictures (seed 542) says who (testers named in ai.credits, or everyone), how many each, and how many for everybody in a day and a month; without it none is made. Tatva\u2019s room service draws the planned room in that design; the image model makes that drawing look real, once for each ask. The picture is not measured against the plan and changes nothing; under it the page names what is in neither the plan nor the price. The drawing leaves India. The worker needs the room service set up as the API has it. Off: no control shows and the route answers 404. Seeded off everywhere (seed 537).',
  },
  {
    id: 'lab_room_designs',
    title: 'Three designs for the look of a planned bedroom',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('lab_room_designs')],
    requires: ['lab_room_page'],
    needs: [],
    testingDefault: false,
    note: 'Under "Look" on /studio/room: three designs of colours, cloth and light for the room as it is planned, each with its reasons, where it falls short and a drawing of the room. A person can say what they like and ask for others. Tatva\u2019s room service works them out and draws them; no AI model is asked and nothing is paid. Walls, doors, windows, furniture and price stay as they are, and nothing is saved. Off: the section does not show and the route answers 404. Seeded off everywhere (seed 540).',
  },
  {
    id: 'lab_room_furnish',
    title: 'Furniture, walls and ceiling designed for a planned bedroom',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('lab_room_furnish')],
    requires: ['lab_room_designs'],
    needs: [],
    testingDefault: false,
    note: 'A second choice beside the three plain designs, never in their place: furniture and lamps designed for this room, with a wall, a ceiling and a fan, drawn in the person\u2019s own plan. Tatva\u2019s room service works them out and draws them; no AI model is asked and nothing is paid. The page says that they are ideas, not in the price, and need a maker and a contractor to confirm them. The plan and price stay as they are, and nothing is saved. Off: the choice does not show and asking for it answers 404. Seeded off everywhere (seed 541).',
  },
  {
    id: 'lab_room_ideas',
    title: 'Three ideas for a planned bedroom, written by Tatva AI',
    area: 'House plans',
    brief: false,
    built: true,
    backing: [feature('lab_room_ideas')],
    requires: ['lab_room_designs', 'lab_room_picture'],
    needs: ['ai_key'],
    uses: ['room_talk', 'room_check'],
    testingDefault: false,
    note: 'A further choice beside the designs on /studio/room, for signed-in testers named in ai.credits who agreed to Tatva AI: three ideas written from the person\u2019s own words, each of which can be made into a realistic picture. Writing them is one room_talk call, held against the credit in ai.credits. Before a picture of an idea is shown, a second model (the capability room_check and its route) compares it with the drawing of the real room; one that changed the room is made once more, and after that not shown and not counted for the person. Without that second look no picture is paid for. Ideas are for the look, in neither the plan nor the price. Off: the choice does not show and the route answers 404. Seeded off everywhere (seed 543).',
  },
  {
    id: 'google_sign_in',
    title: 'Continue with Google',
    area: 'Web',
    brief: false,
    built: true,
    backing: [feature('google_signin')],
    requires: ['web_sign_in'],
    testingDefault: false,
    note: 'A Google account opens a Tatva account on the web sign-in page, beside the phone code. Only Google’s id for the person is kept: no email address, name or picture. Also needs GOOGLE_SIGNIN_CLIENT_ID and GOOGLE_SIGNIN_CLIENT_SECRET on the api service. Off: /auth/google/start and /callback answer 404 and no button shows. Before production: a way for a member with no phone number to download their data and delete their account by themselves. Off everywhere (seed 533).',
  },
];

export const FEATURE_FLAG_BY_ID: ReadonlyMap<FeatureFlagId, FeatureFlagDef> = new Map(
  FEATURE_FLAGS.map((f) => [f.id, f]),
);

/** `settings.features.flags` (seed 039): per-environment staff overrides, empty by default. */
export const FEATURE_FLAGS_KEY = 'features.flags';
export const FeatureFlagsSetting = z
  .object({ overrides: z.partialRecord(FeatureFlagId, z.boolean()) })
  .strict();
export type FeatureFlagsSetting = z.infer<typeof FeatureFlagsSetting>;

/** The settings keys flags own, for the settings overlay and the audit history. */
export const FLAG_BACKING_KEYS: readonly string[] = [
  ...new Set(FEATURE_FLAGS.flatMap((f) => f.backing.map((b) => b.key))),
];

/** `key#field`, the lookup name of a stored switch. */
export const backingPath = (b: FlagBacking) => `${b.key}#${b.field}`;

/** Environments where an owned switch defaults to ON (D-EC-01). */
export const TESTING_ENVS: ReadonlySet<FlagEnv> = new Set(['local', 'staging']);

export interface FlagBaseInput {
  appEnv: FlagEnv;
  override: boolean | undefined;
  /** The stored switch: true when any switch the flag owns is on. */
  stored: boolean;
}

/**
 * Rules 1, 3, 4 and 5 for one flag, before `follows` and `requires`. The settings overlay uses this
 * on the switch a flag owns, so every existing check in the API answers the registry's state.
 */
export function flagBase(
  def: FeatureFlagDef,
  input: FlagBaseInput,
): { on: boolean; source: FeatureSource } {
  if (!def.built) return { on: false, source: 'not_built' };
  if (input.override !== undefined) return { on: input.override, source: 'override' };
  if (def.backing.length === 0) return { on: true, source: 'sub_switch' };
  if (TESTING_ENVS.has(input.appEnv) && def.testingDefault !== false) {
    return { on: true, source: 'environment' };
  }
  return { on: input.stored, source: 'switch' };
}

/** The default for an environment with no override and every stored switch off (EC-A-01 columns). */
export function flagDefault(def: FeatureFlagDef, appEnv: FlagEnv): boolean {
  if (!def.built || def.follows) return false;
  if (def.backing.length === 0) return true;
  return TESTING_ENVS.has(appEnv) && def.testingDefault !== false;
}

export interface ResolvedFlag {
  on: boolean;
  state: FeatureState;
  source: FeatureSource;
  /** Present needs that are not met, in registry order. Empty when on and set up, or off. */
  missing: FeatureNeed[];
}

export interface ResolveInput {
  appEnv: FlagEnv;
  overrides: FeatureFlagsSetting['overrides'];
  /** Stored switches by `key#field`; absent counts as off. */
  stored: ReadonlyMap<string, boolean>;
  /** Whether each outside need is met in this environment, or per flag (AI keys differ by route). */
  setUp:
    Readonly<Record<FeatureNeed, boolean>> | ((need: FeatureNeed, id: FeatureFlagId) => boolean);
}

/** Every flag's state (rules 1 to 6). Pure, so the API, the tests and the console agree. */
export function resolveFeatureFlags(input: ResolveInput): Record<FeatureFlagId, ResolvedFlag> {
  const out = new Map<FeatureFlagId, ResolvedFlag>();
  const visit = (id: FeatureFlagId, seen: Set<FeatureFlagId>): ResolvedFlag => {
    const done = out.get(id);
    if (done) return done;
    if (seen.has(id)) throw new Error(`feature flag cycle at ${id}`);
    seen.add(id);
    const def = FEATURE_FLAG_BY_ID.get(id)!;
    let on: boolean;
    let source: FeatureSource;
    if (!def.built) {
      on = false;
      source = 'not_built';
    } else if (def.follows) {
      on = visit(def.follows, seen).on;
      source = 'follows';
    } else {
      const stored = def.backing.some((b) => input.stored.get(backingPath(b)) === true);
      ({ on, source } = flagBase(def, {
        appEnv: input.appEnv,
        override: input.overrides[id],
        stored,
      }));
    }
    if (on && (def.requires ?? []).some((r) => !visit(r, seen).on)) {
      on = false;
      source = 'requires';
    }
    const met = (n: FeatureNeed) =>
      typeof input.setUp === 'function' ? input.setUp(n, id) : input.setUp[n];
    const missing = on ? (def.needs ?? []).filter((n) => !met(n)) : [];
    const resolved: ResolvedFlag = {
      on,
      state: !on ? 'off' : missing.length > 0 ? 'not_set_up' : 'on',
      source,
      missing,
    };
    out.set(id, resolved);
    return resolved;
  };
  for (const f of FEATURE_FLAGS) visit(f.id, new Set());
  return Object.fromEntries(out) as Record<FeatureFlagId, ResolvedFlag>;
}

/** Adapters that may produce AI output in an environment (D-EC-02): the fake only in tests. */
export const FAKE_AI_ENVS: ReadonlySet<FlagEnv> = new Set(['local', 'test']);

// ---------------------------------------------------------------------------------------------
// GET /app/features: the one route the app reads every feature from (EC-003).

export const AppFeature = z.object({ state: FeatureState, missing: z.array(FeatureNeed) });
export type AppFeature = z.infer<typeof AppFeature>;

/** Leaves out each entry this build cannot read: an unknown switch, state or need. */
const readableFlags = (flags: unknown): unknown =>
  typeof flags === 'object' && flags !== null && !Array.isArray(flags)
    ? Object.fromEntries(
        Object.entries(flags).filter(
          ([id, f]) => FeatureFlagId.safeParse(id).success && AppFeature.safeParse(f).success,
        ),
      )
    : flags;

/**
 * A later server may add flags, and an installed build must keep reading the answer: an entry this
 * build does not know is left out, never a reason to refuse the list. A flag missing from the answer
 * counts as off in the app. Builds before release B refuse instead; `open_flags` protects them.
 */
export const AppFeatures = z.object({
  flags: z.preprocess(readableFlags, z.partialRecord(FeatureFlagId, AppFeature)),
});
export type AppFeatures = z.infer<typeof AppFeatures>;

// ---------------------------------------------------------------------------------------------
// GET /admin/features: the console's Feature status page (EC-A-01) and AI providers (EC-A-10).

export const AdminFeatureChange = z
  .object({
    at: z.string(),
    action: z.string(),
    key: z.string().nullable(),
    actor: z.string().nullable(),
    reason: z.string().nullable(),
  })
  .strict();
export type AdminFeatureChange = z.infer<typeof AdminFeatureChange>;

export const AdminFeatureFlag = z
  .object({
    id: FeatureFlagId,
    title: z.string(),
    area: z.string(),
    brief: z.boolean(),
    built: z.boolean(),
    note: z.string(),
    backing: z.array(z.string()),
    follows: FeatureFlagId.nullable(),
    requires: z.array(FeatureFlagId),
    defaults: z
      .object({ local: z.boolean(), staging: z.boolean(), production: z.boolean() })
      .strict(),
    override: z.boolean().nullable(),
    here: z
      .object({
        state: FeatureState,
        source: FeatureSource,
        missing: z.array(FeatureNeed),
      })
      .strict(),
    last_change: AdminFeatureChange.nullable(),
  })
  .strict();
export type AdminFeatureFlag = z.infer<typeof AdminFeatureFlag>;

export const AdminAiProvider = z
  .object({
    name: z.string(),
    /** Yes or no only: the key's value never leaves the server (spec 12.12). Null: needs no key. */
    key_configured: z.boolean().nullable(),
    adapter_built: z.boolean(),
    allowed_here: z.boolean(),
    enabled_in_settings: z.boolean(),
    used_by: z.array(z.string()),
  })
  .strict();
export type AdminAiProvider = z.infer<typeof AdminAiProvider>;

export const AdminFeatureStatus = z
  .object({
    environment: FlagEnv,
    flags: z.array(AdminFeatureFlag),
    needs: z.record(FeatureNeed, z.boolean()),
    providers: z.array(AdminAiProvider),
  })
  .strict();
export type AdminFeatureStatus = z.infer<typeof AdminFeatureStatus>;
