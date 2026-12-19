import type { TurnPlanPreview } from '@tatva/contracts';
import { stripPii } from '@tatva/ai';
import { mergeKeep, readKeep } from './keep-list';
import { turnInjectionSuspected } from './workspace-turn';

/**
 * AI-08: the plan shown before a refinement runs. Built in code from the member's own words, the
 * room's keep list and a closed list of change areas. No model is called, nothing is queued and
 * nothing is used up; the real turn plans again with Tatva AI, so the wording says "aim", never
 * "will". Costs come from the rules (one design when a picture is made), not from model words.
 */

/** Always true of a refinement (the server keeps the room's layout, openings and fixed items). */
export const PREVIEW_ALWAYS_KEPT = ['Your room layout', 'Windows and doors'] as const;
const KEEP_SHOWN_MAX = 6;
const CHANGE_SHOWN_MAX = 4;

interface Area {
  area: string;
  re: RegExp;
}

/** The closed list of areas a sentence can name (English and common Hindi words members type). */
const AREAS: readonly Area[] = [
  {
    area: 'Warmer colours',
    re: /\b(?:warm(?:er)?|cosy|cozy|earthy|garam)\b/i,
  },
  { area: 'Cooler colours', re: /\b(?:cool(?:er)?|crisp|ice|thanda)\b/i },
  {
    area: 'Colour palette',
    re: /\b(?:colou?rs?|palette|tone|shade|paint|rang|beige|white|grey|gray|blue|green|pastel)\b/i,
  },
  {
    area: 'Less clutter',
    re: /\b(?:clutter(?:ed)?|tidy|minimal(?:ist)?|declutter|simpl(?:er|ify)|empty)\b/i,
  },
  {
    area: 'Lighting',
    re: /\b(?:light(?:ing|s)?|bright(?:er)?|dark(?:er)?|lamp|daylight|dim|roshni)\b/i,
  },
  { area: 'Floor', re: /\b(?:floor(?:ing)?|tiles?|wood(?:en)?|marble|oak)\b/i },
  { area: 'Walls', re: /\b(?:walls?|wallpaper|panel(?:l?ing)?|texture)\b/i },
  {
    area: 'Furniture',
    re: /\b(?:sofa|couch|bed|table|chair|furniture|shelf|shelves|cabinet|rug|curtains?|wardrobe)\b/i,
  },
  {
    area: 'Style',
    re: /\b(?:modern|classic|boho|rustic|luxur\w+|scandi\w*|industrial|japandi|traditional|contemporary|style)\b/i,
  },
  { area: 'Decor and plants', re: /\b(?:plants?|decor|art|frames?|accessor\w+|greenery)\b/i },
];

export interface PreviewInput {
  text: string;
  /** The keep list stored on the conversation so far. */
  previousKeep: readonly string[];
  hasVersion: boolean;
}

const sentenceCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function previewTurnPlan(input: PreviewInput): TurnPlanPreview {
  const words = stripPii(input.text).text.trim();
  if (turnInjectionSuspected(words)) {
    return {
      kind: 'refused',
      keeps: [],
      changes: [],
      makes_picture: false,
      uses: 0,
      needs_version: false,
    };
  }
  if (!input.hasVersion) {
    return {
      kind: 'needs_version',
      keeps: [],
      changes: [],
      makes_picture: false,
      uses: 0,
      needs_version: true,
    };
  }
  const keepAdd = readKeep(words).add;
  const merged = mergeKeep(input.previousKeep, words);
  const keeps = [...PREVIEW_ALWAYS_KEPT, ...merged.map(sentenceCase)].slice(0, KEEP_SHOWN_MAX);
  // A clause that only says what to keep is not a change request.
  const changeText = words
    .split(/[.,;\n]+|\bbut\b|\band\b/i)
    .filter((c) => c.trim() && !readKeep(c).add.length)
    .join(' ');
  const keptNames = new Set([...keepAdd, ...merged].map((k) => k.toLowerCase()));
  const changes = AREAS.filter((a) => a.re.test(changeText))
    // A kept item is never listed as a change.
    .filter((a) => ![...keptNames].some((k) => a.re.test(k) && k.length > 0 && a.area !== 'Style'))
    .map((a) => a.area)
    .slice(0, CHANGE_SHOWN_MAX);
  if (!changes.length) {
    return { kind: 'ask', keeps, changes: [], makes_picture: false, uses: 0, needs_version: false };
  }
  // A change makes a new picture: one design (the rule of Redesign my room, not a model figure).
  return { kind: 'plan', keeps, changes, makes_picture: true, uses: 1, needs_version: false };
}
