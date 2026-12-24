import { fireEvent, screen, within } from '@testing-library/react-native';
import {
  ROOM_PRESETS,
  STYLE_SLUGS,
  workspaceRoomTypeList,
  type StyleSlug,
  type WorkspaceSettings,
  type WorkspaceStyleItem,
} from '@tatva/contracts';
import { SettingsPanel } from '@/components/ai-workspace/SettingsPanel';
import { show } from '@/lib/testing/fixtures';
import {
  LOOKS_COPY,
  applyRoomPreset,
  orderLooks,
  presetFor,
  roomPhrase,
} from '@/components/ai-workspace/room-presets';
import { editRefusalOf } from '@/components/ai-workspace/edit-model';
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
const base: WorkspaceSettings = { room_type: 'auto', preservation: 'strict' };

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
    const next = applyRoomPreset({ ...base, preservation: 'flexible' }, 'pooja', STYLES);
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

describe('AI-03 looks in a design (FR-1, FR-2)', () => {
  const onChange = jest.fn();
  const picker = (over: object = {}, tested: StyleSlug[] | undefined = ['japandi']) =>
    show(
      <StylePicker
        styleLoad={{ state: 'ready', items: STYLES, auto: null }}
        value={null}
        onChange={onChange}
        disabled={false}
        readingDone
        {...(tested ? { tested } : {})}
        {...over}
      />,
    );
  beforeEach(() => onChange.mockReset());

  it('puts the tested look first, says what each is for, and marks the rest early', () => {
    picker();
    const cards = within(screen.getByTestId('ws-style')).getAllByTestId(
      /^ws-style-(?!auto|early|tested)/,
    );
    expect(cards).toHaveLength(6);
    expect(cards[0]!.props.testID).toBe('ws-style-japandi');
    expect(cards[0]!.props.accessibilityLabel).toMatch(/^Japandi, tested, best for .+, palette /);
    expect(screen.getByTestId('ws-style-early-contemporary-indian')).toBeTruthy();
    expect(screen.getAllByText(/^Best for: /).length).toBe(6);
    expect(screen.getAllByText(/^Usually not with: /).length).toBe(6);
  });

  it('a card opens the look; only Use this look chooses it', () => {
    picker();
    fireEvent.press(screen.getByTestId('ws-style-japandi'));
    expect(onChange).not.toHaveBeenCalled();
    const detail = within(screen.getByTestId('ws-look-detail'));
    for (const h of [
      LOOKS_COPY.materials,
      LOOKS_COPY.furniture,
      LOOKS_COPY.lighting,
      LOOKS_COPY.india,
    ])
      expect(detail.getByText(h)).toBeTruthy();
    fireEvent.press(screen.getByTestId('ws-look-action'));
    expect(onChange).toHaveBeenCalledWith(STYLES[0]!.id);
  });

  it('See all lists all fifteen, tested and early apart, and a look goes back to the list', () => {
    picker();
    fireEvent.press(screen.getByText('See all 15'));
    const all = within(screen.getByTestId('ws-looks-all'));
    expect(all.getByText(LOOKS_COPY.testedTitle)).toBeTruthy();
    expect(all.getByText(LOOKS_COPY.earlyTitle)).toBeTruthy();
    expect(all.getAllByText(/^Best for: /)).toHaveLength(15);
    fireEvent.press(all.getByTestId('ws-style-minimal'));
    fireEvent.press(screen.getByTestId('ws-look-back'));
    expect(screen.getByTestId('ws-looks-all')).toBeTruthy();
  });

  it('with no connection the looks still open; choosing one waits for the library', () => {
    const retry = jest.fn();
    picker({ styleLoad: { state: 'failed', items: [], auto: null, retry } }, []);
    expect(screen.getByText(LOOKS_COPY.offline)).toBeTruthy();
    fireEvent.press(screen.getByTestId('ws-style-contemporary-indian'));
    expect(screen.getByTestId('ws-look-detail')).toBeTruthy();
    expect(screen.getByTestId('ws-look-action')).toBeDisabled();
    fireEvent.press(screen.getByTestId('ws-style-retry'));
    expect(retry).toHaveBeenCalled();
  });

  it('without the tested list (switch off) nothing changes: a tap chooses', () => {
    show(
      <StylePicker
        styleLoad={{ state: 'ready', items: STYLES, auto: null }}
        value={null}
        onChange={onChange}
        disabled={false}
        readingDone
      />,
    );
    expect(screen.queryByText(LOOKS_COPY.early)).toBeNull();
    fireEvent.press(screen.getByTestId('ws-style-japandi'));
    expect(onChange).toHaveBeenCalledWith(STYLES[0]!.id);
  });
});

