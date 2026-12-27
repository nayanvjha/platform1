import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeniedPanel } from './DeniedPanel';
import { ErrorPanel } from './ErrorPanel';
import { HONESTY_LABELS } from '@tatva/contracts';
import { HonestyLabel } from './HonestyLabel';
import { OfflineBannerView } from './OfflineBanner';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('DeniedPanel (UX-03)', () => {
  it('says who can open it, offers Back, and asks only where a request is wired', () => {
    act(() => root.render(<DeniedPanel back={<button>Back</button>} />));
    expect(host.querySelector('h1')?.textContent).toBe('You do not have access to this project');
    expect(host.textContent).toContain('Ask the owner to invite you.');
    expect(host.textContent).toContain('Back');
    expect(host.textContent).not.toContain('Request access');
    act(() =>
      root.render(
        <DeniedPanel back={<button>Back</button>} request={<button>Request access</button>} />,
      ),
    );
    expect(host.textContent).toContain('Request access');
  });
});

describe('ErrorPanel (UX-03)', () => {
  it('says the work is safe, offers Retry, shows no code, and moves focus to the heading', () => {
    const retry = vi.fn();
    act(() => root.render(<ErrorPanel onRetry={retry} notCharged />));
    expect(host.textContent).toContain('Could not load this');
    expect(host.textContent).toContain('Your work is safe. Not charged.');
    expect(host.textContent).not.toMatch(/Code:/);
    expect(document.activeElement?.tagName).toBe('H2');
    act(() => host.querySelector('button')!.click());
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('keeps the last good content under the panel', () => {
    act(() =>
      root.render(
        <ErrorPanel onRetry={() => {}} retrying>
          <p>Kept content</p>
        </ErrorPanel>,
      ),
    );
    expect(host.textContent).toContain('Kept content');
  });
});

describe('HonestyLabel and OfflineBannerView (UX-03)', () => {
  it('writes the catalogue words with an icon, never colour alone', () => {
    act(() => root.render(<HonestyLabel kind="ai_concept" />));
    expect(host.textContent).toContain('Tatva AI concept, not measured');
    expect(host.querySelector('svg')).not.toBeNull();
  });

  it('a dated line replaces the visible words only: icon, kind and hint stay', () => {
    const line = 'Tatva AI concept, not measured. Not to scale. 19 Dec 2026';
    act(() => root.render(<HonestyLabel kind="ai_concept" line={line} />));
    const label = host.querySelector('[data-honesty-kind="ai_concept"]')!;
    const { hint } = HONESTY_LABELS.ai_concept;
    expect(label.querySelector('svg')).not.toBeNull();
    expect(label.querySelector('span:not(.visually-hidden)')!.textContent).toBe(line);
    expect(label.querySelector('.visually-hidden')!.textContent).toBe(`. ${hint}`);
    expect(label.getAttribute('title')).toBe(hint);
    // A line that already ends in a full stop is not given a second one before the hint.
    act(() => root.render(<HonestyLabel kind="ai_concept" line={`${line}.`} />));
    expect(host.querySelector('.visually-hidden')!.textContent).toBe(` ${hint}`);
  });

  it('writes the offline line with the last sync time', () => {
    act(() => root.render(<OfflineBannerView lastSync={new Date(2026, 11, 19, 14, 5)} />));
    expect(host.textContent).toContain('You are offline. Showing what was saved on this device.');
    expect(host.textContent).toContain('14:05');
  });
});
