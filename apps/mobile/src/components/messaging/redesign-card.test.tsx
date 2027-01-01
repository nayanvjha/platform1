import { fireEvent, render, screen } from '@testing-library/react-native';
import type { Message } from '@tatva/contracts';
import { messagePreview } from '@tatva/core';
import { renderMessage, type RenderContext } from './MessageRenderer';

// AI-12 FR-5: a room design sent into a conversation. TEST FIXTURE data.
const card = {
  share_id: 's-1',
  title: 'Main bedroom',
  version_number: 2,
  made_with_ai: true,
  made_at: '2026-12-19T10:00:00.000Z' as string | null,
  shared: true,
};
const message = (over: Partial<typeof card> = {}, rest: Partial<Message> = {}) =>
  ({
    id: 'm-1',
    kind: 'redesign',
    sender: 'counterpart',
    body: null,
    hidden: false,
    created_at: '2026-12-20T10:00:00.000Z',
    redesign: { ...card, ...over },
    ...rest,
  }) as unknown as Message;
const onOpenRedesign = jest.fn();
const ctx = {
  viewer: 'professional',
  counterpartFirst: 'Meera',
  readOnly: false,
  offline: false,
  onOpenRedesign,
} as RenderContext;
const show = (m: Message) => render(<>{renderMessage(m, ctx)}</>);

describe('the sent design card', () => {
  beforeEach(() => onOpenRedesign.mockClear());

  it('says who it is from and the label with its date, and opens that one design', () => {
    show(message());
    expect(screen.getByText('From Meera, a Tatva AI concept')).toBeTruthy();
    expect(
      screen.getByText('Tatva AI concept, not measured. Not to scale. 19 Dec 2026'),
    ).toBeTruthy();
    const button = screen.getByRole('button');
    expect(button.props.accessibilityLabel).toBe(
      'From Meera, a Tatva AI concept. Main bedroom. Version 2. Tatva AI concept, not measured. Not to scale. 19 Dec 2026. See the design',
    );
    fireEvent.press(button);
    expect(onOpenRedesign).toHaveBeenCalledWith('s-1');
  });

  it('once stopped it says so and opens nothing', () => {
    show(message({ shared: false, made_at: null }));
    expect(screen.getByText('This design is no longer shared.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    fireEvent.press(screen.getByTestId('redesign-card'));
    expect(onOpenRedesign).not.toHaveBeenCalled();
  });

  it('names the sender themselves, and hides a removed one', () => {
    show(message({}, { sender: 'me' }));
    expect(screen.getByText('You sent a Tatva AI concept')).toBeTruthy();
    screen.unmount();
    show(message({}, { hidden: true, redesign: undefined }));
    expect(screen.queryByTestId('redesign-card')).toBeNull();
  });

  it('previews in the inbox as the server wrote it', () => {
    const snippet = 'Sent a Tatva AI concept: Main bedroom';
    expect(messagePreview({ kind: 'redesign', snippet, senderIsMe: false })).toBe(snippet);
  });
});