describe('AI-03 presets in the settings (FR-4 to FR-6, AC-6)', () => {
  it('a room fills its preset and says so; the values are all there to change; a pooja room says what stays', () => {
    const onChange = jest.fn();
    const band = jest.fn();
    const panel = (draft: WorkspaceSettings, value: 'mid' | null = null) => (
      <SettingsPanel
        draft={draft}
        onChange={onChange}
        roomTypes={workspaceRoomTypeList().items}
        styleLoad={{ state: 'ready', items: STYLES, auto: null }}
        looks={{ tested: [] }}
        cap={4}
        promptMax={1000}
        seedShown={false}
        disabled={false}
        photo={null}
        budget={{ value, onChange: band }}
      />
    );
    const view = show(panel(base));
    fireEvent.press(screen.getByTestId('ws-assume'));
    fireEvent.press(screen.getByLabelText('Pooja room or corner'));
    const [next] = onChange.mock.calls[0] as [WorkspaceSettings];
    expect(next).toMatchObject({ room_type: 'pooja', preservation: 'strict', vastu: 'on' });
    expect(band).toHaveBeenCalledWith(presetFor('pooja')!.budget_band);
    view.unmount();
    show(panel(next, 'mid'));
    fireEvent.press(screen.getByTestId('ws-assume'));
    expect(screen.getByTestId('ws-preset-protected')).toHaveTextContent(LOOKS_COPY.poojaProtected);
    fireEvent.press(screen.getByTestId('ws-preset-settings'));
    expect(screen.getAllByText(LOOKS_COPY.budgetTitle).length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Mid').props.accessibilityState).toMatchObject({ checked: true });
  });
});

describe('AI-03 every preset value in the full settings (AC-6)', () => {
  const ALL = STYLE_SLUGS.map((slug, i) =>
    style(slug, `00000000-0000-4000-8000-${String(100 + i).padStart(12, '0')}`),
  );
  const idOf = (slug: string) => ALL.find((s) => s.slug === slug)!.id;
  /** The label of each choice a preset writes into the settings. */
  const MOODS: Record<string, string> = {
    warm_neutrals: 'Warm neutrals',
    cool_neutrals: 'Cool neutrals',
    earthy: 'Earthy',
    light_airy: 'Light and airy',
    deep_moody: 'Deep and moody',
    bold_accents: 'Bold accents',
  };
  const FULLNESS = { empty: 'Empty', minimal: 'Minimal', moderate: 'Moderate', full: 'Full' };
  const BANDS = { simple: 'Simple', mid: 'Mid', premium: 'Premium' };

  it.each(ROOM_PRESETS.map((p) => [p.room_type, p] as const))(
    '%s: each applied value shows as chosen and can be changed',
    (_room, preset) => {
      const draft = applyRoomPreset(base, preset.room_type, ALL);
      const onChange = jest.fn<void, [WorkspaceSettings]>();
      const band = jest.fn();
      const view = show(
        <SettingsPanel
          draft={draft}
          onChange={onChange}
          roomTypes={workspaceRoomTypeList().items}
          styleLoad={{ state: 'ready', items: ALL, auto: null }}
          looks={{ tested: [...STYLE_SLUGS] }}
          cap={4}
          promptMax={1000}
          seedShown={false}
          disabled={false}
          photo={null}
          budget={{ value: preset.budget_band, onChange: band }}
          startOpen
        />,
      );
      fireEvent.press(screen.getByTestId('ws-fine-toggle'));
      const last = () => onChange.mock.calls.at(-1)![0];
      /** The group shows `value` as chosen; pressing each other choice reports a change. */
      const editable = (group: string, value: string, other: string) => {
        const row = within(screen.getByLabelText(group));
        expect(row.getByLabelText(value).props.accessibilityState).toMatchObject({
          checked: true,
        });
        fireEvent.press(row.getByLabelText(other));
      };
      const not = <T extends string>(labels: Record<T, string>, value: T) =>
        (Object.keys(labels) as T[]).find((k) => k !== value)!;

      const mood = not(MOODS, preset.colour_mood);
      editable('Colour mood', MOODS[preset.colour_mood]!, MOODS[mood]!);
      expect(last().colour_mood).toBe(mood);

      const filled = draft.furnishing as keyof typeof FULLNESS;
      expect(filled).toBe(preset.furnishing);
      const fuller = not(FULLNESS, filled);
      editable('Furnishing', FULLNESS[filled], FULLNESS[fuller]);
      expect(last().furnishing).toBe(fuller);

      const stays = draft.preservation === 'strict' ? 'Strict' : 'Flexible';
      editable('What stays', stays, 'Conceptual');
      expect(last().preservation).toBe('conceptual');

      const spend = not(BANDS, preset.budget_band);
      editable(LOOKS_COPY.budgetTitle, BANDS[preset.budget_band], BANDS[spend]);
      expect(band).toHaveBeenLastCalledWith(spend);

      const vastu = screen.getByTestId('ws-vastu-toggle');
      expect(vastu.props.accessibilityState).toMatchObject({ checked: draft.vastu === 'on' });
      expect(draft.vastu === 'on').toBe(preset.vastu_default);
      fireEvent.press(vastu);
      expect(last().vastu).toBe(preset.vastu_default ? 'off' : 'on');

      // The room's three looks are all there to choose.
      for (const slug of preset.default_styles) {
        // With looks on, a card opens the look and "Use this look" chooses it. A look that is not
        // in the short row is in "See all".
        if (screen.queryByTestId(`ws-style-${slug}`))
          fireEvent.press(screen.getByTestId(`ws-style-${slug}`));
        else {
          fireEvent.press(screen.getByTestId('ws-looks-see-all'));
          fireEvent.press(
            within(screen.getByTestId('ws-looks-all')).getByTestId(`ws-style-${slug}`),
          );
        }
        fireEvent.press(screen.getByTestId('ws-look-action'));
        expect(last().style_id).toBe(idOf(slug));
      }
      view.unmount();
    },
  );
});

describe('AI-03 a look over a religious item (FR-4)', () => {
  it('is refused in plain words', () => {
    expect(
      editRefusalOf({
        ok: false,
        status: 400,
        code: 'VALIDATION_FAILED',
        details: { issues: [{ path: '$.selection', rule: 'sacred_object' }] },
      } as never),
    ).toMatchObject({ text: 'Tatva AI does not change religious items.' });
  });
});
