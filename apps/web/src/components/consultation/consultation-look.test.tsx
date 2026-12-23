// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const create = vi.fn<(...a: unknown[]) => Promise<unknown>>();
vi.mock('./consultation-client', () => ({
  consultationApi: { create: (...a: unknown[]) => create(...a) },
  threadApi: {},
}));
vi.mock('@/lib/member-api', () => ({
  memberFetch: () => Promise.resolve({ ok: false, status: 404, code: 'NOT_FOUND', details: {} }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('./ProjectPart', () => ({ ProjectPart: () => null }));
import { ProjectGallery } from '../public/ProjectGallery';
import { ConsultationForm } from './ConsultationForm';
import { writeDraft } from './consultation-draft';

/** INT-03 FR-6 and FR-7 (web): the look goes with the request, can be taken off, and survives sign-in. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const IMAGE = '00000000-0000-4000-8000-000000000007';
const look = {
  send: { source: 'idea' as const, portfolio_image_id: IMAGE },
  shown: { image: null, styles: ['Warm modern'], credit: null },
};
let root: Root;
let host: HTMLDivElement;
const settle = (step: () => void) =>
  act(async () => {
    step();
    await new Promise((r) => setTimeout(r, 0));
  });
const open = () =>
  settle(() =>
    root.render(
      <ConsultationForm
        professionalId={IMAGE}
        professionalName="Rohit Bansal"
        slug="rohit-bansal"
        replies={null}
        look={look}
      />,
    ),
  );
const send = () =>
  settle(() => host.querySelector<HTMLButtonElement>('[data-testid="consult-send"]')!.click());

beforeEach(() => {
  create.mockReset();
  create.mockResolvedValue({ ok: false, status: 401, code: 'UNAUTHENTICATED', details: {} });
  sessionStorage.clear();
  writeDraft('tatva-consultation-rohit-bansal', {
    room: 'kitchen',
    area: '',
    band: '5_to_15l',
    timeline: 'exploring',
    locality: '',
    pincode: '',
    mode: 'message_first',
    windows: [],
    message: '',
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await settle(() => root.unmount());
  host.remove();
});

describe('a consultation request that starts from a look', () => {
  it('sends the look shown, and signing in comes back to it', async () => {
    await open();
    expect(host.textContent).toContain('Warm modern');
    await send();
    expect(create.mock.calls[0]![0]).toMatchObject({ look: look.send });
    const next = new URL(host.querySelector('a')!.href).searchParams.get('next');
    expect(next).toBe(`/professionals/rohit-bansal/enquire?look=idea&image=${IMAGE}`);
  });

  it('sends none once it is taken off', async () => {
    await open();
    const remove = [...host.querySelectorAll('button')].find(
      (b) => b.textContent === 'Remove the look',
    )!;
    await settle(() => remove.click());
    await send();
    expect(create.mock.calls[0]![0]).not.toHaveProperty('look');
  });
});

describe('Ask about this photo', () => {
  const images = [
    { id: IMAGE, file_id: IMAGE, url: '/img/x', width: 4, height: 3, alt: 'A kitchen' },
  ] as unknown as Parameters<typeof ProjectGallery>[0]['images'];
  it('is under each photo only when the page gives it somewhere to go', () => {
    expect(renderToStaticMarkup(<ProjectGallery images={images} title="Flat" />)).not.toContain(
      'Ask about this photo',
    );
    const html = renderToStaticMarkup(
      <ProjectGallery images={images} title="Flat" askHref={(i) => `/ask/${i}`} />,
    );
    expect(html).toContain(`href="/ask/${IMAGE}"`);
    expect(html).toContain('Ask about this photo');
  });
});
