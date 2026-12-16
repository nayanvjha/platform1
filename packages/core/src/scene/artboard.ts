/**
 * SMC-02: named page sizes for a frame. One canvas unit is one PDF point (72 to the inch), the same
 * measure the exporter already uses for "each page at its frame's size", so a frame cut to a page
 * size exports at that size with no second conversion.
 */
export const ARTBOARD_PRESETS = {
  r16x9: { label: 'Presentation (16:9)', width_mm: 338.67, height_mm: 190.5 },
  a4: { label: 'A4', width_mm: 210, height_mm: 297 },
  a3: { label: 'A3', width_mm: 297, height_mm: 420 },
  square: { label: 'Square', width_mm: 200, height_mm: 200 },
  r4x5: { label: 'Portrait (4:5)', width_mm: 200, height_mm: 250 },
  r2x3: { label: 'Portrait (2:3)', width_mm: 200, height_mm: 300 },
  r9x16: { label: 'Story (9:16)', width_mm: 190.5, height_mm: 338.67 },
  cm_25x20: { label: '25 x 20 cm', width_mm: 250, height_mm: 200 },
} as const;
export type ArtboardPreset = keyof typeof ARTBOARD_PRESETS;
export const ARTBOARD_PRESET_IDS = Object.keys(ARTBOARD_PRESETS) as ArtboardPreset[];

export interface Artboard {
  preset: ArtboardPreset | 'custom';
  width_mm: number;
  height_mm: number;
}

/** Millimetres to canvas units. */
export const mmToUnits = (mm: number) => (mm / 25.4) * 72;

/** The frame size of an artboard, in canvas units. */
export const artboardBox = (a: Pick<Artboard, 'width_mm' | 'height_mm'>) => ({
  w: mmToUnits(a.width_mm),
  h: mmToUnits(a.height_mm),
});

/** A named page, turned on its side when `turned`. */
export function artboard(preset: ArtboardPreset, turned = false): Artboard {
  const { width_mm: w, height_mm: h } = ARTBOARD_PRESETS[preset];
  return { preset, width_mm: turned ? h : w, height_mm: turned ? w : h };
}

/** The custom sizes a person may type, in millimetres (the contract's own limits). */
export const ARTBOARD_MIN_MM = 50;
export const ARTBOARD_MAX_MM = 2000;

/**
 * The page a frame is, or null. A frame dragged to another size is no longer that page, whatever its
 * `artboard` says, so the size on screen and the size of the export never disagree.
 */
export function pageOf(frame: {
  type: string;
  w: number;
  h: number;
  props: Record<string, unknown>;
}): Artboard | null {
  const a = frame.props.artboard as Artboard | undefined;
  if (frame.type !== 'frame' || !a) return null;
  const { w, h } = artboardBox(a);
  return Math.abs(w - frame.w) < 0.5 && Math.abs(h - frame.h) < 0.5 ? a : null;
}

const mm = (n: number) => String(Math.round(n * 10) / 10);

/** "A4 (210 x 297 mm)", and "Custom (300 x 120 mm)". */
export const pageWords = (a: Artboard) =>
  `${a.preset === 'custom' ? 'Custom' : ARTBOARD_PRESETS[a.preset].label} (${mm(a.width_mm)} x ${mm(a.height_mm)} mm)`;
