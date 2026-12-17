import { AiCapability } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { PHOTO_CAPABILITIES } from '../registry';
import { PHOTO_TOOLS, PHOTO_TOOL_EXCLUSIONS, PHOTO_TOOL_STEPS, photoTool } from './photo-tools';
import { WORKFLOWS, stepForCapability } from './registry';
import { WORKFLOW_IDS } from './types';

/**
 * The confirmed rows (confirmed `yes`) of R/AI-HOUSES-FEATURE-MATRIX.csv in the redesign, editing
 * and lighting categories, plus the two "plans and whole home" photo panels doc 01 section 6.1 puts
 * in scope (Soft Furnishing Design, Smart Interior Furniture Layout). The matrix lives outside this
 * public repository, so its names are copied here (reconciled by hand on 13 Dec 2026, 21 rows).
 */
const CONFIRMED_IN_SCOPE_CATEGORIES = [
  'Design Agent',
  'AI Indoor Lighting Adjustment & Optimization',
  'AI Storefront Renovation',
  'Real-Room Renovation',
  'AI Site Landscape Renovation',
  'AI Stage Design',
  'AI-product-re-lighting',
  'AI Style Transfer',
  'Interior Style Conversion',
  'AI Human Model Generator',
  'Idea Color Palette Tool',
  'Furniture Replacement',
  'Material Replacement',
  'Partial Redraw',
  'Add Furniture',
  'AI Light and Shadow Conversion Tool',
  'Interior Lighting',
  'AI Image Text Editing',
  'Image Editing Agent',
  'Old House Renovation',
  'AI Whole-Home Customization',
];
const SECTION_6_1 = [
  'Interior Style Conversion',
  'Real-Room Renovation',
  'Old House Renovation',
  'Furniture Replacement',
  'Add Furniture',
  'Material Replacement',
  'Partial Redraw',
  'AI Style Transfer',
  'Soft Furnishing Design',
  'Smart Interior Furniture Layout',
  'AI Indoor Lighting Adjustment & Optimization',
  'AI Light and Shadow Conversion Tool',
];

describe('AHS-P06.1 photo tool map', () => {
  it('maps every tool to a real capability and a workflow step that runs it', () => {
    for (const t of PHOTO_TOOLS) {
      expect(AiCapability.options, t.id).toContain(t.capability);
      expect(WORKFLOW_IDS, t.id).toContain(t.workflow);
      expect(WORKFLOWS[t.workflow].id).toBe(t.workflow);
      expect(stepForCapability(t.workflow, t.capability), t.id).not.toBeNull();
    }
  });

  it('keeps every tool on a photo capability, so a photo never reaches a training adapter', () => {
    for (const t of PHOTO_TOOLS) expect(PHOTO_CAPABILITIES.has(t.capability), t.id).toBe(true);
  });

  it('adds no capability: each tool runs on room_redesign or room_edit', () => {
    expect([...new Set(PHOTO_TOOLS.map((t) => t.capability))].sort()).toEqual([
      'room_edit',
      'room_redesign',
    ]);
  });

  it('has unique ids, the fixed settings order and masks only on the region edit', () => {
    expect(new Set(PHOTO_TOOLS.map((t) => t.id)).size).toBe(PHOTO_TOOLS.length);
    for (const t of PHOTO_TOOLS) {
      const at = t.settings_order.map((s) => PHOTO_TOOL_STEPS.indexOf(s));
      expect(
        at.every((i) => i >= 0),
        t.id,
      ).toBe(true);
      expect(
        [...at].sort((a, b) => a - b),
        t.id,
      ).toEqual(at);
      expect(t.settings_order[0]).toBe('photo');
      expect(t.settings_order.at(-1)).toBe('generate');
      expect(t.settings_order.includes('mask'), t.id).toBe(t.needs_mask);
      if (t.needs_reference) expect(t.settings_order, t.id).toContain('reference');
      expect(t.needs_mask, t.id).toBe(t.workflow === 'region_edit');
      // The room state is a whole-room setting: every whole-room tool asks it, as step 3.
      if (t.capability === 'room_redesign') {
        // AHS-P06.6: the front of a house asks no room type; "What is this building now?" follows
        // the photo.
        expect(t.settings_order.slice(0, 3), t.id).toEqual(
          t.id === 'exterior_redesign'
            ? ['photo', 'room_state', 'style']
            : ['photo', 'room_type', 'room_state'],
        );
        // AHS-P06.5 part 2: the three redesign-side reference tools name the c14 row (seed 164);
        // AHS-P06.6: the three guided flows name the c15 row (seed 167).
        expect(t.prompt_version, t.id).toBe(
          ['style_from_reference', 'furnish_with_items', 'soft_furnishing'].includes(t.id)
            ? 'c14'
            : ['room_renovation', 'old_home_renewal', 'exterior_redesign'].includes(t.id)
              ? 'c15'
              : 'c13',
        );
      } else if (t.id === 'redraw_area') {
        expect(t.prompt_version).toBeNull();
      } else {
        // AHS-P06.5: the reference edits name the e8 row (seed 162, inactive).
        expect(t.prompt_version, t.id).toBe('e8');
      }
    }
    expect(photoTool('redraw_area')?.capability).toBe('room_edit');
    expect(photoTool('nope')).toBeNull();
  });

  it('maps or excludes, with a reason, every confirmed redesign, editing and lighting tool', () => {
    const mapped = new Set(PHOTO_TOOLS.map((t) => t.ai_houses_name));
    const excluded = new Set(PHOTO_TOOL_EXCLUSIONS.map((e) => e.ai_houses_name));
    for (const name of [...CONFIRMED_IN_SCOPE_CATEGORIES, ...SECTION_6_1]) {
      expect(mapped.has(name) !== excluded.has(name), name).toBe(true);
    }
    for (const name of SECTION_6_1) expect(mapped.has(name), name).toBe(true);
    for (const e of PHOTO_TOOL_EXCLUSIONS)
      expect(e.note.length, e.ai_houses_name).toBeGreaterThan(10);
    // AHS-P06.6 adds the outside of Old House Renovation (exterior_redesign).
    expect(PHOTO_TOOLS).toHaveLength(13);
    expect(PHOTO_TOOL_EXCLUSIONS).toHaveLength(11);
  });

  it('names no bare "AI" in its own words and states no measurement or price', () => {
    for (const e of PHOTO_TOOL_EXCLUSIONS) {
      expect(e.note, e.ai_houses_name).not.toMatch(/\bAI\b/);
      expect(e.note).not.toMatch(/\d+\s?(mm|cm|m|ft|in|%)\b|₹|Rs\b/);
    }
  });
});

describe('AHS-P06.6 guided photo flows in the tool map', () => {
  it('runs renovation and old home renewal in the two-pass workflow, the exterior in one pass', () => {
    expect(photoTool('room_renovation')?.workflow).toBe('two_pass_renovation');
    expect(photoTool('old_home_renewal')?.workflow).toBe('two_pass_renovation');
    expect(photoTool('exterior_redesign')).toMatchObject({
      capability: 'room_redesign',
      workflow: 'room_redesign',
      part: 'AHS-P06.6',
    });
    // No second entry for the same feature (one name per feature, doc 02 section 14).
    for (const id of ['renovate_two_pass', 'old_house_renovation'])
      expect(photoTool(id)).toBeNull();
  });
});
