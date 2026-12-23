/**
 * SMC-02: named page sizes for a frame. One canvas unit is one PDF point (72 to the inch), the same
 * measure the exporter already uses for "each page at its frame's size", so a frame cut to a page
 * size exports at that size with no second conversion.
 */
export const ARTBOARD_PRESETS = {
  r16x9: { label: '16:9 Presentation', width_mm: 338.67, height_mm: 190.5 },
  a4: { label: 'A4', width_mm: 210, height_mm: 297 },
  a3: { label: 'A3', width_mm: 297, height_mm: 420 },
  square: { label: 'Square', width_mm: 200, height_mm: 200 },
  r4x5: { label: '4:5 Portrait', width_mm: 200, height_mm: 250 },
  r2x3: { label: '2:3 Portrait', width_mm: 200, height_mm: 300 },
  r9x16: { label: '9:16 Story', width_mm: 190.5, height_mm: 338.67 },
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

/** MB-02: the three page shapes a moodboard starts from. */
export const PAGE_SIZES = ['4_3', 'a4', '9_16'] as const;
export type PageSize = (typeof PAGE_SIZES)[number];
export const PAGE_SIZE_LABEL: Readonly<Record<PageSize, string>> = {
  '4_3': '4:3 landscape',
  a4: 'A4 portrait',
  '9_16': '9:16 for WhatsApp status',
};
/** 4:3 is stored as a custom size, so apps that know only the older named sizes can read it. */
export const pageFor = (size: PageSize): Artboard =>
  size === 'a4'
    ? artboard('a4')
    : size === '9_16'
      ? artboard('r9x16')
      : { preset: 'custom', width_mm: 266.67, height_mm: 200 };
/** A page as the template lists say it: the shape's plain name, else its size in millimetres. */
export function pageName(page: Artboard): string {
  const size = ['a4', 'r9x16', 'custom'].includes(page.preset) ? pageSizeOf(page) : null;
  return size ? PAGE_SIZE_LABEL[size] : pageWords(page);
}
/** Which of the three shapes a page is, or null for any other. */
export function pageSizeOf(page: Pick<Artboard, 'width_mm' | 'height_mm'> | null): PageSize | null {
  if (!page) return null;
  const ratio = page.width_mm / page.height_mm;
  return (
    PAGE_SIZES.find((s) => {
      const p = pageFor(s);
      return Math.abs(ratio - p.width_mm / p.height_mm) < 0.005;
    }) ?? null
  );
}
