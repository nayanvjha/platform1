import type { BedroomLookId } from './bedroom-looks';
import type { CountingRules } from './counting-rules';
import type { PlanScene } from './plan';

/**
 * A bedroom as Tatva's server hands it to a page: what was said, one plan (`PlanScene`, the only
 * geometry), its versions, its price and what waits for an answer. Plain JSON and shapes only; how
 * any of it is worked out is not here. Used as `room.Project` and so on.
 */

/** Where a fact came from. An assumption is always shown as one and can always be corrected. */
export type FactSource = 'customer_words' | 'customer_choice' | 'tatva_assumption';

export type Side = 'top' | 'right' | 'bottom' | 'left';
export interface OpeningSpec {
  kind: 'door' | 'window';
  side: Side;
  /** From the left end of a top or bottom wall, or the top end of a left or right wall, in mm. */
  offset_mm: number;
  /** True when the offset was said from the other end. Settled as soon as the room's size is known. */
  from_end?: boolean;
  width_mm: number;
  height_mm: number;
  sill_mm: number;
}
export type BedSize = 'none' | 'single' | 'double' | 'queen' | 'king';
export type PieceKind = 'wardrobe' | 'study_table' | 'storage';

export interface FactValues {
  room_width: number;
  room_depth: number;
  room_height: number;
  openings: OpeningSpec[];
  pieces: PieceKind[];
  bed: BedSize;
  /** True when the bed is already theirs, so it is drawn and never priced. */
  bed_keep: boolean;
  /** The most they will spend, in whole rupees, with GST. */
  budget: number;
  style: string[];
  colours: string[];
  /** What the wardrobe must hold (`RoomStorage` codes). */
  holds: string[];
  doors: 'hinged' | 'sliding';
  people: string[];
  keep: string[];
  avoid: string[];
  vastu: string;
  wardrobe_width: number;
  /** How many drawers were asked for. */
  drawers: number;
  /** Anything else they want, in short words. Kept and shown, never priced. */
  wishes: string[];
}
export type FactField = keyof FactValues;

export type Fact = {
  [F in FactField]: {
    field: F;
    value: FactValues[F];
    source: FactSource;
    /** The customer's own words, when it came from words. */
    words: string | null;
    /** The message it came from. */
    turn: number;
    /** For a list: it takes the place of what was said before, as a change of colour does. */
    instead?: true;
  };
}[FactField];

export interface Conflict {
  id: string;
  /** `stop`: nothing can be designed until it is settled. `note`: shown, and the work goes on. */
  level: 'stop' | 'note';
  text: string;
  /** Ready answers, each a message the customer could have typed. */
  answers: { label: string; say: string }[];
  /** The fact whose next word settles it. */
  field?: FactField;
}

export interface Question {
  id: 'room_size' | 'openings' | 'bed' | 'holds' | 'budget' | 'clarify';
  text: string;
  /** Why it matters to the design or the price. */
  why: string;
  answers: { label: string; say: string }[];
}

/** One priced line. Every rate today is made up and says so. */
export interface EstimateLine {
  id: string;
  piece: string;
  item: string;
  quantity: number | null;
  unit: string;
  rate_paise: number | null;
  rate_unit: string | null;
  amount_paise: number | null;
  /** How the quantity was found. */
  basis: string;
  /** `synthetic`: a made-up rate. `missing`: no quantity or no rate, so it is not in the total. */
  rate_source: 'synthetic' | 'firm' | 'missing';
}
export interface Estimate {
  lines: EstimateLine[];
  by_piece: { piece: string; amount_paise: number }[];
  subtotal_paise: number;
  gst_paise: number;
  total_paise: number;
  /** Parts of the work that the total leaves out because a quantity or rate is not known. */
  gaps: string[];
  not_included: string[];
  gst_percent: number;
  rates: 'synthetic' | 'firm';
}

