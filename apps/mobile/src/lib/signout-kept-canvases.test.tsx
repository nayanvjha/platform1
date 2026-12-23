import type { BoardCanvasView } from '@tatva/contracts';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { useEffect } from 'react';
import { Text } from 'react-native';
import { baseMe } from '@/lib/testing/fixtures';
import { AuthProvider, useAuth } from './auth';
import { readKeptDoc, writeKeptDoc } from './canvas/store';
import { countUnsentWork, dropKeptWork } from './kept-work';
import { drafts } from './messaging';
import { visitDrafts } from './site-visit';
import { writeKept } from './editor/canvas-store';
import { setCacheScope } from './offline-cache';

/**
 * G-17 and D-A4-16: the phone's copies of canvases and boards may hold unsaved work and a
 * household's plans. `canvas/store.ts` has always said sign-out removes them; nothing did.
 */
const mockFiles = new Map<string, string>();
jest.mock('expo-file-system', () => {
  class File {
    path: string;
    name: string;
    constructor(dir: string, name = '') {
      this.name = name;
      this.path = name ? `${dir}/${name}` : dir;
    }
    get exists() {
      return mockFiles.has(this.path);
    }
    create() {
      mockFiles.set(this.path, '');
    }
    write(s: string) {
      mockFiles.set(this.path, s);
    }
    text() {
      return Promise.resolve(this.textSync());
    }
    textSync() {
      return mockFiles.get(this.path) ?? '';
    }
    delete() {
      if (this.name.includes('stubborn')) throw new Error('locked');
      mockFiles.delete(this.path);
    }
  }
  class Directory {
    dir: string;
    constructor(dir: string) {
      this.dir = dir;
    }
    list() {
      return [...mockFiles.keys()]
        .filter((k) => k.startsWith(`${this.dir}/`))
        .map((k) => new File(this.dir, k.slice(this.dir.length + 1)));
    }
  }
  return { Paths: { cache: 'cache', document: 'document' }, File, Directory };
});

const mockSession = { token: 'tok' as string | null, refuse: false };
const mockMe = baseMe;
jest.mock('@/lib/session/store', () => ({
  sessionStore: {
    get: () => Promise.resolve(mockSession.token),
    clear: () => Promise.resolve((mockSession.token = null)),
  },
}));
jest.mock('@/lib/push', () => ({ unregisterDevice: () => Promise.resolve() }));
jest.mock('@/lib/api', () => {
  class ApiError extends Error {
    code = 'SESSION_EXPIRED';
  }
  return {
    ApiError,
    api: {
      request: () =>
        mockSession.refuse ? Promise.reject(new ApiError()) : Promise.resolve(mockMe),
    },
  };
});

let signOut: () => Promise<void>;
function Probe() {
  const { state, signOut: out } = useAuth();
  useEffect(() => {
    signOut = out;
  }, [out]);
  return <Text>{state.kind}</Text>;
}
const open = () =>
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
const keep = () => {
  setCacheScope(baseMe.id);
  writeKeptDoc('d1', { version: 1, elements: [], pending: [] });
  writeKept('b1', {
    view: {} as BoardCanvasView,
    doc: { orientation: 'portrait', background: 'ivory', placements: [] },
    base_version: 1,
    dirty: true,
    zoom: null,
  });
  drafts.write('enquiry-kavya', 'Hello Kavya');
  visitDrafts.write('v1', {
    w1: { element_id: 'w1', measured_mm: 3000, note: '', photo_file_ids: [], pending: [] },
  });
  mockFiles.set('document/other.txt', 'another feature');
};

beforeEach(() => {
  mockFiles.clear();
  mockSession.token = 'tok';
  mockSession.refuse = false;
});

