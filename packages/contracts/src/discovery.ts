import { ImageCrop, ImagePair, RoomType } from './portfolio';
import { ConversationStatus, ConversationSummary } from './conversations';
import { CategoryRef, LocalityRef, PublicImage, ServiceRef } from './refs';
import { ProBudgetBand, WorkLanguage } from './professionals';
import { CitySlug } from './taxonomy';
import { VerificationDocType } from './verification';
import { z } from './zod';

/**
 * P8 Discovery and public web (08 §2.5, §2.16; SRS DISCOVERY-001 to 021, SEO-001 to 011;
 * P8-PLAN §5). Public payloads carry only public fields (PROFILE-017): never a phone number,
 * email, GSTIN, COA number, document, reference, score, rating, price or private file key.
 */

const isoInstant = z.iso.datetime({ offset: false });
const id = z.uuid();

/** A category or locality given by id or slug (both are lower-case `[a-z0-9-]`). */
const SlugOrId = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

// ---------------------------------------------------------------------------------------------
// Settings (07 §8.5)

/** `discovery.search`: pg_trgm thresholds (DISCOVERY-002, seed 001). */
export const DiscoverySearchSetting = z
  .object({
    similarity_threshold: z.number().min(0).max(1),
    word_similarity_threshold: z.number().min(0).max(1),
  })
  .strict();
export type DiscoverySearchSetting = z.infer<typeof DiscoverySearchSetting>;

/** `discovery.launch`: categories listed only from this many public professionals (D-P8-07). */
export const DiscoveryLaunchSetting = z
  .object({ min_public_per_category: z.number().int().min(0) })
  .strict();
export type DiscoveryLaunchSetting = z.infer<typeof DiscoveryLaunchSetting>;

/** `discovery.timeouts`: statement timeout for discovery reads (DISCOVERY-017, D-P8-13). */
export const DiscoveryTimeoutsSetting = z
  .object({ statement_ms: z.number().int().min(100).max(30_000) })
  .strict();
export type DiscoveryTimeoutsSetting = z.infer<typeof DiscoveryTimeoutsSetting>;

// ---------------------------------------------------------------------------------------------
// Search text (DISCOVERY-002)

