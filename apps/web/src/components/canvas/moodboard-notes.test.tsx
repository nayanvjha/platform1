// @vitest-environment jsdom
import { scene } from '@tatva/core';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** MB-07 on the web: the note on an item, characters left in a comment, words kept when it fails. */
const client = vi.hoisted(() => ({
  createThread: vi.fn(),
  deleteComment: vi.fn(),
  editComment: vi.fn(),
  listPeople: vi.fn(),
  markThreadsRead: vi.fn(),
  replyThread: vi.fn(),
  resolveThread: vi.fn(),
  readNotesSummary: vi.fn(),
}));
vi.mock('./canvas-client', () => client);
const shortlist = vi.hoisted(() => vi.fn());
vi.mock('@/lib/member-api', async (real) => ({
  ...(await real<object>()),
  memberFetch: shortlist,
}));
vi.mock('@/lib/web-events', () => ({ webEvent: vi.fn() }));
import { menuItems } from './CanvasEditor';
import { CommentsPanel } from './CommentsPanel';
import { NoteOnItemDialog } from './NoteOnItemDialog';
import { NotesDialog } from './NotesDialog';

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  client.listPeople.mockResolvedValue({ ok: true, data: { data: [] } });
  client.markThreadsRead.mockResolvedValue({ ok: true });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});
const show = (ui: React.ReactElement) =>
  act(async () => {
    root.render(ui);
    await Promise.resolve();
  });
const type = (el: HTMLTextAreaElement, text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
const press = (words: string) =>
  act(async () => {
    [...host.querySelectorAll('button')].find((b) => b.textContent === words)!.click();
    await new Promise((r) => setTimeout(r, 0));
  });

describe('a note on an item', () => {
  const item = { id: 'a', type: 'image', props: {} } as scene.SceneElement;
  const labels = (o: object, ids = ['a'], edit = true) =>
    menuItems(ids, edit, { target: item, ...o }).map((m) => m.label);
  it('is offered for one item only, to someone who may edit, with the switch on', () => {
    expect(labels({ notes: true })).toContain('Add a note');
    expect(labels({})).not.toContain('Add a note');
    expect(labels({ notes: true }, ['a', 'b'])).not.toContain('Add a note');
    expect(labels({ notes: true }, ['a'], false)).not.toContain('Add a note');
    const note = { ...item, type: 'group', props: { callout_for: 'b' } } as scene.SceneElement;
    expect(labels({ notes: true, target: note })).not.toContain('Add a note');
  });
  it('counts its letters and hands the words back', async () => {
    const done = vi.fn();
    await show(<NoteOnItemDialog item="Sofa" onDone={done} onClose={() => undefined} />);
    const box = host.querySelector('textarea')!;
    expect(box.maxLength).toBe(scene.CALLOUT_MAX);
    type(box, 'Darker');
    expect(host.textContent).toContain('6 of 140');
    await press('Add the note');
    expect(done).toHaveBeenCalledWith('Darker');
  });
});

it('a comment shows the characters left, and its words stay when it is not sent', async () => {
  client.createThread.mockResolvedValue({ ok: false, status: 429 });
  await show(
    <CommentsPanel
      docId="d"
      threads={[]}
      canComment
      isOwner
      pending={{ kind: 'point', x: 1, y: 1 }}
      focus={null}
      onChanged={() => undefined}
      onClose={() => undefined}
    />,
  );
  const box = host.querySelector('textarea')!;
  expect(host.textContent).toContain('1,000 characters left');
  type(box, 'Hello');
  expect(host.textContent).toContain('995 characters left');
  await press('Post');
  expect(host.textContent).toContain('You have written a lot in the last hour.');
  expect(box.value).toBe('Hello');
});

it('notes that did not load can be tried again', async () => {
  client.readNotesSummary.mockResolvedValueOnce({ ok: false, status: 500 });
  client.readNotesSummary.mockResolvedValueOnce({
    ok: true,
    data: { lines: [{ thread_id: null, element_id: 'a', line: 'Sofa: darker' }] },
  });
  await show(<NotesDialog docId="d" onClose={() => undefined} />);
  await press('Try again');
  expect(host.textContent).toContain('Sofa: darker');
});

describe('the notes start an enquiry (MB-07 FR-6)', () => {
  const notes = {
    ok: true,
    data: { lines: [{ thread_id: null, element_id: 'a', line: 'Sofa: darker' }] },
  };
  it('links each professional saved for this home, with the notes named by id', async () => {
    client.readNotesSummary.mockResolvedValue(notes);
    shortlist.mockResolvedValue({
      ok: true,
      data: {
        entries: [
          { available: true, slug: 'asha-rao', display_name: 'Asha Rao', business_name: null },
          { available: false, slug: null, display_name: 'TEST gone', business_name: null },
        ],
      },
    });
    await show(<NotesDialog docId="d1" askFor="p1" onClose={() => undefined} />);
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
    expect(shortlist).toHaveBeenCalledWith('/home-projects/p1/shortlist', expect.anything());
    const links = [...host.querySelectorAll('[data-testid=notes-ask] a')];
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Asha Rao', '/professionals/asha-rao/enquire?project=p1&notes=d1'],
    ]);
  });
  it('says what to do with nobody saved, and is not there without a home', async () => {
    client.readNotesSummary.mockResolvedValue(notes);
    shortlist.mockResolvedValue({ ok: true, data: { entries: [] } });
    await show(<NotesDialog docId="d1" askFor="p1" onClose={() => undefined} />);
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
    expect(host.textContent).toContain('Save a professional to this home first');
    act(() => root.render(<p />));
    await show(<NotesDialog docId="d1" onClose={() => undefined} />);
    expect(host.querySelector('[data-testid=notes-ask]')).toBeNull();
  });
});
