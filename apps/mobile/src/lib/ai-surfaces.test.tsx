import { fireEvent, render, screen } from '@testing-library/react-native';
import type { WorkspaceSettings } from '@tatva/contracts';
import {
  SURFACES_COPY,
  SurfacesPanel,
  setSurface,
  surfaceRows,
} from '@/components/ai-workspace/SurfacesPanel';
import { FLOOR } from '@/components/ai-workspace/SettingsPanel';

// AI-06 part 1 (`mvx_ai_surfaces`): walls, floor, palette and light as the existing settings, named
// on the summary, with light marked Early.

describe('AI-06 surfaces as settings', () => {
  it('stores each choice in the existing keys, Auto clearing walls and floor to null', () => {
    let s: WorkspaceSettings = {};
    s = setSurface(s, 'walls', 'wood_panelling');
    s = setSurface(s, 'floor', 'marble');
    s = setSurface(s, 'palette', 'earthy');
    s = setSurface(s, 'time', 'evening');
    s = setSurface(s, 'lamps', 'warm');
    expect(s).toEqual({
      materials: { walls: 'wood_panelling', floor: 'marble' },
      colour_mood: 'earthy',
      lighting: { time_of_day: 'evening', fixtures: 'warm' },
    });
    expect(setSurface(s, 'walls', 'auto').materials).toEqual({ walls: null, floor: 'marble' });
  });

  it('names only what was chosen on the summary', () => {
    expect(surfaceRows({})).toEqual([]);
    const rows = surfaceRows({
      materials: { walls: 'paint', floor: null },
      lighting: { time_of_day: 'evening', fixtures: 'auto' },
    });
    expect(rows.map((r) => r.label)).toEqual([SURFACES_COPY.walls, SURFACES_COPY.light]);
    expect(rows.every((r) => r.value.length > 0)).toBe(true);
  });
});

describe('AI-06 SurfacesPanel', () => {
  it('starts folded, opens to the five rows with light marked Early, and saves a tap', () => {
    const onChange = jest.fn();
    render(<SurfacesPanel draft={{}} onChange={onChange} disabled={false} />);
    expect(screen.queryByTestId('designer-walls')).toBeNull();
    fireEvent.press(screen.getByTestId('designer-surfaces-toggle'));
    for (const id of ['walls', 'floor', 'palette', 'time', 'lamps'])
      expect(screen.getByTestId(`designer-${id}`)).toBeTruthy();
    expect(screen.getByText(SURFACES_COPY.early)).toBeTruthy();
    expect(screen.getByText(SURFACES_COPY.note)).toBeTruthy();
    const marble = FLOOR.find((o) => o.value === 'marble')!.label;
    fireEvent.press(screen.getByRole('radio', { name: marble }));
    expect(onChange).toHaveBeenCalledWith({ materials: { floor: 'marble' } });
  });

  it('opens by itself when something is already chosen', () => {
    render(<SurfacesPanel draft={{ colour_mood: 'earthy' }} onChange={() => undefined} disabled />);
    expect(screen.getByTestId('designer-palette')).toBeTruthy();
  });
});
