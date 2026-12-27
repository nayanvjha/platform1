// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { MemberResult } from '@/lib/member-api';
import { useFirmRead } from './use-firm-read';

/** Changing firm clears the page at once, and an answer of the last firm is never drawn. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
type Answer = MemberResult<{ name: string }>;
let root: Root;
let box: HTMLElement;
beforeEach(() => {
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(async () => {
  await act(() => Promise.resolve(root.unmount()));
  box.remove();
});

function ask() {
  let answer!: (a: Answer) => void;
  const waiting = new Promise<Answer>((done) => (answer = done));
  return {
    open: () => act(() => Promise.resolve(root.render(<Page read={read} />))),
    says: (a: object) => act(() => Promise.resolve(answer({ status: 200, ...a } as Answer))),
  };
  function read() {
    return waiting;
  }
}
function Page({ read }: { read: () => Promise<Answer> }) {
  const { data, wait } = useFirmRead(read);
  return data ? <p>{data.name}</p> : <>{wait}</>;
}
const firm = (name: string) => ({ ok: true, data: { name } });

it('draws nothing of the last firm while the next one is read', async () => {
  const [alpha, bravo] = [ask(), ask()];
  await alpha.open();
  await alpha.says(firm('Alpha Interiors'));
  expect(box.textContent).toBe('Alpha Interiors');
  await bravo.open();
  expect(box.textContent).toBe('Loading');
  await bravo.says(firm('Bravo Interiors'));
  expect(box.textContent).toBe('Bravo Interiors');
});

it('leaves out a late answer of the firm before', async () => {
  const [alpha, bravo] = [ask(), ask()];
  await alpha.open();
  await bravo.open();
  await alpha.says(firm('Alpha Interiors'));
  expect(box.textContent).toBe('Loading');
});

it('says plainly that a page of another firm is not available', async () => {
  const wrong = ask();
  await wrong.open();
  await wrong.says({ ok: false, status: 404 });
  expect(box.querySelector('h1')?.textContent).toBe('This page is not available');
});
