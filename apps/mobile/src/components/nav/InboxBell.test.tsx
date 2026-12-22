import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { HeaderActions, inboxLabel } from './HeaderActions';
import { InboxSegments } from './InboxSegments';

const mock = { messages: 0, updates: 0 };
jest.mock('@/lib/inbox', () => ({ useUnreadBadge: () => mock.messages }));
jest.mock('@/lib/notifications', () => ({ useBellBadge: () => mock.updates }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), dismissTo: jest.fn() } }));

beforeEach(() => {
  mock.messages = 0;
  mock.updates = 0;
  jest.clearAllMocks();
});

describe('Inbox bell (UX-02 FR-2)', () => {
  it('names the count in words and says "more than 9" past the badge cap', () => {
    expect(inboxLabel(0)).toBe('Inbox');
    expect(inboxLabel(3)).toBe('Inbox, 3 unread');
    expect(inboxLabel(10)).toBe('Inbox, more than 9 unread');
  });

  it('adds unread messages and unread updates, and opens the Inbox', () => {
    mock.messages = 2;
    mock.updates = 1;
    render(<HeaderActions />);
    fireEvent.press(screen.getByLabelText('Inbox, 3 unread'));
    expect(router.push).toHaveBeenCalledWith('/messages');
  });

  it('shows "9+" on the badge when more than 9 are unread', () => {
    mock.messages = 8;
    mock.updates = 4;
    render(<HeaderActions />);
    expect(screen.getByText('9+', { includeHiddenElements: true })).toBeTruthy();
  });

  it('is absent on the tablet rail, where Messages is a rail item', () => {
    render(<HeaderActions messages={false} />);
    expect(screen.queryByLabelText(/^Inbox/)).toBeNull();
    expect(screen.getByLabelText('Search')).toBeTruthy();
  });
});

describe('Inbox segments', () => {
  it('pushes Updates over the tabs and pops back to Messages', () => {
    const { rerender } = render(<InboxSegments active="messages" />);
    fireEvent.press(screen.getByLabelText('Updates, 2 of 2'));
    expect(router.push).toHaveBeenCalledWith('/notifications');
    rerender(<InboxSegments active="updates" />);
    fireEvent.press(screen.getByLabelText('Messages, 1 of 2'));
    expect(router.dismissTo).toHaveBeenCalledWith('/messages');
    fireEvent.press(screen.getByLabelText('Updates, 2 of 2'));
    expect(router.push).toHaveBeenCalledTimes(1);
  });
});
