import { fireEvent, render, screen } from '@testing-library/react-native';
import { AppBar } from './AppBar';
import { VerifiedLine } from './home/ProfessionalMore';
import {
  ScrollView,
  StyleSheet,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Button } from './Button';
import { FilterChips } from './canvas/FilterChips';
import { PaletteStrip } from './canvas/PaletteStrip';
import { AreaPill } from './discovery/AreaPill';
import { FilterChip, RemovableChip, Tabs } from './Display';
import { IconButton } from './IconButton';
import { OrderLine } from './ideas/OrderLine';
import { color } from '@/theme';

/** OX-8: the shared controls take touches over 48 dp, and a large button keeps its letters whole. */
const noop = () => undefined;
const flat = (s: unknown) => StyleSheet.flatten(s as StyleProp<ViewStyle & TextStyle>) ?? {};

describe('shared controls', () => {
  it('an icon button is drawn at 44 and touched over 48', () => {
    render(<IconButton icon="close" label="Close" onPress={noop} />);
    const b = screen.getByRole('button', { name: 'Close' });
    expect(Number(flat(b.props.style).height) + 2 * b.props.hitSlop).toBe(48);
  });

  it('a tab shows the press before what it opens is drawn (QA-06 FR-3)', () => {
    const tabs = [
      { key: 'ideas', label: 'Ideas' },
      { key: 'boards', label: 'My boards' },
    ];
    render(<Tabs tabs={tabs} value="ideas" onChange={noop} testID="t" />);
    const lines = () =>
      screen
        .getByTestId('t-boards')
        .findAll((n) => flat(n.props.style).backgroundColor === color.actionPrimary);
    expect(lines()).toHaveLength(0);
    fireEvent(screen.getByTestId('t-boards'), 'responderGrant', {
      persist: noop,
      currentTarget: { measure: noop },
      nativeEvent: { timestamp: 1, pageX: 1, pageY: 1 },
    });
    expect(lines().length).toBeGreaterThan(0);
  });

  it('chips are touched over 48', () => {
    render(<FilterChip label="Private" selected={false} onPress={noop} />);
    const c = screen.getByLabelText('Private');
    expect(Number(flat(c.props.style).minHeight) + 2 * c.props.hitSlop).toBe(48);
    render(
      <FilterChips
        variant="room"
        chips={[{ id: 'all', label: 'All' }]}
        selected={[]}
        onToggle={noop}
      />,
    );
    const f = screen.getByRole('button', { name: 'All' });
    expect(Number(flat(f.props.style).minHeight) + 2 * f.props.hitSlop).toBe(48);
  });

  it('the text action of a page bar ("Mark all read") is touched over 48', () => {
    render(
      <AppBar variant="back" title="Updates" action={{ label: 'Mark all read', onPress: noop }} />,
    );
    const b = screen.getByRole('button', { name: 'Mark all read' });
    expect(Number(flat(b.props.style).minHeight) + 2 * b.props.hitSlop).toBe(48);
  });

  it('the "Verified professional" line on Home is touched over 48', () => {
    render(<VerifiedLine />);
    const b = screen.getByRole('button');
    expect(Number(flat(b.props.style).minHeight) + 2 * b.props.hitSlop).toBe(48);
  });

  it('tabs in a scrolling row, a text link and an area pill reach 48', () => {
    // The scrolling row cuts off anything outside it, so its tabs are drawn at 48.
    render(<Tabs tabs={[{ key: 'a', label: 'Quote' }]} value="a" onChange={noop} />);
    expect(flat(screen.getByRole('tab').props.style).minHeight).toBe(48);
    render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 360, height: 780 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <OrderLine />
      </SafeAreaProvider>,
    );
    expect(flat(screen.getByRole('button').props.style).minHeight).toBe(48);
    render(<AreaPill name="Sector 56" onPress={noop} />);
    const a = screen.getByRole('button');
    expect(Number(flat(a.props.style).minHeight) + 2 * a.props.hitSlop).toBe(48);
  });

  it('a scrolling row of chips has room for their whole touch area, and moves nothing', () => {
    render(
      <FilterChips
        variant="room"
        chips={[{ id: 'all', label: 'All' }]}
        selected={[]}
        onToggle={noop}
      />,
    );
    const slop = Number(screen.getByRole('button', { name: 'All' }).props.hitSlop);
    const row = screen.UNSAFE_getByType(ScrollView).props;
    expect(flat(row.contentContainerStyle).paddingVertical).toBeGreaterThanOrEqual(slop);
    expect(flat(row.style).marginVertical).toBe(
      -Number(flat(row.contentContainerStyle).paddingVertical),
    );
  });

  it('the cross of an applied filter is touched over 48', () => {
    render(<RemovableChip label="Kitchen" onRemove={noop} />);
    const x = screen.getByRole('button', { name: 'Remove filter: Kitchen' });
    expect(16 + 2 * x.props.hitSlop).toBe(48);
  });

  it('each colour has its own 48 touch area, and none share one', () => {
    render(
      <PaletteStrip
        colours={['#111111', '#222222', '#333333'].map((hex) => ({ hex, weight: 0.3 }))}
        onPress={noop}
      />,
    );
    const s = screen.getByLabelText(/#111111/);
    expect(Number(flat(s.props.style).width) + 2 * s.props.hitSlop).toBe(48);
    const gaps: number[] = [];
    const walk = (n: unknown) => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) return n.forEach(walk);
      const node = n as { props?: { style?: unknown }; children?: unknown };
      const style = flat(node.props?.style);
      if (style.flexWrap === 'wrap') gaps.push(Number(style.gap));
      walk(node.children);
    };
    walk(screen.toJSON());
    expect(gaps).toEqual([2 * s.props.hitSlop]);
  });

  it('a large button gives its text a line taller than the letters need', () => {
    render(<Button label="See progress" size="lg" onPress={noop} />);
    const t = flat(screen.getByText('See progress').props.style);
    // IBM Plex Sans needs 1.3 times its size from the top of a letter to the tail of a g.
    expect(Number(t.lineHeight)).toBeGreaterThanOrEqual(Number(t.fontSize) * 1.3);
  });
});
