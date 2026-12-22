// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** HZ-03 console checklist: required claims first, a decision needs a reason unless it verifies. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = vi.fn();
const send = vi.fn();
vi.mock('@/lib/admin-client', () => {
  class AdminApiError extends Error {
    constructor(
      readonly code: string,
      readonly details: Record<string, unknown> = {},
      readonly requestId?: string,
      readonly status?: number,
    ) {
      super(code);
    }
  }
  return {
    AdminApiError,
    adminRead: (...a: unknown[]) => read(...a) as Promise<unknown>,
    adminSend: (...a: unknown[]) => send(...a) as Promise<unknown>,
  };
});
const { ClaimsChecklist } = await import('./ClaimsChecklist');
const { AdminApiError } = await import('@/lib/admin-client');

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const claim = (n: number, over: Record<string, unknown>) => ({
  id: id(n),
  kind: 'coa',
  value: 'CA/2019/12345',
  state: 'submitted',
  evidence_file_id: null,
  decided_on: null,
  reason_code: null,
  note: null,
  evidence_document_id: null,
  ...over,
});

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  read.mockReset();
  send.mockReset();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const flush = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
const click = async (el: Element | null | undefined) => {
  await act(async () => {
    (el as HTMLElement).click();
    await Promise.resolve();
  });
};
const buttonNamed = (name: RegExp) =>
  [...host.querySelectorAll('button')].find((b) => name.test(b.textContent ?? ''));

describe('ClaimsChecklist', () => {
  it("opens a claim's own evidence photo through the audited private file read, on a click", async () => {
    read.mockResolvedValueOnce({
      claims: [claim(1, { evidence_file_id: id(9) })],
      required: ['coa'],
    });
    act(() => root.render(<ClaimsChecklist caseId={id(100)} accessReason="Checking the case" />));
    await flush();
    await click(buttonNamed(/COA registration/));
    expect(read).toHaveBeenCalledTimes(1);
    expect(host.querySelector('img')).toBeNull();

    read.mockResolvedValueOnce({ url: 'https://files.example.test/signed' });
    await click(buttonNamed(/Open the attached photo/));
    await flush();
    expect(read.mock.calls[1]![0]).toBe(`/files/${id(9)}`);
    expect(read.mock.calls[1]![2]).toEqual({ accessReason: 'Checking the case' });
    expect(host.querySelector('img')?.getAttribute('src')).toBe(
      'https://files.example.test/signed',
    );
  });

  it('lists claims with their state in words and verifies one with the value staff saw', async () => {
    read.mockResolvedValue({
      claims: [
        claim(1, {}),
        claim(2, { kind: 'gstin', value: '27AAPFU0939F1ZV', state: 'self_declared' }),
      ],
      required: ['coa'],
    });
    send.mockResolvedValue(claim(1, { state: 'verified', decided_on: '2026-12-19' }));
    act(() => root.render(<ClaimsChecklist caseId={id(9)} accessReason="Checking claims" />));
    await flush();
    expect(read).toHaveBeenCalledWith(`/verifications/${id(9)}/claims`, expect.anything(), {
      accessReason: 'Checking claims',
    });
    expect(host.textContent).toContain('COA registration (required)');
    expect(host.textContent).toContain('Submitted, waiting');
    expect(host.textContent).toContain('Self-declared');

    await click(buttonNamed(/COA registration/));
    const record = buttonNamed(/Record decision/)!;
    expect(record.getAttribute('aria-disabled')).toBe('true');
    await click(host.querySelector('input[value="verified"]'));
    await click(buttonNamed(/Record decision/));
    expect(send).toHaveBeenCalledWith(
      'POST',
      `/verifications/${id(9)}/claims/${id(1)}/decision`,
      { decision: 'verified', reason_code: null, note: null, value_seen: 'CA/2019/12345' },
      expect.anything(),
      'Claim COA registration: Verify',
    );
  });

  it('a rejection waits for a reason code', async () => {
    read.mockResolvedValue({ claims: [claim(1, {})], required: [] });
    act(() => root.render(<ClaimsChecklist caseId={id(9)} accessReason="Checking claims" />));
    await flush();
    await click(buttonNamed(/COA registration/));
    await click(host.querySelector('input[value="rejected"]'));
    expect(buttonNamed(/Record decision/)?.getAttribute('aria-disabled')).toBe('true');
    expect(host.querySelector('select')).not.toBeNull();
  });

  it('draws nothing while the switch is off (404)', async () => {
    read.mockRejectedValue(new AdminApiError('NOT_FOUND', {}, undefined, 404));
    act(() => root.render(<ClaimsChecklist caseId={id(9)} accessReason="Checking claims" />));
    await flush();
    expect(host.textContent).toBe('');
  });
});
