import { CatalogueCategory } from './catalogue';
import { WorkspaceRoomType } from './room-types';
import { STYLE_SLUGS, StyleSlug } from './style-specs';
import { ColourMood, FurnishingLevel, PreservationMode, WorkspaceBudgetBand } from './workspace';
import { z } from './zod';

/**
 * AI-03 (FR-3, FR-4): one preset per room so a member sees three choices, not thirty. Selecting a
 * room fills the draft settings with these values and says so ("We chose these for a living room.
 * Change anything."); nothing here is hidden or locked except the protected items. Display names
 * and words live in the apps' copy; this holds only values.
 *
 * Style choice: the first default style always lists the room in its `best_room_types`
 * (`STYLE_SPECS`), Indian styles first where one fits. Vastu guidance starts on for the rooms where
 * Indian homes most often ask for it. Preservation starts Strict where fixed services (plumbing,
 * gas, the mandir) make a moved wall or fixture costly or wrong.
 */
export const PresetRoomType = WorkspaceRoomType.exclude(['auto']);
export type PresetRoomType = z.infer<typeof PresetRoomType>;

/** Items Tatva AI never alters, replaces or generates in that room (FR-4). */
export const ProtectedItem = z.enum(['mandir', 'idols', 'sacred_symbols']);
export type ProtectedItem = z.infer<typeof ProtectedItem>;

/** Never generated in any room (FR-4): people and pets. */
export const NEVER_GENERATED = ['people', 'pets'] as const;

export const RoomPreset = z
  .object({
    room_type: PresetRoomType,
    default_styles: z.array(StyleSlug).length(3),
    colour_mood: ColourMood,
    preservation: PreservationMode,
    furnishing: FurnishingLevel,
    budget_band: WorkspaceBudgetBand,
    vastu_default: z.boolean(),
    protected: z.array(ProtectedItem),
    typical_items: z.array(CatalogueCategory).min(1).max(8),
  })
  .strict();
export type RoomPreset = z.infer<typeof RoomPreset>;

const preset = (p: RoomPreset): RoomPreset => p;

