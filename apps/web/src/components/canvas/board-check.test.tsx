// @vitest-environment jsdom
import type { BoardCheckResult } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** SMC-09: the board check panel (findings, the room, empty, failed, and a late answer). */
const DOC = '11111111-1111-4111-8111-111111111111';
const A = '33333333-3333-4333-8333-333333333333';
const B = '44444444-4444-4444-8444-444444444444';
const result = (o: Partial<BoardCheckResult> = {}): BoardCheckResult => ({
  findings: [],
  left_out: 0,
  palette: [],
  palette_source: null,
  room_type: null,
  counted: 0,
  not_counted: 0,
  checked: ['duplicates', 'credits'],
  rules_version: 'board-check-1',
  ...o,
});
const client = vi.hoisted(() => ({ checkBoard: vi.fn() }));
vi.mock('./canvas-client', () => client);
import { BoardCheckPanel } from './BoardCheckPanel';

let host: HTMLDivElement;
let root: Root;
const selected: string[][] = [];
const onReplace = vi.fn();
const show = (replace = true) =>
  act(async () => {
    root.render(
      <BoardCheckPanel
        docId={DOC}
        onSelect={(ids) => selected.push(ids)}
        onClose={() => {}}
        onReplace={replace ? onReplace : undefined}
      />,
    );
    await Promise.resolve();
  });
const button = (name: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === name)!;
const click = (b: Element) =>
  act(async () => {
    (b as HTMLElement).click();
    await Promise.resolve();
  });
const choose = (value: string) =>
  act(async () => {
    const s = host.querySelector('select')!;
    s.value = value;
    s.dispatchEvent(new Event('change', { bubbles: true }));
    await Promise.resolve();
  });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  selected.length = 0;
  client.checkBoard.mockReset();
  onReplace.mockReset();
});
afterEach(async () => {
  await act(async () => {
    root.unmount();
    await Promise.resolve();
  });
  host.remove();
});

describe('BoardCheckPanel', () => {
  it('lists findings by kind; choosing one hands over its items and nothing else', async () => {
    client.checkBoard.mockResolvedValue({
      ok: true,
      data: result({
        findings: [
          {
            id: 'd-1',
            kind: 'duplicate_image',
            element_ids: [A, B],
            facts: { match: 'same_file', copies: 2 },
          },
          {
            id: 'm-2',
            kind: 'missing_essential',
            element_ids: [],
            facts: { slot: 'rug', label: 'Rug' },
          },
          {
            id: 'p-3',
            kind: 'product_unavailable',
            element_ids: [B],
            facts: { reason: 'not_listed' },
          },
        ],
        room_type: 'living',
        checked: ['duplicates', 'essentials'],
        not_counted: 2,
      }),
    });
    await show();
    expect(client.checkBoard).toHaveBeenCalledExactlyOnceWith(DOC, {});
    expect([...host.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([
      'Repeated pictures',
      'Not on the board yet',
      'Products to replace',
    ]);
    await click(button('The same picture appears twice'));
    expect(selected).toEqual([[A, B]]);
    // A missing essential has nothing to select, so it is words and not a button.
    expect(button('No rug yet')).toBeUndefined();
    expect(host.textContent).toContain('No rug yet');
    expect(host.textContent).toContain('2 items have no product category');
    expect(host.querySelector('select')!.value).toBe('living');
    await click(button('Find a replacement'));
    expect(onReplace).toHaveBeenCalledOnce();
    await show(false);
    expect(button('Find a replacement')).toBeUndefined();
  });

  it('an empty result names only the rules that ran and asks for a room', async () => {
    client.checkBoard.mockResolvedValue({ ok: true, data: result() });
    await show();
    expect(host.textContent).toContain('Nothing to fix on this board');
    expect(host.textContent).toContain('Checked duplicates and credits.');
    expect(host.textContent).not.toMatch(/score|overlap|alignment/i);
    expect(host.textContent).toContain('Choose a room to check essentials');
  });

  it('says a failure plainly and checks again', async () => {
    client.checkBoard.mockResolvedValueOnce({ ok: false, code: 'INTERNAL' });
    await show();
    expect(host.textContent).toContain('The board could not be checked. Try again.');
    expect(host.textContent).not.toContain('Nothing to fix');
    client.checkBoard.mockResolvedValueOnce({ ok: true, data: result() });
    await click(button('Check again'));
    expect(host.textContent).toContain('Nothing to fix on this board');
  });

  it('a late answer for the room chosen before never replaces the newer one', async () => {
    const answers: ((v: unknown) => void)[] = [];
    client.checkBoard.mockImplementation(() => new Promise((r) => answers.push(r)));
    await show();
    await choose('living');
    await choose('study');
    expect(client.checkBoard.mock.calls.map((c) => c[1] as unknown)).toEqual([
      {},
      { room_type: 'living' },
      { room_type: 'study' },
    ]);
    await act(async () => {
      answers[2]!({ ok: true, data: result({ room_type: 'study', checked: ['catalogue'] }) });
      await Promise.resolve();
      answers[1]!({ ok: true, data: result({ room_type: 'living', checked: ['credits'] }) });
      await Promise.resolve();
    });
    expect(host.textContent).toContain('Checked catalogue.');
    expect(host.querySelector('select')!.value).toBe('study');
  });
});