/** NFC, trim, lower case, internal whitespace collapsed (08 §2.5 VALIDATION). */
export function normaliseSearchText(raw: string): string {
  return raw.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Six or more consecutive digits: phone numbers are never searched (rule `digits_not_allowed`). */
export function hasDigitRun(text: string): boolean {
  return /[0-9]{6,}/.test(text);
}

/** The search text after normalisation: 2 to 100 characters, no run of 6 digits. */
export const SearchText = z
  .string()
  .max(400)
  .transform(normaliseSearchText)
  .pipe(
    z
      .string()
      .min(2)
      .max(100)
      .refine((t) => !hasDigitRun(t), { message: 'digits_not_allowed' }),
  );

export const YearsMin = z.union([z.literal(3), z.literal(5), z.literal(10)]);
export type YearsMin = z.infer<typeof YearsMin>;

export const DISCOVERY_PAGE = { default: 20, max: 50, max_localities: 5 } as const;

// ---------------------------------------------------------------------------------------------
// Requests

/**
 * Query of `GET /professionals`: structured filters only (MVP-D-077). Unknown keys, including
 * `q` and `availability`, are refused with 400 (`.strict()`). `locality` repeats up to 5.
 */
export const ListProfessionalsQuery = z
  .object({
    category: SlugOrId.optional(),
    locality: z
      .union([SlugOrId, z.array(SlugOrId)])
      .transform((v) => (Array.isArray(v) ? v : [v]))
      .pipe(z.array(SlugOrId).max(DISCOVERY_PAGE.max_localities))
      .optional(),
    years_min: z
      .enum(['3', '5', '10'])
      .transform((v) => Number(v) as YearsMin)
      .optional(),
    count_only: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    cursor: z.string().min(1).max(1024).optional(),
    limit: z.coerce.number().int().min(1).max(DISCOVERY_PAGE.max).optional(),
  })
  .strict();
export type ListProfessionalsQuery = z.infer<typeof ListProfessionalsQuery>;

/** Body of `POST /professionals/search`: the text travels only here (08 §2.5). */
export const SearchProfessionalsBody = z
  .object({
    q: SearchText,
    category: SlugOrId.optional(),
    locality: z.array(SlugOrId).max(DISCOVERY_PAGE.max_localities).optional(),
    years_min: YearsMin.optional(),
    count_only: z.boolean().optional(),
    cursor: z.string().min(1).max(1024).optional(),
    limit: z.number().int().min(1).max(DISCOVERY_PAGE.max).optional(),
  })
  .strict();
export type SearchProfessionalsBody = z.infer<typeof SearchProfessionalsBody>;

/** Path of `GET /professionals/{slug}` (SEO-001). Reserved slugs answer 404 like unknown ones. */
export const PublicSlug = z
  .string()
  .max(100)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
/**
 * Slugs that never name a professional (SEO-001): `me`, `search`, anything starting `former-`,
 * and the routes of their own under `/professionals`: `requirements` (D-P8-63) and the website's
 * `register`, `look`, `checklist` and `shortlist`.
 */
export const RESERVED_SLUGS = [
  'me',
  'search',
  'requirements',
  'register',
  'look',
  'checklist',
  'shortlist',
] as const;
export function isReservedSlug(slug: string): boolean {
  return (RESERVED_SLUGS as readonly string[]).includes(slug) || slug.startsWith('former-');
}

// ---------------------------------------------------------------------------------------------
// Shared parts

export { CategoryRef, LocalityRef, PublicImage, ServiceRef } from './refs';

// ---------------------------------------------------------------------------------------------
// Lists (H-30, H-31, H-10 rail)

/** One result card (DISCOVERY-007). `first_reply_median_s` only after 10 enquiries. */
export const ProfessionalCard = z
  .object({
    id,
    slug: z.string(),
    display_name: z.string(),
    business_name: z.string().nullable(),
    primary_category: CategoryRef,
    categories: z.array(CategoryRef),
    localities: z.array(LocalityRef),
    years_experience: z.number().int().min(0).nullable(),
    cover: PublicImage.nullable(),
    verified_at: isoInstant,
    first_reply_median_s: z.number().int().min(0).nullable(),
    /** First-open (0.33.0, D-FO-01): a labelled staging sample; the app and web show "Sample". */
    is_sample: z.boolean(),
  })
  .strict();
export type ProfessionalCard = z.infer<typeof ProfessionalCard>;

export const MatchedKind = z.enum(['category', 'locality', 'professional_name', 'service', 'none']);
export type MatchedKind = z.infer<typeof MatchedKind>;

export const DiscoveryMatch = z
  .object({
    matched_kind: MatchedKind,
    matched_category_id: id.nullable(),
    matched_service_id: id.nullable(),
    matched_locality_id: id.nullable(),
  })
  .strict();
export type DiscoveryMatch = z.infer<typeof DiscoveryMatch>;

/** Zero results never dead-end (DISCOVERY-008, MVP-D-058; "related" as D-P8-10). */
export const DiscoverySuggestions = z
  .object({
    related_categories: z
      .array(CategoryRef.extend({ count: z.number().int().positive() }).strict())
      .max(5),
    all_gurugram: z
      .object({ count: z.number().int().min(0) })
      .strict()
      .nullable(),
  })
  .strict();
export type DiscoverySuggestions = z.infer<typeof DiscoverySuggestions>;

/**
 * First page only. `ordering_explained` is the server's published ordering text (DISCOVERY-004);
 * null makes the app show the "text missing" state rather than invent one.
 */
export const DiscoveryMeta = z
  .object({
    ordering_explained: z.string().nullable(),
    result_count: z.number().int().min(0),
    match: DiscoveryMatch,
    suggestions: DiscoverySuggestions.nullable(),
  })
  .strict();
export type DiscoveryMeta = z.infer<typeof DiscoveryMeta>;

export const ProfessionalList = z
  .object({
    data: z.array(ProfessionalCard),
    next_cursor: z.string().nullable(),
    meta: DiscoveryMeta.nullable(),
  })
  .strict();
export type ProfessionalList = z.infer<typeof ProfessionalList>;

export const ProfessionalCount = z.object({ count: z.number().int().min(0) }).strict();
export type ProfessionalCount = z.infer<typeof ProfessionalCount>;

// ---------------------------------------------------------------------------------------------
// Profile (H-32, H-33, WEB-PROFILE)

/** One check H-33 lists (D-P8-50): its own date, or null to fall back to the verification month. */
export const PublicCheck = z
  .object({
    kind: z.enum(['gov_photo_id', 'business_proof', 'references', 'coa']),
    doc_type: VerificationDocType.nullable(),
    count: z.number().int().positive().nullable(),
    checked_at: isoInstant.nullable(),
  })
  .strict();
export type PublicCheck = z.infer<typeof PublicCheck>;

/** `VerificationFacts` (P7) plus the per-check rows H-33 draws (D-P8-50). */
export const PublicVerification = z
  .object({
    verified_at: isoInstant,
    checked_doc_types: z.array(VerificationDocType),
    coa_checked_at: isoInstant.nullable(),
    references_confirmed: z.number().int().min(0),
    checks: z.array(PublicCheck),
  })
  .strict();
export type PublicVerification = z.infer<typeof PublicVerification>;

export const ContactDisabledReason = z.enum([
  'blocked',
  'declined_wait',
  'own_profile',
  'account_restricted',
]);
export type ContactDisabledReason = z.infer<typeof ContactDisabledReason>;

/**
 * Signed-in callers only (08 §2.5). Saved professionals and follow are cut (MVP-D-119), so
 * `saved` and `following` are false. The conversation fields describe the viewer's conversation
 * with this professional, filled for a signed-in homeowner since P9 (D-P8-19).
 */
export const ProfileViewer = z
  .object({
    is_self: z.boolean(),
    saved: z.boolean().nullable(),
    conversation_id: id.nullable(),
    conversation_status: ConversationStatus.nullable(),
    can_contact: z.boolean(),
    contact_disabled_reason: ContactDisabledReason.nullable(),
    reenquiry_after: isoInstant.nullable(),
    following: z.boolean(),
    /** When the viewer reported this professional, while the report is open (D-P10-25). */
    reported_at: isoInstant.nullable(),
  })
  .strict();
export type ProfileViewer = z.infer<typeof ProfileViewer>;

export const PublicProjectSummary = z
  .object({
    id,
    title: z.string(),
    room_type: RoomType.nullable(),
    cover: PublicImage.nullable(),
    image_count: z.number().int().min(0),
    ai_edited: z.boolean(),
    first_published_at: isoInstant,
  })
  .strict();
export type PublicProjectSummary = z.infer<typeof PublicProjectSummary>;

export const ProfessionalProfile = z
  .object({
    id,
    slug: z.string(),
    display_name: z.string(),
    business_name: z.string().nullable(),
    headline: z.string().nullable(),
    bio: z.string().nullable(),
    primary_category: CategoryRef,
    categories: z.array(CategoryRef),
    services: z.array(ServiceRef),
    localities: z.array(LocalityRef),
    years_experience: z.number().int().min(0).nullable(),
    team_size: z.number().int().min(1).nullable(),
    cover: PublicImage.nullable(),
    verification: PublicVerification,
    first_reply_median_s: z.number().int().min(0).nullable(),
    projects: z.array(PublicProjectSummary),
    share_url: z.string().min(1),
    viewer: ProfileViewer.nullable(),
    /** First-open (0.33.0, D-FO-01): a labelled staging sample; the app and web show "Sample". */
    is_sample: z.boolean(),
  })
  .strict();
export type ProfessionalProfile = z.infer<typeof ProfessionalProfile>;

/** HZ-02 (FR-4): the preview banner, the one sentence the owner sees above their preview. */
export const PROFILE_PREVIEW_BANNER = 'Only you can see this preview';

/**
 * `GET /professionals/me/preview` (HZ-02): the owner's profile exactly as the public route builds
 * it, listed or not, under the preview banner. A wrapper, so the strict public profile gains no
 * field that installed apps would refuse.
 */
export const ProfessionalPreview = z
  .object({
    preview_of: z.literal('draft'),
    banner: z.string(),
    // The one difference from the public profile: a profile not yet verified has no verification
    // date (public profiles are always verified).
    profile: ProfessionalProfile.extend({
      verification: PublicVerification.extend({ verified_at: isoInstant.nullable() }).strict(),
    }).strict(),
  })
  .strict();
export type ProfessionalPreview = z.infer<typeof ProfessionalPreview>;

/** Body of the 301 for a previous slug (SEO-001, D-P8-18). */
export const CanonicalSlug = z.object({ canonical_slug: z.string() }).strict();
export type CanonicalSlug = z.infer<typeof CanonicalSlug>;

// ---------------------------------------------------------------------------------------------
// Project (H-34, the web project page)

export const PublicProjectImage = z
  .object({
    id,
    file_id: id,
    url: z.string().min(1),
    width: z.number().int().positive().nullable(),
    height: z.number().int().positive().nullable(),
    alt: z.string(),
    caption: z.string().nullable(),
    crop: ImageCrop.nullable(),
    pair: ImagePair.nullable(),
  })
  .strict();
export type PublicProjectImage = z.infer<typeof PublicProjectImage>;

/**
 * The signed-in viewer's relation to a project (H-34, P10): contact is off across a block
 * (MVP-D-041, D-P10-14) and the reporter sees their own open report (D-P10-25). Null for guests
 * and the public web.
 */
export const ProjectViewer = z
  .object({
    is_self: z.boolean(),
    can_contact: z.boolean(),
    contact_disabled_reason: ContactDisabledReason.nullable(),
    reported_at: isoInstant.nullable(),
  })
  .strict();
export type ProjectViewer = z.infer<typeof ProjectViewer>;

export const PortfolioProjectPublic = z
  .object({
    id,
    title: z.string(),
    room_type: RoomType.nullable(),
    locality: LocalityRef.nullable(),
    year: z.number().int().nullable(),
    description: z.string().nullable(),
    ai_edited: z.boolean(),
    first_published_at: isoInstant,
    professional: z
      .object({ id, slug: z.string(), display_name: z.string(), primary_category: CategoryRef })
      .strict(),
    images: z.array(PublicProjectImage),
    cover_image_id: id.nullable(),
    viewer: ProjectViewer.nullable(),
    /** First-open (0.33.0, D-FO-01): a labelled staging sample; the app and web show "Sample". */
    is_sample: z.boolean(),
  })
  .strict();
export type PortfolioProjectPublic = z.infer<typeof PortfolioProjectPublic>;

// ---------------------------------------------------------------------------------------------
// Home (H-10)

/**
 * `GET /home` (08 §2.5). `conversations` holds the homeowner's most recent conversations for
 * the H-11 slot (P9, D-P9-36); consultations and follow updates are cut (MVP-D-119), so those
 * lists are empty. `is_first_run` is true until the homeowner has a conversation (D-P8-40).
 */
export const HomeFeed = z
  .object({
    categories: z.array(CategoryRef.extend({ sort_order: z.number().int() }).strict()),
    near_you: z
      .object({
        locality: LocalityRef.nullable(),
        professionals: z.array(ProfessionalCard).max(10),
      })
      .strict(),
    conversations: z.array(ConversationSummary).max(10),
    upcoming_consultations: z.array(z.unknown()).max(0),
    updates: z.array(z.unknown()).max(0),
    is_first_run: z.boolean(),
  })
  .strict();
export type HomeFeed = z.infer<typeof HomeFeed>;

// ---------------------------------------------------------------------------------------------
// Sitemap (SEO-007)

/**
 * G-04 (0.138.0): `pages` (the editorial pages that exist with the current switches) and `guides`
 * (help pages) join the three database lists. Their `lastmod` is the date the page's words last
 * changed (`SITE_PAGES` in `site.ts`), never a build time.
 */
// G-07 (0.141.0): `collections` (live nodes and collections above the thin-page rule) and `designs`.
export const SitemapKind = z.enum([
  'listings',
  'professionals',
  'projects',
  'pages',
  'guides',
  'collections',
  'designs',
]);
export type SitemapKind = z.infer<typeof SitemapKind>;

export const SitemapEntries = z
  .object({
    entries: z
      .array(z.object({ path: z.string().startsWith('/'), lastmod: isoInstant }).strict())
      .max(50_000),
  })
  .strict();
export type SitemapEntries = z.infer<typeof SitemapEntries>;

// ---------------------------------------------------------------------------------------------
// Leads (08 §2.16)

export const LeadKind = z.enum([
  'pro_interest',
  'homeowner_interest',
  'category_waitlist',
  'contact',
]);
export type LeadKind = z.infer<typeof LeadKind>;

const Token = z.string().regex(/^[a-z0-9_-]{1,40}$/);

/** `utm` values that are not plain tokens are dropped to null (13 §2.2). */
const UtmValue = z
  .string()
  .max(200)
  .optional()
  .nullable()
  .transform((v) => (v && Token.safeParse(v).success ? v : null));

/**
 * `POST /leads` body. Honeypot `website_url` filled means 202 and nothing stored (the API checks
 * it before this schema's other rules matter). Per-kind rules (10 X-3): `contact` needs
 * `message`, `category_waitlist` needs `category_id`; every kind needs a phone or an email.
 */
export const CreateLead = z
  .object({
    kind: LeadKind,
    name: z.string().trim().min(1).max(80).optional(),
    phone: z.string().min(10).max(20).optional(),
    email: z.email().max(254).optional(),
    category_id: id.optional(),
    locality_id: id.optional(),
    message: z.string().trim().min(1).max(1000).optional(),
    source: Token.optional(),
    utm: z.object({ source: UtmValue, medium: UtmValue, campaign: UtmValue }).strict().optional(),
    consent_notice_id: id,
    website_url: z.string().max(500).optional(),
  })
  .strict()
  .superRefine((b, ctx) => {
    if (!b.phone && !b.email) {
      ctx.addIssue({ code: 'custom', message: 'contact_required', path: ['phone'] });
    }
    if (b.kind === 'contact' && !b.message) {
      ctx.addIssue({ code: 'custom', message: 'message_required', path: ['message'] });
    }
    if (b.kind === 'category_waitlist' && !b.category_id) {
      ctx.addIssue({ code: 'custom', message: 'category_required', path: ['category_id'] });
    }
  });
export type CreateLead = z.infer<typeof CreateLead>;

export const LeadCreated = z.object({ lead_id: id }).strict();
export type LeadCreated = z.infer<typeof LeadCreated>;

// ---------------------------------------------------------------------------------------------
// Taxonomy (D-P8-62)

/**
 * `GET /taxonomy/categories?listed=true`: only the categories listed publicly (active, with at
 * least `discovery.launch.min_public_per_category` public professionals, D-P8-07). The response
 * shape is unchanged, so installed apps that parse it strictly keep working.
 */
export const CategoriesQuery = z.object({ listed: z.enum(['true', 'false']).optional() }).strict();
export type CategoriesQuery = z.infer<typeof CategoriesQuery>;

/**
 * `GET /discovery/revision` (TATVA-DOCS/51-PROFESSIONAL-MARKETPLACE, build spec B): one opaque value
 * that changes whenever what the marketplace shows could have changed. An open screen compares it
 * every few seconds and reads its list or profile again only when it differs.
 */
export const DiscoveryRevision = z.object({ revision: z.string().min(1).max(64) }).strict();
export type DiscoveryRevision = z.infer<typeof DiscoveryRevision>;

// ---------------------------------------------------------------------------------------------
// HZ-06 directory v2: the filter vocabulary and explained results

/** Reply-time filter: only professionals with at least 10 measured first replies qualify. */
export const DirectoryRespondsWithin = z.union([z.literal(24), z.literal(48)]);
export type DirectoryRespondsWithin = z.infer<typeof DirectoryRespondsWithin>;

/** Six-digit Indian pincode, first digit 1 to 9 (India Post). */
export const DirectoryPincode = z.string().regex(/^[1-9][0-9]{5}$/);

/** Rating filter: the average of published reviews, only for profiles with enough of them. */
export const DirectoryMinRating = z.union([z.literal(3), z.literal(4), z.literal(4.5)]);
export type DirectoryMinRating = z.infer<typeof DirectoryMinRating>;
/** A rating counts in the filter from this many published reviews. */
export const DIRECTORY_RATING_MIN_REVIEWS = 3;

/**
 * `POST /professionals/directory` (HZ-06, behind `mvx_directory_v2`; 404 while off). A new route,
 * so `GET /professionals` and `POST /professionals/search` keep their strict shapes for installed
 * apps. Hard filters exclude; they never rank. The order stays the four published keys then id.
 * This is the vocabulary a describe-it search (PT-06) must emit.
 */
export const DirectoryQuery = z
  .object({
    q: SearchText.optional(),
    category: SlugOrId.optional(),
    locality: z.array(SlugOrId).max(DISCOVERY_PAGE.max_localities).optional(),
    years_min: YearsMin.optional(),
    budget_band: ProBudgetBand.optional(),
    languages: z.array(WorkLanguage).min(1).max(10).optional(),
    style_ids: z.array(id).min(1).max(3).optional(),
    responds_within: DirectoryRespondsWithin.optional(),
    pincode: DirectoryPincode.optional(),
    /** INT-01 FR-6: only professionals who work in an area of this city. No installed app sends it. */
    city: CitySlug.optional(),
    /** Ignored while reviews are off. */
    min_rating: DirectoryMinRating.optional(),
    /** With `min_rating`: keep profiles that have fewer than 3 reviews too. */
    include_new: z.boolean().optional(),
    /** "Match my saved ideas": signed-in members only; guests are answered without it. */
    match_saved: z.boolean().optional(),
    count_only: z.boolean().optional(),
    cursor: z.string().min(1).max(1024).optional(),
    limit: z.number().int().min(1).max(DISCOVERY_PAGE.max).optional(),
  })
  .strict();
export type DirectoryQuery = z.infer<typeof DirectoryQuery>;

/**
 * A directory card: the public card plus why it is shown (at most 3 facts from the filters used),
 * the lowest published typical price, the measured reply time in hours (a sample of 10 or more)
 * and the claims Tatva staff checked. Never a score, a rating that does not exist or paid placement.
 */
export const DirectoryCard = ProfessionalCard.extend({
  why: z.array(z.string()).max(3),
  price_from_paise: z.number().int().min(0).nullable(),
  price_basis: z.string().nullable(),
  reply_hours: z.number().int().min(1).nullable(),
  /** Both null while reviews are off; the average is null with no published review. */
  rating_avg: z.number().min(1).max(5).nullable(),
  review_count: z.number().int().min(0).nullable(),
}).strict();
export type DirectoryCard = z.infer<typeof DirectoryCard>;

export const DirectoryFilterKey = z.enum([
  'category',
  'locality',
  'years_min',
  'budget_band',
  'languages',
  'style_ids',
  'min_rating',
  'responds_within',
  'pincode',
  /** Answered only to a query that sent `city`. */
  'city',
]);
export type DirectoryFilterKey = z.infer<typeof DirectoryFilterKey>;

export const DirectoryMeta = z
  .object({
    /** The published ordering lines, unchanged (`ORDERING_EXPLAINED`). */
    ordering_explained: z.string(),
    /** One plain line per active filter ("Budget: 5 to 15 lakh rupees"). */
    filter_lines: z.array(z.string()),
    result_count: z.number().int().min(0),
    /**
     * For each active filter that hides anyone: how many would show with that one removed. Always
     * more than `result_count`; before HZ-06 FR-7 it was filled only when nothing matched.
     */
    relax: z.array(
      z.object({ filter: DirectoryFilterKey, count: z.number().int().min(1) }).strict(),
    ),
    /** Whether a rating filter can be offered: reviews are on and someone listed has 3 or more. */
    rating_filter: z.boolean(),
    /** Whether this order used the member's saved ideas. */
    match_saved: z.boolean(),
    /** FR-8: what this server's directory understands, so an app sends new keys only then. */
    capabilities: z.array(z.string()),
  })
  .strict();
export type DirectoryMeta = z.infer<typeof DirectoryMeta>;

export const DirectoryList = z
  .object({
    data: z.array(DirectoryCard),
    next_cursor: z.string().nullable(),
    meta: DirectoryMeta.nullable(),
  })
  .strict();
export type DirectoryList = z.infer<typeof DirectoryList>;

/** Words for the filter vocabulary, one source for the API's reasons and the app's chips. */
export const DIRECTORY_BUDGET_LABEL: Readonly<Record<ProBudgetBand, string>> = {
  under_5l: 'Up to 5 lakh rupees',
  '5_to_15l': '5 to 15 lakh rupees',
  '15_to_40l': '15 to 40 lakh rupees',
  '40l_plus': 'Above 40 lakh rupees',
};
export const DIRECTORY_LANGUAGE_LABEL: Readonly<Record<WorkLanguage, string>> = {
  en: 'English',
  hi: 'Hindi',
  mr: 'Marathi',
  gu: 'Gujarati',
  ta: 'Tamil',
  te: 'Telugu',
  kn: 'Kannada',
  ml: 'Malayalam',
  bn: 'Bengali',
  pa: 'Punjabi',
};

// ---------------------------------------------------------------------------------------------
// HZ-06 saved searches (behind `mvx_saved_searches`, 404 while off)

export const SAVED_SEARCH_LIMIT = 10;
export const SAVED_SEARCH_NAME_MAX = 60;

/**
 * The filters a saved search keeps: the directory vocabulary without paging or the count flag, and
 * without `city` (INT-01): the city is the project's, and installed apps read saved searches strictly.
 */
export const SavedSearchQuery = DirectoryQuery.omit({
  city: true,
  cursor: true,
  limit: true,
  count_only: true,
});
export type SavedSearchQuery = z.infer<typeof SavedSearchQuery>;

export const SavedSearchCreate = z
  .object({
    name: z.string().trim().min(1).max(SAVED_SEARCH_NAME_MAX),
    query: SavedSearchQuery,
    /** HZ-06 FR-7: one of the member's own home projects; 404 for any other. */
    home_project_id: z.uuid().nullable().optional(),
  })
  .strict();
export type SavedSearchCreate = z.infer<typeof SavedSearchCreate>;

export const SavedSearch = z
  .object({
    id: z.uuid(),
    name: z.string(),
    query: SavedSearchQuery,
    created_at: z.iso.datetime({ offset: false }),
    /**
     * The home project it was saved for. Sent only when asked (`?include=project`, or a save that
     * names `home_project_id`): this object is strict, so an installed app never receives the key.
     */
    home_project: z.object({ id: z.uuid(), name: z.string() }).strict().nullable().optional(),
  })
  .strict();
export type SavedSearch = z.infer<typeof SavedSearch>;

export const SavedSearchList = z
  .object({ searches: z.array(SavedSearch), limit: z.literal(SAVED_SEARCH_LIMIT) })
  .strict();
export type SavedSearchList = z.infer<typeof SavedSearchList>;

/** `GET /me/saved-searches`: what a newer client asks for on top of the searches. */
export const SavedSearchListQuery = z.object({ include: z.literal('project').optional() });
export type SavedSearchListQuery = z.infer<typeof SavedSearchListQuery>;
