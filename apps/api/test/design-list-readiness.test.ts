import { describe, expect, it } from 'vitest';
import { listedReadiness } from '../src/modules/design/design.service';

describe('a room design in the list', () => {
  it('is not ready for a review while the room is empty', () => {
    expect(listedReadiness('ready_for_review', { objects: [] })).toBe('concept_only');
    expect(listedReadiness('ready_for_review', { objects: [{}] })).toBe('ready_for_review');
    expect(listedReadiness('needs_site_verification', { objects: [] })).toBe(
      'needs_site_verification',
    );
    expect(listedReadiness(null, null)).toBeNull();
  });
});
