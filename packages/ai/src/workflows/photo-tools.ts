import type { AiCapability } from '@tatva/contracts';
import type { WorkflowId } from './types';

/**
 * AHS-P06.1: the AI Houses photo tools our research confirmed (doc 01 section 6.1, matrix rows
 * with confirmed `yes`, confidence High), mapped onto what Tatva already has. Every tool runs on an
 * existing capability and an existing workflow; no capability is added (each one below carries its
 * tool). The names in `ai_houses_name` are the competitor's panel names, kept only so the research
 * matrix can be checked against this table; Tatva shows its own names and never copies their
 * prompts, copy or pictures.
 *
 * Everything a person can reach from this table sits behind `features.ahs_photo_tools` (off in
 * every environment until counsel, D-AHS-06). This file is data: it runs nothing.
 */

/** The fixed settings order every Tatva AI photo tool follows (doc 02 section 14, doc 23 s5.2). */
export const PHOTO_TOOL_STEPS = [
  'photo',
  'room_type',
  'room_state',
  'style',
  'reference',
  'mask',
  'lighting',
  'keep_unchanged',
  'note',
  'generate',
] as const;
export type PhotoToolStep = (typeof PHOTO_TOOL_STEPS)[number];

/** The AHS-P06 part that builds a tool's screen, or `existing` when today's screen already has it. */
export type PhotoToolPart = 'AHS-P06.1' | 'AHS-P06.3' | 'AHS-P06.5' | 'AHS-P06.6' | 'existing';

export interface PhotoTool {
  /** Tatva's own id for the tool. */
  id: string;
  /** The competitor's panel name as recorded in the research matrix (for reconciliation only). */
  ai_houses_name: string;
  /** The existing capability that makes the picture. */
  capability: AiCapability;
  /** The existing workflow whose step runs that capability. */
  workflow: WorkflowId;
  /** The steps the screen shows, always in `PHOTO_TOOL_STEPS` order. */
  settings_order: readonly PhotoToolStep[];
  /** The person marks the area to change (the masked edit path and Tatva's composite step). */
  needs_mask: boolean;
  /** The core flow needs a reference picture (a style, a product or a material). */
  needs_reference: boolean;
  part: PhotoToolPart;
  /**
   * The prompt row the tool's words live in. `c13` (seed 156, inactive) states the room state;
   * `c14` (seed 164, inactive, AHS-P06.5 part 2) states the redesign tool, the base kind and the
   * member's own item pictures;
   * `c15` (seed 167, inactive, AHS-P06.6) states the guided flows: room renovation and old home
   * renewal in two passes, and the front of a house;
   * `e8` (seed 162, inactive, AHS-P06.5) states what a reference picture is for in an edit;
   * null: the tool uses the capability's active row and its part seeds its own version when it is
   * built (an unconsumed prompt row would be a trap for whoever activates it).
   */
  prompt_version: string | null;
}

const REDESIGN = { capability: 'room_redesign', workflow: 'room_redesign' } as const;
/** AHS-P06.6: both picture passes run on `room_redesign`; the workflow adds the person's choice. */
const TWO_PASS = { capability: 'room_redesign', workflow: 'two_pass_renovation' } as const;
const EDIT = { capability: 'room_edit', workflow: 'region_edit' } as const;

