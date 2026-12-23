import { CanvasOpResult } from '@tatva/contracts';
import * as Crypto from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { z } from 'zod';
import { api } from '../api';
import { cacheFileName } from '../offline-cache';
import { prepareImage, uploadFile, type PickedImage } from '../upload';

/**
 * SMC-06 (F-73): a photo on its way to a canvas is written down before it is sent, so closing the
 * app half way never loses it silently. The note holds where the phone keeps the prepared picture,
 * never a link. The upload has no partial resume, so it is sent again from the start; once the server
 * has the file only the placing is repeated, under one key, so it can never be placed twice.
 */
export const KeptUpload = z
  .object({
    /** Also the key of the placing request. */
    id: z.string(),
    purpose: z.literal('canvas_asset'),
    uri: z.string(),
    size: z.number().int(),
    sha256: z.string(),
    mime: z.literal('image/jpeg'),
    x: z.number(),
    y: z.number(),
    /** Set once the server has the picture. */
    file_id: z.string().nullable(),
  })
  .strict();
export type KeptUpload = z.infer<typeof KeptUpload>;
const KeptUploads = z.array(KeptUpload);

const fileFor = (docId: string) =>
  new File(
    Paths.document,
    cacheFileName(`canvasupload:${docId}`).replace('discovery', 'canvasupload'),
  );

async function readUploads(docId: string): Promise<KeptUpload[]> {
  try {
    const f = fileFor(docId);
    if (!f.exists) return [];
    return KeptUploads.safeParse(JSON.parse(await f.text())).data ?? [];
  } catch {
    return [];
  }
}

/** `made`: only a note that is still there. Signing out while a photo is on its way removes it. */
function writeUploads(docId: string, list: readonly KeptUpload[], made = false): void {
  try {
    const f = fileFor(docId);
    if (!list.length) {
      if (f.exists) f.delete();
      return;
    }
    if (!f.exists) {
      if (made) return;
      f.create();
    }
    f.write(JSON.stringify(list));
  } catch {
    // Nothing kept: the upload itself still goes ahead.
  }
}

const onPhone = (u: KeptUpload) => {
  try {
    return new File(u.uri).exists;
  } catch {
    return false;
  }
};

/** The phone's own prepared copy; the picture the person chose is never touched. */
const letGo = (u: KeptUpload) => {
  try {
    const copy = new File(u.uri);
    if (copy.exists) copy.delete();
  } catch {
    // Already gone.
  }
};

const place = (docId: string, u: KeptUpload) =>
  api.request(`/canvas/documents/${encodeURIComponent(docId)}/import`, {
    method: 'POST',
    body: { source: 'file', file_id: u.file_id, x: u.x, y: u.y },
    schema: CanvasOpResult,
    idempotencyKey: u.id,
    screenId: 'B-04',
  });

export interface CanvasUploads {
  /** Pictures that did not finish; none while one is still being sent. */
  stuck: number;
  /** True when the phone no longer has any of them, so only choosing again helps. */
  gone: boolean;
  sending: boolean;
  add: (picked: PickedImage, at: { x: number; y: number }) => Promise<void>;
  retry: () => void;
  remove: () => void;
}

/** `on`: the canvas is open, may be changed and can reach the server. */
export function useCanvasUploads(
  docId: string,
  on: boolean,
  placed: (r: CanvasOpResult) => void,
): CanvasUploads {
  const [list, setList] = useState<KeptUpload[]>([]);
  const [sending, setSending] = useState(0);
  const kept = useRef<KeptUpload[]>([]);
  const busy = useRef(new Set<string>());
  /** Sent again once if it fails: the phone came back while it was on its way. */
  const again = useRef(new Set<string>());
  const done = useRef(placed);
  useEffect(() => {
    done.current = placed;
  }, [placed]);

  const save = useCallback(
    (next: KeptUpload[], made = false) => {
      kept.current = next;
      writeUploads(docId, next, made);
      setList(next);
    },
    [docId],
  );

  const send = useCallback(
    async (first: KeptUpload) => {
      if (busy.current.has(first.id)) return;
      busy.current.add(first.id);
      setSending((n) => n + 1);
      let u = first;
      for (;;) {
        try {
          if (!u.file_id) {
            const { uri, size, sha256, mime } = u;
            const up = await uploadFile(
              { uri, width: 0, height: 0, mimeType: mime, fileSize: size },
              u.purpose,
              { prepared: { uri, size, sha256, mime } },
            );
            u = { ...u, file_id: up.fileId };
            const has = u;
            save(
              kept.current.map((k) => (k.id === has.id ? has : k)),
              true,
            );
          }
          const result = await place(docId, u);
          save(
            kept.current.filter((k) => k.id !== u.id),
            true,
          );
          letGo(u);
          done.current(result);
          break;
        } catch {
          // It stays written down; the canvas says so and offers Retry and Remove.
          if (!again.current.delete(u.id)) break;
        }
      }
      busy.current.delete(u.id);
      again.current.delete(u.id);
      setSending((n) => n - 1);
    },
    [docId, save],
  );

  const resume = useCallback(() => {
    for (const u of kept.current) if (u.file_id || onPhone(u)) void send(u);
  }, [send]);

  useEffect(() => {
    if (!on) return;
    let live = true;
    void readUploads(docId).then((found) => {
      if (!live) return;
      // What this visit already holds is newer than the file.
      const ids = new Set(kept.current.map((k) => k.id));
      kept.current = [...found.filter((f) => !ids.has(f.id)), ...kept.current];
      setList(kept.current);
      resume();
    });
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      for (const key of busy.current) again.current.add(key);
      resume();
    });
    return () => {
      live = false;
      sub.remove();
    };
  }, [docId, on, resume]);

  return {
    stuck: sending ? 0 : list.length,
    gone: list.length > 0 && !list.some((u) => u.file_id || onPhone(u)),
    sending: sending > 0,
    add: async (picked, at) => {
      const p = await prepareImage(picked);
      const u: KeptUpload = {
        id: Crypto.randomUUID(),
        purpose: 'canvas_asset',
        uri: p.uri,
        size: p.size,
        sha256: p.sha256,
        mime: p.mime,
        x: Math.round(at.x),
        y: Math.round(at.y),
        file_id: null,
      };
      save([...kept.current, u]);
      await send(u);
    },
    retry: resume,
    remove: () => {
      kept.current.forEach(letGo);
      save([]);
    },
  };
}
