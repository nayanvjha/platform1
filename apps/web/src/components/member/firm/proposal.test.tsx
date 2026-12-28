// @vitest-environment jsdom
import type { ProposalAnswerBody, ProposalDesk, ProposalView } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ClientProposal } from '../ClientProposal';
import type { ProposalApi, ProposalLink } from './proposal-api';
import { ProposalDeskView } from './ProposalPage';
import { fakeDesk, fakeView } from './testing/fake-proposal';

/** The screens. Everybody and every price is made up. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const settle = () =>
  act(async () => {
    for (let i = 0; i < 8; i += 1) await new Promise((done) => setTimeout(done, 0));
  });
const text = () => (host.textContent ?? '').replace(/\u00a0/g, ' ');
const button = (name: RegExp) =>
  [...host.querySelectorAll('button')].find((b) => name.test(b.textContent ?? ''));
const press = async (name: RegExp) => {
  const b = button(name);
  if (!b) throw new Error(`No button ${String(name)}`);
  act(() => b.click());
  await settle();
};
const type = async (label: RegExp, value: string) => {
  const l = [...host.querySelectorAll('label')].find((x) => label.test(x.textContent ?? ''))!;
  const el = document.getElementById(l.htmlFor) as HTMLInputElement;
  const proto = Object.getPrototypeOf(el) as object;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
  await settle();
};
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const ok = <T,>(data: T) => ({ ok: true as const, status: 200, data });
const no = (reason: string, status = 409) => ({
  ok: false as const,
  status,
  code: 'PROJECT_STATE',
  details: { reason },
});

describe('the firm’s page', () => {
  const draw = (desk: ProposalDesk, make?: ProposalApi['make'], write = true) =>
    act(() =>
      root.render(
        <ProposalDeskView
          api={{
            read: () => Promise.resolve(ok(desk)),
            make: make ?? (() => Promise.reject(new Error('not used'))),
          }}
          first={desk}
          jobs={[
            {
              id: '11111111-1111-4111-8111-111111111111',
              title: 'Rao bedroom',
              client: { id: '22222222-2222-4222-8222-222222222222', name: 'Asha Rao' },
              kind: 'external',
              status: 'open',
            } as never,
          ]}
          write={write}
          firm={{ id: '33333333-3333-4333-8333-333333333333', name: 'Neem Interiors' }}
          projectId="44444444-4444-4444-8444-444444444444"
        />,
      ),
    );

  it('offers no way to make it while example rates are in it', () => {
    draw(fakeDesk({ blockers: [{ code: 'example_rates', count: 14 }, { code: 'gstin' }] }));
    expect(text()).toContain('14 lines on example rates');
    expect(text()).toContain('GST number is missing');
    expect(text()).toContain('Worth a look firstThe study table is 958 mm');
    expect(button(/^Make proposal/)).toBeUndefined();
  });

  it('asks for the job and the state, then sends what was read', async () => {
    const sent: unknown[] = [];
    draw(fakeDesk({ state_code: null }), (b) => {
      sent.push(b);
      return Promise.resolve(no('job_has_other_quote'));
    });
    await press(/^Make proposal/);
    expect(text()).toContain('Choose the job this is for.');
    expect(text()).toContain('Choose the state.');
    expect(sent).toEqual([]);
    await type(/^Job/, '11111111-1111-4111-8111-111111111111');
    await type(/^State/, '06');
    await press(/^Make proposal/);
    expect(sent[0]).toMatchObject({ design_version: 1, total_paise: 11_800_00, place_of_supply_state_code: '06' }); // prettier-ignore
    expect(host.querySelector('[role=alert]')!.textContent).toBe('That job already has another quote, and this proposal cannot stand beside it.'); // prettier-ignore
  });

  it('gives no link before the firm has checked the quote, and says who it waits for', () => {
    draw(fakeDesk({ check: 'needed' }));
    expect(text()).toContain('Your firm has not checked it yet');
    expect(text()).not.toContain('Waiting for your client');
    expect(button(/^Copy link/)).toBeUndefined();
    expect(host.querySelector('[data-testid="proposal-check"] a')!.textContent).toBe('Check the quote'); // prettier-ignore
  });

  it('says when the person who checked it found something wrong', () => {
    draw(fakeDesk({ check: 'wrong' }));
    expect(text()).toContain('Something in it is wrong');
    expect(host.querySelector('[data-testid="proposal-check"] a')!.textContent).toBe('See what is wrong'); // prettier-ignore
  });

  it.each([null, 'right'] as const)('gives the link when the check is %s', (check) => {
    draw(fakeDesk({ check }));
    expect(text()).toContain('Waiting for your client');
    expect(button(/^Copy link/)).toBeDefined();
  });

  it('says when a yes is out of date, and shows a reader no form', () => {
    draw(fakeDesk({ since: true }), undefined, false);
    expect(text()).toContain('Your client’s yes is out of date');
    expect(text()).toContain('Rs 1,180 more, GST included');
    expect(text()).toContain('The same as before: Bed.');
    expect(button(/^Make proposal/)).toBeUndefined();
  });
});

describe('the client’s page', () => {
  const draw = (first: ProposalView, answer: ProposalLink['answer']) =>
    act(() =>
      root.render(
        <ClientProposal first={first} link={{ read: () => Promise.resolve(ok(first)), answer }} />,
      ),
    );

  it('sends a yes with the fingerprint and the total that were read', async () => {
    const sent: ProposalAnswerBody[] = [];
    draw(fakeView('open'), (b) => {
      sent.push(b);
      return Promise.resolve(ok(fakeView('agreed')));
    });
    await press(/^Agree to version 1/);
    expect(text()).toContain('Type your name.');
    await type(/^Your name/, 'Asha Rao');
    await press(/^Agree to version 1/);
    expect(sent).toEqual([{ kind: 'approved', name: 'Asha Rao', fingerprint: 'a'.repeat(64), total_paise: 11_800_00 }]); // prettier-ignore
    expect(text()).toContain('Version 1 is agreed');
    expect(text()).toContain('Agreed on the private link by Asha Rao');
    expect(button(/^Agree/)).toBeUndefined();
  });

  it('says why a yes was not kept', async () => {
    draw(fakeView('open'), () => Promise.resolve(no('changed')));
    await type(/^Your name/, 'Asha Rao');
    await press(/^Agree/);
    expect(host.querySelector('[role=alert]')!.textContent).toMatch(/no longer what you read/);
  });

  it.each([
    ['expired', 'The last day of this proposal has passed'],
    ['replaced', 'There is a newer version'],
    ['broken', 'Do not rely on this page'],
  ] as const)('cannot be agreed to when it is %s', (state, says) => {
    draw(fakeView(state), () => Promise.reject(new Error('not used')));
    expect(text()).toContain(says);
    expect(button(/^Agree/)).toBeUndefined();
  });
});
