// @vitest-environment jsdom
import { AdminAiCredits } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { budgets } from '../../../../e2e/stub-console';
import { ADMIN_NAV } from '../nav';
import { Budgets } from './Budgets';

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('Tatva AI budgets', () => {
  const show = (over: object = {}) =>
    act(() => root.render(<Budgets c={AdminAiCredits.parse({ ...budgets, ...over })} />));

  it('says what is left, who may use it and that a spent one falls back', () => {
    show();
    const [open, spent] = [...host.querySelectorAll('section')].map((s) => s.textContent);
    expect(open).toContain('Claude, testers and demos');
    expect(open).toContain('Rs 19,000.00. Past 50%');
    expect(open).toContain('For 2 named testers only.');
    expect(open).toContain('is held for calls that have not reported their cost');
    expect(spent).toContain('Used up. The built-in tools answer');
    expect(host.textContent).toContain('a picture');
    expect(host.textContent).toContain('Sample home');
  });

  it('says that none is open when none is', () => {
    show({ accounts: [], by_model: [], by_person: [], by_project: [] });
    expect(host.textContent).toContain('No budget is open');
  });

  it('is an Ops page', () => {
    const item = ADMIN_NAV.flatMap((g) => g.items).find((i) => i.href === '/ai/budgets');
    expect(item?.roles).toEqual(['ops']);
  });
});
