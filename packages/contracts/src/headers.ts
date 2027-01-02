/** Header names shared by every client (08 §1.1, §1.12). */
export const HEADER = {
  requestId: 'x-request-id',
  idempotencyKey: 'idempotency-key',
  idempotentReplayed: 'idempotent-replayed',
  anonId: 'x-tatva-anon-id',
  screenId: 'x-tatva-screen-id',
  appVersion: 'x-tatva-app-version',
  platform: 'x-tatva-platform',
  /** Comma list of extra message kinds the app can draw, e.g. `brief` (TB-3, D-TB-31). */
  messageKinds: 'x-tatva-message-kinds',
  /** Comma list of design scene schema versions the app can draw beyond 1, e.g. `2` (TB-8, D-TB-56). */
  sceneVersions: 'x-tatva-scene-versions',
  /**
   * Comma list of extra fields on a job row the app can read, e.g. `waiting_count` (104 V1,
   * option 1). Absent means none: an installed build parses a job row with `.strict()`, so a key
   * it has never heard of fails the whole read.
   */
  jobFields: 'x-tatva-job-fields',
  /**
   * Comma list of response shapes this app build understands beyond the first release, e.g.
   * `snag_no_due` (R-05-snag). Absent means none: the server answers in the older shape.
   */
  clientFeatures: 'x-tatva-client-features',
  /** `1` when the app read again by itself, not because of the person: no search event is written. */
  backgroundRead: 'x-tatva-background-read',
} as const;

