// @vitest-environment jsdom
import { act, useState, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordedService } from '../../../../../../../packages/core/testing/recorded-service';
import type { Engine } from '../../../room/room-engine';
import type { Project, RoomDone } from '../../../room-view/types';
import { fakeCost } from '../testing/fake-cost';
import { fakeDesk } from '../testing/fake-proposal';
import { ClientRoom } from './ClientRoomPage';
import type { RoomsApi } from './rooms-api';

vi.mock('../../../room/Room3D', () => ({
  default: ({ label }: { label: string }) => <p>{label}</p>,
}));

/** The page. The client and every number are made up. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const MESSAGE =
  'Our bedroom is 12 x 14 ft. We need a queen bed and a wardrobe. Budget is 3 lakh. The door is on the south wall.';
const service = recordedService(`${import.meta.dirname}/client-room.json.gz`);
/** The room service's own answers, given before. */
const engine: Engine = {
  run: async (project, job) => {
    const r = await service.ask('/v1/room', JSON.stringify({ project, job }));
    if (r.status !== 200) throw new Error(r.body);
    return JSON.parse(r.body) as RoomDone;
  },
};

let host: HTMLDivElement;
let root: Root;
let start: Project;
const save = vi.fn<RoomsApi['save']>();
const reload = vi.fn();

