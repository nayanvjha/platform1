/**
 * AHS-P06.5: the words of the reference tools (collage placement and role chips). Kept beside the
 * component rather than in workspace-copy.ts while sibling parts change that file; fold in later.
 * "Tatva AI", never bare "AI"; no em dashes.
 */
export const REFERENCE_TOOLS_COPY = {
  place_toggle: 'Place the picture on the photo',
  place_hint: 'Drag the picture to where it should go and drag its corner to size it.',
  stage_label: 'Place the item on the photo',
  box_label:
    'Item placement. Arrow keys move it by 1 percent, with Shift by 5 percent. Type exact values below.',
  resize_label: 'Resize the item',
  left: 'From left (%)',
  top: 'From top (%)',
  width: 'Width (%)',
  height: 'Height (%)',
  note: 'Tatva AI blends the item in at this place. The result is a Tatva AI visual idea, not a measured position or a promise that the item fits.',
  roles: 'Use this picture for',
} as const;

/** "left 35%, top 50%, width 30%, height 40%": the box read out. */
export function placementWords(p: { x: number; y: number; w: number; h: number }): string {
  const pc = (v: number) => `${Math.round(v * 100)}%`;
  return `left ${pc(p.x)}, top ${pc(p.y)}, width ${pc(p.w)}, height ${pc(p.h)}`;
}

/**
 * AHS-P06.5 part 2: the words of the redesign-side tools ("What is the picture?" and "What should
 * Tatva AI do?"). Shown only while `ahs_photo_tools` is on.
 */
export const REDESIGN_TOOLS_COPY = {
  base_title: 'What is the picture?',
  base_photo: 'A photo',
  base_sketch: 'A hand sketch',
  base_white_model: 'A white 3D model',
  base_help:
    'Tatva AI turns a sketch or a white model into a realistic Tatva AI visual idea of the same room.',
  tool_title: 'What should Tatva AI do?',
  tool_restyle: 'Restyle the whole room',
  tool_style_from_reference: 'Take the style from my picture',
  tool_furnish_with_items: 'Furnish with my items',
  tool_soft_furnishing: 'Change soft furnishings only',
  help_restyle: 'Tatva AI restyles the room with the style and settings below.',
  help_style_from_reference:
    'Add a picture with the Style role under Inspiration. Tatva AI takes its look, never its room.',
  help_furnish_with_items:
    'Add your item pictures with the Furniture role under Inspiration. Tatva AI shows them as given; the result is a Tatva AI visual idea, not a promise that an item fits.',
  help_soft_furnishing:
    'Curtains, cushions, rugs and bedding change; furniture and finishes stay. Add fabric pictures with the Material role if you have them.',
} as const;
