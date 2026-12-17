import { describe, expect, it } from 'vitest';
import { aiXmp } from '../src/media/ai-tag';
import {
  hasC2paManifest,
  readDigitalSourceType,
  readProvenance,
  readTatvaRunId,
  sourceTypeXmp,
} from '../src/media/provenance';

const CV = 'http://cv.iptc.org/newscodes/digitalsourcetype/';
const b = (s: string) => Buffer.from(s, 'latin1');
const RUN = '5f1b8c2e-3a4d-4e5f-8a6b-7c8d9e0f1a2b';

const segment = (marker: number, body: Buffer) => {
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
};
const chunk = (kind: string, body: Buffer) => {
  const size = Buffer.alloc(4);
  size.writeUInt32BE(body.length);
  return Buffer.concat([size, b(kind), body, Buffer.alloc(4)]);
};
const jpeg = (...parts: Buffer[]) => Buffer.concat([Buffer.from([0xff, 0xd8]), ...parts]);
const png = (...parts: Buffer[]) => Buffer.concat([Buffer.alloc(8), ...parts]);

describe('SMC-07 what a picture file says about itself', () => {
  it('reads the IPTC source type written as an attribute, an element or a resource', () => {
    const ways = (code: string) => [
      `<r Iptc4xmpExt:DigitalSourceType="${CV}${code}"/>`,
      `<r Iptc4xmpExt:DigitalSourceType = '${CV}${code}'/>`,
      `<Iptc4xmpExt:DigitalSourceType>\n ${CV}${code}</Iptc4xmpExt:DigitalSourceType>`,
      `<Iptc4xmpExt:DigitalSourceType rdf:resource="${CV.replace('http:', 'https:')}${code}"/>`,
    ];
    for (const x of ways('trainedAlgorithmicMedia'))
      expect(readDigitalSourceType(b(x))).toBe('trained_algorithmic');
    for (const x of ways('compositeWithTrainedAlgorithmicMedia'))
      expect(readDigitalSourceType(b(x))).toBe('composite_trained_algorithmic');
    for (const x of ways('digitalCapture')) expect(readDigitalSourceType(b(x))).toBe('other');
    expect(readDigitalSourceType(undefined, b(`\x1c${CV}trainedAlgorithmicMedia\0`))).toBe(
      'trained_algorithmic',
    );
  });

  it('matches the published words exactly, and the strongest statement wins', () => {
    const say = (code: string) => `<r a:DigitalSourceType="${CV}${code}"/>`;
    expect(readDigitalSourceType(b(say('trainedAlgorithmicMediaX')))).toBe('other');
    expect(readDigitalSourceType(b(say('trainedalgorithmicmedia')))).toBe('other');
    expect(
      readDigitalSourceType(b(say('digitalCapture') + say('compositeWithTrainedAlgorithmicMedia'))),
    ).toBe('composite_trained_algorithmic');
    expect(
      readDigitalSourceType(
        b(say('compositeWithTrainedAlgorithmicMedia') + say('trainedAlgorithmicMedia')),
      ),
    ).toBe('trained_algorithmic');
  });

  it('says nothing for no text, broken text, or the address outside the property', () => {
    expect(readDigitalSourceType()).toBeNull();
    for (const x of [
      '',
      '<x:xmpmeta',
      `<dc:description>${CV}trainedAlgorithmicMedia`,
      '\0\xff\xfe',
    ])
      expect(readDigitalSourceType(b(x))).toBeNull();
    // Past the cap nothing is read, and a hostile run of spaces costs nothing.
    expect(
      readDigitalSourceType(
        b(' '.repeat(300 * 1024) + `DigitalSourceType="${CV}trainedAlgorithmicMedia"`),
      ),
    ).toBeNull();
    const started = performance.now();
    expect(readDigitalSourceType(b(`DigitalSourceType${' '.repeat(50)}`.repeat(4000)))).toBeNull();
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('reads a run id only from the packet Tatva AI writes', () => {
    const ours = aiXmp({ runId: RUN, model: 'm', provider: 'p' });
    expect(readTatvaRunId(b(ours))).toBe(RUN);
    expect(readDigitalSourceType(b(ours))).toBe('trained_algorithmic');
    expect(readTatvaRunId(b(`tatva:ai_run_id="${RUN}"`))).toBeNull();
    expect(readTatvaRunId(b(ours.replace(RUN, "x' OR 1=1")))).toBeNull();
    expect(readTatvaRunId()).toBeNull();
  });

  it('finds a C2PA manifest in a JPEG and a PNG, only where one belongs', () => {
    const box = b('JP\0\0\0\0\0\x1fjumb\0\0\0\x18jumdc2pa');
    const SOS = segment(0xda, b('scan'));
    expect(
      hasC2paManifest(jpeg(segment(0xe1, b('Exif')), segment(0xeb, box), SOS), 'image/jpeg'),
    ).toBe(true);
    expect(hasC2paManifest(jpeg(segment(0xe1, box), SOS), 'image/jpeg')).toBe(false);
    expect(hasC2paManifest(jpeg(SOS, segment(0xeb, box)), 'image/jpeg')).toBe(false);
    expect(hasC2paManifest(jpeg(segment(0xeb, b('jumb other')), SOS), 'image/jpeg')).toBe(false);
    expect(hasC2paManifest(png(chunk('IHDR', b('x')), chunk('caBX', box)), 'image/png')).toBe(true);
    expect(
      hasC2paManifest(
        png(chunk('IHDR', b('x')), chunk('IDAT', box), chunk('caBX', box)),
        'image/png',
      ),
    ).toBe(false);
    expect(hasC2paManifest(Buffer.from([0xff, 0xd8, 0xff, 0xeb, 0, 0]), 'image/jpeg')).toBe(false);
    expect(hasC2paManifest(box, 'image/webp')).toBeNull();
  });

  it('never throws: a file it cannot read is recorded as unread', () => {
    const broken = {
      subarray: () => {
        throw new Error('x');
      },
    } as unknown as Buffer;
    expect(readProvenance(b(''), 'image/jpeg', { xmp: broken })).toEqual({
      digitalSourceType: null,
      c2pa: null,
      tatvaRunId: null,
      readError: true,
    });
  });

  it('writes back only that one statement, and only for AI', () => {
    for (const t of ['trained_algorithmic', 'composite_trained_algorithmic'] as const) {
      const x = sourceTypeXmp(t)!;
      expect(readDigitalSourceType(b(x))).toBe(t);
      expect(x).not.toContain('tatva');
    }
    expect(sourceTypeXmp('other')).toBeNull();
    expect(sourceTypeXmp(null)).toBeNull();
  });
});
