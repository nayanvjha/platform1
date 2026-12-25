import type { BoardItem, BoardSections } from '@tatva/contracts';
import { screen } from '@testing-library/react-native';
import { wrap } from '../canvas/test-utils';
import { groupBySection } from './BoardDetailScreen';
import { BoardItemTile } from './BoardItemTile';

/** PT-04 (SCR-15): board detail shows room sections with counts, and liked aspects on items. */
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useNavigation: () => ({ addListener: () => () => undefined, dispatch: jest.fn() }),
  useFocusEffect: jest.fn(),
}));

let mockScale = 1;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 360, height: 800, scale: 3, fontScale: mockScale }),
}));

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const BOARD = uuid(1);
const note = (n: number, text: string) =>
  ({
    id: uuid(100 + n),
    board_id: BOARD,
    kind: 'note',
    state: 'ok',
    sort_order: n,
    idea: null,
    note_text: text,
    swatch: null,
    snapshot: { placeholder_hash: null },
    created_at: '2026-12-19T10:00:00.000Z',
    is_sample: false,
  }) as unknown as BoardItem;

const items = [note(1, 'Warm lamp'), note(2, 'Brass taps'), note(3, 'Oak shelf'), note(4, 'Rug')];
const sections = (s: { id: number; name: string; items: number[] }[]): BoardSections => ({
  board_id: BOARD,
  sections: s.map((x) => ({
    id: uuid(200 + x.id),
    name: x.name,
    room_type: null,
    item_ids: x.items.map((i) => uuid(100 + i)),
  })),
  unsorted_item_ids: [],
  rooms_to_add: 0,
  collage: [],
});

describe('groupBySection', () => {
  it('puts items under their sections in section order, unsorted last, empty sections dropped', () => {
    const g = groupBySection(
      items,
      sections([
        { id: 1, name: 'Kitchen', items: [3, 1] },
        { id: 2, name: 'Pooja room', items: [] },
        { id: 3, name: 'Living room', items: [2] },
      ]),
    );
    expect(g?.map((x) => [x.name, x.items.map((i) => i.note_text)])).toEqual([
      ['Kitchen', ['Oak shelf', 'Warm lamp']],
      ['Living room', ['Brass taps']],
      ['Unsorted', ['Rug']],
    ]);
  });

  it('keeps one plain grid when sections are off or the board has none', () => {
    expect(groupBySection(items, null)).toBeNull();
    expect(groupBySection(items, sections([]))).toBeNull();
  });

  it('honours the filter: items not shown stay out of every section', () => {
    const g = groupBySection([items[1]!], sections([{ id: 1, name: 'Kitchen', items: [1, 2] }]));
    expect(g?.map((x) => [x.name, x.items.length])).toEqual([['Kitchen', 1]]);
  });
});

describe('BoardItemTile at large text', () => {
  const idea = {
    ...note(5, ''),
    kind: 'idea',
    note_text: null,
    snapshot: { placeholder_hash: null, title: 'Panelled living room, DLF Phase 4' },
    idea: {
      image: { url: 'https://x.test/a.jpg', width: 4, height: 3, alt: 'Room' },
      professional: { display_name: 'Kavya Malhotra' },
    },
  } as unknown as BoardItem;
  const lines = () => [
    screen.getByText('Panelled living room, DLF Phase 4').props.numberOfLines as number,
    screen.getByText('Kavya Malhotra').props.numberOfLines as number,
  ];

  it('gives the title and the maker more lines, and keeps two and one at the usual size', () => {
    mockScale = 1.3;
    const { unmount } = wrap(<BoardItemTile item={idea} width={160} />);
    expect(lines()).toEqual([4, 2]);
    unmount();
    mockScale = 1;
    wrap(<BoardItemTile item={idea} width={160} />);
    expect(lines()).toEqual([2, 1]);
  });
});

describe('BoardItemTile liked aspects', () => {
  it('shows what was liked on save as tags under the caption', () => {
    wrap(<BoardItemTile item={items[0]!} width={160} liked={['colour', 'layout']} />);
    expect(screen.getByTestId('item-liked')).toBeTruthy();
    expect(screen.getByLabelText('You liked: Colour, Layout')).toBeTruthy();
    expect(screen.getByText('Colour')).toBeTruthy();
    expect(screen.getByText('Layout')).toBeTruthy();
  });

  it('shows nothing when nothing was liked', () => {
    wrap(<BoardItemTile item={items[0]!} width={160} />);
    expect(screen.queryByTestId('item-liked')).toBeNull();
  });
});
