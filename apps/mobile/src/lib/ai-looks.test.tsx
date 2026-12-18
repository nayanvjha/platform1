import { render, screen } from '@testing-library/react-native';
import type { WorkspaceSettings, WorkspaceStyleItem } from '@tatva/contracts';
import {
  LOOKS_COPY,
  applyRoomPreset,
  orderLooks,
  presetFor,
  roomPhrase,
} from '@/components/ai-workspace/room-presets';
import { StylePicker } from '@/components/ai-workspace/StylePicker';

// AI-03 (FR-1, FR-3 to FR-5, FR-10): presets from the bundled list (so they work offline), the
// tested-first order with "Early" on the rest, and no preset ever loosening Strict.

const style = (slug: string, id: string): WorkspaceStyleItem =>
  ({
    id,
    slug,
    display_name: slug,
    swatch: ['#F9F6EE', '#1E1D1A', '#7D5D2E'],
    swatch_label: 'Ivory, ink, bronze',
    materials: ['light-oak', 'cane'],
  }) as unknown as WorkspaceStyleItem;

const STYLES = [
  style('japandi', '00000000-0000-4000-8000-000000000001'),
  style('modern-indian', '00000000-0000-4000-8000-000000000002'),
  style('traditional-indian', '00000000-0000-4000-8000-000000000003'),
  style('contemporary-indian', '00000000-0000-4000-8000-000000000004'),
];
const base: WorkspaceSettings = { room_type: 'auto', preservation: 'strict' } as WorkspaceSettings;

describe('AI-03 applyRoomPreset', () => {
  it('a living room fills mood, furnishing, Vastu and its first available default style', () => {
    const next = applyRoomPreset(base, 'living', STYLES);
    expect(next).toMatchObject({
      room_type: 'living',
      colour_mood: 'warm_neutrals',
      furnishing: 'moderate',
      vastu: 'on',
      style_id: STYLES[3]!.id, // contemporary-indian, the living preset's first style
    });
  });

  it('never loosens Strict and never replaces a chosen style (FR-10)', () => {
    const chosen = { ...base, style_id: STYLES[0]!.id };
    const next = applyRoomPreset(chosen, 'living', STYLES); // living's preset is flexible
    expect(next.preservation).toBe('strict');
    expect(next.style_id).toBe(STYLES[0]!.id);
  });

  it('a pooja room turns Strict on and picks traditional Indian', () => {
    const next = applyRoomPreset(
      { ...base, preservation: 'flexible' } as WorkspaceSettings,
      'pooja',
      STYLES,
    );
    expect(next.preservation).toBe('strict');
    expect(next.style_id).toBe(STYLES[2]!.id);
    expect(presetFor('pooja')?.protected).toContain('mandir');
  });

  it('Auto has no preset: only the room changes', () => {
    const draft = { ...base, room_type: 'living', colour_mood: 'earthy' } as WorkspaceSettings;
    expect(applyRoomPreset(draft, 'auto', STYLES)).toEqual({ ...draft, room_type: 'auto' });
  });

  it('says what was chosen in plain words', () => {
    expect(LOOKS_COPY.presetChosen(roomPhrase('living'))).toBe(
      'We chose these for your living room. Change anything.',
    );
    expect(roomPhrase('dining')).toBe('your dining area');
  });
});

describe('AI-03 looks order', () => {
  it('tested looks first, in library order, the rest early', () => {
    const order = orderLooks(STYLES, ['traditional-indian', 'japandi']);
    expect(order.map((o) => [o.item.slug, o.early])).toEqual([
      ['japandi', false],
      ['traditional-indian', false],
      ['modern-indian', true],
      ['contemporary-indian', true],
    ]);
  });

  it('with nothing tested every look is early: never claimed tested without the server', () => {
    expect(orderLooks(STYLES, []).every((o) => o.early)).toBe(true);
  });
});

describe('AI-03 StylePicker with looks', () => {
  const load = { state: 'ready' as const, items: STYLES, auto: null };

  it('marks early looks in words and in the accessible name', () => {
    render(
      <StylePicker
        styleLoad={load}
        value={null}
        onChange={() => undefined}
        disabled={false}
        readingDone
        tested={['japandi']}
      />,
    );
    expect(screen.queryByTestId('ws-style-early-japandi')).toBeNull();
    expect(screen.getByTestId('ws-style-early-modern-indian')).toBeTruthy();
    expect(screen.getByLabelText('modern-indian, Early')).toBeTruthy();
  });

  it('without the tested list (switch off) nothing is marked', () => {
    render(
      <StylePicker
        styleLoad={load}
        value={null}
        onChange={() => undefined}
        disabled={false}
        readingDone
      />,
    );
    expect(screen.queryByText(LOOKS_COPY.early)).toBeNull();
  });
});