describe('the phone copies of canvases and boards', () => {
  it('go when the person signs out, and nothing else in the folder does', async () => {
    open();
    await waitFor(() => expect(screen.getByText('signed_in')).toBeTruthy());
    keep();
    expect([...mockFiles.keys()].filter((k) => k.startsWith('document/'))).toHaveLength(5);
    await act(() => signOut());
    expect([...mockFiles.keys()]).toEqual(['document/other.txt']);
  });

  it('one file that cannot be removed does not save the others or stop the sign-out', async () => {
    open();
    await waitFor(() => expect(screen.getByText('signed_in')).toBeTruthy());
    mockFiles.set('document/tatva-canvas-stubborn.json', '{}');
    keep();
    await act(() => signOut());
    expect([...mockFiles.keys()]).toEqual([
      'document/tatva-canvas-stubborn.json',
      'document/other.txt',
    ]);
    expect(screen.getByText('signed_out')).toBeTruthy();
  });

  it('are counted before they go, when they hold changes Tatva has not received', async () => {
    setCacheScope(baseMe.id);
    expect(await countUnsentWork()).toEqual({
      canvases: 0,
      photos: 0,
      messages: 0,
      visits: 0,
      quotes: 0,
    });
    keep(); // a canvas that is saved, and a board that is not
    mockFiles.set('document/tatva-canvas-broken.json', 'not json');
    mockFiles.set('document/tatva-canvasupload-1.json', '[{},{}]');
    expect(await countUnsentWork()).toEqual({
      canvases: 1,
      photos: 2,
      messages: 1,
      visits: 1,
      quotes: 0,
    });
    const op = { op: 'delete' as const, id: '00000000-0000-4000-8000-000000000001' };
    writeKeptDoc('d1', { version: 1, elements: [], pending: [op] });
    expect(await countUnsentWork()).toEqual({
      canvases: 2,
      photos: 2,
      messages: 1,
      visits: 1,
      quotes: 0,
    });
  });

  it('an unsent message is never shown to another account on the same phone', async () => {
    setCacheScope(baseMe.id);
    drafts.write('enquiry-kavya', 'Hello Kavya');
    setCacheScope('someone-else');
    expect(await drafts.read('enquiry-kavya')).toBeNull();
    setCacheScope(baseMe.id);
    expect(await drafts.read('enquiry-kavya')).toBe('Hello Kavya');
  });

  it('a photo not uploaded goes with its prepared copy, and the photo it came from stays', () => {
    const note = {
      id: 'k',
      purpose: 'canvas_asset',
      uri: 'cache/prepared.jpg',
      size: 9,
      sha256: 'ab',
      mime: 'image/jpeg',
      x: 1,
      y: 2,
      file_id: null,
    };
    mockFiles.set('document/tatva-canvasupload-d.json', JSON.stringify([note]));
    mockFiles.set('cache/prepared.jpg', 'bytes');
    mockFiles.set('cache/chosen.jpg', 'bytes');
    dropKeptWork();
    expect([...mockFiles.keys()]).toEqual(['cache/chosen.jpg']);
  });

  it('a message kept by an earlier build, without an account, is never shown and is removed', async () => {
    mockFiles.set('document/draft-enquiry-kavya.txt', 'From before');
    expect(await countUnsentWork()).toEqual({
      canvases: 0,
      photos: 0,
      messages: 0,
      visits: 0,
      quotes: 0,
    });
    setCacheScope(baseMe.id);
    expect(await drafts.read('enquiry-kavya')).toBeNull();
    expect(mockFiles.has('document/draft-enquiry-kavya.txt')).toBe(false);
    mockFiles.set('document/draft-enquiry-kavya.txt', 'From before');
    dropKeptWork();
    expect(mockFiles.has('document/draft-enquiry-kavya.txt')).toBe(false);
  });

  it('stay when the session only ran out, so unsaved work is there after signing in again', async () => {
    keep();
    mockSession.refuse = true;
    open();
    await waitFor(() => expect(screen.getByText('signed_out')).toBeTruthy());
    setCacheScope(baseMe.id);
    expect(await readKeptDoc('d1')).toEqual({ version: 1, elements: [], pending: [] });
  });
});
