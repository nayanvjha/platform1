import { fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import type { IconName } from '@tatva/icons/native';
import type { ScrollView } from 'react-native';
import { useTabTop } from '@/lib/tab-top';
import { FloatingTabBar, TabIcon, tabBarHeight } from './TabBar';

function setup(index = 0) {
  const routes = [
    { key: 'home-1', name: 'home' },
    { key: 'index-1', name: 'index' },
    { key: 'account-1', name: 'account' },
    { key: 'messages-1', name: 'messages' },
  ];
  const icon = (i: IconName) =>
    function Icon({ focused }: { focused: boolean }) {
      return <TabIcon icon={i} focused={focused} />;
    };
  const descriptors = {
    'home-1': { options: { title: 'Home', tabBarIcon: icon('home') } },
    'index-1': { options: { title: 'Discover', tabBarIcon: icon('discover') } },
    // expo-router's `href: null`
    'account-1': { options: { title: 'Account', tabBarItemStyle: { display: 'none' } } },
    'messages-1': { options: { title: 'Messages', tabBarIcon: icon('messages') } },
  };
  const emit = jest.fn(() => ({ defaultPrevented: false }));
  const navigate = jest.fn();
  const props = {
    state: { index, routes, key: 'tabs', routeNames: routes.map((r) => r.name), type: 'tab' },
    descriptors,
    navigation: { emit, navigate },
    insets: { top: 0, left: 0, right: 0, bottom: 34 },
  } as unknown as Parameters<typeof FloatingTabBar>[0];
  render(<FloatingTabBar {...props} />);
  return { emit, navigate };
}

describe('bottom tab bar (05c)', () => {
  it('draws only visible tabs, marks the selected one and navigates on press', () => {
    const { emit, navigate } = setup(0);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.props.accessibilityLabel as string)).toEqual([
      'Home',
      'Discover',
      'Messages',
    ]);
    expect(screen.getByRole('tab', { name: 'Home' }).props.accessibilityState).toEqual({
      selected: true,
    });
    fireEvent.press(screen.getByRole('tab', { name: 'Messages' }));
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'tabPress', target: 'messages-1' }),
    );
    expect(navigate).toHaveBeenCalledWith('messages', undefined);
  });

  it('re-pressing the current tab emits tabPress without navigating (scroll to top)', () => {
    const { result } = renderHook(() => useTabTop('index'));
    const { result: other } = renderHook(() => useTabTop('home'));
    const scrollTo = jest.fn();
    const stay = jest.fn();
    result.current.current = { scrollTo } as unknown as ScrollView;
    other.current.current = { scrollTo: stay } as unknown as ScrollView;
    const { emit, navigate } = setup(1);
    fireEvent.press(screen.getByRole('tab', { name: 'Discover' }));
    expect(emit).toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ y: 0 }));
    expect(stay).not.toHaveBeenCalled();
  });

  it('sits above the home indicator and keeps a floor on phones without one', () => {
    expect(tabBarHeight({ top: 0, left: 0, right: 0, bottom: 34 })).toBe(64 + 34);
    expect(tabBarHeight({ top: 0, left: 0, right: 0, bottom: 0 })).toBe(64 + 8);
  });
});

// UX-02 FR-6 and AC-8: Create is a button (it opens a sheet), and every item says its place.
describe('tab bar names for TalkBack (UX-02)', () => {
  it('reads "Home, tab, 1 of 3"; Create is a button with no selected state', () => {
    const routes = [
      { key: 'home-1', name: 'home' },
      { key: 'create-1', name: 'create' },
      { key: 'projects-1', name: 'projects' },
    ];
    const descriptors = {
      'home-1': { options: { title: 'Home' } },
      'create-1': { options: { title: 'Create' } },
      'projects-1': { options: { title: 'Projects' } },
    };
    const props = {
      state: { index: 0, routes, key: 'tabs', routeNames: routes.map((r) => r.name), type: 'tab' },
      descriptors,
      navigation: { emit: jest.fn(() => ({ defaultPrevented: false })), navigate: jest.fn() },
      insets: { top: 0, left: 0, right: 0, bottom: 0 },
    } as unknown as Parameters<typeof FloatingTabBar>[0];
    render(<FloatingTabBar {...props} />);
    const home = screen.getByRole('tab', { name: 'Home' });
    expect(home.props.accessibilityValue).toEqual({ text: '1 of 3' });
    const create = screen.getByRole('button', { name: 'Create' });
    expect(create.props.accessibilityState).toEqual({});
    expect(create.props.accessibilityValue).toEqual({ text: '2 of 3' });
    expect(screen.getAllByRole('tab')).toHaveLength(2);
  });
});
