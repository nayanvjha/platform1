/*
 * UX w3 (TATVA-UX-BLUEPRINT/09): the restyled Tatva AI result. Nothing is written over the photo,
 * what the picture is stays in words under it, and a saved design's Share is not a second filled
 * button beside "Make it".
 */
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { ScrollView, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { workspaceColor as c } from '@/theme/workspace';
import { wsConcept, wsVersion } from '@/lib/testing/workspace-fixtures';
import { DesignCanvas } from './DesignCanvas';
import { ResultActionRow } from './ResultActions';
import { StripTile } from './StripTile';
import { VersionList } from './VersionList';
import { SHEET_PEEK, WorkspaceSheet } from './WorkspaceSheet';
import { HoldPageStill, ShowPicture } from './page-scroll';
import { WorkspaceShell } from './WorkspaceShell';
import { t } from './workspace-copy';
import { WsButton, WsMenu } from './ws-kit';

const mockPicture = jest.fn((_: { label: string; spokenByParent?: boolean }) => null);
jest.mock('@/components/ai/PrivateImage', () => ({
  PrivateImage: (p: { label: string; spokenByParent?: boolean }) => mockPicture(p),
}));

const wrap = (node: React.ReactElement) =>
  render(<GestureHandlerRootView>{node}</GestureHandlerRootView>);
const inSafeArea = (node: React.ReactElement) => (
  <SafeAreaProvider
    initialMetrics={{
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 0, left: 0, right: 0, bottom: 0 },
    }}
  >
    {node}
  </SafeAreaProvider>
);
const image = { fileId: wsVersion(5).file_id, label: 'Concept 2', ai: true };
const noop = () => undefined;
const HELD = 'This image was held by our safety check. Nothing was used up.';

describe('the photo', () => {
  it('has no words or buttons on it; the label, level and Compare are in the line under it', () => {
    wrap(
      <DesignCanvas
        image={image}
        beforeFileId={wsVersion(1).file_id}
        compare={false}
        corner={<Text>Compare</Text>}
      />,
    );
    const photo = within(screen.getByTestId('ws-canvas-stage'));
    expect(photo.queryByText('Tatva AI image')).toBeNull();
    expect(photo.queryByText('Compare')).toBeNull();
    const line = within(screen.getByTestId('ws-canvas-line'));
    expect(line.getByLabelText('Made with Tatva AI')).toBeTruthy();
    expect(line.getByText('Tatva AI image')).toBeTruthy();
    // AI-Q10 (AI-06 AC-9, AI-08 AC-7): every result and version carries the honesty label.
    expect(line.getByText('Tatva AI concept, not measured')).toBeTruthy();
    // A stop of its own: TalkBack passed over it as a plain line (26 Dec 2026).
    // UX-03 FR-4: it is the shared label, one stop that also reads what the words mean.
    const label = line.getByTestId('honesty-label');
    expect(label.props.accessible).toBe(true);
    expect(label.props.accessibilityLabel).toMatch(/^Tatva AI concept, not measured\. ./);
    expect(line.getByRole('button', { name: 'Level 1: Visual idea only' })).toBeTruthy();
    expect(line.getByText('Compare')).toBeTruthy();
  });

  it('while comparing, the label and the way back stay', () => {
    wrap(
      <DesignCanvas
        image={{ ...image, chip: 'Tatva AI edit' }}
        beforeFileId={wsVersion(1).file_id}
        compare
        corner={<Text>Close compare</Text>}
      />,
    );
    const line = within(screen.getByTestId('ws-canvas-line'));
    expect(line.getByText('Tatva AI edit')).toBeTruthy();
    expect(line.getByText('Tatva AI concept, not measured')).toBeTruthy();
    expect(line.getByText('Close compare')).toBeTruthy();
    // UX-03: Before and After are the buttons under the photo, never words on it.
    const photo = within(screen.getByTestId('before-after-frame'));
    expect(photo.queryByText('Before')).toBeNull();
    expect(photo.queryByText('After')).toBeNull();
    expect(screen.getByRole('button', { name: 'Before' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'After' })).toBeTruthy();
  });

  it('the original photo claims nothing about Tatva AI', () => {
    wrap(<DesignCanvas image={{ ...image, ai: false }} beforeFileId={null} compare={false} />);
    expect(screen.queryByTestId('ws-canvas-line')).toBeNull();
    expect(screen.queryByText('Tatva AI image')).toBeNull();
    expect(screen.queryByText('Tatva AI concept, not measured')).toBeNull();
  });
});

