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