export const ROOM_PRESETS: readonly RoomPreset[] = [
  preset({
    room_type: 'living',
    default_styles: ['contemporary-indian', 'modern-indian', 'japandi'],
    colour_mood: 'warm_neutrals',
    preservation: 'flexible',
    furnishing: 'moderate',
    budget_band: 'mid',
    vastu_default: true,
    protected: [],
    typical_items: ['sofa', 'coffee_table', 'tv_unit', 'rug', 'side_table', 'console_table'],
  }),
  preset({
    room_type: 'bedroom_master',
    default_styles: ['contemporary-indian', 'japandi', 'transitional'],
    colour_mood: 'warm_neutrals',
    preservation: 'flexible',
    furnishing: 'moderate',
    budget_band: 'mid',
    vastu_default: true,
    protected: [],
    typical_items: ['bed', 'wardrobe', 'side_table', 'dresser', 'rug'],
  }),
  preset({
    room_type: 'bedroom_kids',
    default_styles: ['scandinavian', 'minimal', 'biophilic'],
    colour_mood: 'light_airy',
    preservation: 'flexible',
    furnishing: 'moderate',
    budget_band: 'mid',
    vastu_default: false,
    protected: [],
    typical_items: ['cot', 'bed', 'wardrobe', 'desk', 'bookshelf', 'chair'],
  }),
  preset({
    room_type: 'bedroom_guest',
    default_styles: ['japandi', 'minimal', 'transitional'],
    colour_mood: 'light_airy',
    preservation: 'flexible',
    furnishing: 'minimal',
    budget_band: 'simple',
    vastu_default: false,
    protected: [],
    typical_items: ['bed', 'wardrobe', 'side_table'],
  }),
  preset({
    room_type: 'kitchen_modular',
    default_styles: ['minimal', 'scandinavian', 'rustic'],
    colour_mood: 'light_airy',
    preservation: 'strict',
    furnishing: 'moderate',
    budget_band: 'mid',
    vastu_default: true,
    protected: [],
    typical_items: ['kitchen_base', 'kitchen_wall', 'appliance', 'cabinet'],
  }),
  preset({
    room_type: 'dining',
    default_styles: ['contemporary-indian', 'modern-indian', 'mid-century-modern'],
    colour_mood: 'warm_neutrals',
    preservation: 'flexible',
    furnishing: 'moderate',
    budget_band: 'mid',
    vastu_default: false,
    protected: [],
    typical_items: ['dining_set', 'dining_table', 'dining_chair', 'console_table', 'cabinet'],
  }),
  preset({
    room_type: 'pooja',
    default_styles: ['traditional-indian', 'modern-indian', 'minimal'],
    colour_mood: 'warm_neutrals',
    preservation: 'strict',
    furnishing: 'minimal',
    budget_band: 'mid',
    vastu_default: true,
    protected: ['mandir', 'idols', 'sacred_symbols'],
    typical_items: ['pooja_unit', 'cabinet'],
  }),
  preset({
    room_type: 'study_home_office',
    default_styles: ['japandi', 'minimal', 'mid-century-modern'],
    colour_mood: 'cool_neutrals',
    preservation: 'flexible',
    furnishing: 'moderate',
    budget_band: 'mid',
    vastu_default: false,
    protected: [],
    typical_items: ['desk', 'chair', 'bookshelf', 'cabinet'],
  }),
  preset({
    room_type: 'balcony',
    default_styles: ['biophilic', 'mediterranean', 'rustic'],
    colour_mood: 'earthy',
    preservation: 'flexible',
    furnishing: 'minimal',
    budget_band: 'simple',
    vastu_default: false,
    protected: [],
    typical_items: ['chair', 'bench', 'side_table', 'rug'],
  }),
  preset({
    room_type: 'utility',
    default_styles: ['biophilic', 'minimal', 'scandinavian'],
    colour_mood: 'light_airy',
    preservation: 'strict',
    furnishing: 'minimal',
    budget_band: 'simple',
    vastu_default: false,
    protected: [],
    typical_items: ['cabinet', 'appliance', 'shoe_rack'],
  }),
  preset({
    room_type: 'bathroom',
    default_styles: ['minimal', 'mediterranean', 'japandi'],
    colour_mood: 'light_airy',
    preservation: 'strict',
    furnishing: 'minimal',
    budget_band: 'mid',
    vastu_default: false,
    protected: [],
    typical_items: ['vanity', 'cabinet'],
  }),
  preset({
    room_type: 'foyer',
    default_styles: ['contemporary-indian', 'modern-indian', 'art-deco'],
    colour_mood: 'warm_neutrals',
    preservation: 'flexible',
    furnishing: 'minimal',
    budget_band: 'mid',
    vastu_default: false,
    protected: [],
    typical_items: ['console_table', 'shoe_rack', 'bench', 'rug'],
  }),
  preset({
    room_type: 'multi_purpose',
    default_styles: ['scandinavian', 'industrial', 'biophilic'],
    colour_mood: 'light_airy',
    preservation: 'flexible',
    furnishing: 'moderate',
    budget_band: 'mid',
    vastu_default: false,
    protected: [],
    typical_items: ['sofa', 'desk', 'chair', 'bookshelf', 'rug'],
  }),
];

export const ROOM_PRESET_BY_TYPE: ReadonlyMap<PresetRoomType, RoomPreset> = new Map(
  ROOM_PRESETS.map((p) => [p.room_type, p]),
);

/**
 * `ai.styles_tested` (AI-03 section 8, written by the AI-11 decision step): the styles that passed
 * the quality check (`AI-Q3`). No stored row means none is tested yet, so every look shows as early.
 */
export const AiStylesTestedSetting = z
  .object({ slugs: z.array(StyleSlug).max(STYLE_SLUGS.length), tested_at: z.iso.date() })
  .strict();
export type AiStylesTestedSetting = z.infer<typeof AiStylesTestedSetting>;

/**
 * `GET /workspace/presets` (AI-03, new): the 13 presets, the styles tested so far (`tested_styles`,
 * empty until AI-11 records them) and when. The tested list is here rather than on
 * `GET /workspace/styles`, which installed apps read strictly.
 */
export const WorkspacePresets = z
  .object({
    presets: z.array(RoomPreset),
    tested_styles: z.array(StyleSlug),
    tested_at: z.iso.date().nullable(),
    never_generated: z.array(z.enum(NEVER_GENERATED)),
  })
  .strict();
export type WorkspacePresets = z.infer<typeof WorkspacePresets>;
