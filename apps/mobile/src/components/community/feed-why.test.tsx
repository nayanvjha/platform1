import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { FeedWhy } from '@tatva/contracts';
import type * as ReactModule from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ToastProvider } from '@/components/Overlays';
import type * as ApiModule from '@/lib/api';
import { restoreOrder } from '@/components/ideas/IdeasFeed';
import { SeeFewerSheet, WhySheet, whyLine } from './FeedWhySheets';
import { TileMenu } from './TileMenu';

/**
 * PT-02 on the phone: the tile menu offers Why and See fewer only when the feed gives them (the
 * Studio feed's menu is unchanged), Why reads the phone's own words from the reason codes (AC-6),
 * and See fewer offers the four answers (FR-4).
 */
type Opts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, opts?: Opts) => mockRequest(path, opts) } };
});
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const wrap = (ui: ReactModule.ReactElement) => (
  <SafeAreaProvider
    initialMetrics={{
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 0, left: 0, right: 0, bottom: 0 },
    }}
  >
    <ToastProvider>{ui}</ToastProvider>
  </SafeAreaProvider>
);
const ID = '00000000-0000-4000-8000-000000000001';

describe('PT-02 tile menu, Why and See fewer', () => {
  it('shows Why and See fewer only when given; Not for me alone otherwise', () => {
    const { rerender } = render(
      wrap(<TileMenu visible onClose={jest.fn()} onNotForMe={jest.fn()} />),
    );
    expect(screen.queryByRole('button', { name: 'Why am I seeing this' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Not for me' })).toBeTruthy();
    const why = jest.fn();
    rerender(wrap(<TileMenu visible onClose={jest.fn()} onWhy={why} onSeeFewer={jest.fn()} />));
    expect(screen.queryByRole('button', { name: 'Not for me' })).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Why am I seeing this' }));
    expect(why).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'See fewer like this' })).toBeTruthy();
  });

  it('words each reason from its code and value, never the server label', () => {
    expect(whyLine({ code: 'style', value: 'japandi', label: 'x' })).toBe(
      'Because you like Japandi',
    );
    expect(whyLine({ code: 'room', value: 'kitchen', label: 'x' })).toBe(
      'Because you like Kitchen',
    );
    expect(whyLine({ code: 'city', value: 'navi-mumbai', label: 'x' })).toBe(
      'In your city, Navi Mumbai',
    );
    expect(whyLine({ code: 'different', value: null, label: 'x' })).toBe('Something different');
  });

  it('the Why sheet lists the reasons and the rule', async () => {
    const answer: FeedWhy = {
      idea_id: ID,
      personalised: true,
      reasons: [
        { code: 'style', value: 'japandi', label: 'ignored' },
        { code: 'room', value: 'living', label: 'ignored' },
      ],
      rule: 'server words',
    };
    mockRequest.mockResolvedValue(answer);
    render(wrap(<WhySheet ideaId={ID} onClose={jest.fn()} />));
    await act(() => Promise.resolve());
    expect(mockRequest.mock.calls[0]![0]).toBe(`/canvas/feed/why/${ID}`);
    expect(screen.getByText('Because you like Japandi')).toBeTruthy();
    expect(screen.getByText('Because you like Living room')).toBeTruthy();
    expect(screen.getByText(/No one pays to appear in Ideas/)).toBeTruthy();
    expect(screen.queryByText('ignored')).toBeNull();
  });

  it('See fewer offers four answers and returns the one picked', () => {
    const pick = jest.fn();
    render(wrap(<SeeFewerSheet visible onClose={jest.fn()} onPick={pick} />));
    for (const label of ['Not my style', 'Wrong room', 'Too expensive', 'Already seen']) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy();
    }
    fireEvent.press(screen.getByRole('button', { name: 'Wrong room' }));
    expect(pick).toHaveBeenCalledWith('wrong_room');
  });

  it('leaves out an answer the photo cannot take (no style tag)', () => {
    render(
      wrap(
        <SeeFewerSheet
          visible
          onClose={jest.fn()}
          onPick={jest.fn()}
          unavailable={['not_my_style']}
        />,
      ),
    );
    expect(screen.queryByRole('button', { name: 'Not my style' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Wrong room' })).toBeTruthy();
  });

  it('Undo puts the hidden tiles back where they were, with later pages after', () => {
    const before = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
    const cur = [{ id: 'a' }, { id: 'd' }, { id: 'e' }];
    const back = (i: { id: string }) => i.id === 'b' || i.id === 'c';
    expect(restoreOrder(before, cur, back).map((i) => i.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});
