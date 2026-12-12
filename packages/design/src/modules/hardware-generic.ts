import type { CabinetHardwareLine } from '@tatva/contracts';

/**
 * AHS-P04.5 (D-AHS-12, compliant alternative): `hardware-generic@1`, Tatva's own generic hardware
 * data. Every figure is a Tatva estimate written from public standards and common trade practice,
 * with its basis in words. Nothing here is copied from a maker's catalogue, and no maker or brand
 * is named. No figure is a fitting, load, strength or manufacturing figure: the sizes only draw
 * hardware and say which generic item a hardware line means.
 *
 * Licensed maker data is a later upgrade. A maker SKU reaches a hardware line only through
 * `linkHardware`, from a source record with a URL, a read date and a permission in force; this
 * module never fills `maker_sku`.
 *
 * The sibling board data (AHS-P09.1) is a separate module; this file holds hardware only.
 */
export const HARDWARE_GENERIC_VERSION = 'hardware-generic@1';

interface Figure {
  value: number;
  basis: 'estimate';
  note: string;
}

const est = (value: number, note: string): Figure => ({ value, basis: 'estimate', note });

export const HARDWARE_GENERIC_FIGURES = {
  hinge_cup_diameter_mm: est(
    35,
    'common concealed (cup) hinge size in modular furniture practice; drawn 34 mm, since only whole-millimetre radii reach a program',
  ),
  hinge_cup_depth_mm: est(
    12,
    'common practice: the cup sits about 11 to 13 mm into an 18 mm shutter',
  ),
  hinge_cup_edge_mm: est(
    22,
    'shutter hinge edge to cup centre; common practice is a 3 to 6 mm boring distance plus the cup radius',
  ),
  hinge_end_offset_mm: est(
    100,
    'top and bottom shutter edge to the outer cup centres; common practice is about 80 to 120 mm',
  ),
  runner_width_mm: est(
    13,
    'side room a ball-bearing drawer channel takes each side of a drawer; common practice about 12.5 to 13 mm',
  ),
  runner_height_mm: est(
    45,
    'ball-bearing drawer channel height; common practice about 35 to 45 mm',
  ),
  handle_length_mm: est(
    128,
    'bar handle length; 96 and 128 mm hole centres are common, drawn as one bar',
  ),
  handle_section_mm: est(12, 'bar handle section, drawn square'),
  handle_projection_mm: est(16, 'how far a bar handle stands off its front'),
  handle_edge_inset_mm: est(40, 'opening edge of a shutter to its bar handle'),
  leg_diameter_mm: est(40, 'adjustable plinth leg column; common practice about 30 to 50 mm'),
  leg_inset_mm: est(30, 'carcass edge, or plinth back face, to the leg column'),
  hanger_width_mm: est(40, 'wall-unit hanger body width'),
  hanger_depth_mm: est(20, 'wall-unit hanger body depth'),
  hanger_height_mm: est(60, 'wall-unit hanger body height'),
  wide_shutter_mm: est(
    600,
    'common practice for concealed hinges: a shutter wider than about 600 mm, or a heavy one, takes an extra hinge whatever its height',
  ),
} as const satisfies Record<string, Figure>;

/** One generic item a hardware line means: no maker, no SKU, no price, no load rating. */
export interface GenericHardwareItem {
  ref: string;
  name: string;
  figures: readonly (keyof typeof HARDWARE_GENERIC_FIGURES)[];
}

const ref = (key: string) => `${HARDWARE_GENERIC_VERSION}:${key}`;

export const GENERIC_HARDWARE: Record<CabinetHardwareLine['item'], GenericHardwareItem> = {
  hinge: {
    ref: ref('concealed_cup_hinge'),
    name: 'Concealed cup hinge (generic)',
    figures: [
      'hinge_cup_diameter_mm',
      'hinge_cup_depth_mm',
      'hinge_cup_edge_mm',
      'hinge_end_offset_mm',
      'wide_shutter_mm',
    ],
  },
  drawer_channel: {
    ref: ref('ball_bearing_channel_pair'),
    name: 'Drawer channel pair (generic)',
    figures: ['runner_width_mm', 'runner_height_mm'],
  },
  handle: {
    ref: ref('bar_handle'),
    name: 'Bar handle or grip (generic)',
    figures: [
      'handle_length_mm',
      'handle_section_mm',
      'handle_projection_mm',
      'handle_edge_inset_mm',
    ],
  },
  leg: {
    ref: ref('adjustable_leg'),
    name: 'Adjustable plinth leg (generic)',
    figures: ['leg_diameter_mm', 'leg_inset_mm'],
  },
  wall_hanger: {
    ref: ref('wall_unit_hanger'),
    name: 'Wall-unit hanger (generic)',
    figures: ['hanger_width_mm', 'hanger_depth_mm', 'hanger_height_mm'],
  },
  sliding_track: {
    ref: ref('sliding_track_set'),
    name: 'Sliding shutter track set (generic)',
    figures: [],
  },
  hanging_rail: { ref: ref('hanging_rail'), name: 'Hanging rail (generic)', figures: [] },
};
