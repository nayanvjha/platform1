// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { ReportBlockTarget } from './ReportBlock';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let props: { onReportedClose?: () => void } = {};
vi.mock('./ReportBlock', () => ({
  ReportBlock: (p: typeof props) => {
    props = p;
    return null;
  },
}));
const { ReportHere } = await import('./ReportHere');
const ID = '00000000-0000-4000-8000-000000000001';

/** PT-10 FR-3: where the reader is left after a report on a page drawn on the server. */
it('leaves a reported page, reads a reviewed page again, and stays with a reported person', () => {
  const assign = vi.fn();
  const reload = vi.fn();
  vi.stubGlobal('location', { assign, reload });
  const root = createRoot(document.createElement('div'));
  const close = (target: ReportBlockTarget) => {
    act(() => root.render(<ReportHere target={target} leaveTo="/ideas" />));
    props.onReportedClose?.();
  };
  close({ type: 'user', professional_id: ID });
  expect([assign.mock.calls.length, reload.mock.calls.length]).toEqual([0, 0]);
  close({ type: 'review', id: ID });
  expect([assign.mock.calls.length, reload.mock.calls.length]).toEqual([0, 1]);
  close({ type: 'library_design', id: ID });
  expect(assign).toHaveBeenCalledWith('/ideas');
  act(() => root.unmount());
  vi.unstubAllGlobals();
});