/** A design priced line by line, as far as a page shows it beside the room. */
export interface ItemisedPrice {
  total_paise: number;
  by_piece: readonly { piece: string; amount_paise: number }[];
  gst_paise: number;
  gst_percent: number;
  not_included: readonly string[];
  left_out: readonly string[];
  lines: readonly unknown[];
  /** How many of the lines stand on an example rate. */
  example_lines: number;
}
/** The same for a change, and for each other way to do it. Null: a rate is missing. */
export interface ItemisedChange {
  ways: readonly {
    way: string | null;
    total_paise: number | null;
    difference_paise: number | null;
    example_lines: number;
  }[];
}

export interface Check {
  id: string;
  /** `must` stops a design. `advice` is shown and a person decides. */
  level: 'must' | 'advice';
  text: string;
  element_ids: string[];
}

export interface Measures {
  wardrobe_mm: number;
  hanging_mm: number;
  /** Outside volume of wardrobe, loft and storage unit, in litres. */
  storage_l: number;
  open_floor_sq_m: number;
  wardrobe_front_mm: number | null;
}

/**
 * A firm's own way of pricing, in whole rupees. The wardrobe is sold by the area of its front. What
 * the firm gives no rate for is left out of the total and named, never filled in with an example.
 */
export interface FirmRates {
  name: string;
  /** Rupees for a square foot of front, by door kind; the loft front has its own rate. */
  front_per_sq_ft: { hinged: number; sliding: number; loft: number };
  /** Rupees for a running foot of the table's width. Absent, here and below: no rate, so it is not priced. */
  table_per_running_ft?: number;
  /** Rupees for a square foot of the storage unit's front, its width times its height. */
  storage_per_sq_ft?: number;
  /** Rupees for a new bed, by size. */
  bed?: { single?: number; double?: number; queen?: number; king?: number };
  gst_percent: number;
  /** Decimals each area is rounded to before it is multiplied. Absent: not rounded. */
  round_area_to?: number;
  /** Decimals each running length is rounded to before it is multiplied. Absent: not rounded. */
  round_length_to?: number;
  /** The firm's own count of hinges by door height. Absent: Tatva's assumption. */
  hinges?: CountingRules['hinges'];
  /** Floor the firm keeps free, in mm. Absent, whole or in part: Tatva's assumption. */
  clear_mm?: ClearFloor;
  /** The height the firm makes a wardrobe when nobody asks for another, without loft and base. */
  wardrobe_height_mm?: number;
  /** How wide the firm makes a wardrobe section: any width between the two. Absent: Tatva's list. */
  section_mm?: { from: number; to: number };
}

/** How deep the free floor is. Every design is held to it. */
export interface ClearFloor {
  /** In front of the room door, over its width. */
  door?: number;
  wardrobe?: number;
  table?: number;
  storage?: number;
  /** Along at least one long side of the bed. */
  bed_side?: number;
}

export interface EstimateOptions {
  /** Absent: Tatva's made-up example rates. */
  rates?: FirmRates;
  bed_keep: boolean;
  /** False when painting is left to someone else. */
  paint: boolean;
  /** Finish of the table and shelves. */
  finish: string;
}

export type Tier = 'standard' | 'better';
export interface Concept {
  id: string;
  name: string;
  /** Why it is here, against the others. */
  why: string[];
  finish: string;
  tier: Tier;
  /** How it is priced, when the design itself says so. Absent: as the brief says. */
  options?: EstimateOptions;
  scene: PlanScene;
  estimate: Estimate;
  checks: Check[];
  measures: Measures;
  within_budget: boolean | null;
}

export interface Alternative {
  id: string;
  title: string;
  /** What it does on top of, or instead of, what was asked. */
  steps: string[];
  /** Asked for by the customer and not done in this one. */
  gives_up: string[];
  scene: PlanScene;
  estimate: Estimate;
  checks: Check[];
  difference_paise: number;
}

export interface CostDelta {
  id: string;
  piece: string;
  item: string;
  old_quantity: number | null;
  new_quantity: number | null;
  unit: string;
  old_paise: number;
  new_paise: number;
  difference_paise: number;
}

