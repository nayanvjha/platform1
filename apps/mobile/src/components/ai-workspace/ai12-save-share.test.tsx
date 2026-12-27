import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AI_CONCEPT_LABEL, AI_SELECTION_COPY } from '@tatva/contracts';
import type { ReactNode } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SaveShareSheet, saveShareRows } from './SaveShareSheet';
import { WS, t } from './workspace-copy';

// AI-12 Save and share on the phone. Every line here is a TEST FIXTURE.

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const wrap = (node: ReactNode) =>
  render(<SafeAreaProvider initialMetrics={metrics}>{node}</SafeAreaProvider>);
const flush = async () => {
  await act(async () => {
    await Promise.resolve();
  });
};
const fns = () => ({
  onKeep: jest.fn(),
  onProject: jest.fn(),
  onShare: jest.fn(),
  onDownload: jest.fn(),
});

describe('AI-12 saveShareRows', () => {
  it('lists the rows in a fixed order and leaves out what has no action', () => {
    const f = fns();
    const all = saveShareRows({ saved: false, checking: false, ...f });
    expect(all.map((r) => r.id)).toEqual(['keep', 'project', 'share', 'download']);
    const some = saveShareRows({
      saved: true,
      checking: false,
      onKeep: null,
      onProject: f.onProject,
      onShare: null,
      onDownload: null,
    });
    expect(some.map((r) => r.id)).toEqual(['keep', 'project']);
    expect(some[0]!.done).toBe(true);
  });
  it('adds a moodboard and "Ask a professional" at the end, closed while the picture is checked', () => {
    const f = { ...fns(), onMoodboard: jest.fn(), onAsk: jest.fn() };
    const rows = saveShareRows({ saved: true, checking: false, ...f });
    expect(rows.slice(-2).map((r) => r.id)).toEqual(['moodboard', 'ask']);
    const held = saveShareRows({ saved: true, checking: true, ...f });
    expect(held.slice(-2).every((r) => r.disabled)).toBe(true);
  });
  it('offline or read only: nothing is offered to press', () => {
    const rows = saveShareRows({ saved: false, checking: false, readOnly: true, ...fns() });
    expect(rows.every((r) => r.disabled === true)).toBe(true);
  });
  it('holds sharing and download while the picture is being checked', () => {
    const rows = saveShareRows({ saved: true, checking: true, ...fns() });
    expect(rows.find((r) => r.id === 'share')!.disabled).toBe(true);
    expect(rows.find((r) => r.id === 'download')!.disabled).toBe(true);
    expect(rows.find((r) => r.id === 'project')!.disabled).toBeUndefined();
  });
});

describe('AI-12 SaveShareSheet', () => {
  it('shows the one label with the date, what each row does, and calls the existing action', async () => {
    const f = fns();
    wrap(
      <SaveShareSheet
        rows={saveShareRows({ saved: true, checking: false, ...f, onKeep: null })}
        checking={false}
        pictureDate="2026-12-19T10:00:00.000Z"
        onClose={jest.fn()}
      />,
    );
    await flush();
    expect(screen.getByTestId('ws-saveshare-label').props.children).toBe(
      `${AI_CONCEPT_LABEL}. Not to scale. 19 Dec 2026`,
    );
    expect(screen.getByText(t('ws.saveshare.share_says'))).toBeTruthy();
    fireEvent.press(screen.getByTestId('ws-saveshare-share-button'));
    expect(f.onShare).toHaveBeenCalledTimes(1);
    fireEvent.press(screen.getByTestId('ws-saveshare-download-button'));
    expect(f.onDownload).toHaveBeenCalledTimes(1);
    expect(screen.getByText(t('ws.saveshare.kept'))).toBeTruthy();
  });

  it('says why sharing is closed while the picture is checked, and does not call share', async () => {
    const f = fns();
    wrap(
      <SaveShareSheet
        rows={saveShareRows({ saved: true, checking: true, ...f })}
        checking
        pictureDate={null}
        onClose={jest.fn()}
      />,
    );
    await flush();
    expect(screen.getByTestId('ws-saveshare-checking')).toBeTruthy();
    fireEvent.press(screen.getByTestId('ws-saveshare-share-button'));
    expect(f.onShare).not.toHaveBeenCalled();
  });

  it('offline: says so, and nothing can be pressed (MVP-D-053 keeps no queue)', async () => {
    const f = fns();
    wrap(
      <SaveShareSheet
        rows={saveShareRows({ saved: false, checking: false, readOnly: true, ...f })}
        checking={false}
        offline
        pictureDate={null}
        onClose={jest.fn()}
      />,
    );
    await flush();
    expect(screen.getByTestId('ws-saveshare-offline').props.children).toBe(
      AI_SELECTION_COPY.offline,
    );
    fireEvent.press(screen.getByTestId('ws-saveshare-share-button'));
    expect(f.onShare).not.toHaveBeenCalled();
  });

  it('copy has no em dash, never says AI alone, and says free and label', () => {
    const copy = Object.entries(WS)
      .filter(([k]) => k.startsWith('ws.saveshare.'))
      .map(([, v]) => v)
      .join(' ');
    expect(copy).not.toMatch(/—/);
    expect(copy).not.toMatch(/(?<!Tatva )\bAI\b/);
    expect(t('ws.saveshare.download_says')).toContain('free');
  });
});
