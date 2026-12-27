import { describe, expect, it } from 'vitest';
import { CONCEPT_SETTINGS_MAX, conceptSettings } from './concept-settings';

const AUTO = {
  preservation: 'strict',
  colour_mood: 'auto',
  lighting: { time_of_day: 'auto', fixtures: 'auto' },
  furnishing: 'auto',
  plants: 'auto',
  accessories: 'auto',
  materials: { floor: null, walls: null },
} as const;

describe('AI-12 FR-3: the settings summary', () => {
  it('lists only what was chosen, in the words of the settings panel', () => {
    expect(conceptSettings(AUTO)).toEqual(['What stays: Strict']);
    const all = conceptSettings({
      preservation: 'flexible',
      colour_mood: 'light_airy',
      lighting: { time_of_day: 'golden_hour', fixtures: 'warm' },
      furnishing: 'minimal',
      plants: 'some',
      accessories: 'styled',
      materials: { floor: 'vitrified_tile', walls: 'keep' },
    });
    expect(all).toEqual([
      'What stays: Flexible',
      'Colour mood: Light and airy',
      'Time of day: Golden hour',
      'Lights: Warm',
      'Furnishing: Minimal',
      'Plants: Some',
      'Decor: Styled',
      'Floor: Vitrified tile',
      'Walls: As they were',
    ]);
    expect(all.length).toBeLessThanOrEqual(CONCEPT_SETTINGS_MAX);
  });
});