/** Feature names a client may list in `x-tatva-client-features`. */
export const CLIENT_FEATURE = {
  /** R-05-snag: a snag's `due_date` may be null. Older builds parse it as a required date. */
  snagNoDue: 'snag_no_due',
  /**
   * A handover ready to accept is listed on Home and in the approvals inbox. Older builds parse both
   * lists with a closed set of kinds, so one unknown row would fail the whole read.
   */
  handoverWaits: 'handover_waits',
  /**
   * A Tatva AI run says which home project it was made for (047, 058). Older builds parse a run with
   * `.strict()`, so one unknown key would fail the whole read.
   */
  aiRunProject: 'ai_run_project',
  /** 078: a notice carries the home project it belongs to. Older builds parse a notice strictly. */
  noticeProject: 'notice_project',
  /** SMC-07 C: detail reads may carry `declared_ai`. Older builds refuse keys they do not know. */
  declaredAi: 'declared_ai',
  /** 088: a job on the professional's Home may carry `image`. Older builds refuse unknown keys. */
  jobPhoto: 'job_photo',
  /** 004, 014: a person on a home project may carry `trade` and `city`. Same reason. */
  personTrade: 'person_trade',
  /**
   * `GET /app/features` may name switches this build does not know. Builds before release B (17 Dec
   * 2026) refuse the whole list for one unknown name, so without this word the server names only
   * `FLAGS_OLD_BUILDS_READ`, or `FLAGS_BUILD_0_4_0_READS` without this header.
   */
  openFlags: 'open_flags',
  /** PT-03: ideas may carry `source` and `place`, related ideas `relaxed`. Same reason. */
  ideaSource: 'idea_source',
  /**
   * Design Library: a collections card may carry `picture` (its shape and light sizes). Older
   * builds parse a card strictly, so one unknown key would fail the whole listing.
   */
  cardPicture: 'card_picture',
  /**
   * HZ-04: a portfolio consent request may carry `area_sqft`, `budget_band` and `scope`. Older
   * builds parse the request strictly, so they read the same facts as a line of the description.
   */
  consentFacts: 'consent_facts',
  /** HZ-02: the staff record may carry `minimum_missing`. A console from before it parses strictly. */
  profileMinimum: 'profile_minimum',
  /** HZ-05: a review in the staff queue may carry its `job` record. As above, for older consoles. */
  reviewJob: 'review_job',
  /**
   * AI-04: workspace answers may carry `job`, `keep_furniture`, `room_state_suggestion` and
   * `confidence_label`. Installed builds parse a project, a run and a reading strictly.
   */
  aiJobs: 'ai_jobs',
  /** MB-03: a canvas's `notices` may say `source_removed`. Older builds parse the reasons closed. */
  sourceRemoved: 'source_removed',
  /**
   * MB-01: a Moodboards card may say `tatva_ai`, and an item that was not carried over may have a
   * `title`. Older builds parse both strictly.
   */
  moodboardCards: 'moodboard_cards',
  /** AI-06: a workspace edit may carry `surfaces`. Installed builds parse an edit strictly. */
  aiSurfaces: 'ai_surfaces',
  /**
   * AI-08: `GET /ai/status` may carry `retention_days`, and workspace versions the words they were
   * made from. Installed builds parse both strictly.
   */
  aiResults: 'ai_results',
  /** PS-05: a listed plan may carry `scale_known`. Installed builds parse a listed plan strictly. */
  planLabel: 'plan_label',
  /** PS-04: a plan export may carry `geometry_hash`. Pages from before it parse one strictly. */
  exportHash: 'export_hash',
  /**
   * PS-03: site visit reads may carry a reading's `basis` and `room_id`, a wall's `room_options`
   * and `open_wall`, and `measurement_basis_supported`. Older builds parse those objects strictly.
   */
  siteBasis: 'site_basis',
  /**
   * PS-03: a wall of a site visit may carry `line`, where it stands on its floor, so the visitor sees
   * which wall to measure. Builds that already list `site_basis` parse a wall strictly without it.
   */
  siteSketch: 'site_sketch',
  /** INT-06: the answer to an acceptance may carry `job_started`. Older builds parse a job strictly. */
  jobStarted: 'job_started',
  /** INT-06: activity may carry the Monday line in `summary`. Older builds parse a row strictly. */
  jobWeekly: 'job_weekly',
  /** INT-06: the card of an acceptance may carry `fee_option_title`. Older builds parse a card strictly. */
  cardOption: 'card_option',
  /**
   * INT-05: a sent card, an estimate in a job's list and a row of the professional's quotes may carry
   * `fee_options`, how many options wait beside the total. Older builds parse all three strictly.
   */
  quoteFees: 'quote_fees',
  /**
   * INT-06: the quote builder's draft may carry `confirmed_stages`, the stages that stay as agreed.
   * Older builds parse the draft strictly.
   */
  confirmedStages: 'confirmed_stages',
  /** INT-05: a compared quote may carry `accepted`. Older builds parse the comparison strictly. */
  compareAccepted: 'compare_accepted',
  /**
   * AI-07: a workspace reference may carry `source` (the idea or moodboard item it came from).
   * Installed builds parse a reference strictly, and do not know the one-per-part rule.
   */
  aiReferences: 'ai_references',
  /** AI-12: a chosen Tatva AI picture may carry `facts`. Installed builds parse one strictly. */
  selectionFacts: 'selection_facts',
  /**
   * INT-02: a chosen Tatva AI picture may carry `source`, the design it came from. Installed builds
   * parse one strictly.
   */
  selectionSource: 'selection_source',
  /** AI-12: a shared or received room design may carry `style`. Pages from before it parse strictly. */
  conceptStyle: 'concept_style',
  /**
   * PT-04 FR-2: a board item's likes may say `lighting`, `storage` and `whole_look`. Older builds
   * parse the reasons as a closed list, so they are sent only the first five.
   */
  likeAspects: 'like_aspects',
  /**
   * A library picture may say `ai_reference`, and a workspace reference may come from a
   * `collection_item`. Older builds parse the picture strictly and the kinds of source closed.
   */
  libraryReferences: 'library_references',
  /** PT-05 FR-8: a board's activity line may carry `section_name` and `ideas`. Same reason. */
  boardActivity: 'board_activity',
  /** A shortlist face may say `is_sample`. Older builds parse a face strictly. Same reason. */
  shortlistSample: 'shortlist_sample',
  /** A Tatva AI run in a list may carry `cover_file_id`. Older builds parse a run strictly. */
  aiRunCover: 'ai_run_cover',
  /** A chat's professional may carry `standing`. Older builds parse the counterpart strictly. */
  chatStanding: 'chat_standing',
  /**
   * INT-03 FR-8: a look with too few professionals in the chosen city may also show nearby cities,
   * named in `widened`. Older builds parse the answer strictly, so for them it stays in the city.
   */
  lookNearby: 'look_nearby',
  /** QA-05: a milestone may carry `owner`. Installed builds parse a milestone strictly. */
  milestoneOwner: 'milestone_owner',
  /**
   * INT-01: a room design may carry `home_project_id`, the home project it is filed in. Installed
   * builds parse a design strictly.
   */
  designProject: 'design_project',
  /**
   * UX-05: `GET /home-projects/:id` may carry `onboarding_answers`. Installed builds parse a project
   * strictly.
   */
  onboardingAnswers: 'onboarding_answers',
  /** PT-10: an open rights case may carry `held`. Installed builds parse a case strictly. */
  rightsHeld: 'rights_held',
  /**
   * AI-02: a design may say whether it kept the room, and a run how many it held back, that it is
   * drawing again, and `IMAGE_GATE_HELD`. Installed builds parse all of them strictly.
   */
  aiGate: 'ai_gate',
} as const;

export const API_PREFIX = '/api/v1';
export const ADMIN_PREFIX = '/api/v1/admin';

/** UUID of any version with the RFC 4122 variant; used for request ids and idempotency keys. */
export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
