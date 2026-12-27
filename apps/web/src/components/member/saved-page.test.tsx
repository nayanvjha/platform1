// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** UX-08 FR-3 and HZ-08: which segments "Saved" shows. The lists themselves are stubs here. */
let search = '';
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(search) }));
vi.mock('./BoardsHome', () => ({ BoardsHome: () => <p>boards list</p> }));
vi.mock('./SpineLibrary', () => ({ SpineLibrary: () => <p>files list</p> }));
vi.mock('./SavedItemsList', async (original) => ({
  ...(await original<object>()),
  SavedItemsList: ({ kind }: { kind: string }) => <p>{`${kind} items`}</p>,
}));
vi.mock('../directory/SavedProfessionals', () => ({
  SavedProfessionals: () => <p>professionals list</p>,
}));

const { SavedPage } = await import('./SavedPage');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  search = '';
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const show = (p: {
  boards: boolean;
  files: boolean;
  professionals?: boolean;
  products?: boolean;
}) => act(() => root.render(<SavedPage {...p} />));
const tabs = () => [...host.querySelectorAll('[role="tab"]')].map((t) => t.textContent);

describe('Saved', () => {
  it('adds Professionals only while the shortlist is on, and opens it from the address', () => {
    show({ boards: true, files: true });
    expect(tabs()).toEqual(['Boards', 'Ideas', 'Project files']);
    search = 'segment=professionals';
    show({ boards: true, files: true });
    expect(host.textContent).toContain('boards list');
    show({ boards: true, files: true, professionals: true });
    expect(tabs()).toEqual(['Boards', 'Ideas', 'Project files', 'Professionals']);
    expect(host.textContent).toContain('professionals list');
  });

  it('shows the ideas and products on the boards, products only while the catalogue is on', () => {
    search = 'segment=products';
    show({ boards: true, files: true, products: true });
    expect(tabs()).toEqual(['Boards', 'Ideas', 'Products', 'Project files']);
    expect(host.textContent).toContain('product items');
    show({ boards: true, files: true });
    expect(tabs()).not.toContain('Products');
    expect(host.textContent).toContain('boards list');
    search = 'segment=ideas';
    show({ boards: true, files: true });
    expect(host.textContent).toContain('idea items');
    // They live on boards, so without boards there are none.
    show({ boards: false, files: true, products: true });
    expect(tabs()).toEqual([]);
  });

  it('opens Project files for an address that filters them', () => {
    search = 'kind=board';
    show({ boards: true, files: true, professionals: true });
    expect(host.textContent).toContain('files list');
  });

  it('shows one store without tabs, and an empty state with none', () => {
    show({ boards: false, files: false, professionals: true });
    expect(tabs()).toEqual([]);
    expect(host.textContent).toContain('professionals list');
    show({ boards: false, files: false });
    expect(host.textContent).toContain('Nothing saved yet');
  });
});