export const PHOTO_TOOLS: readonly PhotoTool[] = [
  {
    id: 'style_change',
    ai_houses_name: 'Interior Style Conversion',
    ...REDESIGN,
    settings_order: [
      'photo',
      'room_type',
      'room_state',
      'style',
      'keep_unchanged',
      'note',
      'generate',
    ],
    needs_mask: false,
    needs_reference: false,
    part: 'AHS-P06.1',
    prompt_version: 'c13',
  },
  {
    id: 'room_renovation',
    ai_houses_name: 'Real-Room Renovation',
    ...TWO_PASS,
    settings_order: [
      'photo',
      'room_type',
      'room_state',
      'style',
      'reference',
      'keep_unchanged',
      'note',
      'generate',
    ],
    needs_mask: false,
    needs_reference: false,
    part: 'AHS-P06.6',
    prompt_version: 'c15',
  },
  {
    id: 'old_home_renewal',
    ai_houses_name: 'Old House Renovation',
    ...TWO_PASS,
    settings_order: [
      'photo',
      'room_type',
      'room_state',
      'style',
      'reference',
      'keep_unchanged',
      'note',
      'generate',
    ],
    needs_mask: false,
    needs_reference: false,
    part: 'AHS-P06.6',
    prompt_version: 'c15',
  },
  {
    // AHS-P06.6: the outside of Old House Renovation (doc 01 section 6.1). A photo of the front of a
    // house on the existing `room_redesign` capability: an edit of a member's own photo carries an
    // outside view as well as a room (P06.1's table records no capability that cannot). It asks no
    // room type; "What is this building now?" reuses the room state. One pass.
    id: 'exterior_redesign',
    ai_houses_name: 'Old House Renovation (exterior side)',
    ...REDESIGN,
    settings_order: [
      'photo',
      'room_state',
      'style',
      'reference',
      'keep_unchanged',
      'note',
      'generate',
    ],
    needs_mask: false,
    needs_reference: false,
    part: 'AHS-P06.6',
    prompt_version: 'c15',
  },
  {
    id: 'style_from_reference',
    ai_houses_name: 'AI Style Transfer',
    ...REDESIGN,
    settings_order: [
      'photo',
      'room_type',
      'room_state',
      'reference',
      'keep_unchanged',
      'note',
      'generate',
    ],
    needs_mask: false,
    needs_reference: true,
    part: 'AHS-P06.5',
    prompt_version: 'c14',
  },
  {
    id: 'soft_furnishing',
    ai_houses_name: 'Soft Furnishing Design',
    ...REDESIGN,
    settings_order: [
      'photo',
      'room_type',
      'room_state',
      'style',
      'reference',
      'keep_unchanged',
      'note',
      'generate',
    ],
    needs_mask: false,
    needs_reference: false,
    part: 'AHS-P06.5',
    prompt_version: 'c14',
  },
  {
    id: 'furnish_with_items',
    ai_houses_name: 'Smart Interior Furniture Layout',
    ...REDESIGN,
    settings_order: [
      'photo',
      'room_type',
      'room_state',
      'reference',
      'keep_unchanged',
      'note',
      'generate',
    ],
    needs_mask: false,
    needs_reference: true,
    part: 'AHS-P06.5',
    prompt_version: 'c14',
  },
  {
    id: 'lighting_change',
    ai_houses_name: 'AI Indoor Lighting Adjustment & Optimization',
    ...REDESIGN,
    settings_order: [
      'photo',
      'room_type',
      'room_state',
      'lighting',
      'keep_unchanged',
      'note',
      'generate',
    ],
    needs_mask: false,
    needs_reference: false,
    part: 'existing',
    prompt_version: 'c13',
  },
  {
    id: 'time_of_day',
    ai_houses_name: 'AI Light and Shadow Conversion Tool',
    ...REDESIGN,
    settings_order: ['photo', 'room_type', 'room_state', 'lighting', 'keep_unchanged', 'generate'],
    needs_mask: false,
    needs_reference: false,
    part: 'existing',
    prompt_version: 'c13',
  },
  {
    id: 'furniture_swap',
    ai_houses_name: 'Furniture Replacement',
    ...EDIT,
    settings_order: ['photo', 'reference', 'mask', 'keep_unchanged', 'note', 'generate'],
    needs_mask: true,
    needs_reference: false,
    part: 'AHS-P06.5',
    prompt_version: 'e8',
  },
  {
    id: 'add_item',
    ai_houses_name: 'Add Furniture',
    ...EDIT,
    settings_order: ['photo', 'reference', 'mask', 'keep_unchanged', 'note', 'generate'],
    needs_mask: true,
    needs_reference: true,
    part: 'AHS-P06.5',
    prompt_version: 'e8',
  },
  {
    id: 'material_swap',
    ai_houses_name: 'Material Replacement',
    ...EDIT,
    settings_order: ['photo', 'reference', 'mask', 'keep_unchanged', 'note', 'generate'],
    needs_mask: true,
    needs_reference: false,
    part: 'AHS-P06.3',
    prompt_version: 'e8',
  },
  {
    id: 'redraw_area',
    ai_houses_name: 'Partial Redraw',
    ...EDIT,
    settings_order: ['photo', 'mask', 'keep_unchanged', 'note', 'generate'],
    needs_mask: true,
    needs_reference: false,
    part: 'AHS-P06.3',
    prompt_version: null,
  },
];

export type PhotoToolExclusionReason =
  'not_a_home_interior' | 'served_elsewhere' | 'privacy' | 'out_of_scope';

/**
 * Confirmed tools in the redesign, editing and lighting categories that are not photo tools here,
 * each with the reason. Storefront, landscape and stage match AHS-P06.6's exclusions.
 */
export const PHOTO_TOOL_EXCLUSIONS: readonly {
  ai_houses_name: string;
  reason: PhotoToolExclusionReason;
  note: string;
}[] = [
  {
    ai_houses_name: 'AI Storefront Renovation',
    reason: 'not_a_home_interior',
    note: 'Shops are not homes; Tatva serves Indian homes.',
  },
  {
    ai_houses_name: 'AI Site Landscape Renovation',
    reason: 'not_a_home_interior',
    note: 'Site landscape is outside the home interior scope.',
  },
  {
    ai_houses_name: 'AI Stage Design',
    reason: 'not_a_home_interior',
    note: 'Event stages are not homes.',
  },
  {
    ai_houses_name: 'AI-product-re-lighting',
    reason: 'out_of_scope',
    note: 'Product photography, not a room photo (product imagery is AHS-P07.1).',
  },
  {
    ai_houses_name: 'AI Human Model Generator',
    reason: 'privacy',
    note: 'Generating people is left out (privacy); Tatva pictures show no people.',
  },
  {
    ai_houses_name: 'AI Image Text Editing',
    reason: 'out_of_scope',
    note: 'Tatva pictures carry no text, letters or logos.',
  },
  {
    ai_houses_name: 'Idea Color Palette Tool',
    reason: 'out_of_scope',
    note: 'A palette picture, not a room photo edit; paint colours are W3.01 colour codes.',
  },
  {
    ai_houses_name: 'Design Agent',
    reason: 'served_elsewhere',
    note: 'The workspace chat (design_turn) already plans edits and restyles.',
  },
  {
    ai_houses_name: 'Image Editing Agent',
    reason: 'served_elsewhere',
    note: 'The workspace chat with edits (design_turn, then the region edit).',
  },
  {
    ai_houses_name: 'Interior Lighting',
    reason: 'served_elsewhere',
    note: 'Sun and daylight study on the plan (spatial_simulation), not a photo tool.',
  },
  {
    ai_houses_name: 'AI Whole-Home Customization',
    reason: 'served_elsewhere',
    note: 'Whole-home modules on the plan (plan_modules), not a photo tool.',
  },
];

/** The tool with this id, or null. */
export function photoTool(id: string): PhotoTool | null {
  return PHOTO_TOOLS.find((t) => t.id === id) ?? null;
}