export interface Proposal {
  id: string;
  /** A short name for the version it becomes. */
  title?: string;
  words: string;
  understood: { label: string; from: string; to: string; words: string }[];
  not_done: string[];
  /**
   * `as_asked` is all of what the customer asked for; `in_part` leaves something out; `instead` is
   * another idea, because what they asked for could not be done.
   */
  answers: 'as_asked' | 'in_part' | 'instead';
  /** What Tatva took the words to mean where they left it open. */
  assumed: string[];
  /** Extra moves Tatva proposes so that the change fits. */
  moves: string[];
  scene: PlanScene;
  estimate: Estimate;
  checks: Check[];
  /** Problems the design did not have before. */
  new_problems: Check[];
  settled: string[];
  /** What the change touches. The engine writes down more than this; a page reads no more. */
  statement: {
    changes: readonly { item_id?: string | null | undefined; run_id?: string | null | undefined }[];
  };
  cost: CostDelta[];
  difference_paise: number;
  budget: {
    limit_paise: number | null;
    within_limit: boolean | null;
    /** The customer asked that the money stay the same. */
    asked_unchanged: boolean;
    text: string;
  };
  making: { kind: 'problem' | 'open'; text: string }[];
  approvals: { who: string; reason: string; state: 'needed' }[];
  alternatives: Alternative[];
}

export interface Version {
  n: number;
  from: number | null;
  title: string;
  /** The customer's words that led to it. */
  words: string | null;
  scene: PlanScene;
  estimate: Estimate;
  checks: Check[];
  options: EstimateOptions;
}

export interface Decision {
  version: number;
  what:
    | 'design_chosen'
    | 'change_accepted'
    | 'design_approved_by_customer'
    | 'undone'
    | 'rates_changed';
  turn: number;
}

/** What ran, so that a person can see which answers came from AI and which from code. */
export interface ToolRun {
  tool: string;
  how: 'ai' | 'code';
  ms: number;
  says: string;
}

export interface Turn {
  n: number;
  from: 'customer' | 'tatva';
  text: string;
}

export const PROJECT_SCHEMA = 'tatva-intelligence-project-1';
/** Plain JSON. Saving and opening it again gives the same project. */
export interface Project {
  /** The firm's own rates, set before the first designs. */
  rates?: FirmRates;
  schema: typeof PROJECT_SCHEMA;
  /** The brief the last designs were made from (`briefKey`). */
  designed_from?: string;
  /** Turns that are a client's own message or a note about them, not a change asked for later. */
  pasted?: number[];
  id: string;
  title: string;
  turns: Turn[];
  /** Every fact ever given. For each field the last one counts; the earlier ones are kept. */
  facts: Fact[];
  /** Questions already put to the customer. Each is asked once, then a shown assumption stands. */
  asked: Question['id'][];
  /** Two answers that cannot both be true, still to be settled. */
  open: Conflict[];
  not_used: string[];
  /** Read by AI but not certain. It changes nothing until the customer says so. */
  to_confirm: { say: string; words: string; why: string }[];
  concepts: Concept[];
  /** What was said with the designs, such as what does not fit or is over the budget. */
  concept_notes: string[];
  versions: Version[];
  current: number | null;
  proposal: Proposal | null;
  /** Finish of the table and shelves, painting and the bed, for the proposal and each other way. */
  proposal_options: { main: EstimateOptions; other: EstimateOptions[] } | null;
  /** A change waiting for one answer: the words so far and the answers given. */
  pending: {
    words: string;
    key: string;
    answers: Record<string, string>;
    offered: { label: string; value: string }[];
  } | null;
  decisions: Decision[];
  runs: ToolRun[];
}

