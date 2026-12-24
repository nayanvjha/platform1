import { crc32 } from './zip';

/**
 * PS-04: a PNG with one `tEXt` chunk (keyword, NUL, Latin-1 text) after its header. Picture
 * viewers ignore it. Bytes that are not a PNG are returned as they are.
 */
export function pngWithText(png: Uint8Array, keyword: string, text: string): Uint8Array {
  // 8 bytes of signature, then IHDR: 4 length, 4 type, 13 data, 4 CRC.
  const AFTER_HEADER = 33;
  if (png.length < AFTER_HEADER || png[1] !== 0x50 || png[2] !== 0x4e || png[3] !== 0x47)
    return png;
  const body = new TextEncoder().encode(`tEXt${keyword}\0${text}`);
  const chunk = new Uint8Array(body.length + 8);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, body.length - 4);
  chunk.set(body, 4);
  view.setUint32(body.length + 4, crc32(body));
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, AFTER_HEADER));
  out.set(chunk, AFTER_HEADER);
  out.set(png.subarray(AFTER_HEADER), AFTER_HEADER + chunk.length);
  return out;
}