beforeEach(async () => {
  start = (await engine.run(null, { do: 'take', words: MESSAGE })).project;
  save.mockReset().mockImplementation((p, revision) =>
    Promise.resolve({
      ok: true,
      status: 200,
      data: { id: p.id, revision: (revision ?? 0) + 1, saved_at: '2026-12-27T00:00:00.000Z' },
    } as Awaited<ReturnType<RoomsApi['save']>>),
  );
  reload.mockReset();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterAll(() => service.keep());
afterEach(async () => {
  await act(() => Promise.resolve(root.unmount()));
  host.remove();
});
type Props = ComponentProps<typeof ClientRoom>;
function Page(props: Omit<Props, 'tab' | 'onTab'>) {
  const [tab, setTab] = useState<Props['tab']>(null);
  return <ClientRoom {...props} tab={tab} onTab={setTab} />;
}
const show = async (
  readOnly: string | null = null,
  costs?: Props['costs'],
  desk?: Props['desk'],
) => {
  await act(() =>
    Promise.resolve(
      root.render(
        <Page
          costs={costs}
          desk={desk}
          firmId="a"
          api={{ save } as unknown as RoomsApi}
          firmName="Neem Interiors"
          clientName="Asha Rao"
          back={{ href: '/firm/a/jobs/b', label: 'Flat 4B' }}
          first={{ project: start, revision: 1 }}
          readOnly={readOnly}
          onReload={reload}
          engine={engine}
        />,
      ),
    ),
  );
  await until(() => host.querySelector('fieldset'));
};
const until = <T,>(find: () => T) =>
  vi.waitFor(
    async () => {
      await act(() => new Promise((r) => setTimeout(r, 20)));
      const found = find();
      if (!found) throw new Error(`not there yet: ${host.textContent}`);
      return found;
    },
    { timeout: 20_000, interval: 30 },
  );
const button = (name: string) => {
  const b = [...host.querySelectorAll('button')].find((x) => x.textContent?.trim() === name);
  if (!b) throw new Error(`no button "${name}"`);
  return b;
};
const press = (name: string) => act(() => Promise.resolve(button(name).click()));
const budgetOf = async (p: Project) => (await engine.run(p, { do: 'read' })).brief!.values.budget;
const row = (id: string) => host.querySelector(`[data-testid="brief-${id}"]`)!;
const type = async (el: HTMLInputElement, value: string) => {
  await act(() => {
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return Promise.resolve();
  });
  await act(() => Promise.resolve(el.blur()));
};

describe("a client's room", () => {
  it('shows the client’s own words beside each line, and a correction is kept', async () => {
    await show();
    expect(row('budget').querySelector('q')?.textContent).toMatch(/3 lakh/);
    expect(row('size').querySelector('q')?.textContent).toMatch(/12 x 14/);
    await type(row('budget').querySelector('input')!, '4,00,000');
    await until(() => save.mock.calls.length === 1);
    expect(await budgetOf(save.mock.calls[0]![0])).toBe(400_000);
    expect(save.mock.calls[0]![1]).toBe(1);
    // It is the designer's figure now, and what the client wrote still stands beside it.
    expect(row('budget').textContent).toContain('Set by you');
    expect(row('budget').querySelector('q')?.textContent).toMatch(/3 lakh/);
    await type(row('budget').querySelector('input')!, 'a lot');
    expect(row('budget').textContent).toContain('Use a number');
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('shows one version and one total on Design, Cost and Proposal', async () => {
    await show();
    await press('Design this room');
    const now = await until(() => host.querySelector('[data-testid="room-now"] strong'));
    const total = now.textContent;
    expect(host.querySelector('[data-testid="room-now"]')!.textContent).toContain('Version 1');
    await press('Cost');
    expect(host.querySelector('[data-testid="cost-total"]')!.textContent).toBe(total);
    expect(host.textContent).toContain('example rates');
    await press('Proposal');
    expect(host.querySelector('[data-testid="proposal-total"]')!.textContent).toBe(total);
    expect(host.textContent).toContain('It cannot go to a client');
    expect(host.textContent).toContain('Bedroom, version 1');
    await until(() => save.mock.calls.length === 1);
    expect(save.mock.calls[0]![0].versions).toHaveLength(1);
  });

  it('makes the proposal in place, for the client of this job, and leads to the cost tab', async () => {
    const answer = {
      ok: true as const,
      status: 200,
      data: {
        ...fakeDesk({ blockers: [{ code: 'example_rates', count: 3 }] }),
        job: { id: 'b', title: 'Flat 4B', client: 'Asha Rao' },
      },
    };
    const read = vi.fn(() => Promise.resolve(answer));
    await show(null, fakeCost().api, { read } as unknown as NonNullable<Props['desk']>);
    await press('Design this room');
    await until(() => host.querySelector('[data-testid="room-now"] strong'));
    await until(() => host.textContent?.includes('Saved for your firm'));
    expect(read).not.toHaveBeenCalled();
    await press('Proposal');
    await until(() => host.querySelector('[data-testid="proposal-blockers"]'));
    expect(host.textContent).toContain('for Asha Rao');
    expect(host.querySelectorAll('h1')).toHaveLength(1);
    expect(host.textContent).toContain('Still open in the brief');
    await press('Put in your rates');
    await until(() => host.querySelector('[data-testid="cost-total"]'));
  });

  it('can be read and not changed by a person without the right', async () => {
    await show('Your role in this firm reads rooms and does not change them.');
    expect(host.textContent).toContain('reads rooms and does not change them');
    expect(host.querySelector('fieldset')!.disabled).toBe(true);
    expect(() => button('Design this room')).toThrow();
    expect(host.querySelector('textarea')).toBeNull();
  });

  it('stops when a colleague saved first, and writes over nothing', async () => {
    save.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'DESIGN_VERSION_CONFLICT',
      details: {},
    });
    await show();
    await type(row('budget').querySelector('input')!, '4,00,000');
    await until(() => host.textContent?.includes('A colleague changed this room first'));
    expect(host.querySelector('fieldset')!.disabled).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    await press('Open it again');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('keeps a step that did not reach the server and sends it again', async () => {
    save.mockResolvedValueOnce({ ok: false, status: 0, code: 'NETWORK', details: {} });
    await show();
    await type(row('budget').querySelector('input')!, '4,00,000');
    await until(() => host.textContent?.includes('not saved yet'));
    await press('Save again');
    await until(() => host.textContent?.includes('Saved for your firm'));
    expect(await budgetOf(save.mock.calls[1]![0])).toBe(400_000);
  });

  it('shows the firm’s cost sheet as the one price on every tab, and a rate set there everywhere', async () => {
    const { api } = fakeCost();
    await show(null, api);
    await press('Design this room');
    const now = () => host.querySelector('[data-testid="room-now"] strong')?.textContent ?? '';
    await until(() => /Rs\u00a0/.test(now()));
    const first = now();
    expect(host.querySelector('section[aria-label="Price and changes"] strong')?.textContent).toBe(first);
    expect(host.textContent).toContain('stand on example rates');
    await press('Cost');
    expect(host.querySelector('[data-testid="cost-total"]')!.textContent).toContain(
      first.replace('Rs\u00a0', ''),
    );
    await press('Proposal');
    expect(host.querySelector('[data-testid="proposal-total"]')!.textContent).toBe(first);
    await press('Cost');
    await act(() => Promise.resolve(host.querySelector<HTMLButtonElement>('[aria-label^="Change the rate"]')!.click()));
    await type(host.querySelector<HTMLInputElement>('form input[inputmode="decimal"]')!, '999');
    await press('Save the rate');
    await until(() => now() !== first);
    await press('Proposal');
    expect(host.querySelector('[data-testid="proposal-total"]')!.textContent).toBe(now());
  }); // prettier-ignore

  it('prices a change at the cost sheet, and never shows the quick estimate in its place', async () => {
    const { api } = fakeCost();
    const change = vi.fn<typeof api.change>();
    await show(null, { ...api, change });
    await press('Design this room');
    await until(() => /Rs/.test(host.querySelector('[data-testid="room-now"] strong')?.textContent ?? ''));
    change.mockImplementation(() => {
      const { proposal } = save.mock.lastCall![0];
      const ways = [null, ...proposal!.alternatives.map((a) => a.id)].map((way) => ({ way, total_paise: 12_345_600, difference_paise: 1_111_100, example_lines: 0 }));
      return Promise.resolve({ ok: true, status: 200, data: { change: proposal!.id, ways } });
    });
    await press('Make the wardrobe 1 ft wider');
    const sheet = await until(() => [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent?.includes('1,23,456')));
    expect(sheet.textContent).toMatch(/\+\s?Rs\s11,111/);
    expect(sheet.textContent).toContain('At the firm’s own rates');
    const quick = Math.round(save.mock.lastCall![0].proposal!.estimate.total_paise / 100).toLocaleString('en-IN');
    expect(document.body.textContent).not.toContain(quick);
  }); // prettier-ignore
});
