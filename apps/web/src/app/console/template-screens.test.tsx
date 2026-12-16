import type { AdminCanvasTemplate } from '@tatva/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const { CopyCanvas, TemplateActions } = await import('./(app)/studio/templates/TemplateActions');
const { aboutOf, canvasIdFrom, changed, PROBLEM_LINE, templateAdminFileSrc, templateError } =
  await import('@/lib/template-admin-model');
const { AdminApiError } = await import('@/lib/admin-client');
const { navFor } = await import('@/components/admin/nav');

/** SMC-02 (ADM-35): the staff pages for board templates. TEST FIXTURES only. */
const ID = '00000000-0000-4000-8000-0000005c0001';
const template = (over: Partial<AdminCanvasTemplate> = {}): AdminCanvasTemplate => ({
  id: ID,
  title: 'Calm living room',
  category: 'living',
  styles: [{ slug: 'japandi', name: 'Japandi' }],
  room_types: ['living'],
  page: { preset: 'a4', width_mm: 210, height_mm: 297 },
  slot_count: 4,
  status: 'draft',
  problems: [],
  published_at: null,
  updated_at: '2026-12-01T06:00:00.000Z',
  ...over,
});
const actions = (t: AdminCanvasTemplate) =>
  renderToStaticMarkup(<TemplateActions template={t} options={[]} />);

describe('board template staff pages', () => {
  it('offers Publish only for a draft with nothing to fix, and Take down only for a live one', () => {
    expect(actions(template())).toContain('>Publish<');
    expect(actions(template())).not.toContain('Take down');
    expect(actions(template({ problems: ['no_page'] }))).not.toContain('>Publish<');
    const live = actions(template({ status: 'published', published_at: '2026-12-02T06:00:00Z' }));
    expect(live).toContain('Take down');
    expect(live).not.toContain('>Publish<');
    // A live one whose licence ended can still be taken down.
    expect(
      actions(template({ status: 'published', problems: ['picture_without_licence'] })),
    ).toContain('Take down');
    expect(renderToStaticMarkup(<CopyCanvas options={[]} />)).toContain('Copy a canvas');
  });

  it('reads the canvas id from a pasted address or the id alone', () => {
    expect(canvasIdFrom(` https://app.example.com/canvas/${ID}?x=1 `)).toBe(ID);
    expect(canvasIdFrom(ID.toUpperCase())).toBe(ID);
    expect(canvasIdFrom(`https://app.example.com/boards/${ID}`)).toBeNull();
    expect(canvasIdFrom(`${ID}0`)).toBeNull();
    expect(canvasIdFrom('living room')).toBeNull();
  });

  it('sends only what changed', () => {
    const before = aboutOf(template());
    expect(changed(before, { ...before, title: ' Calm living room ' })).toBeNull();
    expect(changed(before, { ...before, title: 'Quiet room', room_types: [] })).toEqual({
      title: 'Quiet room',
      room_types: [],
    });
    expect(changed(before, { ...before, style_slugs: ['modern'] })).toEqual({
      style_slugs: ['modern'],
    });
  });

  it('says what is wrong in plain words', () => {
    const refused = (rule: string) =>
      templateError(new AdminApiError('VALIDATION_FAILED', { issues: [{ path: '$', rule }] }));
    expect(refused('template_author_not_set')).toContain('No author account is set');
    expect(refused('unknown_style')).toContain('no longer in use');
    expect(refused('picture_without_licence')).toBe(PROBLEM_LINE.picture_without_licence);
    expect(templateError(new AdminApiError('NOT_FOUND'))).toContain('author account');
    // Anything else keeps the console's own words.
    expect(refused('something_new')).toBe(
      templateError(new AdminApiError('VALIDATION_FAILED', {})),
    );
  });

  it('reads its pictures through the staff route and is in the menu for every staff role', () => {
    expect(templateAdminFileSrc(ID, 'f1')).toBe(
      `/api/v1/admin/canvas/templates/${ID}/files/f1?variant=display`,
    );
    for (const role of ['ops', 'support', 'super_admin'] as const)
      expect(
        navFor(role)
          .flatMap((g) => g.items)
          .some((i) => i.href === '/studio/templates'),
      ).toBe(true);
  });
});
