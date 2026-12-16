/**
 * What an uploaded picture's own file says about how it was made (SMC-07 part C, OD-15). Read before
 * J-12 re-encodes the picture, the only moment these blocks exist. The bytes are untrusted: text is
 * matched with bounded patterns inside a size cap, nothing is parsed as XML, and no signature is
 * checked, so nothing here may ever be called "verified".
 */
export type DigitalSourceType = 'trained_algorithmic' | 'composite_trained_algorithmic' | 'other';

const CV = 'http://cv.iptc.org/newscodes/digitalsourcetype/';
const TRAINED = 'trainedAlgorithmicMedia';
const COMPOSITE = 'compositeWithTrainedAlgorithmicMedia';
/** A real packet is a few kilobytes; a JPEG segment cannot pass 64 KB. */
const TEXT_CAP = 256 * 1024;
const SEGMENT_CAP = 200;

const text = (b: Buffer | undefined) => b?.subarray(0, TEXT_CAP).toString('latin1') ?? '';

/**
 * The IPTC digital source type (NewsCodes), exactly as published. In XMP the value must belong to a
 * `DigitalSourceType` property, as an attribute, an element or an rdf:resource. Several values: the
 * strongest statement wins, because a label that is missing would be the worse mistake.
 */
export function readDigitalSourceType(xmp?: Buffer, iptc?: Buffer): DigitalSourceType | null {
  const codes = [
    ...text(xmp).matchAll(
      /DigitalSourceType(?:\s{0,20}=\s{0,20}["']|\s{1,20}rdf:resource\s{0,20}=\s{0,20}["']|>)\s{0,20}https?:\/\/cv\.iptc\.org\/newscodes\/digitalsourcetype\/([A-Za-z]{1,60})/g,
    ),
    ...text(iptc).matchAll(
      /https?:\/\/cv\.iptc\.org\/newscodes\/digitalsourcetype\/([A-Za-z]{1,60})/g,
    ),
  ].map((m) => m[1]);
  if (codes.includes(TRAINED)) return 'trained_algorithmic';
  if (codes.includes(COMPOSITE)) return 'composite_trained_algorithmic';
  return codes.length > 0 ? 'other' : null;
}

/** The run id Tatva AI writes into its own exports (`aiXmp` in ai-tag.ts). A claim until matched. */
export function readTatvaRunId(xmp?: Buffer): string | null {
  const s = text(xmp);
  if (!s.includes('https://tatva.in/ns/ai/1.0/')) return null;
  const m =
    /tatva:ai_run_id=["']([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})["']/i.exec(
      s,
    );
  return m ? m[1]!.toLowerCase() : null;
}

/**
 * Whether a C2PA manifest is present: a JUMBF box labelled `c2pa` in a JPEG's APP11 segments, or a
 * `caBX` chunk in a PNG. Walks the container's own lengths, a bounded number of steps, and reads no
 * further than the picture data. Null for any other format: not looked at.
 */
export function hasC2paManifest(bytes: Buffer, mime: string): boolean | null {
  if (mime === 'image/jpeg') {
    let at = 2;
    for (let n = 0; n < SEGMENT_CAP && at + 4 <= bytes.length && bytes[at] === 0xff; n += 1) {
      const marker = bytes[at + 1]!;
      if (marker === 0xda || marker === 0xd9) break;
      const size = bytes.readUInt16BE(at + 2);
      if (size < 2) break;
      if (marker === 0xeb) {
        const segment = bytes.subarray(at + 4, at + 2 + size);
        if (segment.includes('jumb') && segment.includes('c2pa')) return true;
      }
      at += 2 + size;
    }
    return false;
  }
  if (mime === 'image/png') {
    let at = 8;
    for (let n = 0; n < SEGMENT_CAP && at + 8 <= bytes.length; n += 1) {
      const kind = bytes.toString('latin1', at + 4, at + 8);
      if (kind === 'caBX') return true;
      if (kind === 'IDAT' || kind === 'IEND') break;
      at += 12 + bytes.readUInt32BE(at);
    }
    return false;
  }
  return null;
}

export interface Provenance {
  digitalSourceType: DigitalSourceType | null;
  c2pa: boolean | null;
  tatvaRunId: string | null;
  readError: boolean;
}

/** Everything read from one upload. Never throws: a file that cannot be read still goes on. */
export function readProvenance(
  bytes: Buffer,
  mime: string,
  meta: { xmp?: Buffer; iptc?: Buffer },
): Provenance {
  try {
    return {
      digitalSourceType: readDigitalSourceType(meta.xmp, meta.iptc),
      c2pa: hasC2paManifest(bytes, mime),
      tatvaRunId: readTatvaRunId(meta.xmp),
      readError: false,
    };
  } catch {
    return { digitalSourceType: null, c2pa: null, tatvaRunId: null, readError: true };
  }
}

/**
 * The one field a stored copy keeps, so the statement travels with a download (OD-15). Written from
 * our own constants, never copied from the upload, and never with a `tatva:*` field. Null when the
 * file did not say AI was used.
 */
export function sourceTypeXmp(type: DigitalSourceType | null): string | null {
  const code =
    type === 'trained_algorithmic'
      ? TRAINED
      : type === 'composite_trained_algorithmic'
        ? COMPOSITE
        : null;
  return code
    ? `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>` +
        `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">` +
        `<rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" ` +
        `Iptc4xmpExt:DigitalSourceType="${CV}${code}"/>` +
        `</rdf:RDF></x:xmpmeta><?xpacket end="w"?>`
    : null;
}
