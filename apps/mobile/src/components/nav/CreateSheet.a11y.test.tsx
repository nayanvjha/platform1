import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CreateSheet } from './CreateSheet';

// UX-02 AC-8 and section 6: the Create sheet in TalkBack order. Its title is the first heading,
// then Close, then the rows in the createChoices order, each a button named "title. line". A row
// closes the sheet before its flow opens, so Back returns to the screen underneath.
jest.mock('@/lib/latest-project', () => ({ useLatestProject: () => null }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const on = { state: 'on' as const, missing: [] };
const FEATURES = {
  room_upload: on,
  inspiration_feed: on,
  plan_generation: on,
  plan_app_viewer: on,
  project_spine: on,
};
const frame = { x: 0, y: 0, width: 360, height: 800 };
const insets = { top: 24, left: 0, right: 0, bottom: 16 };

function show(onClose = jest.fn()) {
  render(
    <SafeAreaProvider initialMetrics={{ frame, insets }}>
      <CreateSheet visible onClose={onClose} features={FEATURES} boards role="homeowner" />
    </SafeAreaProvider>,
  );
  return onClose;
}

describe('Create sheet accessibility (UX-02)', () => {
  it('inside the modal surface the heading comes first, then Close, then the six rows', () => {
    show();
    // The shared BottomSheet puts a full-screen "Close" scrim behind the surface (kit P8 counts two
    // Close buttons); TalkBack order inside the surface is what this sheet controls.
    const surface = screen.UNSAFE_root.find(
      (n) => typeof n.type === 'string' && n.props.accessibilityViewIsModal === true,
    );
    const named = surface
      .findAll(
        (n) =>
          typeof n.type === 'string' &&
          (n.props.accessibilityRole === 'header' || n.props.accessibilityRole === 'button'),
      )
      .map((n) => String(n.props.accessibilityLabel ?? n.props.children));
    expect(named[0]).toBe('Create');
    expect(named[1]).toBe('Close');
    expect(named.slice(2).map((n) => n.split('. ')[0])).toEqual([
      'Redesign my room with Tatva AI',
      'Find inspiration',
      'Create a moodboard',
      'Find an architect or interior designer',
      'Plan my home or upload a plan',
      'Start a project',
    ]);
  });

  it('every row is a button that says what it opens', () => {
    show();
    const row = screen.getByRole('button', {
      name: 'Find an architect or interior designer. Verified designers and contractors near you.',
    });
    expect(row).toBeTruthy();
  });

  it('a row closes the sheet first, then opens its flow', () => {
    const order: string[] = [];
    const onClose = jest.fn(() => order.push('close'));
    (router.push as jest.Mock).mockImplementation(() => order.push('push'));
    show(onClose);
    fireEvent.press(screen.getByRole('button', { name: /^Find inspiration\./ }));
    expect(order).toEqual(['close', 'push']);
  });
});
