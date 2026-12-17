import type { ProfessionalPhotoChecks } from '@tatva/contracts';
import { homeChecklist } from './dashboard';
import { missingLabel, projectPhotosWaiting } from './photo-checks';

jest.mock('./api', () => ({ api: { request: jest.fn() }, ApiError: class extends Error {} }));

const photos = (ready: number, waiting: number, needed = 3): ProfessionalPhotoChecks => ({
  profile_photo: null,
  logo: null,
  project_photos: { ready, waiting, needed },
});

describe('what a professional still has to add', () => {
  it('photos that were sent are being checked, not missing', () => {
    expect(missingLabel('portfolio_images', null)).toBe('Add at least 3 project photos');
    expect(missingLabel('portfolio_images', photos(0, 3))).toBe(
      'Your project photos are being checked',
    );
    expect(missingLabel('bio', photos(0, 3))).toBe('Add a short bio');
  });

  it('asks for photos while too few were sent, and after a refusal leaves too few', () => {
    expect(projectPhotosWaiting(photos(0, 2))).toBe(false);
    expect(projectPhotosWaiting(photos(2, 0))).toBe(false);
    expect(projectPhotosWaiting(photos(2, 1))).toBe(true);
    expect(projectPhotosWaiting(photos(3, 1))).toBe(false);
  });

  it('the home list says the same, for the profile photo too', () => {
    const labels = (checks: ProfessionalPhotoChecks | null) =>
      homeChecklist(['portfolio_images'], { cover_file_id: null }, checks).map((r) => r.label);
    expect(
      labels({
        ...photos(1, 2),
        profile_photo: { file_id: 'c0000000-0000-4000-8000-000000000001' },
      }),
    ).toEqual(['Your profile photo is being checked', 'Your project photos are being checked']);
    expect(labels(null)).toContain('Publish your first project');
  });
});