describe('the actions', () => {
  const bg = (id: string) =>
    StyleSheet.flatten(screen.getByTestId(id).props.style as StyleProp<ViewStyle>).backgroundColor;

  it('a saved design offers Share without a second filled button', () => {
    wrap(
      <ResultActionRow
        actions={{ save: 'saved', share: true, download: true, refine: true, moreLike: true }}
        readOnly={false}
        review={undefined}
        saving={false}
        moreLike={{ disabled: false, line: null }}
        onSave={noop}
        onShare={noop}
        onDownload={noop}
        onRefine={noop}
        onMoreLike={noop}
      />,
    );
    expect(bg('ws-save-share')).not.toBe(c.actionPrimary);
  });

  it('Share or download opens the Save and share sheet when there is one', () => {
    const onOpen = jest.fn();
    wrap(
      <ResultActionRow
        actions={{ save: 'saved', share: true, download: true, refine: false, moreLike: false }}
        readOnly={false}
        review={undefined}
        saving={false}
        moreLike={{ disabled: false, line: null }}
        saveShare={{ onOpen }}
        onSave={noop}
        onShare={noop}
        onDownload={noop}
        onRefine={noop}
        onMoreLike={noop}
      />,
    );
    fireEvent.press(screen.getByTestId('ws-save-share'));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('ws-share')).toBeNull();
  });

  it('a held picture says why and offers no action', () => {
    wrap(
      <ResultActionRow
        actions={{ save: 'save', share: false, download: false, refine: true, moreLike: true }}
        readOnly={false}
        review="held"
        saving={false}
        moreLike={{ disabled: false, line: null }}
        onSave={noop}
        onShare={noop}
        onDownload={noop}
        onRefine={noop}
        onMoreLike={noop}
      />,
    );
    expect(screen.getByText(HELD)).toBeTruthy();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('a held version says why in the strip and cannot be put in use', () => {
    const v = wsVersion(3);
    const list = (review?: 'held') =>
      wrap(
        <VersionList
          versions={[v]}
          runs={[
            { concepts: [wsConcept(1, true, { version_id: v.id, ...(review && { review }) })] },
          ]}
          currentId={null}
          selectedId={v.id}
          onView={noop}
          use={{ disabled: false, run: jest.fn() }}
        />,
      );
    const fine = list();
    expect(screen.getByTestId('ws-version-use')).toBeTruthy();
    fine.unmount();
    list('held');
    expect(screen.queryByTestId('ws-version-use')).toBeNull();
    // The whole reason, never cut.
    expect(screen.getByText(HELD).props.numberOfLines).toBeUndefined();
  });

  it('a button in the menu is a row, with the same name, state and press', () => {
    wrap(
      <WsMenu>
        <WsButton testID="row" label="Download" variant="secondary" disabled onPress={noop} />
      </WsMenu>,
    );
    const row = screen.getByRole('button', { name: 'Download' });
    expect(row).toBeDisabled();
    expect(StyleSheet.flatten(row.props.style as StyleProp<ViewStyle>).justifyContent).toBe(
      'flex-start',
    );
  });
});

describe('with a screen reader (TalkBack walk, 22 Dec 2026)', () => {
  beforeEach(() => mockPicture.mockClear());

  it('stops once on the photo and once on each tile', () => {
    wrap(<DesignCanvas image={image} beforeFileId={null} compare={false} />);
    wrap(<StripTile fileId="f" name="Look A, Kept" title="Look A" selected onPress={noop} />);
    expect(mockPicture.mock.calls.length).toBeGreaterThanOrEqual(2);
    for (const [p] of mockPicture.mock.calls) expect(p.spokenByParent).toBe(true);
    expect(screen.getByRole('button', { name: 'Look A, Kept', selected: true })).toBeTruthy();
  });

  it('the page ends at the resting sheet, so focus never lands behind it', () => {
    wrap(
      inSafeArea(
        <WorkspaceShell topBar={null} canvas={null} settings={() => null} generate={null} />,
      ),
    );
    const page = StyleSheet.flatten(
      screen.getByTestId('ws-shell-scroll').props.style as StyleProp<ViewStyle>,
    );
    expect(page.marginBottom).toBeGreaterThan(SHEET_PEEK / 2);
  });

  it('marking lowers the panel and shows the top of the picture; the panel returns after', () => {
    const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(noop);
    const shell = (marking: boolean) =>
      inSafeArea(
        <WorkspaceShell
          topBar={null}
          canvas={marking ? <HoldPageStill /> : null}
          settings={({ openFull }) => <WsButton label="Make it" onPress={openFull} />}
          strip={({ openFull }) => <WsButton label="Open" onPress={openFull} />}
          generate={null}
        />,
      );
    const view = wrap(shell(false));
    const again = (marking: boolean) =>
      view.rerender(<GestureHandlerRootView>{shell(marking)}</GestureHandlerRootView>);
    fireEvent.press(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByRole('button', { name: 'Make it' })).toBeTruthy();
    again(true);
    expect(screen.queryByRole('button', { name: 'Make it' })).toBeNull();
    expect(scrollTo).toHaveBeenCalledWith({ y: 0, animated: false });
    again(false);
    expect(screen.getByRole('button', { name: 'Make it' })).toBeTruthy();
    scrollTo.mockRestore();
  });

  it('a preview that is ready brings a full panel down to half and shows the top of the picture', () => {
    const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(noop);
    const shell = (ready: boolean) =>
      inSafeArea(
        <WorkspaceShell
          topBar={null}
          canvas={ready ? <ShowPicture key={1} /> : null}
          settings={({ openFull }) => <WsButton label="Make it" onPress={openFull} />}
          strip={({ openFull }) => <WsButton label="Open" onPress={openFull} />}
          generate={null}
        />,
      );
    const view = wrap(shell(false));
    fireEvent.press(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByTestId('ws-sheet-handle')).toHaveAccessibilityValue({
      text: t('ws.shell.sheet_full'),
    });
    view.rerender(<GestureHandlerRootView>{shell(true)}</GestureHandlerRootView>);
    expect(screen.getByTestId('ws-sheet-handle')).toHaveAccessibilityValue({
      text: t('ws.shell.sheet_half'),
    });
    expect(scrollTo).toHaveBeenCalledWith({ y: 0, animated: false });
    // Still there to press: the preview's own buttons are in the panel.
    expect(screen.getByRole('button', { name: 'Make it' })).toBeTruthy();
    scrollTo.mockRestore();
  });

  it('what the resting sheet hides cannot be reached, and opening the sheet brings it back', () => {
    const sheet = (snap: 'peek' | 'half') => (
      <WorkspaceSheet snap={snap} onSnap={noop} footer={null}>
        <WsButton label="Make it" onPress={noop} />
      </WorkspaceSheet>
    );
    const view = wrap(inSafeArea(sheet('peek')));
    expect(screen.queryByRole('button', { name: 'Make it' })).toBeNull();
    view.rerender(<GestureHandlerRootView>{inSafeArea(sheet('half'))}</GestureHandlerRootView>);
    expect(screen.getByRole('button', { name: 'Make it' })).toBeTruthy();
  });

  it("a member's own version name keeps its colon under the tile", () => {
    const v = wsVersion(5);
    wrap(
      <VersionList
        versions={[v]}
        currentId={null}
        selectedId={null}
        onView={noop}
        nameOf={() => 'Living: warm'}
      />,
    );
    expect(screen.getByText('Living: warm')).toBeTruthy();
  });
});
