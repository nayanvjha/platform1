import { describe, expect, it } from 'vitest';
import { exportBody } from './ExportDialog';

/** MB-09: the export body carries the page shape, footer and product list only when asked. */
const base = { scope: 'board' as const, selection: [], frames: [], scale: 1 as const, save: false };
describe('exportBody (MB-09)', () => {
  it('is unchanged without the new options', () => {
    expect(exportBody({ ...base, format: 'pdf' })).toEqual({
      format: 'pdf',
      scope: { kind: 'board' },
      scale: 1,
      save_to_project: false,
    });
  });
  it('adds the shape, footer and list; the list is PDF only', () => {
    expect(exportBody({ ...base, format: 'pdf', size: '9_16', footer: true, itemList: true })).toMatchObject({
      size: '9_16',
      footer: true,
      item_list: true,
    });
    const png = exportBody({ ...base, format: 'png', size: '4_3', footer: true, itemList: true })!;
    expect(png).toMatchObject({ size: '4_3', footer: true });
    expect(png).not.toHaveProperty('item_list');
  });
});