/** What one message led to, for a screen or a test to show. */
export interface Reply {
  kind:
    | 'questions'
    | 'concepts'
    | 'chosen'
    | 'proposal'
    | 'accepted'
    | 'explained'
    | 'refused'
    | 'conflict'
    | 'undone'
    | 'approved';
  text: string;
  /** Who wrote `text`. Numbers in an AI text were all found in the project first. */
  written_by: 'ai' | 'code';
  questions: Question[];
  conflicts: Conflict[];
  not_used: string[];
  runs: ToolRun[];
  /** Who answered, while Tatva AI is on for this room (`RoomLiveState`). */
  live?: 'used' | 'limit' | 'away' | 'consent';
}

/** What one step gives back. */
export interface Result {
  project: Project;
  reply: Reply;
}
export type RoomDone = Result & { brief?: ClientBrief };

export type RoomJob =
  | { do: 'start'; words: string }
  | { do: 'say'; words: string }
  | { do: 'accept'; way: string | null }
  | { do: 'drop' }
  | { do: 'choose'; id: string }
  | { do: 'open'; n: number }
  /** A look chosen from a picture. It is proposed like any change; nothing is made yet. */
  | { do: 'look'; look: BedroomLookId }
  /** A client's message is read into the brief. Nothing is designed yet. */
  | { do: 'take'; words: string; rates?: FirmRates | null | undefined }
  /** What the designer puts right in the brief. */
  | {
      do: 'correct';
      change: Correction;
      walls?: { door: Side | null; window: Side | null } | undefined;
    }
  /** Designs from the brief as it stands, and opens the first sound one as the next version. */
  | { do: 'design' }
  /** Only the brief as it stands. */
  | { do: 'read' };

export type BriefId =
  | 'size' | 'height' | 'openings' | 'bed' | 'pieces' | 'holds' | 'doors' | 'wardrobe_width' | 'drawers'
  | 'budget' | 'style' | 'colours' | 'avoid' | 'keep' | 'people' | 'vastu'; // prettier-ignore
export interface BriefRow {
  id: BriefId;
  /** `client`: their words. `corrected`: set by the designer. `assumed`: Tatva's reading of an unclear word. */
  from: 'client' | 'corrected' | 'assumed' | 'missing';
  /** The client's own words, also when the designer has corrected them since. */
  words: string | null;
}
export interface ClientBrief {
  values: Partial<FactValues>;
  rows: BriefRow[];
  /** Asked once, together. Anything left open becomes a shown assumption. */
  ask: Question[];
  stops: Conflict[];
  assumed: string[];
  not_used: string[];
  /** What was pasted, in order. */
  messages: string[];
  /** The brief has changed since the design in front was made. */
  changed: boolean;
}
export type Correction = { [F in FactField]?: FactValues[F] | null };

/** A point on the floor, in metres from the room's corner. `z` is the plan's south. */
interface Floor {
  x: number;
  z: number;
}
/**
 * A room as shapes and colours, ready to draw: what a page needs to show it in 3D, and none of how
 * it was worked out. Plain JSON.
 */
export interface RoomDrawing {
  /** Rooms with the same key are looked at from the same place. */
  key: string;
  size: { w: number; d: number; h: number };
  made: { hex: string; veneer: boolean };
  /** The middle of the wardrobe. */
  run: Floor | null;
  /** Where to stand inside. */
  eye: Floor;
  /** Pieces a person can pick, and everything of the plan that should be drawn. */
  pieces: string[];
  expected: string[];
  parts: {
    id: string;
    kind: string;
    one_sided: boolean;
    /** For a door or window: a point of its wall and the way out through it. */
    hole?: { at: Floor; out: Floor };
    /** Drawn board by board instead of by `patches`: sizes and corners in millimetres. */
    boards?: {
      at: Floor;
      turn_deg: number;
      width_mm: number;
      depth_mm: number;
      boxes: { at: number[]; size: number[] }[];
    };
    /** Nine numbers a triangle, in millimetres, x east, y south, z up; three numbers a normal. */
    patches: { fill: string; finish: string; positions: number[]; normals: number[] }[];
  }[];
}
